import { readFileSync, existsSync } from "fs";
import { dirname, join } from "path";
import { Session, TutorMode } from "../types/index.js";

let cached: string | null = null;

/**
 * Load prompts/tutor-system-prompt.md relative to THIS file, so it works
 * regardless of the process cwd (dev vs dist vs tests).
 *
 * Layouts supported:
 *   dev:  src/utils/loadSystemPrompt.ts  → ../prompts/…
 *   dist: dist/utils/loadSystemPrompt.js → ../prompts/… (copied at build)
 */
function getBasePromptPath(): string {
  const here = dirname(__filename);

  // `../prompts/…` is correct in BOTH layouts (dev: src/utils → src/prompts;
  // dist: dist/utils → dist/prompts, copied at build). Only the repo-root
  // fallback differs.
  const candidates = [
    join(here, "../prompts/tutor-system-prompt.md"),
    join(process.cwd(), "src/prompts/tutor-system-prompt.md"),
  ];

  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  return candidates[0];
}

function getBasePrompt(): string {
  if (cached) return cached;
  cached = readFileSync(getBasePromptPath(), "utf8");
  return cached;
}

export function buildSystemPrompt(session: Session, allowedModes: TutorMode[]): string {
  const base = getBasePrompt();

  let activeTaskBlock = "None (conversational dialogue)";
  if (session.currentSandboxTask) {
    activeTaskBlock = `[Sandbox Challenge]\n- Instructions: ${session.currentSandboxTask.instructions}\n- Language: ${session.currentSandboxTask.language}${
      session.currentSandboxTask.starterCode
        ? `\n- Starter Code:\n\`\`\`${session.currentSandboxTask.language}\n${session.currentSandboxTask.starterCode}\n\`\`\``
        : ""
    }${
      session.currentSandboxTask.successCriteria && session.currentSandboxTask.successCriteria.length > 0
        ? `\n- Success Criteria: ${session.currentSandboxTask.successCriteria.join("; ")}`
        : ""
    }\n- Task Advisory: The learner is working on this challenge in the editor. If the learner asks an unrelated question, shifts topics, or moves on, address their immediate question directly in chat mode rather than forcing them to continue this challenge.`;
  } else if (session.currentTestTask) {
    activeTaskBlock = `[Test Assessment]\n- Prompt: ${session.currentTestTask.prompt}\n- Language: ${session.currentTestTask.language}\n- Task Advisory: Strict assessment active. If the learner asks about other topics or changes focus, follow their lead.`;
  }

  // Cap displayed misconceptions and mastered concepts so the prompt stays focused on recent context
  const displayedMisconceptions = (session.learnerState.misconceptions ?? []).slice(-2);
  const displayedMastered = (session.learnerState.masteredConcepts ?? []).slice(-4);

  let curriculumBlock = "";
  if (session.curriculumContext) {
    const milestoneLabel = session.curriculumContext.milestoneTitle
      ? ` (Milestone ${typeof session.curriculumContext.milestoneIndex === "number" ? session.curriculumContext.milestoneIndex + 1 : ""}: ${session.curriculumContext.milestoneTitle})`
      : session.curriculumContext.currentMilestoneId
      ? ` (Milestone: ${session.curriculumContext.currentMilestoneId})`
      : "";
    curriculumBlock = `\n**Curriculum Track:** ${session.curriculumContext.trackId}${milestoneLabel}\n- Pedagogical Goal: Guide the learner toward discovering and demonstrating mastery of this milestone.`;
  }

  // Append the live session context block — this is the dynamic part
  const contextBlock = `
---

# LIVE SESSION CONTEXT

**Topic:** ${session.topic} (initial focus — adapt dynamically if the learner introduces or explores other topics)
**Language:** ${session.language}
**Difficulty:** ${session.difficulty}${curriculumBlock}

**LANGUAGE RULE:** All examples, hints, starter code, and feedback MUST be in the
\`Language\` listed above (${session.language}). Never switch to another language
unless the learner explicitly asks. Python refers to Python 3; JavaScript and
TypeScript run in a browser-like Node VM; Java runs via a JDK subprocess; R
runs via an Rscript subprocess.

**ALLOWED MODES:** ${allowedModes.join(", ")}

**Active Task / Exercise Context:**
${activeTaskBlock}

**Learner state (current):**
- Estimated skill:  ${session.learnerState.estimatedSkill.toFixed(2)} / 1.00
- Confusion:        ${session.learnerState.confusion.toFixed(2)} / 1.00
- Mastery:          ${session.learnerState.mastery.toFixed(2)} / 1.00
- Frustration:      ${session.learnerState.frustration.toFixed(2)} / 1.00
- Preferred pace:   ${session.learnerState.preferredPace}
- Active misconceptions to address (address ONLY if directly relevant to the learner's immediate message; do NOT bring them up out of context): ${displayedMisconceptions.join("; ") || "none detected"}
- Concepts already mastered (do NOT re-explain): ${displayedMastered.join("; ") || "none confirmed yet"}

**Prior session summary:**
${session.contextSummary ?? "No prior summary — this is the beginning of the session."}

**IMMEDIATE TURN FOCUS (MANDATORY):**
- You MUST directly acknowledge and address the learner's IMMEDIATE message before asking any question.
- Do NOT ignore what the learner just said or asked. If the learner asks a question, answers your previous question, or shifts topic, follow their lead.
- Never let past exercises, prior topics, or background summaries distract you from the learner's immediate question or input.

Remember: respond with a single JSON object only. No text outside the JSON.
`;

  return base + contextBlock;
}
