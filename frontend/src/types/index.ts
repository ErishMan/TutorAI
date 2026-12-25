// All types defined inline — no shared import path needed

export type TutorMode   = "chat" | "sandbox" | "test";
export type Language    = "python" | "javascript" | "typescript" | "java" | "r" | "general";
export type Difficulty  = "beginner" | "intermediate" | "advanced";
export type LmStatus    = "online" | "offline" | "checking";
export type LLMProvider = "lmstudio" | "openrouter" | "custom";

export interface LLMConfig {
  provider:       LLMProvider;
  baseUrl:        string;
  model:          string;
  hasApiKey?:     boolean;
  apiKey?:        string;
  apiKeyPreview?: string;
  maxTokens?:     number;
}

export interface LearnerState {
  estimatedSkill:   number;
  confusion:        number;
  mastery:          number;
  frustration:      number;
  preferredPace:    "slow" | "normal" | "fast";
  misconceptions:   string[];
  masteredConcepts: string[];
}

export interface TestResult {
  id:          string;
  description: string;
  passed:      boolean;
  hidden:      boolean;
  expected?:   string;   // aligned with backend — shown when a check fails
  actual?:     string;
}

export interface ExecutionResult {
  stdout:       string;
  stderr:       string;
  exitCode:     number;
  runtimeMs:    number;
  timedOut:     boolean;
  testResults?: TestResult[];
  // Test-mode assessment data — set on the result when the learner ran code
  // in test mode (from ExecuteResponse.score / .tutorFeedback). The score
  // ring + feedback are rendered by TestResultsPanel.
  score?:         number;
  tutorFeedback?: string;
}

export interface UIDirectives {
  openPanel?:         "chat" | "editor" | "test";
  lockSolutionView?:  boolean;
  showRunButton?:     boolean;
  showHintButton?:    boolean;
  showProgressUpdate?: boolean;
  progressMessage?:   string;
}

export interface SandboxTask {
  instructions:    string;
  starterCode?:    string;
  successCriteria: string[];
  hints:           string[];
  language:        Language;
}

export interface TestCase {
  id?:         string;
  description: string;
  call:        string;
  expected:    string;
  hidden?:     boolean;
}

export interface TestTask {
  prompt:            string;
  publicRubricItems: string[];
  hiddenRubricIds:   string[];
  timeboxMinutes?:   number;
  noHints:           boolean;
  language:          Language;
  testHarness?:      string;
  testCases?:        TestCase[];
}

export interface CurriculumProgress {
  trackId:                string;
  milestoneIndex?:        number;
  milestoneTitle?:        string;
  currentMilestoneId?:    string;
  completedMilestoneIds?: string[];
}

// TutorDecision — exactly what the backend /chat route returns
// ── API contract note ──────────────────────────────────────────────────────────
// Backend `TutorDecision` (backend/src/types/index.ts) has `reasoning: string`
// REQUIRED, but the /chat route deliberately strips it before responding
// (`const { reasoning: _reasoning, ...safeDecision }`). So the wire type has no
// `reasoning` — frontend keeps it optional/absent for backwards-compat with
// older saved conversations. `sandboxTask`/`testTask` may also arrive as null.
// Keep this file aligned with backend/src/types/index.ts; do not weaken types
// here to "make things compile" — that hides real contract drift.
export interface TutorDecision {
  mode:          TutorMode;
  tutorMessage:  string;
  objective?:    string;
  reasoning?:    string;
  learnerState:  LearnerState;
  sandboxTask?:  SandboxTask | null;
  testTask?:     TestTask | null;
  uiDirectives:  UIDirectives;
}

export interface ConversationMessage {
  id:        string;
  role:      "user" | "assistant";
  content:   string;
  timestamp: number;
  mode?:     TutorMode;
  code?: {
    source:   string;
    language: Language;
    result?:  ExecutionResult;
  };
}

export interface SessionState {
  sessionId?:          string;
  topic:               string;
  language:            Language;
  difficulty:          Difficulty;
  currentMode:         TutorMode;
  messages:            ConversationMessage[];
  learnerState:        LearnerState;
  currentSandboxTask?: SandboxTask;
  currentTestTask?:    TestTask;
  curriculumContext?:  CurriculumProgress;
  uiDirectives:        UIDirectives;
  isLoading:           boolean;
  isExecuting:         boolean;
  lmStatus:            LmStatus;
}

// Discriminated union of all reducer actions
export type SessionAction =
  | { type: "SET_LOADING";             payload: boolean }
  | { type: "SET_EXECUTING";           payload: boolean }
  | { type: "SET_LM_STATUS";           payload: LmStatus }
  | { type: "SET_SESSION_ID";          payload: string }
  | { type: "SET_TOPIC";               payload: string }
  | { type: "SET_LANGUAGE";            payload: Language }
  | { type: "SET_DIFFICULTY";          payload: Difficulty }
  | { type: "SET_CURRICULUM_CONTEXT";  payload: CurriculumProgress | undefined }
  | { type: "ADD_MESSAGE";             payload: ConversationMessage }
  | { type: "REMOVE_LAST_ASSISTANT" }
  | { type: "APPLY_DECISION";          payload: TutorDecision }
  | { type: "SET_EXECUTION_RESULT";    payload: { msgId: string; result: ExecutionResult } }
  | { type: "SET_LEARNER_STATE";       payload: LearnerState }
  | { type: "RESTORE_PANEL";           payload: {
      currentMode?:        TutorMode;
      currentSandboxTask?: SandboxTask;
      currentTestTask?:    TestTask;
      uiDirectives?:       UIDirectives;
    }}
  | { type: "TRUNCATE_TO_INDEX";        payload: number }
  | { type: "RESET" };