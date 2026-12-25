import { Router, Request, Response } from "express";
import { isLmStudioAvailable, getLlmConfig } from "../services/LmStudioClient.js";
import { getSessionCount } from "../services/SessionStore.js";

const router = Router();

router.get("/", async (_req: Request, res: Response) => {
  const llmOnline = await isLmStudioAvailable();
  const config = getLlmConfig();

  res.json({
    status: llmOnline ? "ok" : "degraded",
    timestamp: new Date().toISOString(),
    services: {
      lmStudio: llmOnline ? "online" : "offline",
      llm: llmOnline ? "online" : "offline",
      sessionStore: "ok",
    },
    llm: {
      provider: config.provider,
      model:    config.model,
      baseUrl:  config.baseUrl,
      online:   llmOnline,
    },
    activeSessions: getSessionCount(),
    version: "1.0.0",
  });
});

export default router;