/**
 * Contract test — guards the wire types the frontend consumes so they can't
 * silently drift from the backend's.
 *
 * The meaningful part happens at TYPECHECK time, not runtime: these assertions
 * import the REAL backend and frontend type definitions (not hand-written
 * literals) and assert structural compatibility via expectTypeOf. Running
 * `tsc -p tsconfig.tests.json` fails if a shape drifts, which is what makes
 * this test able to catch drift instead of being a tautology.
 *
 * At runtime the import types are erased and the assertions are no-ops, so the
 * suite still passes as ordinary vitest tests.
 */
import { describe, it, expectTypeOf } from "vitest";

import type {
  TutorDecision  as BackendTutorDecision,
  TestTask       as BackendTestTask,
  SandboxTask    as BackendSandboxTask,
  ExecutionResult as BackendExecutionResult,
  TestResult     as BackendTestResult,
  LearnerState   as BackendLearnerState,
} from "../src/types/index.js";

import type {
  TutorDecision  as FrontendTutorDecision,
  TestTask       as FrontendTestTask,
  SandboxTask    as FrontendSandboxTask,
  ExecutionResult as FrontendExecutionResult,
  TestResult     as FrontendTestResult,
  LearnerState   as FrontendLearnerState,
} from "../../frontend/src/types/index.js";

describe("chat contract", () => {
  it("the backend decision (reasoning stripped) is assignable to the frontend decision", () => {
    // The /chat route strips `reasoning` from the response. The frontend must be
    // able to consume whatever the backend emits.
    type BackendWireDecision = Omit<BackendTutorDecision, "reasoning">;
    expectTypeOf<BackendWireDecision>().toMatchTypeOf<FrontendTutorDecision>();
  });

  it("reasoning / objective are optional on the wire (reasoning is stripped server-side)", () => {
    expectTypeOf<FrontendTutorDecision["reasoning"]>().toEqualTypeOf<string | undefined>();
    expectTypeOf<FrontendTutorDecision["objective"]>().toEqualTypeOf<string | undefined>();
  });

  it("sandboxTask / testTask may be null or absent (older saves serialize null)", () => {
    expectTypeOf<FrontendTutorDecision["sandboxTask"]>().toEqualTypeOf<FrontendSandboxTask | null | undefined>();
    expectTypeOf<FrontendTutorDecision["testTask"]>().toEqualTypeOf<FrontendTestTask | null | undefined>();
  });
});

describe("execute contract", () => {
  it("backend task shapes are consumable by the frontend", () => {
    expectTypeOf<BackendTestTask>().toMatchTypeOf<FrontendTestTask>();
    expectTypeOf<BackendSandboxTask>().toMatchTypeOf<FrontendSandboxTask>();
  });

  it("backend execution result / test result shapes are consumable by the frontend", () => {
    expectTypeOf<BackendExecutionResult>().toMatchTypeOf<FrontendExecutionResult>();
    expectTypeOf<BackendTestResult>().toMatchTypeOf<FrontendTestResult>();
  });

  it("testResults rows expose the hidden flag and optional expected/actual", () => {
    expectTypeOf<FrontendTestResult["hidden"]>().toEqualTypeOf<boolean>();
    expectTypeOf<FrontendTestResult["expected"]>().toEqualTypeOf<string | undefined>();
    expectTypeOf<FrontendTestResult["actual"]>().toEqualTypeOf<string | undefined>();
  });
});

describe("learner state contract", () => {
  it("backend learner state is consumable by the frontend", () => {
    expectTypeOf<BackendLearnerState>().toMatchTypeOf<FrontendLearnerState>();
  });
});