import { Router, Request, Response } from "express";
import { z } from "zod";
import { validate } from "../middleware/validate.js";
import { getLlmConfig, updateLlmConfig, testLlmConnection, LLMProvider } from "../services/LmStudioClient.js";

const router = Router();

const updateConfigSchema = z.object({
  provider:    z.enum(["lmstudio", "openrouter", "custom"]).optional(),
  baseUrl:     z.string().url().max(500).optional(),
  apiKey:      z.string().max(500).optional(),
  model:       z.string().min(1).max(200).optional(),
  clearApiKey: z.boolean().optional(),
});

const testConfigSchema = z.object({
  provider: z.enum(["lmstudio", "openrouter", "custom"]).optional(),
  baseUrl:  z.string().url().max(500).optional(),
  apiKey:   z.string().max(500).optional(),
  model:    z.string().min(1).max(200).optional(),
});

router.get("/", (_req: Request, res: Response) => {
  const current = getLlmConfig();
  const apiKeyPreview = current.apiKey
    ? current.apiKey.length > 8
      ? `${current.apiKey.slice(0, 4)}...${current.apiKey.slice(-4)}`
      : "••••••••"
    : "";

  res.json({
    provider:      current.provider,
    baseUrl:       current.baseUrl,
    model:         current.model,
    hasApiKey:     Boolean(current.apiKey && current.apiKey !== "lm-studio"),
    apiKeyPreview: current.provider === "lmstudio" ? "" : apiKeyPreview,
    maxTokens:     current.maxTokens,
  });
});

router.post("/", validate(updateConfigSchema), (req: Request, res: Response) => {
  const { provider, baseUrl, apiKey, model, clearApiKey } = req.body;
  const updated = updateLlmConfig({
    provider: provider as LLMProvider | undefined,
    baseUrl,
    apiKey,
    model,
    clearApiKey,
  });

  const apiKeyPreview = updated.apiKey
    ? updated.apiKey.length > 8
      ? `${updated.apiKey.slice(0, 4)}...${updated.apiKey.slice(-4)}`
      : "••••••••"
    : "";

  res.json({
    provider:      updated.provider,
    baseUrl:       updated.baseUrl,
    model:         updated.model,
    hasApiKey:     Boolean(updated.apiKey && updated.apiKey !== "lm-studio"),
    apiKeyPreview: updated.provider === "lmstudio" ? "" : apiKeyPreview,
    maxTokens:     updated.maxTokens,
  });
});

router.post("/test", validate(testConfigSchema), async (req: Request, res: Response) => {
  const { provider, baseUrl, apiKey, model } = req.body;
  const result = await testLlmConnection({
    provider: provider as LLMProvider | undefined,
    baseUrl,
    apiKey,
    model,
  });

  res.json(result);
});

export default router;
