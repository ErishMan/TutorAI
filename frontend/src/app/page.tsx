"use client";
import { useEffect, useState } from "react";
import { useTutorSession } from "@/hooks/useTutorSession";
import { useConversationHistory, SavedConversation } from "@/hooks/useConversationHistory";
import { Sidebar } from "@/components/layout/Sidebar";
import { TopBar } from "@/components/layout/TopBar";
import { ChatPanel } from "@/components/chat/ChatPanel";
import { RightPanel } from "@/components/layout/RightPanel";
import ConversationSidebar from "@/components/layout/ConversationSidebar";
import { Language } from "@/types";

export default function HomePage() {
  const {
    state,
    sendMessage,
    editUserMessage,
    retryUserMessage,
    retryLastMessage,
    runCode,
    requestHint,
    reset,
    checkHealth,
    dispatch,
  } = useTutorSession();

  const history = useConversationHistory();

  // Shown when a conversation was imported (no backend session) so the user
  // knows code execution won't work until they send a message. Cleared on send.
  const [importNotice, setImportNotice] = useState<string | null>(null);

  // Auto-save whenever messages change
  useEffect(() => {
    if (state.messages.length === 0) return;
    const saveId = history.activeId ?? state.sessionId;
    if (!saveId) return;
    history.saveConversation(
      saveId,
      state.messages,
      state.learnerState,
      state.topic,
      state.language,
      state.sessionId,
      state.currentMode,
      state.currentSandboxTask,
      state.currentTestTask,
      state.uiDirectives,
    );
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.messages]);

  const handleSend = (message: string, codeSnippet?: string) => {
    setImportNotice(null);
    sendMessage(message, codeSnippet, state.language).catch(err => console.error("sendMessage failed:", err));
  };

  const handleEditUser = (messageId: string, newContent: string, newCodeSource?: string, newCodeLanguage?: Language) => {
    setImportNotice(null);
    editUserMessage(messageId, newContent, newCodeSource, newCodeLanguage).catch(err => console.error("editUserMessage failed:", err));
  };

  const handleRetryUser = (messageId: string) => {
    setImportNotice(null);
    retryUserMessage(messageId).catch(err => console.error("retryUserMessage failed:", err));
  };

  const handleRetry = () => {
    retryLastMessage().catch(err => console.error("retryLastMessage failed:", err));
  };

  const handleRun = async (source: string, language: Language, stdin?: string) => {
    return runCode(source, language, stdin);
  };

  const handleSubmit = (source: string, language: Language) => {
    sendMessage(
      "I've written my solution — please review it.",
      source,
      language,
    ).catch(err => console.error("submitCode failed:", err));
  };

  const handleSelectConversation = (conv: SavedConversation) => {
    dispatch({ type: "RESET" });
    // Imported sessions have backendSessionId stripped — flag that code
    // execution won't work until the user sends a message to create a session.
    setImportNotice(
      conv.backendSessionId
        ? null
        : "Imported conversation — no live backend session. Send a message to continue, then code execution will work.",
    );
    conv.messages.forEach(msg => dispatch({ type: "ADD_MESSAGE", payload: msg }));
    dispatch({ type: "SET_TOPIC",    payload: conv.topic });
    dispatch({ type: "SET_LANGUAGE", payload: conv.language as Language });
    // Fix: restore the saved learner model — RESETed wipes it, and it was
    // never read back before, so the sidebar showed 0% after selecting a chat.
    if (conv.learnerState) {
      dispatch({ type: "SET_LEARNER_STATE", payload: conv.learnerState });
    }
    if (conv.backendSessionId) {
      dispatch({ type: "SET_SESSION_ID", payload: conv.backendSessionId });
    }
    if (conv.currentMode || conv.uiDirectives || conv.currentSandboxTask || conv.currentTestTask) {
      dispatch({
        type: "RESTORE_PANEL",
        payload: {
          currentMode:        conv.currentMode,
          currentSandboxTask: conv.currentSandboxTask,
          currentTestTask:    conv.currentTestTask,
          uiDirectives:       conv.uiDirectives,
        },
      });
    }
    history.setActiveId(conv.id);
  };

  const handleNewConversation = () => {
    setImportNotice(null);
    reset();
    history.setActiveId(null);
  };

  return (
    <div className="flex h-screen overflow-hidden bg-[var(--color-bg)]" data-theme="">
      <ConversationSidebar
        conversations={history.conversations}
        activeId={history.activeId}
        onSelect={handleSelectConversation}
        onNew={handleNewConversation}
        onDelete={history.deleteConversation}
        onRename={history.renameConversation}
        onExport={history.exportConversation}
        onImport={(file) => history.importConversation(file, handleSelectConversation)}
      />

      <Sidebar
        state={state}
        onReset={handleNewConversation}
        onTopicChange={t      => dispatch({ type: "SET_TOPIC",      payload: t })}
        onDifficultyChange={d => dispatch({ type: "SET_DIFFICULTY", payload: d })}
        onLanguageChange={l   => dispatch({ type: "SET_LANGUAGE",   payload: l })}
        onAskAboutConcept={handleSend}
        onSettingsSaved={checkHealth}
        onSelectMilestone={(track, milestone) => {
          const mIdx = track.milestones.findIndex(m => m.id === milestone.id);
          dispatch({ type: "SET_TOPIC", payload: track.title });
          dispatch({
            type: "SET_CURRICULUM_CONTEXT",
            payload: {
              trackId: track.id,
              milestoneIndex: mIdx >= 0 ? mIdx : 0,
              milestoneTitle: milestone.title,
              currentMilestoneId: milestone.id,
              completedMilestoneIds: state.curriculumContext?.completedMilestoneIds ?? [],
            },
          });
          handleSend(milestone.starterPrompt);
        }}
      />

      <div className="flex flex-col flex-1 min-w-0">
        <TopBar state={state} />
        <main className="flex flex-1 min-h-0 overflow-hidden">
          <div className="flex-1 min-w-0 flex flex-col">
            <ChatPanel
              state={state}
              onSend={handleSend}
              onRetry={handleRetry}
              onEditUser={handleEditUser}
              onRetryUser={handleRetryUser}
              notice={importNotice}
            />
          </div>
          <RightPanel
            state={state}
            onRun={handleRun}
            onSubmit={handleSubmit}
            onRequestHint={requestHint}
          />
        </main>
      </div>
    </div>
  );
}