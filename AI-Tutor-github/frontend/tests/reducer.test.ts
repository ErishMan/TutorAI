import { describe, it, expect } from "vitest";
import { sessionReducer, initialState } from "../src/hooks/useTutorSession";
import { TutorDecision, ConversationMessage } from "../src/types";

describe("sessionReducer", () => {
  it("updates topic, language, and difficulty", () => {
    let state = sessionReducer(initialState, { type: "SET_TOPIC", payload: "Recursion" });
    expect(state.topic).toBe("Recursion");

    state = sessionReducer(state, { type: "SET_LANGUAGE", payload: "typescript" });
    expect(state.language).toBe("typescript");

    state = sessionReducer(state, { type: "SET_DIFFICULTY", payload: "advanced" });
    expect(state.difficulty).toBe("advanced");
  });

  it("applies a tutor decision correctly", () => {
    const decision: TutorDecision = {
      mode: "sandbox",
      tutorMessage: "Try implementing a loop.",
      objective: "Loop practice",
      reasoning: "Learner understands basics",
      learnerState: {
        estimatedSkill: 0.6,
        confusion: 0.1,
        mastery: 0.5,
        frustration: 0.1,
        misconceptions: ["off-by-one"],
        masteredConcepts: ["variables"],
        preferredPace: "normal",
      },
      sandboxTask: {
        instructions: "Write a for loop from 1 to 10",
        starterCode: "for i in range(1, 11): pass",
        successCriteria: ["outputs 1 to 10"],
        hints: ["remember range is end-exclusive"],
        language: "python",
      },
      uiDirectives: {
        openPanel: "editor",
        showRunButton: true,
        lockSolutionView: false,
        showHintButton: true,
      },
    };

    const next = sessionReducer(initialState, { type: "APPLY_DECISION", payload: decision });
    expect(next.currentMode).toBe("sandbox");
    expect(next.learnerState.estimatedSkill).toBe(0.6);
    expect(next.learnerState.misconceptions).toEqual(["off-by-one"]);
    expect(next.currentSandboxTask?.instructions).toBe("Write a for loop from 1 to 10");
    expect(next.uiDirectives.openPanel).toBe("editor");
    expect(next.isLoading).toBe(false);
  });

  it("removes the last assistant message when retrying", () => {
    const userMsg: ConversationMessage = { id: "1", role: "user", content: "hello", timestamp: 1 };
    const assistantMsg1: ConversationMessage = { id: "2", role: "assistant", content: "hi", timestamp: 2 };
    const userMsg2: ConversationMessage = { id: "3", role: "user", content: "help", timestamp: 3 };
    const assistantMsg2: ConversationMessage = { id: "4", role: "assistant", content: "sure", timestamp: 4 };

    let state = {
      ...initialState,
      messages: [userMsg, assistantMsg1, userMsg2, assistantMsg2],
    };

    state = sessionReducer(state, { type: "REMOVE_LAST_ASSISTANT" });
    expect(state.messages.map(m => m.id)).toEqual(["1", "2", "3"]);
  });

  it("safely restores learner state even if fields are partially missing", () => {
    const partialState = {
      estimatedSkill: 0.8,
      mastery: 0.7,
    } as never;

    const state = sessionReducer(initialState, { type: "SET_LEARNER_STATE", payload: partialState });
    expect(state.learnerState.estimatedSkill).toBe(0.8);
    expect(state.learnerState.mastery).toBe(0.7);
    expect(state.learnerState.misconceptions).toEqual([]);
    expect(state.learnerState.masteredConcepts).toEqual([]);
  });

  it("truncates messages to a specified index for edit and retry", () => {
    const msg0: ConversationMessage = { id: "0", role: "user", content: "m0", timestamp: 0 };
    const msg1: ConversationMessage = { id: "1", role: "assistant", content: "m1", timestamp: 1 };
    const msg2: ConversationMessage = { id: "2", role: "user", content: "m2", timestamp: 2 };
    const msg3: ConversationMessage = { id: "3", role: "assistant", content: "m3", timestamp: 3 };

    const state = {
      ...initialState,
      messages: [msg0, msg1, msg2, msg3],
    };

    const truncated = sessionReducer(state, { type: "TRUNCATE_TO_INDEX", payload: 2 });
    expect(truncated.messages.map(m => m.id)).toEqual(["0", "1"]);
  });
});
