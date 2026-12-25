import { Router, Request, Response } from "express";
import { z } from "zod";
import rateLimit from "express-rate-limit";
import { validate } from "../middleware/validate.js";
import { getSession, updateSession } from "../services/SessionStore.js";
import { execute } from "../services/SandboxExecutor.js";
import { assess } from "../services/AssessmentService.js";
import { ExecuteResponse } from "../types/index.js";
import logger from "../utils/logger.js";

const router = Router();

// Stricter per-IP limit for the sandbox: 15 executions/minute (vs 60 general).
const executeLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 15,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many code executions. Please slow down." },
});
router.use(executeLimiter);

const executeSchema = z.object({
  sessionId:          z.string().uuid(),
  source:             z.string().min(1).max(20000),
  language:           z.enum(["python", "javascript", "typescript", "java", "r"]),
  mode:               z.enum(["sandbox", "test"]).default("sandbox"),
  // Fix: withTutorFeedback is now read and honoured in the handler
  withTutorFeedback:  z.boolean().optional(),
  stdin:              z.string().max(10000).optional(),
});

router.post("/", validate(executeSchema), async (req: Request, res: Response) => {
  const { sessionId, source, language, mode, withTutorFeedback, stdin } = req.body;

  const session = getSession(sessionId);
  if (!session) {
    res.status(404).json({ error: "Session not found" });
    return;
  }

  // Run code in sandbox
  const result = await execute(source, language, { stdin });

  let tutorFeedback: string | undefined;
  let assessmentReport;

  // Fix: only generate tutor feedback when mode is "test", a prior test turn
  // exists, AND withTutorFeedback is not explicitly false.
  if (mode === "test" && withTutorFeedback !== false) {
    const lastAssistantTurn = [...session.turns]
      .reverse()
      .find(t => t.role === "assistant" && t.mode === "test");

    if (lastAssistantTurn) {
      // Score against the REAL test task the learner was given, persisted on
      // the session by the orchestrator - not a hardcoded stand-in mock.
      const task = session.currentTestTask;
      if (task) {
        assessmentReport  = await assess(source, result, task);
        tutorFeedback     = assessmentReport.qualitativeFeedback;
        // Hidden test results never leave the server - the client only sees
        // the public rubric rows, keeping hidden tests genuinely hidden.
        result.testResults = assessmentReport.testResults.filter(t => !t.hidden);
      } else {
        logger.warn(
          `Test-mode execution (session ${sessionId}) has no persisted test task; skipping assessment`
        );
      }
    }
  }

  // Attach execution result to the last user code submission in session
  const turns = [...session.turns];
  const lastUserTurn = [...turns].reverse().find(t => t.role === "user");
  if (lastUserTurn?.codeSubmission) {
    lastUserTurn.codeSubmission.executionResult = result;
    updateSession(sessionId, { turns });
  }

  const response: ExecuteResponse = {
    sessionId,
    result,
    tutorFeedback,
    // Public assessment score (0..1) — only set for test-mode executions.
    score: assessmentReport?.score,
  };

  res.json(response);
});

export default router;
