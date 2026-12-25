// backend/src/routes/chat.ts
import { Router, Request, Response } from "express";
import { z } from "zod";
import { validate } from "../middleware/validate.js";
import { createSession, getSession, updateSession, deleteSession } from "../services/SessionStore.js";
import { orchestrate } from "../services/TutorOrchestrator.js";
import { ChatResponse } from "../types/index.js";

const router = Router();

const chatSchema = z.object({
  sessionId: z.string().uuid().optional(),
  message: z.string().min(1).max(4000),
  language: z.enum(["python", "javascript", "typescript", "java", "r", "general"]).optional(),
  topic: z.string().max(200).optional(),
  difficulty: z.enum(["beginner", "intermediate", "advanced"]).optional(),
  codeContext: z
    .object({
      source: z.string().max(20000),
      language: z.enum(["python", "javascript", "typescript", "java", "r", "general"]),
    })
    .optional(),
  curriculumContext: z
    .object({
      trackId: z.string().max(100),
      milestoneIndex: z.number().int().nonnegative().optional(),
      milestoneTitle: z.string().max(200).optional(),
      currentMilestoneId: z.string().max(100).optional(),
      completedMilestoneIds: z.array(z.string().max(100)).optional(),
    })
    .optional(),
  // True when this call is a retry of the previous user message — the route
  // then trims the trailing user+assistant turn(s) so the orchestrator re-appends
  // a fresh pair without duplicating history on the backend..
  retry: z.boolean().optional(),
  // Explicit turn index to truncate the session history before appending
  // used when retrying or editing earlier messages in the chat history.
  truncateIndex: z.number().int().nonnegative().optional(),
});

router.post("/", validate(chatSchema), async (req: Request, res: Response) => {
  const { sessionId, message, language, topic, difficulty, codeContext, retry, truncateIndex, curriculumContext } = req.body;
  // Fix (issue): "general" is a frontend placeholder — never send it to the
  // orchestrator or sandbox. Coerce once, server-side, to a concrete language.
  const concreteLanguage: "python" | "javascript" | "typescript" | "java" | "r" =
    language === "general" || !language ? "python"
    : language === "python" || language === "javascript" || language === "typescript" || language === "java" || language === "r"
      ? language
      : "python";
  const concreteCodeLanguage = codeContext
    ? (codeContext.language === "general" ? "python" : (codeContext.language as "python" | "javascript" | "typescript" | "java" | "r"))
    : undefined;

  let session = sessionId ? getSession(sessionId) : undefined;
  let createdThisRequest = false;

  if (!session) {
    session = createSession(
      concreteLanguage,
      topic ?? "programming fundamentals",
      difficulty ?? "beginner"
    );
    if (curriculumContext) {
      session = updateSession(session.id, { curriculumContext });
    }
    createdThisRequest = true;
  } else if (!createdThisRequest) {
    const updates: Partial<typeof session> = {};
    if (topic && topic !== session.topic) updates.topic = topic;
    if (difficulty && difficulty !== session.difficulty) updates.difficulty = difficulty;
    if (language && language !== "general" && language !== session.language) updates.language = concreteLanguage;
    if (curriculumContext) updates.curriculumContext = curriculumContext;
    if (Object.keys(updates).length > 0) {
      session = updateSession(session.id, updates);
    }
  }

  // Retry: the frontend re-sends the same user message after removing the last
  // assistant turn. Without this trim, the backend would append a second copy
  // of that user message, and frontend/backend histories would diverge.
  // We trim at the last user turn (dropping it and any trailing assistant turn);
  // orchestrate() then re-appends a fresh user+assistant pair.
  if (typeof truncateIndex === "number" && truncateIndex >= 0 && truncateIndex <= session.turns.length) {
    session = updateSession(session.id, { turns: session.turns.slice(0, truncateIndex) });
  } else if (retry && session.turns.length > 0) {
    let trimAt = session.turns.length;
    for (let i = session.turns.length - 1; i >= 0; i--) {
      if (session.turns[i].role === "user") { trimAt = i; break; }
    }
    // Reassign so the local `session` tracks the new store object that
    // updateSession() replaces — otherwise orchestrate() would compose from
    // the stale untrimmed turns list.
    session = updateSession(session.id, { turns: session.turns.slice(0, trimAt) });
  }

  let decision: Awaited<ReturnType<typeof orchestrate>>;
  try {
    decision = await orchestrate(
      session,
      message,
      codeContext?.source,
      concreteCodeLanguage ?? concreteLanguage
    );
  } catch (err) {
    // A session created this request has nothing persisted yet (orchestrate()
    // writes via updateSession() only on success). Remove it so a failed LLM
    // call doesn't leave an empty orphan session in the store for the TTL.
    if (createdThisRequest && session.turns.length === 0) {
      deleteSession(session.id);
    }
    throw err;
  }

  // Fix: omit reasoning entirely from the response instead of re-adding it as
  // an empty string, which was leaking a spurious field to the client.
  const { reasoning: _reasoning, ...safeDecision } = decision;

  const response: ChatResponse = {
    sessionId: session.id,
    decision: safeDecision,
  };

  res.json(response);
});

export default router;