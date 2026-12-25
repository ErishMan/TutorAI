"use client";
import { useState, useRef, KeyboardEvent } from "react";
import { Send, Code2, X, ChevronUp, ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/utils";

interface ChatInputProps {
  onSend:       (message: string, codeSnippet?: string) => void;
  isLoading:    boolean;
  disabled?:    boolean;
  placeholder?: string;
  language?:    string;
}

export function ChatInput({ onSend, isLoading, disabled, placeholder, language = "code" }: ChatInputProps) {
  const [value, setValue] = useState("");
  const [codeSnippet, setCodeSnippet] = useState("");
  const [showCodeInput, setShowCodeInput] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const codeTextareaRef = useRef<HTMLTextAreaElement>(null);

  const handleSend = () => {
    const trimmedMessage = value.trim();
    const trimmedCode = codeSnippet.trim();
    if ((!trimmedMessage && !trimmedCode) || isLoading) return;

    // If message is empty but code is provided, provide a polite default inquiry
    const finalMessage = trimmedMessage || "Here is my code for review:";
    onSend(finalMessage, trimmedCode || undefined);
    setValue("");
    setCodeSnippet("");
    setShowCodeInput(false);
    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    // Ignore Enter while IME composition is in progress
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      handleSend();
    }
  };

  const handleCodeKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    // Handle tab key indentation inside code snippet editor
    if (e.key === "Tab") {
      e.preventDefault();
      const target = e.currentTarget;
      const start = target.selectionStart;
      const end = target.selectionEnd;
      const updated = codeSnippet.substring(0, start) + "  " + codeSnippet.substring(end);
      setCodeSnippet(updated);
      setTimeout(() => {
        target.selectionStart = target.selectionEnd = start + 2;
      }, 0);
    }
  };

  const handleInput = () => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  };

  return (
    <div className={cn(
      "border-t border-[var(--color-border)] bg-[var(--color-surface)] flex flex-col",
      disabled && "opacity-60 pointer-events-none"
    )}>
      {/* Code Snippet Drawer */}
      {showCodeInput && (
        <div className="p-3 pb-0 border-b border-[var(--color-border)] bg-[var(--color-surface-offset)]/50">
          <div className="flex items-center justify-between mb-1.5 px-1">
            <div className="flex items-center gap-1.5 text-xs font-mono text-[var(--color-primary)] font-medium">
              <Code2 size={13} />
              <span>Attached Code ({language})</span>
            </div>
            <button
              onClick={() => setShowCodeInput(false)}
              className="text-[var(--color-text-faint)] hover:text-[var(--color-text)] transition-colors p-0.5 rounded"
              aria-label="Close code snippet"
            >
              <X size={13} />
            </button>
          </div>
          <textarea
            ref={codeTextareaRef}
            value={codeSnippet}
            onChange={e => setCodeSnippet(e.target.value)}
            onKeyDown={handleCodeKeyDown}
            placeholder={`// Paste or type your ${language} code here...`}
            rows={4}
            className="w-full resize-y font-mono text-xs p-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)] text-[var(--color-text)] placeholder:text-[var(--color-text-faint)] focus:border-[var(--color-primary)] focus:outline-none min-h-[80px] max-h-[220px]"
          />
        </div>
      )}

      {/* Main Message Input Bar */}
      <div className="flex items-end gap-2 p-3">
        {/* Toggle Code Snippet Button */}
        <button
          onClick={() => {
            setShowCodeInput(prev => !prev);
            if (!showCodeInput) {
              setTimeout(() => codeTextareaRef.current?.focus(), 50);
            }
          }}
          className={cn(
            "h-[42px] px-2.5 rounded-xl border flex items-center gap-1 text-xs transition-all duration-150 shrink-0",
            showCodeInput || codeSnippet.trim()
              ? "border-[var(--color-primary)] bg-[var(--color-primary-highlight)] text-[var(--color-primary)] font-medium"
              : "border-[var(--color-border)] bg-[var(--color-bg)] text-[var(--color-text-muted)] hover:text-[var(--color-text)] hover:border-[var(--color-text-faint)]"
          )}
          title={showCodeInput ? "Hide code snippet" : "Attach code to your question"}
          aria-label="Toggle code snippet"
        >
          <Code2 size={15} />
          {codeSnippet.trim() && (
            <span className="w-1.5 h-1.5 rounded-full bg-[var(--color-primary)] shrink-0" />
          )}
        </button>

        {/* Message Textarea */}
        <div className="flex-1 relative rounded-xl border border-[var(--color-border)] bg-[var(--color-bg)] focus-within:border-[var(--color-primary)] transition-colors duration-150">
          <textarea
            ref={textareaRef}
            value={value}
            onChange={e => { setValue(e.target.value); handleInput(); }}
            onKeyDown={handleKeyDown}
            rows={1}
            placeholder={placeholder ?? "Ask a question, request a concept explanation, or chat…"}
            className="w-full resize-none bg-transparent px-4 py-2.5 text-sm text-[var(--color-text)] placeholder:text-[var(--color-text-faint)] focus:outline-none min-h-[42px] max-h-[180px]"
          />
          <div className="absolute right-2 bottom-1.5 flex items-center gap-1 text-[var(--color-text-faint)] pointer-events-none">
            <span className="text-[10px]">Shift+Enter for newline</span>
          </div>
        </div>

        {/* Send Button */}
        <Button
          variant="primary"
          size="md"
          onClick={handleSend}
          disabled={(!value.trim() && !codeSnippet.trim()) || isLoading}
          loading={isLoading}
          className="shrink-0 rounded-xl h-[42px]"
          aria-label="Send message"
        >
          <Send size={15} />
        </Button>
      </div>
    </div>
  );
}