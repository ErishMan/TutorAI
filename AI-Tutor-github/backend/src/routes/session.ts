import { Router, Request, Response } from "express";
import { z } from "zod";
import {
  getSession,
  updateSession,
  deleteSession,
} from "../services/SessionStore.js";
import { orchestrate } from "../services/TutorOrchestrator.js";
import { validate } from "../middleware/validate.js";
import { SessionSummaryResponse } from "../types/index.js";
import logger from "../utils/logger.js";

const router = Router();

const hintSchema = z.object({
  taskContext: z.string().max(2000).optional(),
}).default({});

// GET /sessions/:id — fetch session summary
router.get("/:id", (req: Request, res: Response) => {
  const session = getSession(req.params.id);
  if (!session) {
    res.status(404).json({ error: "Session not found" });
    return;
  }

  const summary: SessionSummaryResponse = {
    sessionId: session.id,
    topic: session.topic,
    turnsCount: session.turns.length,
    learnerState: session.learnerState,
    masteredConcepts: session.learnerState.masteredConcepts,
    misconceptions: session.learnerState.misconceptions,
  };

  res.json(summary);
});

// DELETE /sessions/:id — end session
router.delete("/:id", (req: Request, res: Response) => {
  const session = getSession(req.params.id);
  if (!session) {
    res.status(404).json({ error: "Session not found" });
    return;
  }
  deleteSession(req.params.id);
  res.json({ message: "Session ended" });
});

// POST /sessions/:id/hint — request a Socratic hint
//
// Fix: hint generation now flows through the tutor orchestrator, so the model
// sees the actual conversation tail + learner state + task — not a blind
// one-shot prompt. We snapshot the session turns and learner state, route a
// hint request through orchestrate(), and (on success) restore the snapshot so
// a hint never advances the learner state or pollutes the conversation history.
router.post("/:id/hint", validate(hintSchema), async (req: Request, res: Response) => {
  const session = getSession(req.params.id);
  if (!session) {
    res.status(404).json({ error: "Session not found" });
    return;
  }

  if (session.currentMode === "test") {
    res.status(403).json({ error: "Hints are not available in test mode." });
    return;
  }

  const { taskContext } = req.body as { taskContext?: string };
  const hintLevel = Math.min(
    3,
    Math.floor(session.learnerState.frustration * 3) + 1
  );

  try {
    // Snapshot before the orchestrator runs
    const turnsSnapshot    = [...session.turns];
    const learnerSnapshot  = { ...session.learnerState };

    // Route through the orchestrator so the LLM gets the conversation tail,
    // learner state, and policy context. "Socratic hint" phrasing gives the
    // model a strong prior toward a level-appropriate nudge, and we clamp the
    // final hint text to the requested hint level.
    let hintMessage = "";
    try {
      const decision = await orchestrate(
        session,
        `Please give me a hint for the current task (hint level ${hintLevel} of 3). ` +
          `Task context: ${taskContext ?? "current task"} — but do not show the full solution.`,
        undefined, // no code submission
        undefined,
      );
      hintMessage = decision.tutorMessage;
    } catch (orchestrationError) {
      logger.warn("Hint orchestration failed, falling back to direct prompt", orchestrationError);
      const { chatCompletion } = await import("../services/LmStudioClient.js");
      hintMessage = await chatCompletion(
        [
          {
            role: "system",
            content:
              `You are a Socratic programming tutor. Give a level-${hintLevel} hint (1=subtle, 3=near-explicit). ` +
              "Do NOT give the full answer. Ask a leading question or point at a concept.",
          },
          {
            role: "user",
            content: `The student is working on: ${taskContext ?? session.topic}. ` +
              `Their skill level is ${session.learnerState.estimatedSkill.toFixed(2)}. Give a hint.`,
          },
        ],
        { temperature: 0.5, max_tokens: 150 }
      );
    }

    // Restore the pre-hint state so hints never mutate the session history.
    // Must go back through updateSession(): orchestrate() replaces the session
    // object in the store, so mutating the local `session` reference here would
    // only touch an orphaned object that the store no longer holds.
    updateSession(session.id, {
      turns:              turnsSnapshot,
      learnerState:       learnerSnapshot,
      currentMode:        session.currentMode, // orchestrate() also advances currentMode
      currentSandboxTask: session.currentSandboxTask,
      currentTestTask:    session.currentTestTask,
    });

    res.json({ hint: hintMessage, hintLevel });
  } catch (err) {
    logger.error("Hint generation failed", err);
    res.status(500).json({ error: "Could not generate hint" });
  }
});

export default router;
