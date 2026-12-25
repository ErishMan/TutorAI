import {
  TutorDecision, Language, Difficulty, ExecutionResult, LLMConfig, LLMProvider,
} from "@/types";

const API_URL = process.env.NEXT_PUBLIC_API_URL
  ? process.env.NEXT_PUBLIC_API_URL
  : (typeof window !== "undefined"
      ? (window.location.port === "3000" ? "http://localhost:3001" : window.location.origin)
      : "http://localhost:3001");

async function get<T>(path: string): Promise<T> {
  const res = await fetch(`${API_URL}${path}`);
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error((err as { error?: string }).error ?? `Request failed: ${res.status}`);
  }
  return res.json() as Promise<T>;
}

async function post<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    method:  "POST",
    headers: { "Content-Type": "application/json" },
    body:    JSON.stringify(body),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error((err as { error?: string }).error ?? `Request failed: ${res.status}`);
  }
  return res.json() as Promise<T>;
}

// ── Health ────────────────────────────────────────────────────────────────────

export interface HealthResponse {
  status:   string;
  lmStudio: "online" | "offline";
  llm?: {
    provider: LLMProvider;
    model:    string;
    baseUrl:  string;
    online:   boolean;
  };
}

export async function getHealth(): Promise<HealthResponse> {
  try {
    const res = await fetch(`${API_URL}/health`);
    if (!res.ok) return { status: "degraded", lmStudio: "offline" };
    const data = await res.json();
    return {
      status:   data.status,
      lmStudio: data.services?.llm ?? data.services?.lmStudio ?? "offline",
      llm:      data.llm,
    };
  } catch {
    return { status: "offline", lmStudio: "offline" };
  }
}

// ── LLM / API Configuration ───────────────────────────────────────────────────

export async function getLlmConfig(): Promise<LLMConfig> {
  return get<LLMConfig>("/config");
}

export async function updateLlmConfig(params: {
  provider?:    LLMProvider;
  baseUrl?:     string;
  apiKey?:      string;
  model?:       string;
  clearApiKey?: boolean;
}): Promise<LLMConfig> {
  return post<LLMConfig>("/config", params);
}

export async function testLlmConfig(params: {
  provider?: LLMProvider;
  baseUrl?:  string;
  apiKey?:   string;
  model?:    string;
}): Promise<{ ok: boolean; error?: string; model?: string }> {
  return post<{ ok: boolean; error?: string; model?: string }>("/config/test", params);
}

// ── Session ───────────────────────────────────────────────────────────────────
// Note: there is NO POST /sessions route in the backend — sessions are created
// implicitly via /chat. A `createSession()` client helper was removed because
// it hit a 404 (the endpoint doesn't exist). The frontend only needs
// deleteSession (e.g. "new conversation" cleanup).

export async function deleteSession(sessionId: string): Promise<void> {
  await fetch(`${API_URL}/sessions/${sessionId}`, { method: "DELETE" });
}

// ── Chat ──────────────────────────────────────────────────────────────────────
// Backend /chat returns { sessionId, decision }.

export interface SendChatParams {
  sessionId?:   string;
  message:      string;
  language?:    Language;
  topic?:       string;
  difficulty?:  Difficulty;
  curriculumContext?: import("@/types").CurriculumProgress;
  codeContext?: {
    source:   string;
    language: Language;
  };
  retry?:       boolean;
  truncateIndex?: number;
}

export async function sendChatMessage(
  params: SendChatParams
): Promise<{ sessionId: string; decision: TutorDecision }> {
  return post<{ sessionId: string; decision: TutorDecision }>("/chat", params);
}

// ── Execute ───────────────────────────────────────────────────────────────────

export async function executeCode(params: {
  sessionId:          string;
  source:             string;
  language:           Language;
  mode?:              "sandbox" | "test";
  withTutorFeedback?: boolean;
  stdin?:             string;
}): Promise<{ result: ExecutionResult; tutorFeedback?: string; score?: number }> {
  // Fix: the backend's /execute schema defaults mode to "sandbox" and only
  // runs the assessment pipeline when mode === "test". We previously always
  // forced withTutorFeedback:true and NEVER sent mode — so in test mode the
  // learner submitted code, got a bare sandbox execution back, and never saw
  // a score, rubric results, or tutor feedback. Now the caller decides.
  return post<{ result: ExecutionResult; tutorFeedback?: string; score?: number }>(
    "/execute",
    params,
  );
}

// ── Hint ──────────────────────────────────────────────────────────────────────
// The backend /sessions/:id/hint route routes hint generation through the
// tutor orchestrator (conversation tail + learner state) and returns
// { hint, hintLevel }. The frontend surfaces the hint text.

export async function requestHint(sessionId: string): Promise<{ hint: string; hintLevel: number }> {
  return post<{ hint: string; hintLevel: number }>(`/sessions/${sessionId}/hint`, {
    taskContext: "the current task",
  });
}