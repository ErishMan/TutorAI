"use client";
import { useState } from "react";
import { motion } from "motion/react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeSanitize, { defaultSchema } from "rehype-sanitize";
import { ConversationMessage, Language } from "@/types";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { modeColor, modeLabel, formatRuntime } from "@/lib/utils";
import { cn } from "@/lib/utils";
import { CheckCircle2, XCircle, Clock, Copy, Check, RotateCcw, Pencil, Code2 } from "lucide-react";

const sanitizeSchema = {
  ...defaultSchema,
  attributes: {
    ...defaultSchema.attributes,
    // Allow GFM task lists + tables + links with safe protocols
    input:  [["type", "checkbox"], "checked", "disabled"],
    th:     ["align"],
    td:     ["align"],
    a:      [...(defaultSchema.attributes?.a ?? []), "target", "rel"],
  },
  protocols: {
    ...(defaultSchema.protocols ?? {}),
    a: ["http", "https", "mailto"],
  },
  clobberPrefix: "sanitized-",
  clobber: ["name", "id"],
};

interface MessageBubbleProps {
  message:      ConversationMessage;
  /** Only passed to the last assistant message — shows the action bar */
  onRetry?:     () => void;
  /** Handlers for user message edit & retry */
  onEditUser?:  (messageId: string, newContent: string, newCodeSource?: string, newCodeLanguage?: Language) => void;
  onRetryUser?: (messageId: string) => void;
  isLoading?:   boolean;
}

export function MessageBubble({ message, onRetry, onEditUser, onRetryUser, isLoading }: MessageBubbleProps) {
  const isUser   = message.role === "user";
  const showAssistantBar = !isUser && onRetry !== undefined;

  const [hovered,      setHovered]      = useState(false);
  const [copied,       setCopied]       = useState(false);
  const [isEditing,    setIsEditing]    = useState(false);
  const [editContent,  setEditContent]  = useState(message.content);
  const [editCode,     setEditCode]     = useState(message.code?.source ?? "");
  const [showEditCode, setShowEditCode] = useState(Boolean(message.code?.source));

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(message.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch { /* clipboard blocked */ }
  };

  const handleSaveEdit = () => {
    const trimmedMsg = editContent.trim();
    const trimmedCode = editCode.trim();
    if ((!trimmedMsg && !trimmedCode) || isLoading) return;
    setIsEditing(false);
    onEditUser?.(
      message.id,
      trimmedMsg || "Here is my updated prompt:",
      trimmedCode || undefined,
      message.code?.language
    );
  };

  const handleCancelEdit = () => {
    setIsEditing(false);
    setEditContent(message.content);
    setEditCode(message.code?.source ?? "");
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ type: "spring", damping: 30, stiffness: 250 }}
      className={cn("flex gap-3", isUser ? "flex-row-reverse" : "flex-row")}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      {/* Avatar */}
      <div className={cn(
        "w-7 h-7 rounded-full shrink-0 flex items-center justify-center text-xs font-semibold mt-0.5",
        isUser
          ? "bg-[var(--color-surface-dynamic)] text-[var(--color-text-muted)]"
          : "bg-[var(--color-primary)] text-white"
      )}>
        {isUser ? "U" : "T"}
      </div>

      <div className={cn("flex flex-col gap-1 max-w-[82%]", isUser && "items-end")}>
        {/* Mode badge — assistant only */}
        {!isUser && (
          <Badge className={cn("self-start text-[10px]", modeColor(message.mode))}>
            {modeLabel(message.mode)}
          </Badge>
        )}

        {/* Bubble or Inline Editor */}
        {isEditing ? (
          <div className="w-full min-w-[280px] sm:min-w-[360px] max-w-[540px] rounded-xl border border-[var(--color-primary)] bg-[var(--color-surface)] p-3 shadow-md space-y-2 text-sm">
            <div className="flex items-center justify-between text-xs font-medium text-[var(--color-primary)]">
              <span>Edit Prompt</span>
              <button
                type="button"
                onClick={() => setShowEditCode(v => !v)}
                className="flex items-center gap-1 text-[11px] text-[var(--color-text-muted)] hover:text-[var(--color-primary)] transition-colors"
              >
                <Code2 size={12} />
                <span>{showEditCode ? "Hide Code" : "Attach Code"}</span>
              </button>
            </div>
            <textarea
              value={editContent}
              onChange={e => setEditContent(e.target.value)}
              onKeyDown={e => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  handleSaveEdit();
                } else if (e.key === "Escape") {
                  handleCancelEdit();
                }
              }}
              rows={3}
              className="w-full resize-none rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)] p-2.5 text-xs text-[var(--color-text)] focus:border-[var(--color-primary)] focus:outline-none"
              autoFocus
            />
            {showEditCode && (
              <textarea
                value={editCode}
                onChange={e => setEditCode(e.target.value)}
                placeholder={`// Attached code (${message.code?.language ?? "python"})...`}
                rows={4}
                className="w-full font-mono text-xs p-2.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)] text-[var(--color-text)] focus:border-[var(--color-primary)] focus:outline-none"
              />
            )}
            <div className="flex items-center justify-end gap-2 pt-1">
              <Button variant="ghost" size="sm" onClick={handleCancelEdit}>
                Cancel
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={handleSaveEdit}
                disabled={(!editContent.trim() && !editCode.trim()) || isLoading}
                loading={isLoading}
              >
                Save & Send
              </Button>
            </div>
          </div>
        ) : (
          <div className={cn(
            "rounded-xl px-4 py-3 text-sm leading-relaxed",
            isUser
              ? "bg-[var(--color-primary)] text-[var(--color-text-inverse)] rounded-tr-sm"
              : "bg-[var(--color-surface)] border border-[var(--color-border)] text-[var(--color-text)] rounded-tl-sm"
          )}>
            {isUser ? (
              <p className="whitespace-pre-wrap">{message.content}</p>
            ) : (
              <div className="prose prose-sm max-w-none [&_code]:font-mono [&_code]:text-xs [&_pre]:bg-[var(--color-surface-offset)] [&_pre]:rounded-lg [&_pre]:p-3 [&_p]:text-[var(--color-text)] [&_strong]:text-[var(--color-text)] [&_li]:text-[var(--color-text)]">
                <ReactMarkdown
                  remarkPlugins={[remarkGfm]}
                  rehypePlugins={[[rehypeSanitize, sanitizeSchema]]}
                  components={{
                    a: (props) => <a {...props} rel="noopener noreferrer" />,
                  }}
                >
                  {message.content}
                </ReactMarkdown>
              </div>
            )}
          </div>
        )}

        {/* Code attachment display for user message */}
        {!isEditing && isUser && message.code?.source && (
          <div className="w-full mt-1 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-offset)] overflow-hidden text-xs font-mono">
            <div className="px-3 py-1 bg-[var(--color-surface)] border-b border-[var(--color-border)] text-[10px] text-[var(--color-text-faint)] flex items-center justify-between">
              <span>Attached {message.code.language} code</span>
            </div>
            <pre className="px-3 py-2 text-[var(--color-text)] whitespace-pre-wrap break-words max-h-36 overflow-y-auto">
              {message.code.source}
            </pre>
          </div>
        )}

        {/* Code submission result */}
        {message.code?.result && (
          <div className="w-full mt-1 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-offset)] overflow-hidden text-xs font-mono">
            <div className="flex items-center justify-between px-3 py-1.5 border-b border-[var(--color-border)]">
              <div className="flex items-center gap-2">
                {message.code.result.exitCode === 0
                  ? <CheckCircle2 size={12} className="text-[var(--color-success)]" />
                  : <XCircle     size={12} className="text-[var(--color-error)]" />
                }
                <span className="text-[var(--color-text-muted)]">
                  {message.code.result.exitCode === 0 ? "Ran successfully" : "Error"}
                </span>
              </div>
              <div className="flex items-center gap-1 text-[var(--color-text-faint)]">
                <Clock size={10} />
                {formatRuntime(message.code.result.runtimeMs)}
              </div>
            </div>
            {message.code.result.stdout && (
              <pre className="px-3 py-2 text-[var(--color-text)] whitespace-pre-wrap break-words max-h-40 overflow-y-auto">
                {message.code.result.stdout}
              </pre>
            )}
            {message.code.result.stderr && (
              <pre className="px-3 py-2 text-[var(--color-error)] whitespace-pre-wrap break-words max-h-32 overflow-y-auto border-t border-[var(--color-border)]">
                {message.code.result.stderr}
              </pre>
            )}
          </div>
        )}

        {/* Timestamp + action bar */}
        {!isEditing && (
          <div className="flex items-center gap-2 px-1">
            <span className="text-[10px] text-[var(--color-text-faint)]">
              {new Date(message.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
            </span>

            {/* Assistant action buttons — visible on hover */}
            {showAssistantBar && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: hovered ? 1 : 0 }}
                transition={{ duration: 0.15 }}
                className="flex items-center gap-1"
              >
                <button
                  onClick={handleCopy}
                  title="Copy message"
                  className="p-1 rounded text-[var(--color-text-faint)] hover:text-[var(--color-text)] hover:bg-[var(--color-surface-offset)] transition-colors"
                >
                  {copied ? <Check size={12} className="text-[var(--color-success)]" /> : <Copy size={12} />}
                </button>

                <button
                  onClick={onRetry}
                  disabled={isLoading}
                  title="Retry — regenerate this response"
                  className="p-1 rounded text-[var(--color-text-faint)] hover:text-[var(--color-text)] hover:bg-[var(--color-surface-offset)] transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <RotateCcw size={12} className={isLoading ? "animate-spin" : ""} />
                </button>
              </motion.div>
            )}

            {/* User action buttons: Copy, Edit, Retry */}
            {isUser && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: hovered ? 1 : 0 }}
                transition={{ duration: 0.15 }}
                className="flex items-center gap-1"
              >
                <button
                  onClick={handleCopy}
                  title="Copy prompt"
                  className="p-1 rounded text-[var(--color-text-faint)] hover:text-[var(--color-text)] hover:bg-[var(--color-surface-offset)] transition-colors"
                >
                  {copied ? <Check size={12} className="text-[var(--color-success)]" /> : <Copy size={12} />}
                </button>

                {onEditUser && (
                  <button
                    onClick={() => setIsEditing(true)}
                    disabled={isLoading}
                    title="Edit prompt and resubmit"
                    className="p-1 rounded text-[var(--color-text-faint)] hover:text-[var(--color-text)] hover:bg-[var(--color-surface-offset)] transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    <Pencil size={12} />
                  </button>
                )}

                {onRetryUser && (
                  <button
                    onClick={() => onRetryUser(message.id)}
                    disabled={isLoading}
                    title="Retry this prompt"
                    className="p-1 rounded text-[var(--color-text-faint)] hover:text-[var(--color-text)] hover:bg-[var(--color-surface-offset)] transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    <RotateCcw size={12} className={isLoading ? "animate-spin" : ""} />
                  </button>
                )}
              </motion.div>
            )}
          </div>
        )}
      </div>
    </motion.div>
  );
}