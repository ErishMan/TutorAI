// backend/src/services/TutorOrchestrator.ts
import { v4 as uuidv4 } from "uuid";
import {
  Session,
  ConversationTurn,
  TutorDecision,
  TutorMode,
  TurnSignals,
  UIDirectives,
  SandboxTask,
  TestTask,
  Language,
} from "../types/index.js";
import { chatCompletion, LLMMessage } from "./LmStudioClient.js";
import { extractSignals } from "./SignalExtractor.js";
import { evaluatePolicy, updateLearnerState } from "./PolicyEngine.js";
import { updateSession } from "./SessionStore.js";
import logger from "../utils/logger.js";

// Default 10 turns (5 complete exchange pairs) — keeps the active problem
// and immediate dialogue in sharp focus without pulling in ancient resolved history.
const LIVE_TURN_WINDOW  = Number(process.env.LIVE_TURN_WINDOW ?? 10);
// Default 12000 characters (~3000 tokens) — generous buffer for multi-turn code and reasoning.
const MAX_CONTEXT_CHARS = Number(process.env.MAX_CONTEXT_CHARS ?? 12000);

import { buildSystemPrompt } from "../utils/loadSystemPrompt.js";

/**
 * Builds conversation context messages for the LLM.
 *
 * Rules:
 * 1. Always maintains complete conversational exchange pairs [User, Assistant] so
 *    neither questions nor answers are orphaned at the top of the history.
 * 2. Enforces that contextMessages always ends with an 'assistant' turn so the
 *    immediate next message { role: 'user', content: userTurnContent } flows naturally.
 * 3. Never begins with an orphan assistant or user turn.
 * 4. Respects MAX_CONTEXT_CHARS without breaking individual exchange pairs.
 */
export function buildContextMessages(session: Session): LLMMessage[] {
  const turns = session.turns;
  if (!turns || turns.length === 0) return [];

  // Find the last completed assistant turn so the context history ends on 'assistant'
  let endIndex = turns.length - 1;
  while (endIndex >= 0 && turns[endIndex].role !== "assistant") {
    endIndex--;
  }
  if (endIndex < 0) return [];

  const formatTurnContent = (turn: ConversationTurn): string => {
    let content = turn.content;
    if (turn.codeSubmission) {
      content += `\n\`\`\`${turn.codeSubmission.language}\n${turn.codeSubmission.source}\n\`\`\``;
      if (turn.codeSubmission.executionResult) {
        const r = turn.codeSubmission.executionResult;
        content += `\nOutput: ${r.stdout || "(none)"}${r.stderr ? `\nError: ${r.stderr}` : ""}`;
      }
    }
    return content;
  };

  const selectedTurns: ConversationTurn[] = [];
  let charCount = 0;
  let curr = endIndex;

  // Process backwards in pairs: [turns[curr - 1] (user), turns[curr] (assistant)]
  while (curr > 0 && selectedTurns.length < LIVE_TURN_WINDOW) {
    const assistantTurn = turns[curr];
    const userTurn = turns[curr - 1];

    if (assistantTurn.role === "assistant" && userTurn.role === "user") {
      const userContent = formatTurnContent(userTurn);
      const assistantContent = formatTurnContent(assistantTurn);
      const pairChars = userContent.length + assistantContent.length;

      if (charCount + pairChars > MAX_CONTEXT_CHARS && selectedTurns.length > 0) {
        break;
      }

      selectedTurns.unshift(userTurn, assistantTurn);
      charCount += pairChars;
      curr -= 2;
    } else {
      curr--;
    }
  }

  return selectedTurns.map(t => ({
    role: t.role as "user" | "assistant",
    content: formatTurnContent(t),
  }));
}

/**
 * Extract the first complete JSON object from a raw LLM response.
 *
 * Strategy:
 * 1. Strip markdown fences.
 * 2. Find first { … last } — the happy path.
 * 3. If truncated (no closing }), try a set of simple bracket repairs.
 * 4. If all repairs fail, field-salvage: extract mode + tutorMessage via
 *    regex so the learner always gets a meaningful reply even from a badly
 *    truncated response, instead of "I'm here — what would you like to explore?"
 */
function extractJSON(raw: string): string {
  // Strip markdown fences
  let s = raw
    .replace(/^```[a-zA-Z]*\n?/gm, "")
    .replace(/^```\s*$/gm, "")
    .trim();

  const start = s.indexOf("{");
  if (start === -1) return s;

  // Happy path: well-formed object
  const end = s.lastIndexOf("}");
  if (end > start) return s.slice(start, end + 1);

  // Truncated — attempt bracket repairs
  const partial = s.slice(start);
  const repairs = [
    partial + "}",
    partial + "\"}",
    partial + "\"\"}",
    partial + "null}",
    partial + "\"null}",
    partial + "]}}",
    partial + "\"]}",
    partial + "\"}}",
    partial + "\"\"\n}}",
    partial + "null}}",
    partial + "null,\"testTask\":null}",
    partial + "null,\"testTask\":null,\"sandboxTask\":null}",
  ];

  for (const attempt of repairs) {
    try { JSON.parse(attempt); logger.warn("extractJSON: repaired truncated JSON"); return attempt; }
    catch { /* try next */ }
  }

  // All repairs failed — field-salvage: build a minimal valid object from
  // whatever fields we can regex out of the partial string.
  logger.warn("extractJSON: all repairs failed, attempting field salvage");
  try {
    const modeMatch    = partial.match(/"mode"\s*:\s*"(chat|sandbox|test)"/);
    const msgMatch     = partial.match(/"tutorMessage"\s*:\s*"((?:[^"\\]|\\.)*?)"/);
    const mode         = modeMatch?.[1] ?? "chat";
    const tutorMessage = msgMatch?.[1]
      ? msgMatch[1].replace(/\\n/g, "\n").replace(/\\t/g, "\t")
      : "";
    const salvaged = JSON.stringify({
      mode,
      tutorMessage,
      objective: "",
      reasoning: "response was truncated",
      newMisconceptions: [],
      resolvedConcepts: [],
      sandboxTask: null,
      testTask: null,
    });
    logger.warn(`extractJSON: salvaged mode=${mode} tutorMessage=${tutorMessage.slice(0,80)}`);
    return salvaged;
  } catch {
    return partial; // last resort — let JSON.parse fail with a clear error
  }
}

function parseLLMDecision(
  raw: string,
  allowedModes: TutorMode[],
  language: Language
): Omit<TutorDecision, "learnerState" | "uiDirectives"> & {
  newMisconceptions: string[];
  resolvedConcepts:  string[];
} {
  let parsed: Record<string, unknown>;

  try {
    parsed = JSON.parse(extractJSON(raw));
  } catch {
    logger.warn("LLM returned non-JSON, falling back to chat mode");
    logger.debug(`Raw LLM output was: \n${raw.slice(0, 400)}`);
    return {
      mode:              "chat",
      tutorMessage:      raw.trim() || "I'm here — what would you like to explore?",
      objective:         "Conversational engagement",
      reasoning:         "JSON parse failed — using raw text as chat message",
      newMisconceptions: [],
      resolvedConcepts:  [],
      sandboxTask:       undefined,
      testTask:          undefined,
    };
  }

  const mode = allowedModes.includes(parsed.mode as TutorMode)
    ? (parsed.mode as TutorMode)
    : allowedModes[0];

  // Unwrap tutorMessage if the model accidentally nested it
  let tutorMessage = parsed.tutorMessage;
  if (typeof tutorMessage === "object" && tutorMessage !== null) {
    tutorMessage =
      (tutorMessage as Record<string, unknown>).tutorMessage ??
      JSON.stringify(tutorMessage);
  }
  if (typeof tutorMessage === "string" && tutorMessage.trim().startsWith("{")) {
    try {
      const inner = JSON.parse(tutorMessage) as Record<string, unknown>;
      tutorMessage = inner.tutorMessage ?? tutorMessage;
    } catch { /* leave as-is */ }
  }
  // Fallback if tutorMessage is empty after all that
  if (!tutorMessage || String(tutorMessage).trim() === "") {
    tutorMessage = "I'm here — what would you like to explore?";
  }

  const sandboxTask =
    mode === "sandbox" && parsed.sandboxTask
      ? ({ ...(parsed.sandboxTask as object), language } as SandboxTask)
      : undefined;

  const testTask =
    mode === "test" && parsed.testTask
      ? ({ ...(parsed.testTask as object), language } as TestTask)
      : undefined;

  return {
    mode,
    tutorMessage:      String(tutorMessage),
    objective:         String(parsed.objective ?? ""),
    reasoning:         String(parsed.reasoning ?? ""),
    // Defensive: the model could emit non-string entries (numbers, null,
    // nested objects). Coerce to strings and drop junk so downstream
    // learner-state caps never crash on `.filter(s => s.length)`.
    newMisconceptions: (Array.isArray(parsed.newMisconceptions)
      ? parsed.newMisconceptions.filter((x): x is string => typeof x === "string")
      : []),
    resolvedConcepts:  (Array.isArray(parsed.resolvedConcepts)
      ? parsed.resolvedConcepts.filter((x): x is string => typeof x === "string")
      : []),
    sandboxTask,
    testTask,
  };
}

function buildUIDirectives(mode: TutorMode, frustration: number): UIDirectives {
  return {
    openPanel:          mode === "test" ? "test" : mode === "sandbox" ? "editor" : "chat",
    showRunButton:      mode === "sandbox" || mode === "test",
    lockSolutionView:   mode === "test",
    showHintButton:     mode === "sandbox",
    showProgressUpdate: frustration < 0.3,
    progressMessage:    frustration < 0.3 ? "You're making great progress! 🚀" : undefined,
  };
}

async function maybeCompressSummary(
  session: Session,
  composedTurns: ConversationTurn[]
): Promise<string | undefined> {
  if (composedTurns.length % 20 !== 0 || composedTurns.length === 0) return undefined;

  const text = composedTurns
    .slice(-20)
    .map(t => `${t.role}: ${t.content.slice(0, 200)}`)
    .join("\n");

  const promptContent = session.contextSummary
    ? `Prior session summary:\n${session.contextSummary}\n\nRecent dialogue (last 20 turns):\n${text}`
    : `Recent dialogue (last 20 turns):\n${text}`;

  try {
    const summary = await chatCompletion(
      [
        {
          role:    "system",
          content:
            "Summarise this tutoring session in 3-5 bullets: concepts covered, " +
            "learner mistakes, current understanding. Be concise. Combine prior summary with recent dialogue into a single coherent summary.",
        },
        { role: "user", content: promptContent },
      ],
      { temperature: 0.3, max_tokens: 300 }
    );
    return `### Session summary (auto):\n${summary.trim()}`;
  } catch {
    logger.warn("Context compression failed");
    return session.contextSummary;
  }
}

/**
 * Normalizes a word by stripping common English inflectional suffixes
 * so words like "loops" and "loop", or "indentation" and "indent", match.
 */
export function normalizeWord(w: string): string {
  const lower = w.toLowerCase().replace(/[^a-z0-9_]/g, "");
  if (lower.length <= 3) return lower;
  if (lower.endsWith("ies") && lower.length > 4) {
    return lower.slice(0, -3) + "y";
  }
  if (
    lower.endsWith("es") &&
    (lower.endsWith("shes") || lower.endsWith("ches") || lower.endsWith("sses") || lower.endsWith("xes") || lower.endsWith("zes"))
  ) {
    return lower.slice(0, -2);
  }
  if (lower.endsWith("ations")) return lower.slice(0, -6);
  if (lower.endsWith("ation")) return lower.slice(0, -5);
  if (lower.endsWith("tions")) return lower.slice(0, -5);
  if (lower.endsWith("tion")) return lower.slice(0, -4);
  if (lower.endsWith("sions")) return lower.slice(0, -5);
  if (lower.endsWith("sion")) return lower.slice(0, -4);
  if (lower.endsWith("ive") && lower.length > 5) return lower.slice(0, -3);
  if (lower.endsWith("ing") && lower.length > 5) return lower.slice(0, -3);
  if (lower.endsWith("ed") && lower.length > 4) return lower.slice(0, -2);
  if (lower.endsWith("s") && !lower.endsWith("ss") && lower.length > 3) {
    return lower.slice(0, -1);
  }
  return lower;
}

export function wordsMatch(w1: string, w2: string): boolean {
  if (w1 === w2) return true;
  const n1 = normalizeWord(w1);
  const n2 = normalizeWord(w2);
  if (n1 === n2) return true;
  if (
    n1.length >= 4 &&
    n2.length >= 4 &&
    Math.abs(n1.length - n2.length) <= 3 &&
    (n1.startsWith(n2) || n2.startsWith(n1))
  ) {
    return true;
  }
  return false;
}

/**
 * Prunes misconceptions that have been resolved or mastered.
 * A misconception is removed if:
 * 1. An exact or substring match exists with a resolved or mastered concept.
 * 2. Or significant keywords from the misconception match resolved/mastered concepts.
 */
export function pruneMisconceptions(
  currentMisconceptions: string[],
  resolvedConcepts: string[],
  masteredConcepts: string[]
): string[] {
  const allResolved = [...resolvedConcepts, ...masteredConcepts].map(c => c.toLowerCase());
  if (allResolved.length === 0) return currentMisconceptions;

  const stopWords = new Set([
    // Pronouns, prepositions, articles, auxiliary verbs
    "thinks", "believes", "believing", "thinking", "that", "with", "does", "from",
    "when", "into", "they", "them", "have", "been", "also", "just", "code", "python",
    "the", "and", "for", "are", "all", "any", "not", "but", "can", "has", "had",
    "how", "its", "may", "our", "out", "too", "use", "uses", "used", "via", "who",
    "why", "you", "about", "learner", "student", "user", "using",
    // Diagnostic / meta words used by LLM to describe learner confusion
    "struggles", "struggle", "struggling", "confuses", "confuse", "confused", "confusing",
    "confusion", "misunderstands", "misunderstand", "misunderstanding", "difficulty",
    "difficult", "problem", "problems", "issue", "issues", "error", "errors", "mistake",
    "mistakes", "mistaken", "mistakenly", "lacks", "lacking", "fails", "failing", "unsure",
    "unclear", "weak", "poor", "doubt", "doubts", "might", "need", "needs", "needed"
  ]);
  const specificTokens = new Set([
    "pass", "break", "continue", "return", "indent", "indentation",
    "colon", "brace", "braces", "null", "none", "semicolon",
    "elif", "lambda", "yield", "global", "nonlocal"
  ]);

  const isSpecificToken = (w: string): boolean => {
    for (const tok of specificTokens) {
      if (wordsMatch(w, tok)) return true;
    }
    return false;
  };

  return currentMisconceptions.filter(m => {
    const lowerM = m.toLowerCase();
    // Direct substring or reverse match
    if (allResolved.some(r => lowerM.includes(r) || r.includes(lowerM))) {
      return false;
    }

    // Keyword overlap on significant terms
    const mKeywords = lowerM
      .replace(/[^a-z0-9_]/g, " ")
      .split(/\s+/)
      .filter(w => w.length >= 3 && !stopWords.has(w));

    if (mKeywords.length === 0) return true;

    const matchesResolved = allResolved.some(r => {
      const rWords = r
        .toLowerCase()
        .replace(/[^a-z0-9_]/g, " ")
        .split(/\s+/)
        .filter(w => w.length >= 3 && !stopWords.has(w));

      const matchedWords = mKeywords.filter(kw =>
        rWords.some(rw => wordsMatch(kw, rw))
      );

      // If misconception contains specific language token(s), require a specific token match
      const mSpecificTokens = mKeywords.filter(isSpecificToken);
      if (mSpecificTokens.length > 0) {
        const hasSpecificTokenMatch = matchedWords.some(isSpecificToken);
        if (hasSpecificTokenMatch) return true;
        // If it had specific tokens but none matched, do not prune on general keywords
        return false;
      }

      // Match if 2+ conceptual keywords match, or if misconception only had 1 keyword and it matched
      return matchedWords.length >= 2 || (mKeywords.length === 1 && matchedWords.length >= 1);
    });

    return !matchesResolved;
  });
}

/**
 * Retains the most RECENT unique entries (using slice(-max)) up to 200 chars,
 * so stale entries from turn 1 retire gracefully as the session progresses.
 */
export function capRecent(arr: string[] | undefined, max = 8): string[] {
  return Array.from(new Set(arr ?? []))
    .filter(s => typeof s === "string" && s.trim().length > 0 && s.length <= 200)
    .slice(-max);
}

export async function orchestrate(
  session: Session,
  userMessage: string,
  codeSource?: string,
  codeLanguage?: Language
): Promise<TutorDecision> {
  const signals: TurnSignals = await extractSignals(userMessage, codeSource);
  const updatedLearnerState  = updateLearnerState(session.learnerState, signals);
  const policy               = evaluatePolicy(updatedLearnerState, signals, session);

  if (policy.overrideReason) {
    logger.info(`Policy override: ${policy.overrideReason}`);
  }

  const systemPrompt    = buildSystemPrompt(session, policy.allowedModes);
  const contextMessages = buildContextMessages(session);

  const userTurnContent = codeSource
    ? `${userMessage}\n\n\`\`\`${codeLanguage ?? session.language}\n${codeSource}\n\`\`\``
    : userMessage;

  // Frame the immediate user message clearly so the LLM prioritizes it directly,
  // preventing attention attenuation and recency pull toward past assistant questions.
  const promptUserMessage = `[LEARNER'S IMMEDIATE MESSAGE]:
${userTurnContent}

[INSTRUCTION FOR THIS TURN]:
- Directly acknowledge and address the learner's immediate message above first.
- If the learner asks a question or introduces a new topic, address their current input. Do not ignore what they said to repeat previous questions or force them back to prior exercises.`;

  const messages: LLMMessage[] = [
    { role: "system", content: systemPrompt },
    ...contextMessages,
    { role: "user", content: promptUserMessage },
  ];

  // json_mode off — local models reject response_format with HTTP 400.
  // max_tokens is left to the configured LLM setting (LM_STUDIO_MAX_TOKENS,
  // default 10000). The old hardcoded 2000 truncated verbose TutorDecision
  // JSON (with sandboxTask/testTask) mid-object and caused parse failures.
  const rawResponse = await chatCompletion(messages, {
    temperature: 0.65,
    json_mode:   false,
  });

  const parsed = parseLLMDecision(rawResponse, policy.allowedModes, session.language);

  const activeMisconceptions = pruneMisconceptions(
    updatedLearnerState.misconceptions,
    parsed.resolvedConcepts ?? [],
    updatedLearnerState.masteredConcepts
  );

  const finalLearnerState = {
    ...updatedLearnerState,
    misconceptions: capRecent([
      ...activeMisconceptions,
      ...parsed.newMisconceptions,
    ], 5),
    masteredConcepts: capRecent([
      ...updatedLearnerState.masteredConcepts,
      ...parsed.resolvedConcepts,
    ]),
  };

  const userTurn: ConversationTurn = {
    id:        uuidv4(),
    role:      "user",
    content:   userMessage,
    timestamp: Date.now(),
    mode:      session.currentMode,
    signals,
    ...(codeSource
      ? { codeSubmission: { language: codeLanguage ?? session.language, source: codeSource } }
      : {}),
  };

  const assistantTurn: ConversationTurn = {
    id:        uuidv4(),
    role:      "assistant",
    content:   parsed.tutorMessage,
    timestamp: Date.now(),
    mode:      parsed.mode,
  };

  const composedTurns = [...session.turns, userTurn, assistantTurn];

  updateSession(session.id, {
    turns:        composedTurns,
    learnerState: finalLearnerState,
    currentMode:  parsed.mode,
    // Persist the active sandbox task only while in sandbox mode.
    // When in chat mode, clear it so future passes are not anchored to a stale task.
    currentSandboxTask: parsed.mode === "sandbox"
      ? (parsed.sandboxTask ?? session.currentSandboxTask)
      : undefined,
    // Persist the live test task only while in test mode.
    // When in chat or sandbox mode, clear it.
    currentTestTask: parsed.mode === "test"
      ? (parsed.testTask ?? session.currentTestTask)
      : undefined,
  });

  // Non-blocking background summary compression:
  // Run summary compression asynchronously in the background so it never adds
  // latency to the student's request or triggers request timeouts.
  if (composedTurns.length % 20 === 0 && composedTurns.length > 0) {
    maybeCompressSummary(session, composedTurns)
      .then(summary => {
        if (summary) {
          updateSession(session.id, { contextSummary: summary });
          logger.info(`Updated session context summary for ${session.id}`);
        }
      })
      .catch(err => {
        logger.warn(`Background session summary compression failed: ${err instanceof Error ? err.message : String(err)}`);
      });
  }

  return {
    mode:         parsed.mode,
    tutorMessage: parsed.tutorMessage,
    objective:    parsed.objective,
    reasoning:    parsed.reasoning,
    learnerState: finalLearnerState,
    sandboxTask:  parsed.sandboxTask,
    testTask:     parsed.testTask,
    uiDirectives: buildUIDirectives(parsed.mode, finalLearnerState.frustration),
  };
}