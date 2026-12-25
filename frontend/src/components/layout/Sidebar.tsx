"use client";
import { useState, useEffect } from "react";
import {
  BookOpen, RotateCcw, Wifi, WifiOff, Code2, Sliders, ChevronDown, ChevronRight,
  Sparkles, Check, HelpCircle, Settings, Compass, Activity, ArrowRight, Lock, CheckCircle2
} from "lucide-react";
import { SessionState, Language, Difficulty } from "@/types";
import { SkillBar } from "@/components/ui/SkillBar";
import { Button } from "@/components/ui/Button";
import { SettingsModal } from "@/components/settings/SettingsModal";
import { getLlmConfig } from "@/lib/api";
import { CURRICULUM_TRACKS_GRAPH, CurriculumTrack, CurriculumMilestone, isTrackUnlocked } from "@/lib/curriculum";
import { cn } from "@/lib/utils";

interface SidebarProps {
  state: SessionState;
  onReset: () => void;
  onTopicChange:      (t: string)       => void;
  onDifficultyChange: (d: Difficulty)   => void;
  onLanguageChange:   (l: Language)     => void;
  onAskAboutConcept?: (prompt: string)  => void;
  onSettingsSaved?:   () => void;
  onSelectMilestone?: (track: CurriculumTrack, milestone: CurriculumMilestone) => void;
}

const LANGUAGES: { id: Language; label: string }[] = [
  { id: "python",     label: "Python" },
  { id: "javascript", label: "JavaScript" },
  { id: "typescript", label: "TypeScript" },
  { id: "java",       label: "Java" },
  { id: "r",          label: "R" },
];

const DIFFICULTIES: { id: Difficulty; label: string }[] = [
  { id: "beginner",     label: "Beg" },
  { id: "intermediate", label: "Int" },
  { id: "advanced",     label: "Adv" },
];

export function Sidebar({
  state,
  onReset,
  onTopicChange,
  onDifficultyChange,
  onLanguageChange,
  onAskAboutConcept,
  onSettingsSaved,
  onSelectMilestone,
}: SidebarProps) {
  const { learnerState, lmStatus, topic, difficulty, language, curriculumContext } = state;
  const [activeTab, setActiveTab]           = useState<"pathways" | "skills">("pathways");
  const [expandedTrackId, setExpandedTrackId] = useState<string | null>(curriculumContext?.trackId ?? "fundamentals");
  const [isEditingTopic, setIsEditingTopic] = useState(false);
  const [customTopic, setCustomTopic]       = useState(topic);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [llmInfo, setLlmInfo]               = useState<{ provider: string; model: string }>({
    provider: "lmstudio",
    model:    "local-model",
  });

  const fetchConfig = () => {
    getLlmConfig()
      .then(cfg => setLlmInfo({ provider: cfg.provider, model: cfg.model }))
      .catch(() => {});
  };

  useEffect(() => {
    fetchConfig();
  }, []);

  // Sync expanded track if curriculum context updates
  useEffect(() => {
    if (curriculumContext?.trackId) {
      setExpandedTrackId(curriculumContext.trackId);
    }
  }, [curriculumContext?.trackId]);

  const handleTopicSelect = (newTopic: string) => {
    onTopicChange(newTopic);
    setCustomTopic(newTopic);
    setIsEditingTopic(false);
    const matchedTrack = CURRICULUM_TRACKS_GRAPH.find(t => t.title === newTopic);
    if (matchedTrack) {
      setExpandedTrackId(matchedTrack.id);
    }
  };

  const handleCustomTopicSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (customTopic.trim()) {
      onTopicChange(customTopic.trim());
      setIsEditingTopic(false);
    }
  };

  const completedMilestoneSet = new Set(curriculumContext?.completedMilestoneIds ?? []);
  const completedTrackIds = CURRICULUM_TRACKS_GRAPH
    .filter(t => t.milestones.every(m => completedMilestoneSet.has(m.id)))
    .map(t => t.id);

  return (
    <aside className="w-64 shrink-0 flex flex-col border-r border-[var(--color-border)] bg-[var(--color-surface)] select-none">
      {/* Logo */}
      <div className="h-12 flex items-center gap-2.5 px-4 border-b border-[var(--color-border)] shrink-0">
        <div className="w-6 h-6 rounded-lg bg-[var(--color-primary)] flex items-center justify-center">
          <BookOpen size={13} className="text-white" />
        </div>
        <span className="text-sm font-semibold text-[var(--color-text)]">TutorAI</span>
        <span className="ml-auto text-[10px] uppercase font-mono px-1.5 py-0.5 rounded bg-[var(--color-primary-highlight)] text-[var(--color-primary)]">
          Local
        </span>
      </div>

      {/* Curriculum & Language Settings */}
      <div className="p-3 border-b border-[var(--color-border)] space-y-2.5 shrink-0">
        {/* Language Selector */}
        <div className="space-y-1">
          <label className="text-[11px] font-medium text-[var(--color-text-muted)]">Language</label>
          <div className="grid grid-cols-2 gap-1">
            {LANGUAGES.map(lang => (
              <button
                key={lang.id}
                onClick={() => onLanguageChange(lang.id)}
                className={cn(
                  "px-2 py-1 text-xs rounded-md border text-center transition-all duration-150 flex items-center justify-center gap-1",
                  language === lang.id
                    ? "border-[var(--color-primary)] bg-[var(--color-primary-highlight)] text-[var(--color-primary)] font-medium"
                    : "border-[var(--color-border)] text-[var(--color-text-muted)] hover:border-[var(--color-text-faint)] hover:text-[var(--color-text)]"
                )}
              >
                <Code2 size={11} className="shrink-0" />
                <span className="truncate">{lang.label}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Difficulty Selector */}
        <div className="space-y-1">
          <label className="text-[11px] font-medium text-[var(--color-text-muted)]">Difficulty</label>
          <div className="grid grid-cols-3 gap-1">
            {DIFFICULTIES.map(diff => (
              <button
                key={diff.id}
                onClick={() => onDifficultyChange(diff.id)}
                className={cn(
                  "px-2 py-1 text-xs rounded-md border text-center transition-all duration-150",
                  difficulty === diff.id
                    ? "border-[var(--color-primary)] bg-[var(--color-primary-highlight)] text-[var(--color-primary)] font-medium"
                    : "border-[var(--color-border)] text-[var(--color-text-muted)] hover:border-[var(--color-text-faint)] hover:text-[var(--color-text)]"
                )}
              >
                {diff.label}
              </button>
            ))}
          </div>
        </div>

        {/* Topic Selector / Custom Input */}
        <div className="space-y-1">
          <div className="flex items-center justify-between">
            <label className="text-[11px] font-medium text-[var(--color-text-muted)]">Active Topic</label>
            <button
              onClick={() => setIsEditingTopic(prev => !prev)}
              className="text-[10px] text-[var(--color-primary)] hover:underline"
            >
              {isEditingTopic ? "Presets" : "Custom"}
            </button>
          </div>

          {isEditingTopic ? (
            <form onSubmit={handleCustomTopicSubmit} className="flex gap-1">
              <input
                type="text"
                value={customTopic}
                onChange={e => setCustomTopic(e.target.value)}
                placeholder="e.g. Binary Search"
                className="w-full text-xs px-2 py-1 rounded-md border border-[var(--color-border)] bg-[var(--color-bg)] text-[var(--color-text)] focus:border-[var(--color-primary)] focus:outline-none"
              />
              <button
                type="submit"
                className="px-2 py-1 text-xs bg-[var(--color-primary)] text-white rounded-md shrink-0 font-medium"
              >
                <Check size={11} />
              </button>
            </form>
          ) : (
            <div className="relative">
              <select
                value={CURRICULUM_TRACKS_GRAPH.some(t => t.title === topic) ? topic : "custom"}
                onChange={e => {
                  if (e.target.value === "custom") {
                    setIsEditingTopic(true);
                  } else {
                    handleTopicSelect(e.target.value);
                  }
                }}
                className="w-full appearance-none text-xs px-2.5 py-1.5 rounded-md border border-[var(--color-border)] bg-[var(--color-surface-offset)] text-[var(--color-text)] truncate focus:border-[var(--color-primary)] focus:outline-none cursor-pointer pr-6"
              >
                {!CURRICULUM_TRACKS_GRAPH.some(t => t.title === topic) && (
                  <option value="custom">{topic} (Custom)</option>
                )}
                {CURRICULUM_TRACKS_GRAPH.map(t => (
                  <option key={t.id} value={t.title}>{t.title}</option>
                ))}
              </select>
              <ChevronDown size={12} className="absolute right-2 top-2.5 text-[var(--color-text-muted)] pointer-events-none" />
            </div>
          )}
        </div>
      </div>

      {/* Tabs: Pathways vs Skills */}
      <div className="flex border-b border-[var(--color-border)] px-3 pt-2 gap-3 bg-[var(--color-surface)] shrink-0">
        <button
          onClick={() => setActiveTab("pathways")}
          className={cn(
            "pb-2 text-xs font-medium border-b-2 transition-colors flex items-center gap-1.5",
            activeTab === "pathways"
              ? "border-[var(--color-primary)] text-[var(--color-primary)]"
              : "border-transparent text-[var(--color-text-muted)] hover:text-[var(--color-text)]"
          )}
        >
          <Compass size={13} />
          Pathways
        </button>
        <button
          onClick={() => setActiveTab("skills")}
          className={cn(
            "pb-2 text-xs font-medium border-b-2 transition-colors flex items-center gap-1.5",
            activeTab === "skills"
              ? "border-[var(--color-primary)] text-[var(--color-primary)]"
              : "border-transparent text-[var(--color-text-muted)] hover:text-[var(--color-text)]"
          )}
        >
          <Activity size={13} />
          Skills
          {learnerState.masteredConcepts.length > 0 && (
            <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-[var(--color-success-highlight)] text-[var(--color-success)] font-mono">
              {learnerState.masteredConcepts.length}
            </span>
          )}
        </button>
      </div>

      {/* Main Tab Body */}
      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        {activeTab === "pathways" ? (
          <div className="space-y-2">
            <div className="flex items-center justify-between text-[11px] font-medium text-[var(--color-text-muted)] mb-1">
              <span>Curriculum Tracks (8)</span>
              <span>{completedTrackIds.length}/{CURRICULUM_TRACKS_GRAPH.length} done</span>
            </div>

            {CURRICULUM_TRACKS_GRAPH.map(track => {
              const isExpanded = expandedTrackId === track.id;
              const isUnlocked = isTrackUnlocked(track.id, learnerState.masteredConcepts, completedTrackIds);
              const isCompleted = completedTrackIds.includes(track.id);
              const isActiveTrack = curriculumContext?.trackId === track.id || topic.toLowerCase() === track.title.toLowerCase();

              const prereqNames = track.prerequisites
                .map(pid => CURRICULUM_TRACKS_GRAPH.find(t => t.id === pid)?.title ?? pid)
                .join(", ");

              return (
                <div
                  key={track.id}
                  className={cn(
                    "rounded-md border transition-all overflow-hidden",
                    isActiveTrack
                      ? "border-[var(--color-primary)] bg-[var(--color-surface-offset)]"
                      : "border-[var(--color-border)] bg-[var(--color-surface)]"
                  )}
                >
                  {/* Track header */}
                  <button
                    type="button"
                    onClick={() => setExpandedTrackId(isExpanded ? null : track.id)}
                    className="w-full text-left px-2.5 py-2 flex items-center justify-between gap-1.5 hover:bg-[var(--color-surface-hover)] transition-colors"
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      {isCompleted ? (
                        <CheckCircle2 size={13} className="text-[var(--color-success)] shrink-0" />
                      ) : !isUnlocked ? (
                        <Lock size={12} className="text-[var(--color-text-faint)] shrink-0" />
                      ) : (
                        <BookOpen size={12} className={cn("shrink-0", isActiveTrack ? "text-[var(--color-primary)]" : "text-[var(--color-text-muted)]")} />
                      )}
                      <span className={cn(
                        "text-xs font-medium truncate",
                        isActiveTrack ? "text-[var(--color-primary)]" : "text-[var(--color-text)]"
                      )}>
                        {track.title}
                      </span>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <span className="text-[10px] px-1 py-0.2 rounded bg-[var(--color-surface-hover)] text-[var(--color-text-faint)] uppercase">
                        {track.difficulty.slice(0, 3)}
                      </span>
                      {isExpanded ? <ChevronDown size={12} className="text-[var(--color-text-muted)]" /> : <ChevronRight size={12} className="text-[var(--color-text-muted)]" />}
                    </div>
                  </button>

                  {/* Expanded Track Milestones */}
                  {isExpanded && (
                    <div className="px-2.5 pb-2.5 pt-1 space-y-2 border-t border-[var(--color-border)] text-xs">
                      <p className="text-[11px] text-[var(--color-text-muted)] leading-relaxed">
                        {track.description}
                      </p>

                      {!isUnlocked && (
                        <div className="flex items-center gap-1 text-[10px] text-[var(--color-warning)] bg-[var(--color-warning-highlight)] px-2 py-1 rounded">
                          <Lock size={10} className="shrink-0" />
                          <span>Prerequisites: {prereqNames}</span>
                        </div>
                      )}

                      <div className="space-y-1.5 pt-1">
                        {track.milestones.map((m, idx) => {
                          const isMilestoneActive = curriculumContext?.currentMilestoneId === m.id;
                          const isMilestoneDone = completedMilestoneSet.has(m.id);

                          return (
                            <div
                              key={m.id}
                              className={cn(
                                "p-2 rounded border transition-all space-y-1.5",
                                isMilestoneActive
                                  ? "border-[var(--color-primary)] bg-[var(--color-primary-highlight)]"
                                  : isMilestoneDone
                                  ? "border-[var(--color-success)] bg-[var(--color-success-highlight)]"
                                  : "border-[var(--color-border)] bg-[var(--color-bg)]"
                              )}
                            >
                              <div className="flex items-start justify-between gap-1">
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5">
                                    <span className="text-[10px] font-mono text-[var(--color-text-faint)]">
                                      #{idx + 1}
                                    </span>
                                    <span className="text-[11px] font-medium text-[var(--color-text)] truncate">
                                      {m.title}
                                    </span>
                                  </div>
                                </div>
                                {isMilestoneActive ? (
                                  <span className="text-[9px] px-1 py-0.2 rounded bg-[var(--color-primary)] text-white shrink-0 font-medium">
                                    Active
                                  </span>
                                ) : isMilestoneDone ? (
                                  <Check size={11} className="text-[var(--color-success)] shrink-0" />
                                ) : null}
                              </div>

                              <p className="text-[10px] text-[var(--color-text-muted)] line-clamp-2">
                                {m.description}
                              </p>

                              <div className="flex flex-wrap gap-1">
                                {m.keyConcepts.map(kc => (
                                  <span
                                    key={kc}
                                    className="text-[9px] px-1.5 py-0.2 rounded bg-[var(--color-surface)] text-[var(--color-text-muted)] border border-[var(--color-border)]"
                                  >
                                    {kc}
                                  </span>
                                ))}
                              </div>

                              <button
                                type="button"
                                onClick={() => {
                                  onTopicChange(track.title);
                                  onSelectMilestone?.(track, m);
                                }}
                                className="w-full mt-1 flex items-center justify-center gap-1 text-[10px] py-1 px-2 rounded bg-[var(--color-surface-hover)] hover:bg-[var(--color-primary)] hover:text-white text-[var(--color-text)] transition-colors font-medium cursor-pointer"
                              >
                                <span>{isMilestoneActive ? "Continue Milestone" : "Start Milestone"}</span>
                                <ArrowRight size={10} />
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          /* Skills / Learner State Tab */
          <div className="space-y-3">
            <p className="text-xs font-semibold text-[var(--color-text-muted)] uppercase tracking-wider">Learner State</p>
            <SkillBar label="Skill" value={learnerState.estimatedSkill} colorClass="bg-[var(--color-primary)]" />
            <SkillBar label="Mastery" value={learnerState.mastery} colorClass="bg-[var(--color-success)]" />
            <SkillBar label="Confusion" value={learnerState.confusion} colorClass="bg-[var(--color-warning)]" />
            <SkillBar label="Frustration" value={learnerState.frustration} colorClass="bg-[var(--color-error)]" />

            {learnerState.masteredConcepts.length > 0 && (
              <div className="pt-2">
                <div className="flex items-center gap-1 text-[11px] font-medium text-[var(--color-text-muted)] mb-1.5">
                  <Sparkles size={11} className="text-[var(--color-success)]" />
                  <span>Mastered Concepts ({learnerState.masteredConcepts.length})</span>
                </div>
                <div className="flex flex-wrap gap-1">
                  {learnerState.masteredConcepts.map(c => (
                    <button
                      key={c}
                      onClick={() => onAskAboutConcept?.(`Can we review or expand on my understanding of ${c}?`)}
                      title="Click to explore this concept further with Sage"
                      className="text-[10px] px-2 py-0.5 rounded-full bg-[var(--color-success-highlight)] text-[var(--color-success)] border border-transparent hover:border-[var(--color-success)] transition-all cursor-pointer text-left"
                    >
                      ✓ {c}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {learnerState.misconceptions.length > 0 && (
              <div className="pt-2">
                <div className="flex items-center gap-1 text-[11px] font-medium text-[var(--color-text-muted)] mb-1.5">
                  <HelpCircle size={11} className="text-[var(--color-warning)]" />
                  <span>To Clarify ({learnerState.misconceptions.length})</span>
                </div>
                <div className="flex flex-wrap gap-1">
                  {learnerState.misconceptions.map(c => (
                    <button
                      key={c}
                      onClick={() => onAskAboutConcept?.(`Can you help me understand why "${c}" is a misconception and how to think about it correctly?`)}
                      title="Click to ask the tutor to clarify this misconception"
                      className="text-[10px] px-2 py-0.5 rounded-full bg-[var(--color-warning-highlight)] text-[var(--color-warning)] border border-transparent hover:border-[var(--color-warning)] transition-all cursor-pointer text-left"
                    >
                      ? {c}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Footer */}
      <div className="p-3 border-t border-[var(--color-border)] space-y-2 shrink-0">
        <div className="flex items-center justify-between">
          <div
            className={cn(
              "flex items-center gap-1.5 text-xs font-medium truncate max-w-[170px]",
              lmStatus === "online" ? "text-[var(--color-success)]" : "text-[var(--color-error)]"
            )}
            title={`${llmInfo.provider === "openrouter" ? "OpenRouter" : llmInfo.provider === "custom" ? "Custom API" : "LM Studio"} (${llmInfo.model})`}
          >
            {lmStatus === "online" ? <Wifi size={13} className="shrink-0" /> : <WifiOff size={13} className="shrink-0" />}
            <span className="truncate">
              {llmInfo.provider === "openrouter"
                ? `OpenRouter (${llmInfo.model.split("/").pop()})`
                : llmInfo.provider === "custom"
                ? `API (${llmInfo.model})`
                : "LM Studio"}
            </span>
          </div>

          <button
            type="button"
            onClick={() => setIsSettingsOpen(true)}
            className="p-1 rounded-md text-[var(--color-text-faint)] hover:text-[var(--color-text)] hover:bg-[var(--color-surface-offset)] transition-colors"
            title="Model & API Provider Settings"
            aria-label="Settings"
          >
            <Settings size={13} />
          </button>
        </div>

        <Button variant="ghost" size="sm" onClick={onReset} className="w-full justify-start gap-1.5 text-[var(--color-text-muted)] hover:text-[var(--color-text)]">
          <RotateCcw size={12} /> New session
        </Button>
      </div>

      <SettingsModal
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        onSaved={cfg => {
          setLlmInfo({ provider: cfg.provider, model: cfg.model });
          onSettingsSaved?.();
        }}
      />
    </aside>
  );
}
