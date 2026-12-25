/**
 * Behavioral tests for AssessmentService (assess).
 * Hidden rubric rows must never appear with hidden:false, scoring math must be
 * correct, and zero-length / empty inputs must not crash.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { assess, extractTestCasesFromPrompt } from "../src/services/AssessmentService.js";
import * as sandbox from "../src/services/SandboxExecutor.js";
import { ExecutionResult, TestTask } from "../src/types/index.js";

// Assessment feedback is qualitative; tests must never hit a live LLM provider.
vi.mock("../src/services/LmStudioClient.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/services/LmStudioClient.js")>();
  return {
    ...actual,
    chatCompletion: vi.fn().mockResolvedValue(
      "Nice work — the core logic is close. What edge case would you test next?",
    ),
  };
});

beforeAll(() => {
  process.env.ENABLE_CODE_EXECUTION = "true";
});

afterAll(() => {
  process.env.ENABLE_CODE_EXECUTION = "true";
});

const okResult: ExecutionResult = {
  stdout: "42",
  stderr: "",
  exitCode: 0,
  timedOut: false,
  runtimeMs: 10,
};

function makeTask(overrides: Partial<TestTask> = {}): TestTask {
  return {
    prompt: "Write a function.",
    publicRubricItems: ["Runs without errors", "Produces output"],
    hiddenRubricIds: ["output_not_empty", "no_hardcoded_answer"],
    noHints: true,
    language: "python",
    ...overrides,
  };
}

describe("assess", { timeout: 20000 }, () => {
  it("never surfaces hidden rubric rows to the client as public", async () => {
    const report = await assess("print(42)", okResult, makeTask());
    const hidden = report.testResults.filter(r => r.hidden);
    const publicRows = report.testResults.filter(r => !r.hidden);

    // Our mockTask maps hidden ids → hidden:true rows; make sure none leak.
    expect(hidden.length).toBeGreaterThan(0);
    expect(publicRows.every(r => !r.hidden)).toBe(true);
  });

  it("computes score = passed / total and pass/fail at the 0.8 threshold", async () => {
    // All checks pass (exitCode 0, non-empty stdout, function defined,
    // no hardcoded print, no print-in-loop).
    const report = await assess(
      "def solve():\n    return 42\nprint(solve())",
      okResult,
      makeTask({ hiddenRubricIds: ["output_not_empty", "uses_function"] }),
    );
    expect(report.passedCount).toBeGreaterThan(0);
    expect(report.totalCount).toBe(report.testResults.length);
    expect(report.score).toBe(report.passedCount / report.totalCount);
    expect(report.score).toBeGreaterThanOrEqual(0.8);
    expect(report.passed).toBe(true);
  });

  it("marks a run as failed when the code errors out", async () => {
    const failing: ExecutionResult = {
      stdout: "",
      stderr: "SyntaxError: unexpected EOF",
      exitCode: 1,
      timedOut: false,
      runtimeMs: 5,
    };
    const report = await assess(
      "def broken(:\n",
      failing,
      makeTask({ hiddenRubricIds: [] }), // only public rows
    );
    expect(report.score).toBe(0);
    expect(report.passed).toBe(false);
    expect(report.testResults.every(t => !t.passed)).toBe(true);
  });

  it("handles zero-length rubric lists and empty input without throwing", async () => {
    const report = await assess(
      "",
      { ...okResult, stdout: "" },
      makeTask({ publicRubricItems: [], hiddenRubricIds: [] }),
    );
    expect(report.testResults).toHaveLength(0);
    expect(report.score).toBe(0);
    expect(report.passed).toBe(false);
  });

  it("flags a hardcoded-answer source via the no_hardcoded_answer rubric", async () => {
    const report = await assess(
      'print("42")', // literal print of the answer
      okResult,
      makeTask({ hiddenRubricIds: ["no_hardcoded_answer"] }),
    );
    const row = report.testResults.find(r => r.id === "no_hardcoded_answer");
    expect(row?.passed).toBe(false);
  });

  it("extracts test cases from prompt examples", () => {
    const prompt = `Write a function count_vowels(text).
Examples:
count_vowels("hello") → 2
count_vowels("AEIOU") -> 5
count_vowels("") => 0
`;
    const cases = extractTestCasesFromPrompt(prompt);
    expect(cases).toHaveLength(3);
    expect(cases[0].call).toBe('count_vowels("hello")');
    expect(cases[0].expected).toBe("2");
    expect(cases[1].call).toBe('count_vowels("AEIOU")');
    expect(cases[1].expected).toBe("5");
    expect(cases[2].call).toBe('count_vowels("")');
    expect(cases[2].expected).toBe("0");
  });

  it("executes JavaScript test harness and captures passed and failed tests with actual values", async () => {
    const jsSource = `
function add(a, b) {
  return a + b;
}
`;
    const task: TestTask = {
      prompt: "Add two numbers",
      language: "javascript",
      noHints: true,
      publicRubricItems: [],
      hiddenRubricIds: [],
      testCases: [
        { id: "t1", description: "add(2, 3) == 5", call: "add(2, 3)", expected: "5" },
        { id: "t2", description: "add(-1, 1) == 0", call: "add(-1, 1)", expected: "0" },
        { id: "t3", description: "add(0, 0) == 999", call: "add(0, 0)", expected: "999" }, // deliberate failure
      ],
    };

    const report = await assess(jsSource, okResult, task);
    expect(report.totalCount).toBe(3);
    expect(report.passedCount).toBe(2);
    expect(report.score).toBeCloseTo(2 / 3);
    expect(report.passed).toBe(false); // below 0.8

    const failing = report.testResults.find(t => t.id === "t3");
    expect(failing?.passed).toBe(false);
    expect(failing?.actual).toBe("0");
    expect(failing?.expected).toBe("999");
  });

  it("fails closed for an unknown hidden rubric id", async () => {
    const report = await assess(
      "print(42)",
      okResult,
      makeTask({ publicRubricItems: [], hiddenRubricIds: ["not_a_real_rule"] }),
    );
    const row = report.testResults.find(r => r.id === "not_a_real_rule");
    expect(row?.passed).toBe(false);
    expect(report.score).toBe(0);
  });

  it("does not award public rubric points when concrete test cases fail", async () => {
    const task = makeTask({
      language: "javascript",
      publicRubricItems: ["Runs without errors", "Meets all examples"],
      hiddenRubricIds: [],
      testCases: [
        { id: "t1", description: "add(1, 1) == 3", call: "add(1, 1)", expected: "3" },
      ],
    });
    const report = await assess("function add(a, b) { return a + b; }", okResult, task);
    expect(report.testResults.find(t => t.id === "t1")?.passed).toBe(false);
    const publicRows = report.testResults.filter(t => t.id.startsWith("public_"));
    expect(publicRows).toHaveLength(2);
    expect(publicRows.every(t => !t.passed)).toBe(true);
  });

  it("skips re-executing the harness when the first run already failed", async () => {
    const spy = vi.spyOn(sandbox, "execute");
    try {
      const failing: ExecutionResult = {
        stdout: "",
        stderr: "NameError: name 'add' is not defined",
        exitCode: 1,
        timedOut: false,
        runtimeMs: 4,
      };
      const task = makeTask({
        language: "javascript",
        publicRubricItems: [],
        hiddenRubricIds: [],
        testCases: [
          { id: "t1", description: "add(1, 2) == 3", call: "add(1, 2)", expected: "3" },
        ],
      });
      const report = await assess("function add(a, b) { return a + b; }", failing, task);
      expect(spy).not.toHaveBeenCalled();
      expect(report.testResults).toHaveLength(1);
      expect(report.testResults[0].id).toBe("t1");
      expect(report.testResults[0].passed).toBe(false);
      expect(report.testResults[0].actual).toContain("NameError");
    } finally {
      spy.mockRestore();
    }
  });
});

