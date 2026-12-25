"use client";
import { useReducer, useCallback, useEffect } from "react";
import { v4 as uuidv4 } from "uuid";
import {
  SessionState, SessionAction, ConversationMessage,
  LearnerState, UIDirectives, TutorDecision,
  SandboxTask, TestTask, TutorMode, Language, ExecutionResult,
} from "@/types";
import {
  sendChatMessage, executeCode, requestHint as apiRequestHint,
  getHealth, deleteSession,
} from "@/lib/api";

// ── Defaults ──────────────────────────────────────────────────────────────────

const defaultLearnerState: LearnerState = {
  estimatedSkill: 0,
  confusion:      0,
  mastery:        0,
  frustration:    0,
  preferredPace:  "normal",
  misconceptions:   [],
  masteredConcepts: [],
};

const defaultUIDirectives: UIDirectives = {
  openPanel:        "chat",
  showRunButton:    false,
  lockSolutionView: false,
  showHintButton:   false,
};

export const initialState: SessionState = {
  sessionId:    undefined,
  topic:        "open topic",
  language:     "python",
  difficulty:   "intermediate",
  currentMode:  "chat",
  messages:     [],
  learnerState: defaultLearnerState,
  uiDirectives: defaultUIDirectives,
  isLoading:    false,
  isExecuting:  false,
  lmStatus:     "checking",
};

function formatChatErrorMessage(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  const lower = msg.toLowerCase();

  if (lower.includes("timed out") || lower.includes("504")) {
    return "The AI model took too long to respond (timed out). Please try again or switch to a faster model in Settings.";
  }
  if (lower.includes("rate limit") || lower.includes("429")) {
    return "The AI service is currently rate limited. Please wait a moment and try again.";
  }
  if (lower.includes("unauthorized") || lower.includes("401") || lower.includes("invalid api key") || lower.includes("api key")) {
    return "Invalid or missing API key. Please check your provider credentials in Settings.";
  }
  if (lower.includes("failed to fetch") || lower.includes("networkerror") || lower.includes("econnrefused")) {
    return "Could not reach the tutor backend server. Please verify the application is running.";
  }
  if (msg && msg !== "Failed to fetch" && !lower.includes("an internal error occurred")) {
    return msg;
  }
  return "Sorry, I couldn't reach the tutor backend. Please verify your connection and LLM provider settings.";
}

// ── Reducer ───────────────────────────────────────────────────────────────────

export function sessionReducer(state: SessionState, action: SessionAction): SessionState {
  switch (action.type) {

    case "SET_LOADING":
      return { ...state, isLoading: action.payload };

    case "SET_EXECUTING":
      return { ...state, isExecuting: action.payload };

    case "SET_LM_STATUS":
      return { ...state, lmStatus: action.payload };

    case "SET_SESSION_ID":
      return { ...state, sessionId: action.payload };

    case "ADD_MESSAGE":
      return { ...state, messages: [...state.messages, action.payload] };

    case "REMOVE_LAST_ASSISTANT": {
      // Remove the last assistant message so retry can replace it in-place
      const msgs = [...state.messages];
      for (let i = msgs.length - 1; i >= 0; i--) {
        if (msgs[i].role === "assistant") {
          msgs.splice(i, 1);
          break;
        }
      }
      return { ...state, messages: msgs };
    }

    case "APPLY_DECISION": {
      const d: TutorDecision = action.payload;
      if (!d) return { ...state, isLoading: false };
      return {
        ...state,
        currentMode:        d.mode,
        learnerState:       d.learnerState,
        currentSandboxTask: d.sandboxTask ?? undefined,
        currentTestTask:    d.testTask ?? undefined,
        uiDirectives:       d.uiDirectives,
        isLoading:          false,
      };
    }

    case "SET_LEARNER_STATE":
      // Restore the saved learner model when selecting a past conversation. The
      // spread over defaults guards against imported sessions whose learnerState
      // is only partially filled (isValidSavedConversation accepts partial).
      return {
        ...state,
        learnerState: {
          ...defaultLearnerState,
          ...action.payload,
          misconceptions:   Array.isArray(action.payload.misconceptions) ? action.payload.misconceptions : [],
          masteredConcepts: Array.isArray(action.payload.masteredConcepts) ? action.payload.masteredConcepts : [],
        },
      };

    case "RESTORE_PANEL": {
      const p = action.payload;
      return {
        ...state,
        currentMode:        p.currentMode        ?? state.currentMode,
        currentSandboxTask: p.currentSandboxTask ?? state.currentSandboxTask,
        currentTestTask:    p.currentTestTask     ?? state.currentTestTask,
        uiDirectives:       p.uiDirectives        ?? state.uiDirectives,
      };
    }

    case "SET_EXECUTION_RESULT":
      return {
        ...state,
        messages: state.messages.map(msg =>
          msg.id === action.payload.msgId && msg.code
            ? { ...msg, code: { ...msg.code, result: action.payload.result } }
            : msg
        ),
      };

    case "RESET":
      return { ...initialState, lmStatus: state.lmStatus };

    case "SET_TOPIC":
      return { ...state, topic: action.payload };

    case "SET_LANGUAGE":
      return { ...state, language: action.payload };

    case "SET_DIFFICULTY":
      return { ...state, difficulty: action.payload };

    case "SET_CURRICULUM_CONTEXT":
      return { ...state, curriculumContext: action.payload };

    case "TRUNCATE_TO_INDEX":
      return {
        ...state,
        messages: state.messages.slice(0, action.payload),
      };

    default:
      return state;
  }
}

// ── Hook ──────────────────────────────────────────────────────────────────────

export function useTutorSession() {
  const [state, dispatch] = useReducer(sessionReducer, initialState);

  // Health check on mount, then every 30s
  useEffect(() => {
    const check = async () => {
      const health = await getHealth();
      dispatch({
        type:    "SET_LM_STATUS",
        payload: health.lmStudio === "online" ? "online" : "offline",
      });
    };
    check();
    const interval = setInterval(check, 30_000);
    return () => clearInterval(interval);
  }, []);

  // ── sendMessage ─────────────────────────────────────────────────────────────

  const sendMessage = useCallback(async (
    message:       string,
    codeSource?:   string,
    codeLanguage?: Language,
    truncateIndex?: number,
  ) => {
    const userMsg: ConversationMessage = {
      id:        uuidv4(),
      role:      "user",
      content:   message,
      timestamp: Date.now(),
      ...(codeSource ? { code: { source: codeSource, language: codeLanguage ?? state.language } } : {}),
    };
    dispatch({ type: "ADD_MESSAGE", payload: userMsg });
    dispatch({ type: "SET_LOADING", payload: true });

    try {
      const { sessionId: returnedId, decision } = await sendChatMessage({
        sessionId: state.sessionId,
        message,
        language: state.language,
        topic: state.topic,
        difficulty: state.difficulty,
        curriculumContext: state.curriculumContext,
        truncateIndex,
        ...(codeSource ? { codeContext: { source: codeSource, language: codeLanguage ?? (state.language === "general" ? "python" : state.language) } } : {}),
      });

      if (returnedId && returnedId !== state.sessionId) {
        dispatch({ type: "SET_SESSION_ID", payload: returnedId });
      }

      dispatch({ type: "APPLY_DECISION", payload: decision });

      const assistantMsg: ConversationMessage = {
        id:        uuidv4(),
        role:      "assistant",
        content:   decision.tutorMessage,
        timestamp: Date.now(),
        mode:      decision.mode,
      };
      dispatch({ type: "ADD_MESSAGE", payload: assistantMsg });

    } catch (err) {
      console.error("sendMessage failed:", err);
      dispatch({ type: "SET_LOADING", payload: false });
      const errorMsg: ConversationMessage = {
        id:        uuidv4(),
        role:      "assistant",
        content:   formatChatErrorMessage(err),
        timestamp: Date.now(),
        mode:      "chat",
      };
      dispatch({ type: "ADD_MESSAGE", payload: errorMsg });
    }
  }, [state.sessionId, state.language, state.topic, state.difficulty, state.curriculumContext]);

  // ── retryLastMessage ────────────────────────────────────────────────────────
  // Removes the last assistant message and replays the last user message so
  // the orchestrator generates a fresh response without cluttering the chat.

  const retryLastMessage = useCallback(async () => {
    const messages = state.messages;

    // Find the last user message to replay
    let lastUserMsg: ConversationMessage | undefined;
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role === "user") { lastUserMsg = messages[i]; break; }
    }
    if (!lastUserMsg) return;

    // Strip the last assistant message from the chat
    dispatch({ type: "REMOVE_LAST_ASSISTANT" });
    dispatch({ type: "SET_LOADING", payload: true });

    try {
      const { sessionId: returnedId, decision } = await sendChatMessage({
        sessionId: state.sessionId,
        message:   lastUserMsg.content,
        language:  state.language,
        topic:     state.topic,
        difficulty: state.difficulty,
        curriculumContext: state.curriculumContext,
        // Tell the backend this is a replay so it trims the old user+assistant
        // turns instead of duplicating the user message in session history..
        retry:     true,
        ...(lastUserMsg.code ? {
          codeContext: {
            source:   lastUserMsg.code.source,
            language: lastUserMsg.code.language,
          },
        } : {}),
      });

      if (returnedId && returnedId !== state.sessionId) {
        dispatch({ type: "SET_SESSION_ID", payload: returnedId });
      }

      dispatch({ type: "APPLY_DECISION", payload: decision });

      const assistantMsg: ConversationMessage = {
        id:        uuidv4(),
        role:      "assistant",
        content:   decision.tutorMessage,
        timestamp: Date.now(),
        mode:      decision.mode,
      };
      dispatch({ type: "ADD_MESSAGE", payload: assistantMsg });

    } catch (err) {
      console.error("retryLastMessage failed:", err);
      dispatch({ type: "SET_LOADING", payload: false });
      const errorMsg: ConversationMessage = {
        id:        uuidv4(),
        role:      "assistant",
        content:   formatChatErrorMessage(err),
        timestamp: Date.now(),
        mode:      "chat",
      };
      dispatch({ type: "ADD_MESSAGE", payload: errorMsg });
    }
  }, [state.messages, state.sessionId, state.language, state.topic, state.difficulty, state.curriculumContext]);

  // ── editUserMessage ─────────────────────────────────────────────────────────
  // Replaces a prompt at a specific index, rewinds subsequent history, and
  // requests a fresh tutor response based on the edited input.

  const editUserMessage = useCallback(async (
    messageId:       string,
    newContent:      string,
    newCodeSource?:  string,
    newCodeLanguage?: Language,
  ) => {
    const idx = state.messages.findIndex(m => m.id === messageId);
    if (idx === -1) return;
    dispatch({ type: "TRUNCATE_TO_INDEX", payload: idx });
    await sendMessage(newContent, newCodeSource, newCodeLanguage, idx);
  }, [state.messages, sendMessage]);

  // ── retryUserMessage ────────────────────────────────────────────────────────
  // Re-runs a specific user prompt, rewinds following history, and generates
  // a new tutor response.

  const retryUserMessage = useCallback(async (messageId: string) => {
    const idx = state.messages.findIndex(m => m.id === messageId);
    if (idx === -1) return;
    const target = state.messages[idx];
    dispatch({ type: "TRUNCATE_TO_INDEX", payload: idx });
    await sendMessage(target.content, target.code?.source, target.code?.language, idx);
  }, [state.messages, sendMessage]);

  // ── runCode ─────────────────────────────────────────────────────────────────

  const runCode = useCallback(async (
    source:   string,
    language: Language,
    stdin?:   string,
  ): Promise<ExecutionResult> => {
    if (!state.sessionId) {
      return { stdout: "", stderr: "No active session. Send a message first.", exitCode: 1, runtimeMs: 0, timedOut: false };
    }

    const execLang: Language = language === "general" ? "python" : language;
    dispatch({ type: "SET_EXECUTING", payload: true });

    try {
      // Fix: the backend /execute schema defaults mode to "sandbox" and only
      // runs the assessment pipeline when mode === "test". We previously
      // hardcoded withTutorFeedback:false and never sent mode — so in test
      // mode the learner never got a score, rubric results, or feedback.
      // Now: test mode requests an assessment; sandbox/chat stay plain runs.
      const isTest = state.currentMode === "test";
      const { result, tutorFeedback, score } = await executeCode({
        sessionId:         state.sessionId,
        source,
        language:          execLang,
        mode:              isTest ? "test" : "sandbox",
        withTutorFeedback: isTest,
        stdin,
      });

      // Attach test assessment data to the message so the bubble/panel can
      // render the score ring + public rubric rows + tutor feedback.
      const runResult: ExecutionResult = isTest && result.testResults
        ? { ...result, testResults: result.testResults, score, tutorFeedback }
        : result;

      // Surface the execution result in the chat bubble that submitted it
      // (activates the code-result block in MessageBubble). The submission is
      // the last message carrying a `code` field.
      for (let i = state.messages.length - 1; i >= 0; i--) {
        const msg = state.messages[i];
        if (msg.code) {
          dispatch({ type: "SET_EXECUTION_RESULT", payload: { msgId: msg.id, result: runResult } });
          break;
        }
      }

      return runResult;
    } catch (err) {
      return {
        stdout:    "",
        stderr:    err instanceof Error ? err.message : "Execution failed.",
        exitCode:  1,
        runtimeMs: 0,
        timedOut:  false,
      };
    } finally {
      dispatch({ type: "SET_EXECUTING", payload: false });
    }
  }, [state.sessionId, state.currentMode, state.messages]);

  // ── requestHint ─────────────────────────────────────────────────────────────

  const requestHint = useCallback(async (): Promise<string> => {
    if (!state.sessionId) return "Start a session first.";
    try {
      const { hint } = await apiRequestHint(state.sessionId);
      return hint;
    } catch {
      return "Keep trying — you're closer than you think!";
    }
  }, [state.sessionId]);

  // ── checkHealth ─────────────────────────────────────────────────────────────

  const checkHealth = useCallback(async () => {
    const health = await getHealth();
    dispatch({
      type:    "SET_LM_STATUS",
      payload: health.lmStudio === "online" ? "online" : "offline",
    });
  }, []);

  // ── reset ───────────────────────────────────────────────────────────────────

  const reset = useCallback(async () => {
    if (state.sessionId) {
      await deleteSession(state.sessionId).catch(() => {});
    }
    dispatch({ type: "RESET" });
  }, [state.sessionId]);

  return { state, dispatch, sendMessage, editUserMessage, retryUserMessage, retryLastMessage, runCode, requestHint, checkHealth, reset };
}