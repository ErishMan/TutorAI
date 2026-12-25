"use client";
import { useState, useCallback, useEffect } from "react";
import { ConversationMessage, LearnerState, UIDirectives, SandboxTask, TestTask, TutorMode } from "@/types";

export interface SavedConversation {
  id:                 string;
  /**
   * Fix (issue 3): backendSessionId is now always written by saveConversation
   * so that restoring a conversation also restores the live backend session id.
   * Without this, runCode silently aborted because state.sessionId was undefined
   * after handleSelectConversation ran.
   */
  backendSessionId?:  string;
  title:              string;
  createdAt:          number;
  updatedAt:          number;
  messages:           ConversationMessage[];
  learnerState:       LearnerState;
  topic:              string;
  language:           string;
  // Panel / editor state — persisted so switching chats doesn't lose the editor
  currentMode?:       TutorMode;
  currentSandboxTask?: SandboxTask;
  currentTestTask?:   TestTask;
  uiDirectives?:      UIDirectives;
}

const STORAGE_KEY = "ai-tutor-conversations";

function loadFromStorage(): SavedConversation[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function isQuotaError(err: unknown): boolean {
  if (typeof DOMException !== "undefined" && err instanceof DOMException) {
    return (
      err.name === "QuotaExceededError" ||
      err.name === "NS_ERROR_DOM_QUOTA_REACHED" ||
      err.code === 22 ||
      err.code === 1014
    );
  }
  return (err as { code?: number } | null)?.code === 1014;
}

function dropOldestConversation(conversations: SavedConversation[]): SavedConversation[] {
  let oldestIdx = 0;
  for (let i = 1; i < conversations.length; i++) {
    if ((conversations[i].updatedAt ?? 0) < (conversations[oldestIdx].updatedAt ?? 0)) {
      oldestIdx = i;
    }
  }
  return conversations.filter((_, i) => i !== oldestIdx);
}

/**
 * Persist conversations and return the list that actually fit in storage.
 * localStorage is usually capped at ~5 MB: when a write exceeds the quota we
 * drop the least-recently-updated conversations until it fits instead of
 * silently failing (which left the UI showing chats that vanished on reload).
 */
function saveToStorage(conversations: SavedConversation[]): SavedConversation[] {
  let next = conversations;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    return next;
  } catch (err) {
    // Not a quota problem (e.g. storage disabled): keep state as-is.
    if (!isQuotaError(err)) return next;
  }

  while (next.length > 1) {
    next = dropOldestConversation(next);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      return next;
    } catch {
      // Still too large — prune another.
    }
  }

  // Even one conversation is too large for the quota. Free the slot rather
  // than leaving a stale snapshot behind; the current conversation stays in
  // memory for this session.
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Storage unavailable.
  }
  return next;
}

function generateTitle(messages: ConversationMessage[]): string {
  const firstUser = messages.find(m => m.role === "user");
  if (!firstUser) return "New conversation";
  const text = firstUser.content.slice(0, 50);
  return text.length < firstUser.content.length ? text + "\u2026" : text;
}

export function useConversationHistory() {
  const [conversations, setConversations] = useState<SavedConversation[]>([]);
  const [activeId,      setActiveId]      = useState<string | null>(null);

  // Load on mount
  useEffect(() => {
    setConversations(loadFromStorage());
  }, []);

  /**
   * Save current conversation.
   * `id` is the FRONTEND-stable ID (history.activeId ?? state.sessionId).
   * `backendSessionId` is state.sessionId — persisted so we can restore it
   * when the user selects a past conversation and then tries to run code.
   */
  const saveConversation = useCallback((
    id:                  string,
    messages:            ConversationMessage[],
    learnerState:        LearnerState,
    topic:               string,
    language:            string,
    backendSessionId?:   string,   // Fix: added — was missing, so restored sessions had no sessionId
    currentMode?:        TutorMode,
    currentSandboxTask?: SandboxTask,
    currentTestTask?:    TestTask,
    uiDirectives?:       UIDirectives,
  ) => {
    if (messages.length === 0) return;

    setConversations(prev => {
      const existing = prev.find(c => c.id === id);
      const updated: SavedConversation = {
        id,
        title:              existing?.title ?? generateTitle(messages),
        createdAt:          existing?.createdAt ?? Date.now(),
        updatedAt:          Date.now(),
        messages,
        learnerState,
        topic,
        language,
        backendSessionId,  // Fix: persist the live backend session id
        currentMode,
        currentSandboxTask,
        currentTestTask,
        uiDirectives,
      };
      const next = existing
        ? prev.map(c => c.id === id ? updated : c)
        : [updated, ...prev];
      return saveToStorage(next);
    });

    // Only set activeId if it isn't already set — avoids overwriting a stable
    // frontend ID with a backend-issued one mid-session.
    setActiveId(prev => prev ?? id);
  }, []);

  // Export a single conversation as a JSON file download
  const exportConversation = useCallback((id: string) => {
    const conv = loadFromStorage().find(c => c.id === id);
    if (!conv) return;
    const blob = new Blob([JSON.stringify(conv, null, 2)], { type: "application/json" });
    const url  = URL.createObjectURL(blob);
    const a    = document.createElement("a");
    a.href     = url;
    a.download = `tutor-session-${conv.title.replace(/[^a-z0-9]/gi, "-").toLowerCase()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }, []);

  // Structural validation for imported session JSON — imported files are
  // untrusted (they may come from anywhere), so check every field the app
  // will later read before accepting the file. ReactMarkdown sanitization
  // covers the content, this covers the shape.
  const isValidSavedConversation = (value: unknown): value is SavedConversation => {
    if (typeof value !== "object" || value === null) return false;
    const v = value as Record<string, unknown>;
    if (typeof v.id !== "string" || !Array.isArray(v.messages)) return false;
    if (typeof v.title !== "string" || typeof v.updatedAt !== "number") return false;
    // Every message must be user/assistant with string content
    for (const m of v.messages as unknown[]) {
      if (typeof m !== "object" || m === null) return false;
      const msg = m as Record<string, unknown>;
      if (msg.role !== "user" && msg.role !== "assistant") return false;
      if (typeof msg.content !== "string") return false;
      if (typeof msg.id !== "string" || typeof msg.timestamp !== "number") return false;
    }
    // learnerState must be an object (partial ok — rest is optional)
    if (typeof v.learnerState !== "object" || v.learnerState === null) return false;
    return true;
  };

  // Import a conversation from a JSON file
  const importConversation = useCallback((
    file:   File,
    onLoad: (conv: SavedConversation) => void,
  ) => {
    const reader = new FileReader();
    reader.onload = e => {
      try {
        const parsed = JSON.parse(e.target?.result as string) as unknown;
        if (!isValidSavedConversation(parsed)) throw new Error("Invalid format");
        const conv = parsed;
        // Give it a fresh ID to avoid collisions; strip backendSessionId since
        // the backend session it pointed to is long gone.
        const imported = {
          ...conv,
          id:               crypto.randomUUID(),
          updatedAt:        Date.now(),
          backendSessionId: undefined,
        };
        setConversations(prev => {
          const next = [imported, ...prev];
          return saveToStorage(next);
        });
        setActiveId(imported.id);
        onLoad(imported);
      } catch {
        alert("Could not import file — make sure it's a valid tutor session JSON.");
      }
    };
    reader.readAsText(file);
  }, []);

  // Delete a conversation
  const deleteConversation = useCallback((id: string) => {
    setConversations(prev => {
      const next = prev.filter(c => c.id !== id);
      return saveToStorage(next);
    });
    setActiveId(prev => (prev === id ? null : prev));
  }, []);

  // Rename a conversation
  const renameConversation = useCallback((id: string, title: string) => {
    setConversations(prev => {
      const next = prev.map(c => c.id === id ? { ...c, title } : c);
      return saveToStorage(next);
    });
  }, []);

  return {
    conversations,
    activeId,
    setActiveId,
    saveConversation,
    exportConversation,
    importConversation,
    deleteConversation,
    renameConversation,
  };
}