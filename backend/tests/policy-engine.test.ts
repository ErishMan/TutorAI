/**
 * Behavioral tests for PolicyEngine (evaluatePolicy / updateLearnerState).
 * The type-contract test snapshots shapes; this suite asserts DECISIONS.
 */
import { describe, it, expect } from "vitest";
import { evaluatePolicy, updateLearnerState } from "../src/services/PolicyEngine.js";
import { LearnerState, Session, TurnSignals } from "../src/types/index.js";

function makeSession(overrides: Partial<Session> = {}): Session {
  return {
    id: "00000000-0000-4000-8000-000000000000",
    createdAt: 0,
    updatedAt: 0,
    language: "python",
    topic: "loops",
    difficulty: "intermediate",
    turns: [],
    learnerState: {
      estimatedSkill: 0.5,
      confusion: 0.2,
      mastery: 0.5,
      frustration: 0.1,
      misconceptions: [],
      masteredConcepts: [],
      preferredPace: "normal",
    },
    currentMode: "chat",
    ...overrides,
  };
}

function makeState(overrides: Partial<LearnerState> = {}): LearnerState {
  return {
    estimatedSkill: 0.5,
    confusion: 0.2,
    mastery: 0.5,
    frustration: 0.1,
    misconceptions: [],
    masteredConcepts: [],
    preferredPace: "normal",
    ...overrides,
  };
}

function makeSignals(overrides: Partial<TurnSignals> = {}): TurnSignals {
  return {
    confusionDetected: false,
    frustrationDetected: false,
    helpSeeking: false,
    conceptualQuestion: false,
    masteryDemonstrated: false,
    plagiarismRisk: false,
    explicitTestRequest: false,
    explicitSandboxRequest: false,
    ...overrides,
  };
}

describe("evaluatePolicy", () => {
  it("grants test access only when the learner explicitly asks (no permits otherwise)", () => {
    const session = makeSession({ turns: Array(6).fill({} as never) });

    // Without any explicit request or mastery, test must NOT be allowed.
    const baseline = evaluatePolicy(
      makeState({ mastery: 0.5, estimatedSkill: 0.5 }),
      makeSignals(),
      session,
    );
    expect(baseline.allowedModes).not.toContain("test");
    expect(baseline.recommendedMode).toBe("chat");

    // Explicit test request flips it — regardless of mastery.
    const asked = evaluatePolicy(
      makeState({ mastery: 0.1, estimatedSkill: 0.1 }),
      makeSignals({ explicitTestRequest: true }),
      session,
    );
    expect(asked.allowedModes).toContain("test");
    expect(asked.recommendedMode).toBe("test");
  });

  it("blocks an explicit test request when frustration exceeds 0.6", () => {
    const session = makeSession();
    const result = evaluatePolicy(
      makeState({ frustration: 0.8 }),
      makeSignals({ explicitTestRequest: true }),
      session,
    );
    expect(result.allowedModes).toEqual(["chat"]);
    expect(result.recommendedMode).toBe("chat");
  });

  it("allows test via the mastery + skill rule when no explicit request", () => {
    const session = makeSession({ turns: Array(6).fill({} as never) });
    const result = evaluatePolicy(
      makeState({ mastery: 0.9, estimatedSkill: 0.8, confusion: 0.1, frustration: 0.05 }),
      makeSignals(),
      session,
    );
    expect(result.allowedModes).toContain("test");
    expect(result.recommendedMode).toBe("test");
  });

  it("forces chat during the first 3 turns (build rapport)", () => {
    const result = evaluatePolicy(
      makeState({ mastery: 0.9, estimatedSkill: 0.9 }),
      makeSignals(),
      makeSession({ turns: [] }), // 0 turns
    );
    expect(result.allowedModes).toEqual(["chat"]);
    expect(result.recommendedMode).toBe("chat");
  });

  it("de-escalates to chat-only when frustration > 0.7", () => {
    const result = evaluatePolicy(
      makeState({ frustration: 0.9, mastery: 0.9 }),
      makeSignals(),
      makeSession({ turns: Array(6).fill({} as never) }),
    );
    expect(result.allowedModes).toEqual(["chat"]);
  });

  it("requires a permit path for sandbox (explicit request or skill threshold + turns)", () => {
    const session = makeSession({ turns: Array(6).fill({} as never) });

    // Skill below threshold with turns but no request → chat only.
    const lowSkill = evaluatePolicy(
      makeState({ estimatedSkill: 0.1 }),
      makeSignals(),
      session,
    );
    expect(lowSkill.allowedModes).not.toContain("sandbox");

    // Skill above threshold + turns → sandbox allowed.
    const ready = evaluatePolicy(
      makeState({ estimatedSkill: 0.6, confusion: 0.1, frustration: 0.1 }),
      makeSignals({ helpSeeking: true }),
      session,
    );
    expect(ready.allowedModes).toContain("sandbox");
    expect(ready.recommendedMode).toBe("sandbox");

    // When the learner asks an open conceptual question (even with a help-seeking phrase),
    // dialogue / chat mode must be recommended rather than jumping to sandbox.
    const conceptual = evaluatePolicy(
      makeState({ estimatedSkill: 0.6, confusion: 0.1, frustration: 0.1 }),
      makeSignals({ helpSeeking: true, conceptualQuestion: true }),
      session,
    );
    expect(conceptual.allowedModes).toContain("sandbox");
    expect(conceptual.recommendedMode).toBe("chat");
  });
});

describe("updateLearnerState", () => {
  it("raises mastery and lowers confusion/frustration on strong signals", () => {
    const next = updateLearnerState(
      makeState({ mastery: 0.5, confusion: 0.5, frustration: 0.5 }),
      makeSignals({ masteryDemonstrated: true }),
    );
    expect(next.mastery).toBeGreaterThan(0.5);
    expect(next.confusion).toBeLessThan(0.5);
    expect(next.frustration).toBeLessThan(0.5);
  });

  it("clamps all values to [0, 1]", () => {
    const next = updateLearnerState(
      makeState({ mastery: 0.99, confusion: 0.01, frustration: 0.9 }),
      makeSignals({ masteryDemonstrated: true, confusionDetected: true, frustrationDetected: true }),
    );
    expect(next.mastery).toBeLessThanOrEqual(1);
    expect(next.confusion).toBeLessThanOrEqual(1);
    expect(next.frustration).toBeLessThanOrEqual(1);
  });
});
