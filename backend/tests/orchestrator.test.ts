import { describe, it, expect } from "vitest";
import {
  buildContextMessages,
  pruneMisconceptions,
  capRecent,
  wordsMatch,
} from "../src/services/TutorOrchestrator.js";
import { buildSystemPrompt } from "../src/utils/loadSystemPrompt.js";
import { Session, ConversationTurn, SandboxTask, TestTask } from "../src/types/index.js";

function makeSession(overrides: Partial<Session> = {}): Session {
  return {
    id: "test-session-id",
    createdAt: Date.now(),
    updatedAt: Date.now(),
    language: "python",
    topic: "loops",
    difficulty: "beginner",
    turns: [],
    learnerState: {
      estimatedSkill: 0.5,
      confusion: 0,
      mastery: 0.5,
      frustration: 0,
      misconceptions: [],
      masteredConcepts: [],
      preferredPace: "normal",
    },
    currentMode: "chat",
    ...overrides,
  };
}

describe("buildContextMessages", () => {
  it("returns an empty array when session has no turns", () => {
    const session = makeSession({ turns: [] });
    expect(buildContextMessages(session)).toEqual([]);
  });

  it("returns empty when session has only a trailing user turn without assistant response", () => {
    const turns: ConversationTurn[] = [
      { id: "1", role: "user", content: "hello", timestamp: 1, mode: "chat" },
    ];
    const session = makeSession({ turns });
    expect(buildContextMessages(session)).toEqual([]);
  });

  it("builds clean, pair-aligned [user, assistant] exchanges ending on assistant", () => {
    const turns: ConversationTurn[] = [
      { id: "1", role: "user", content: "can you teach me loops?", timestamp: 1, mode: "chat" },
      { id: "2", role: "assistant", content: "What do you think a loop does?", timestamp: 2, mode: "chat" },
      { id: "3", role: "user", content: "it repeats code", timestamp: 3, mode: "chat" },
      { id: "4", role: "assistant", content: "Exactly right!", timestamp: 4, mode: "chat" },
    ];
    const session = makeSession({ turns });
    const messages = buildContextMessages(session);

    expect(messages.length).toBe(4);
    expect(messages[0]).toEqual({ role: "user", content: "can you teach me loops?" });
    expect(messages[1]).toEqual({ role: "assistant", content: "What do you think a loop does?" });
    expect(messages[2]).toEqual({ role: "user", content: "it repeats code" });
    expect(messages[3]).toEqual({ role: "assistant", content: "Exactly right!" });
  });

  it("never starts with an orphan user turn when odd turn precedes", () => {
    // If turns has [user1, assistant1, user2, assistant2, user3] (e.g. unfulfilled turn),
    // it ends on assistant2 and starts on user1 or user2 (clean pairs only)
    const turns: ConversationTurn[] = [
      { id: "1", role: "user", content: "turn 1 user", timestamp: 1, mode: "chat" },
      { id: "2", role: "assistant", content: "turn 2 asst", timestamp: 2, mode: "chat" },
      { id: "3", role: "user", content: "turn 3 user", timestamp: 3, mode: "chat" },
      { id: "4", role: "assistant", content: "turn 4 asst", timestamp: 4, mode: "chat" },
      { id: "5", role: "user", content: "turn 5 dangling user", timestamp: 5, mode: "chat" },
    ];
    const session = makeSession({ turns });
    const messages = buildContextMessages(session);

    expect(messages.length).toBe(4);
    expect(messages[0].role).toBe("user");
    expect(messages[messages.length - 1].role).toBe("assistant");
  });

  it("includes code submissions and execution results in user turns", () => {
    const turns: ConversationTurn[] = [
      {
        id: "1",
        role: "user",
        content: "Here is my code",
        timestamp: 1,
        mode: "sandbox",
        codeSubmission: {
          language: "python",
          source: "print('hello')",
          executionResult: {
            stdout: "hello\n",
            stderr: "",
            exitCode: 0,
            timedOut: false,
            runtimeMs: 12,
          },
        },
      },
      { id: "2", role: "assistant", content: "Great job!", timestamp: 2, mode: "chat" },
    ];
    const session = makeSession({ turns });
    const messages = buildContextMessages(session);

    expect(messages.length).toBe(2);
    expect(messages[0].content).toContain("```python\nprint('hello')\n```");
    expect(messages[0].content).toContain("Output: hello");
  });
});

describe("pruneMisconceptions", () => {
  it("prunes misconceptions matching resolved concepts while keeping active ones", () => {
    const currentMisconceptions = [
      "Believes Python for loops use braces and the 'each' keyword",
      "May believe pass is required to end a function or loop",
      "Thinks break is always mandatory",
    ];
    const resolvedConcepts = [
      "pass is a placeholder that does nothing",
    ];
    const masteredConcepts = [
      "Accumulator pattern with for loop",
    ];

    const pruned = pruneMisconceptions(currentMisconceptions, resolvedConcepts, masteredConcepts);

    expect(pruned).toContain("Believes Python for loops use braces and the 'each' keyword");
    expect(pruned).toContain("Thinks break is always mandatory");
    expect(pruned).not.toContain("May believe pass is required to end a function or loop");
  });

  it("handles exact and case-insensitive matches", () => {
    const current = ["Thinks break is needed"];
    const resolved = ["Break is not needed"];
    const pruned = pruneMisconceptions(current, resolved, []);
    expect(pruned).toEqual([]);
  });

  it("handles inflected stems and plural variations (e.g. loops vs loop, indentation vs indent)", () => {
    const current = [
      "Struggles with loops",
      "Confuses indentation rules",
      "Misunderstands recursion",
    ];
    const resolved = [
      "while loop syntax",
      "proper indent in blocks",
    ];
    const mastered = [
      "recursive base cases",
    ];

    const pruned = pruneMisconceptions(current, resolved, mastered);
    expect(pruned).toEqual([]);
  });

  it("prunes single-keyword misconceptions when resolved", () => {
    const current = ["Misunderstands recursion"];
    const resolved = ["Recursion basics and depth"];
    const pruned = pruneMisconceptions(current, resolved, []);
    expect(pruned).toEqual([]);
  });

  it("does not prune specific token misconceptions with unrelated concepts that share a generic word", () => {
    const current = ["Believes loops require braces"];
    const resolved = ["Accumulator loop pattern"];
    const pruned = pruneMisconceptions(current, resolved, []);
    expect(pruned).toContain("Believes loops require braces");
  });

  it("does not match unrelated words that share a prefix but differ in length (e.g. pass vs password)", () => {
    expect(wordsMatch("pass", "password")).toBe(false);
    expect(wordsMatch("port", "portion")).toBe(false);
  });
});

describe("capRecent", () => {
  it("keeps the most RECENT unique entries up to max limit", () => {
    const items = ["old1", "old2", "mid1", "mid2", "recent1", "recent2", "newest1", "newest2", "latest"];
    const capped = capRecent(items, 4);

    expect(capped).toEqual(["recent2", "newest1", "newest2", "latest"]);
  });

  it("filters empty and excessively long strings", () => {
    const items = ["  ", "valid", "a".repeat(300)];
    const capped = capRecent(items, 5);

    expect(capped).toEqual(["valid"]);
  });
});

describe("buildSystemPrompt with Active Task Anchoring and Immediate Focus", () => {
  it("anchors active sandbox task details into the system prompt", () => {
    const sandboxTask: SandboxTask = {
      instructions: "Return the total of all numbers in the list",
      starterCode: "def sum_list(numbers):\n    pass",
      successCriteria: ["returns 0 for empty list", "sums correctly"],
      hints: ["use a loop"],
      language: "python",
    };
    const session = makeSession({ currentSandboxTask: sandboxTask });
    const prompt = buildSystemPrompt(session, ["chat", "sandbox"]);

    expect(prompt).toContain("[Sandbox Challenge]");
    expect(prompt).toContain("Return the total of all numbers in the list");
    expect(prompt).toContain("def sum_list(numbers):");
    expect(prompt).toContain("returns 0 for empty list");
    expect(prompt).toContain("Task Advisory:");
  });

  it("anchors active test task details into the system prompt", () => {
    const testTask: TestTask = {
      prompt: "Implement binary search",
      publicRubricItems: ["Returns index", "O(log n)"],
      hiddenRubricIds: ["handles_empty"],
      noHints: true,
      language: "python",
    };
    const session = makeSession({ currentTestTask: testTask });
    const prompt = buildSystemPrompt(session, ["test"]);

    expect(prompt).toContain("[Test Assessment]");
    expect(prompt).toContain("Implement binary search");
  });

  it("indicates conversational dialogue when no task is active", () => {
    const session = makeSession();
    const prompt = buildSystemPrompt(session, ["chat"]);

    expect(prompt).toContain("None (conversational dialogue)");
  });

  it("includes the mandatory immediate turn focus directive", () => {
    const session = makeSession();
    const prompt = buildSystemPrompt(session, ["chat"]);

    expect(prompt).toContain("IMMEDIATE TURN FOCUS (MANDATORY):");
    expect(prompt).toContain("You MUST directly acknowledge and address the learner's IMMEDIATE message");
  });

  it("caps active misconceptions displayed in prompt to the most recent 2", () => {
    const session = makeSession({
      learnerState: {
        estimatedSkill: 0.5,
        confusion: 0,
        mastery: 0.5,
        frustration: 0,
        misconceptions: [
          "Old misconception 1",
          "Old misconception 2",
          "Recent misconception 3",
          "Latest misconception 4",
        ],
        masteredConcepts: [],
        preferredPace: "normal",
      },
    });
    const prompt = buildSystemPrompt(session, ["chat"]);

    expect(prompt).not.toContain("Old misconception 1");
    expect(prompt).not.toContain("Old misconception 2");
    expect(prompt).toContain("Recent misconception 3");
    expect(prompt).toContain("Latest misconception 4");
  });
});

describe("task lifecycle in chat mode", () => {
  it("clears currentSandboxTask and currentTestTask when transitioning to chat mode", () => {
    const sandboxTask: SandboxTask = {
      instructions: "Calculate factorial",
      starterCode: "def factorial(n):\n    pass",
      successCriteria: ["returns 1 for 0"],
      hints: ["base case"],
      language: "python",
    };

    // Mode is sandbox: task is persisted
    const sessionWithTask = makeSession({
      currentMode: "sandbox",
      currentSandboxTask: sandboxTask,
    });
    expect(sessionWithTask.currentSandboxTask).toBeDefined();

    // Mode transitions to chat: tasks must be cleared so next prompt is not anchored
    const chatUpdate = {
      currentMode: "chat" as const,
      currentSandboxTask: undefined,
      currentTestTask: undefined,
    };
    const updatedSession = { ...sessionWithTask, ...chatUpdate };

    expect(updatedSession.currentSandboxTask).toBeUndefined();
    expect(updatedSession.currentTestTask).toBeUndefined();

    const prompt = buildSystemPrompt(updatedSession, ["chat"]);
    expect(prompt).toContain("None (conversational dialogue)");
    expect(prompt).not.toContain("[Sandbox Challenge]");
  });
});
