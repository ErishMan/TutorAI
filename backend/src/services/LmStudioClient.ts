/**
 * Thin client for the LM Studio OpenAI-compatible local endpoint.
 *
 * History of response_format issues:
 * - json_schema caused HTTP 400 on most local models (fixed previously).
 * - json_object ALSO causes HTTP 400 on many quantised LM Studio builds.
 *
 * Resolution: response_format is disabled by default. The orchestrator no
 * longer passes json_mode:true; the system prompt + extractJSON handles
 * structured output instead. json_mode is kept in the API for future use
 * (e.g. a model that does support it) but defaults to off.
 *
 * max_tokens is now read from LM_STUDIO_MAX_TOKENS (default 10000) so it can
 * be tuned per model without a code change.
 */
import logger from "../utils/logger.js";
import { loadStoredConfig, saveStoredConfig, clearStoredApiKey } from "./ConfigStore.js";

export type LLMProvider = "lmstudio" | "openrouter" | "custom";

export interface LLMConfig {
  provider:   LLMProvider;
  baseUrl:    string;
  apiKey:     string;
  model:      string;
  maxTokens?: number;
}

export interface LLMConfigUpdates extends Partial<LLMConfig> {
  clearApiKey?: boolean;
}

// Initial configuration resolved from persistent config store or environment variables
const stored = loadStoredConfig();

const initialProvider: LLMProvider = stored.provider
  ?? (process.env.LLM_PROVIDER as LLMProvider)
  ?? (stored.apiKey || process.env.OPENROUTER_API_KEY ? "openrouter" : "lmstudio");

let activeConfig: LLMConfig = {
  provider: initialProvider,
  baseUrl: (stored.baseUrl ?? process.env.LLM_BASE_URL ?? (initialProvider === "openrouter" ? "https://openrouter.ai/api/v1" : (process.env.LM_STUDIO_BASE_URL ?? "http://localhost:1234/v1"))).replace(/\/+$/, ""),
  apiKey: stored.apiKey ?? process.env.LLM_API_KEY ?? (process.env.OPENROUTER_API_KEY ?? (process.env.LM_STUDIO_API_KEY ?? (initialProvider === "openrouter" ? "" : "lm-studio"))),
  model: stored.model ?? process.env.LLM_MODEL ?? (initialProvider === "openrouter" ? "meta-llama/llama-3.3-70b-instruct" : (process.env.LM_STUDIO_MODEL ?? "local-model")),
  maxTokens: (() => {
    const raw = Number(stored.maxTokens ?? process.env.LM_STUDIO_MAX_TOKENS ?? 10000);
    return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 10000;
  })(),
};

// Wall-clock cap per LLM request (default 180s). Tune per model with LM_STUDIO_TIMEOUT_MS.
const TIMEOUT_MS = (() => {
  const t = Number(process.env.LM_STUDIO_TIMEOUT_MS ?? 180_000);
  return Number.isFinite(t) && t > 0 ? t : 180_000;
})();

export function getLlmConfig(): LLMConfig {
  return { ...activeConfig };
}

export function updateLlmConfig(updates: LLMConfigUpdates): LLMConfig {
  const provider = updates.provider ?? activeConfig.provider;
  let baseUrl = updates.baseUrl ? updates.baseUrl.replace(/\/+$/, "") : activeConfig.baseUrl;

  // If changing provider without specifying a baseUrl, supply the standard default
  if (updates.provider && !updates.baseUrl) {
    if (updates.provider === "openrouter") {
      baseUrl = "https://openrouter.ai/api/v1";
    } else if (updates.provider === "lmstudio") {
      baseUrl = "http://localhost:1234/v1";
    }
  }

  // Handle API key removal vs update
  let newApiKey = activeConfig.apiKey;
  if (updates.clearApiKey === true || updates.apiKey === "") {
    newApiKey = "";
    clearStoredApiKey();
  } else if (updates.apiKey !== undefined) {
    newApiKey = updates.apiKey;
  }

  activeConfig = {
    ...activeConfig,
    ...updates,
    provider,
    baseUrl,
    apiKey: newApiKey,
    model: updates.model ?? activeConfig.model,
  };

  // Persist non-empty config to disk
  saveStoredConfig({
    provider: activeConfig.provider,
    baseUrl: activeConfig.baseUrl,
    apiKey: activeConfig.apiKey || undefined,
    model: activeConfig.model,
    maxTokens: activeConfig.maxTokens,
  });

  logger.info(`Updated LLM configuration: provider=${activeConfig.provider}, model=${activeConfig.model}, baseUrl=${activeConfig.baseUrl}`);
  return { ...activeConfig };
}

function buildHeaders(config: LLMConfig = activeConfig): Record<string, string> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (config.apiKey) {
    headers["Authorization"] = `Bearer ${config.apiKey}`;
  }
  if (config.provider === "openrouter" || config.baseUrl.includes("openrouter.ai")) {
    headers["HTTP-Referer"] = "http://localhost:3000";
    headers["X-Title"] = "TutorAI";
  }
  return headers;
}

export interface LLMMessage {
  role:    "system" | "user" | "assistant";
  content: string;
}

export interface LLMOptions {
  temperature?: number;
  max_tokens?:  number;
  json_mode?:   boolean;
  stop?:        string[];
  /** Per-request wall-clock timeout override in ms (defaults to TIMEOUT_MS). */
  timeout_ms?:  number;
}

export async function chatCompletion(
  messages: LLMMessage[],
  options:  LLMOptions = {},
): Promise<string> {
  const config = activeConfig;
  logger.debug(`LLM request [${config.provider}:${config.model}]: ${messages.length} messages, temp=${options.temperature ?? 0.7}`);

  const body: Record<string, unknown> = {
    model:       config.model,
    messages,
    temperature: options.temperature ?? 0.7,
    max_tokens:  options.max_tokens  ?? (config.maxTokens ?? 10000),
    ...(options.stop ? { stop: options.stop } : {}),
  };

  if (options.json_mode === true) {
    body.response_format = { type: "json_object" };
  }

  // OpenRouter reasoning models (e.g. DeepSeek R1/V4 Flash) generate thousands
  // of internal reasoning tokens before outputting JSON, leading to 100s+ latency.
  // We disable reasoning tokens for OpenRouter calls by default so the response is fast.
  if (config.provider === "openrouter" || config.baseUrl.includes("openrouter.ai")) {
    body.reasoning = { effort: "none" };
    body.include_reasoning = false;
  }

  const timeoutMs =
    options.timeout_ms && Number.isFinite(options.timeout_ms) && options.timeout_ms > 0
      ? options.timeout_ms
      : TIMEOUT_MS;

  let res: Response;
  try {
    res = await fetch(`${config.baseUrl}/chat/completions`, {
      method:  "POST",
      headers: buildHeaders(config),
      body:   JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    if ((err as { name?: string } | null)?.name === "TimeoutError") {
      const timeoutSec = Math.max(1, Math.round(timeoutMs / 1000));
      const timeoutErr = new Error(`LLM provider (${config.provider}) timed out after ${timeoutSec}s. Please try again or choose a faster model.`);
      (timeoutErr as any).status = 504;
      throw timeoutErr;
    }
    throw err;
  }

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`LLM provider (${config.provider}) error ${res.status}: ${err}`);
  }

  const data = await res.json() as {
    choices: Array<{ message: { content: string }; finish_reason?: string }>;
    usage?:  { prompt_tokens: number; completion_tokens: number };
  };

  const content      = data.choices[0]?.message?.content ?? "";
  const finishReason = data.choices[0]?.finish_reason ?? "unknown";

  logger.debug(
    `LLM response: ${content.length} chars, ` +
    `tokens=${data.usage?.prompt_tokens ?? "?"}/${data.usage?.completion_tokens ?? "?"}, ` +
    `finish=${finishReason}`
  );

  if (finishReason === "length") {
    logger.warn(
      `LLM hit token limit (finish_reason=length). ` +
      `Completion used ${data.usage?.completion_tokens} tokens.`
    );
  }

  return content;
}

/** Quick health check for active LLM provider */
export async function isLmStudioAvailable(): Promise<boolean> {
  try {
    const res = await fetch(`${activeConfig.baseUrl}/models`, {
      headers: buildHeaders(activeConfig),
      signal:  AbortSignal.timeout(4000),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/** Test connectivity for a candidate LLM config */
export async function testLlmConnection(candidate?: Partial<LLMConfig>): Promise<{ ok: boolean; error?: string; model?: string }> {
  const target: LLMConfig = {
    ...activeConfig,
    ...candidate,
    baseUrl: (candidate?.baseUrl ?? activeConfig.baseUrl).replace(/\/+$/, ""),
  };
  try {
    const res = await fetch(`${target.baseUrl}/models`, {
      headers: buildHeaders(target),
      signal:  AbortSignal.timeout(6000),
    });
    if (!res.ok) {
      const err = await res.text();
      return { ok: false, error: `HTTP ${res.status}: ${err.slice(0, 180)}` };
    }
    return { ok: true, model: target.model };
  } catch (err: any) {
    return { ok: false, error: err.message || "Failed to reach endpoint" };
  }
}