/**
 * AssessmentService — post-execution scoring for strict test mode.
 *
 * Runs public + hidden rubric checks and asks the LLM for qualitative feedback.
 * Hidden rubric content is NEVER sent to the client.
 */
import { ExecutionResult, TestTask, TestResult, TestCase } from "../types/index.js";
import { chatCompletion } from "./LmStudioClient.js";
import { observe } from "./ExecutionObserver.js";
import { execute } from "./SandboxExecutor.js";
import logger from "../utils/logger.js";

export interface AssessmentReport {
  score: number;
  passedCount: number;
  totalCount: number;
  testResults: TestResult[];
  qualitativeFeedback: string;
  passed: boolean;
}

const rubricChecks: Record<
  string,
  (source: string, result: ExecutionResult) => boolean
> = {
  no_print_in_loop: (source) =>
    !/(for|while)\s*.*\n.*print/.test(source),
  uses_function: (source) =>
    /def\s+\w+\s*\(/.test(source) || /function\s+\w+\s*\(/.test(source),
  handles_edge_case_empty: (_, result) =>
    !result.stderr.includes("IndexError") && !result.stderr.includes("TypeError"),
  output_not_empty: (_, result) =>
    result.stdout.trim().length > 0,
  no_hardcoded_answer: (source) =>
    !/print\s*\(\s*["']\d+["']\s*\)/.test(source),
};

const HARNESS_DELIMITER = "<<<TEST_HARNESS_RESULTS>>>";

export function extractTestCasesFromPrompt(prompt: string): TestCase[] {
  const cases: TestCase[] = [];
  const lines = prompt.split("\n");
  let idx = 0;
  for (const line of lines) {
    const match = line.match(/^\s*(?:[-*]\s*)?([a-zA-Z_]\w*\s*\([^)]*\))\s*(?:→|->|=>|===?)\s*([^\n\r#]+)/);
    if (match) {
      const call = match[1].trim();
      const expected = match[2].trim();
      cases.push({
        id: `extracted_${idx++}`,
        description: `${call} → ${expected}`,
        call,
        expected,
        hidden: false,
      });
    }
  }
  return cases;
}

function buildPythonTestHarness(cases: TestCase[]): string {
  const blocks = cases.map((tc, idx) => {
    const id = JSON.stringify(tc.id ?? `case_${idx}`);
    const desc = JSON.stringify(tc.description || tc.call);
    const hidden = Boolean(tc.hidden);
    const expectedStr = JSON.stringify(tc.expected);

    return `
try:
    __actual_${idx} = ${tc.call}
    __expected_${idx} = ${tc.expected}
    __passed_${idx} = (__actual_${idx} == __expected_${idx}) or (repr(__actual_${idx}) == str(__expected_${idx}))
    __harness_results.append({
        "id": ${id},
        "description": ${desc},
        "passed": bool(__passed_${idx}),
        "expected": repr(__expected_${idx}),
        "actual": repr(__actual_${idx}),
        "hidden": ${hidden ? "True" : "False"}
    })
except Exception as __e_${idx}:
    __harness_results.append({
        "id": ${id},
        "description": ${desc},
        "passed": False,
        "expected": ${expectedStr},
        "actual": f"Error: {type(__e_${idx}).__name__}: {str(__e_${idx})}",
        "hidden": ${hidden ? "True" : "False"}
    })
`;
  }).join("\n");

  return `
import json as __json

__harness_results = []
${blocks}
print("${HARNESS_DELIMITER}" + __json.dumps(__harness_results))
`;
}

function buildJsTestHarness(cases: TestCase[]): string {
  const blocks = cases.map((tc, idx) => {
    const id = JSON.stringify(tc.id ?? `case_${idx}`);
    const desc = JSON.stringify(tc.description || tc.call);
    const hidden = Boolean(tc.hidden);
    const expectedStr = JSON.stringify(tc.expected);

    return `
  try {
    const __actual_${idx} = ${tc.call};
    const __expected_${idx} = ${tc.expected};
    const __passed_${idx} = JSON.stringify(__actual_${idx}) === JSON.stringify(__expected_${idx}) || String(__actual_${idx}) === String(__expected_${idx});
    __harness_results.push({
      id: ${id},
      description: ${desc},
      passed: Boolean(__passed_${idx}),
      expected: typeof __expected_${idx} === "object" ? JSON.stringify(__expected_${idx}) : String(__expected_${idx}),
      actual: typeof __actual_${idx} === "object" ? JSON.stringify(__actual_${idx}) : String(__actual_${idx}),
      hidden: ${hidden}
    });
  } catch (__e_${idx}) {
    __harness_results.push({
      id: ${id},
      description: ${desc},
      passed: false,
      expected: ${expectedStr},
      actual: "Error: " + String(__e_${idx}),
      hidden: ${hidden}
    });
  }
`;
  }).join("\n");

  return `
(function() {
  const __harness_results = [];
${blocks}
  console.log("${HARNESS_DELIMITER}" + JSON.stringify(__harness_results));
})();
`;
}

function collectTestCases(task: TestTask): TestCase[] {
  return [
    ...(task.testCases ?? []),
    ...(!task.testCases || task.testCases.length === 0 ? extractTestCasesFromPrompt(task.prompt) : []),
  ];
}

export async function runTestHarness(
  source: string,
  task: TestTask
): Promise<TestResult[]> {
  const cases = collectTestCases(task);

  if (task.testHarness) {
    const combinedSource = `${source}\n\n${task.testHarness}`;
    const harnessRun = await execute(combinedSource, task.language);
    if (harnessRun.stdout.includes(HARNESS_DELIMITER)) {
      const parts = harnessRun.stdout.split(HARNESS_DELIMITER);
      try {
        const parsed = JSON.parse(parts[1].trim()) as TestResult[];
        return parsed;
      } catch {
        logger.warn("Failed to parse test harness JSON from stdout");
      }
    }
    return [{
      id: "harness_run",
      description: "Custom test harness execution",
      passed: harnessRun.exitCode === 0 && !harnessRun.timedOut,
      actual: harnessRun.stderr || harnessRun.stdout,
      hidden: false,
    }];
  }

  if (cases.length === 0) return [];

  let harnessCode = "";
  if (task.language === "python") {
    harnessCode = `${source}\n\n${buildPythonTestHarness(cases)}`;
  } else if (task.language === "javascript" || task.language === "typescript") {
    harnessCode = `${source}\n\n${buildJsTestHarness(cases)}`;
  } else {
    return [];
  }

  const harnessRun = await execute(harnessCode, task.language);
  if (harnessRun.stdout.includes(HARNESS_DELIMITER)) {
    const parts = harnessRun.stdout.split(HARNESS_DELIMITER);
    try {
      const parsed = JSON.parse(parts[1].trim()) as TestResult[];
      return parsed;
    } catch (parseErr) {
      logger.warn("Failed to parse test harness JSON output", parseErr);
    }
  } else if (harnessRun.exitCode !== 0) {
    return cases.map((tc, i) => ({
      id: tc.id ?? `case_${i}`,
      description: tc.description,
      passed: false,
      expected: tc.expected,
      actual: harnessRun.stderr.slice(0, 300) || "Execution failed",
      hidden: Boolean(tc.hidden),
    }));
  }

  return [];
}

export async function assess(
  source: string,
  result: ExecutionResult,
  task: TestTask
): Promise<AssessmentReport> {
  const testResults: TestResult[] = [];
  const ranCleanly = result.exitCode === 0 && !result.timedOut;

  // 1. Dynamic test harness. Don't re-execute a submission that already
  // failed or timed out — the harness would fail the same way, wasting an
  // execution slot and doubling the latency before feedback arrives.
  let harnessResults: TestResult[];
  if (ranCleanly) {
    harnessResults = await runTestHarness(source, task);
  } else {
    const failureText = (result.stderr || "Execution failed").slice(0, 300);
    if (task.testHarness) {
      harnessResults = [{
        id: "harness_run",
        description: "Custom test harness execution",
        passed: false,
        actual: failureText,
        hidden: false,
      }];
    } else {
      harnessResults = collectTestCases(task).map((tc, i) => ({
        id: tc.id ?? `case_${i}`,
        description: tc.description,
        passed: false,
        expected: tc.expected,
        actual: failureText,
        hidden: Boolean(tc.hidden),
      }));
    }
  }
  testResults.push(...harnessResults);

  // 2. Hidden rubric checks (e.g. no_print_in_loop, handles_edge_case_empty, etc.)
  for (const id of task.hiddenRubricIds) {
    const checker = rubricChecks[id];
    // Unknown rubric ids fail closed: an unrecognised id used to default to
    // passed=true, handing out free points and inflating the score.
    const passed = checker ? checker(source, result) : false;
    testResults.push({
      id,
      description: "Hidden test",
      passed,
      hidden: true,
    });
  }

  // 3. Public rubric items are overall requirements: they pass only when the
  // run succeeded AND every concrete test (harness cases + hidden cases)
  // passed. Previously each public row just copied the exit code, so a
  // solution that failed its test cases still got free public points.
  const allConcretePassed = harnessResults.every(t => t.passed);
  for (let i = 0; i < task.publicRubricItems.length; i++) {
    const itemDesc = task.publicRubricItems[i];
    const passed = ranCleanly && allConcretePassed;
    testResults.push({
      id: `public_${i}`,
      description: itemDesc,
      passed,
      hidden: false,
    });
  }

  const passedCount = testResults.filter(t => t.passed).length;
  const score = testResults.length > 0 ? passedCount / testResults.length : 0;

  // Compile summary of failures to inform the qualitative LLM feedback
  const failedCases = testResults.filter(t => !t.passed);
  let testFailureSummary = "";
  if (failedCases.length > 0) {
    testFailureSummary = "\n### Test Case Findings:\n" + failedCases.map(f => {
      let line = `- ${f.description}: FAILED`;
      if (f.expected && f.actual) {
        line += ` (expected: ${f.expected}, got: ${f.actual})`;
      }
      return line;
    }).join("\n");
  }

  // LLM qualitative feedback — the ExecutionObserver adds a structured
  // observation so the model reasons about the *concept* behind a failure.
  let qualitativeFeedback = "";
  try {
    const observation = observe(result, source, task.language);
    qualitativeFeedback = await chatCompletion(
      [
        {
          role: "system",
          content:
            "You are a programming tutor reviewing a student's test submission. " +
            "Give concise, encouraging feedback (3-5 sentences). Do NOT give the correct solution. " +
            "Highlight what they did well, and ask a Socratic question about one area to improve.",
        },
        {
          role: "user",
          content:
            `Task: ${task.prompt}\n\nStudent code:\n\`\`\`\n${source}\n\`\`\`\n\n` +
            `${observation.promptBlock}${testFailureSummary}\n\nScore: ${Math.round(score * 100)}%`,
        },
      ],
      { temperature: 0.6, max_tokens: 400 }
    );
  } catch (err) {
    logger.warn("Assessment feedback LLM call failed", err);
    qualitativeFeedback =
      score >= 0.8
        ? "Great work! Your solution runs correctly and passes test checks."
        : "Good effort! Look at the test findings and error output to see what input edge case caused unexpected results.";
  }

  return {
    score,
    passedCount,
    totalCount: testResults.length,
    testResults,
    qualitativeFeedback,
    passed: score >= 0.8,
  };
}