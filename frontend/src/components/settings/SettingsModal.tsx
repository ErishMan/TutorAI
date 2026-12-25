"use client";
import { useState, useEffect } from "react";
import { X, Eye, EyeOff, CheckCircle2, AlertCircle, Sparkles, Server, Globe, Cpu } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { LLMConfig, LLMProvider } from "@/types";
import { getLlmConfig, updateLlmConfig, testLlmConfig } from "@/lib/api";
import { cn } from "@/lib/utils";

interface SettingsModalProps {
  isOpen:   boolean;
  onClose:  () => void;
  onSaved?: (config: LLMConfig) => void;
}

const OPENROUTER_PRESETS = [
  { id: "meta-llama/llama-3.3-70b-instruct", label: "Llama 3.3 70B", desc: "Recommended • Intelligent & balanced" },
  { id: "deepseek/deepseek-r1",              label: "DeepSeek R1",  desc: "Deep reasoning & math" },
  { id: "anthropic/claude-3.5-sonnet",      label: "Claude 3.5 Sonnet", desc: "Top-tier coding & pedagogical reasoning" },
  { id: "openai/gpt-4o-mini",               label: "GPT-4o Mini",  desc: "High speed & low cost" },
  { id: "qwen/qwen-2.5-coder-32b-instruct", label: "Qwen 2.5 Coder 32B", desc: "Coding specialist" },
];

export function SettingsModal({ isOpen, onClose, onSaved }: SettingsModalProps) {
  const [provider, setProvider]       = useState<LLMProvider>("openrouter");
  const [baseUrl, setBaseUrl]         = useState("https://openrouter.ai/api/v1");
  const [apiKey, setApiKey]           = useState("");
  const [model, setModel]             = useState("meta-llama/llama-3.3-70b-instruct");
  const [showKey, setShowKey]         = useState(false);
  const [hasStoredKey, setHasStoredKey] = useState(false);
  const [keyPreview, setKeyPreview]   = useState("");
  const [removeKey, setRemoveKey]     = useState(false);

  const [isLoading, setIsLoading]     = useState(false);
  const [isTesting, setIsTesting]     = useState(false);
  const [testResult, setTestResult]   = useState<{ ok: boolean; message: string } | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setTestResult(null);
    setRemoveKey(false);
    getLlmConfig()
      .then(cfg => {
        setProvider(cfg.provider);
        setBaseUrl(cfg.baseUrl);
        setModel(cfg.model);
        setHasStoredKey(Boolean(cfg.hasApiKey));
        setKeyPreview(cfg.apiKeyPreview ?? "");
        setApiKey("");
      })
      .catch(err => console.error("Failed to load LLM config:", err));
  }, [isOpen]);

  const handleProviderSelect = (selected: LLMProvider) => {
    setProvider(selected);
    setTestResult(null);
    if (selected === "openrouter") {
      setBaseUrl("https://openrouter.ai/api/v1");
      if (!model || model === "local-model") {
        setModel("meta-llama/llama-3.3-70b-instruct");
      }
    } else if (selected === "lmstudio") {
      setBaseUrl("http://localhost:1234/v1");
      setModel("local-model");
    }
  };

  const handleTest = async () => {
    setIsTesting(true);
    setTestResult(null);
    try {
      const res = await testLlmConfig({
        provider,
        baseUrl,
        apiKey: apiKey.trim() || undefined,
        model: model.trim(),
      });
      if (res.ok) {
        setTestResult({ ok: true, message: `Connected to ${provider === "openrouter" ? "OpenRouter" : "endpoint"} successfully!` });
      } else {
        setTestResult({ ok: false, message: res.error || "Connection test failed." });
      }
    } catch (err: any) {
      setTestResult({ ok: false, message: err.message || "Network request failed." });
    } finally {
      setIsTesting(false);
    }
  };

  const handleSave = async () => {
    setIsLoading(true);
    try {
      const updated = await updateLlmConfig({
        provider,
        baseUrl: baseUrl.trim(),
        apiKey: removeKey ? "" : (apiKey.trim() || undefined),
        clearApiKey: removeKey,
        model: model.trim(),
      });
      onSaved?.(updated);
      onClose();
    } catch (err: any) {
      setTestResult({ ok: false, message: err.message || "Failed to save configuration." });
    } finally {
      setIsLoading(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-150">
      <div className="relative w-full max-w-lg rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[var(--color-border)] bg-[var(--color-surface-offset)]/40">
          <div>
            <h2 className="text-base font-semibold text-[var(--color-text)] flex items-center gap-2">
              <Sparkles size={16} className="text-[var(--color-primary)]" />
              <span>Model & API Provider Settings</span>
            </h2>
            <p className="text-xs text-[var(--color-text-muted)] mt-0.5">
              Choose between cloud inference (OpenRouter) and local models (LM Studio).
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded-lg text-[var(--color-text-faint)] hover:text-[var(--color-text)] hover:bg-[var(--color-surface-offset)] transition-colors"
            aria-label="Close"
          >
            <X size={18} />
          </button>
        </div>

        {/* Content */}
        <div className="p-6 overflow-y-auto space-y-5 text-sm">
          {/* Provider Tabs */}
          <div>
            <label className="block text-xs font-medium text-[var(--color-text-muted)] mb-2 uppercase tracking-wider">
              Provider Mode
            </label>
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => handleProviderSelect("openrouter")}
                className={cn(
                  "flex flex-col items-center gap-1.5 p-3 rounded-xl border text-xs font-medium transition-all",
                  provider === "openrouter"
                    ? "border-[var(--color-primary)] bg-[var(--color-primary-highlight)] text-[var(--color-primary)] shadow-sm"
                    : "border-[var(--color-border)] bg-[var(--color-bg)] text-[var(--color-text-muted)] hover:text-[var(--color-text)]"
                )}
              >
                <Globe size={18} />
                <span>OpenRouter</span>
                <span className="text-[10px] opacity-75">Cloud AI</span>
              </button>

              <button
                type="button"
                onClick={() => handleProviderSelect("lmstudio")}
                className={cn(
                  "flex flex-col items-center gap-1.5 p-3 rounded-xl border text-xs font-medium transition-all",
                  provider === "lmstudio"
                    ? "border-[var(--color-primary)] bg-[var(--color-primary-highlight)] text-[var(--color-primary)] shadow-sm"
                    : "border-[var(--color-border)] bg-[var(--color-bg)] text-[var(--color-text-muted)] hover:text-[var(--color-text)]"
                )}
              >
                <Server size={18} />
                <span>LM Studio</span>
                <span className="text-[10px] opacity-75">Local & Free</span>
              </button>

              <button
                type="button"
                onClick={() => handleProviderSelect("custom")}
                className={cn(
                  "flex flex-col items-center gap-1.5 p-3 rounded-xl border text-xs font-medium transition-all",
                  provider === "custom"
                    ? "border-[var(--color-primary)] bg-[var(--color-primary-highlight)] text-[var(--color-primary)] shadow-sm"
                    : "border-[var(--color-border)] bg-[var(--color-bg)] text-[var(--color-text-muted)] hover:text-[var(--color-text)]"
                )}
              >
                <Cpu size={18} />
                <span>Custom</span>
                <span className="text-[10px] opacity-75">Ollama / vLLM</span>
              </button>
            </div>
          </div>

          {/* OpenRouter specific fields */}
          {provider === "openrouter" && (
            <div className="space-y-4">
              {/* API Key */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-medium text-[var(--color-text)]">
                    OpenRouter API Key
                  </label>
                  <div className="flex items-center gap-2">
                    {hasStoredKey && !removeKey && (
                      <>
                        <span className="text-[10px] text-[var(--color-success)] font-medium">
                          ✓ Active key configured ({keyPreview})
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setRemoveKey(true);
                            setApiKey("");
                          }}
                          className="text-[10px] text-[var(--color-error)] hover:underline font-medium cursor-pointer"
                        >
                          Remove key
                        </button>
                      </>
                    )}
                    {hasStoredKey && removeKey && (
                      <span className="text-[10px] text-[var(--color-error)] font-medium">
                        Key will be removed on save
                        <button
                          type="button"
                          onClick={() => setRemoveKey(false)}
                          className="ml-1.5 text-[var(--color-text-muted)] hover:underline cursor-pointer"
                        >
                          (undo)
                        </button>
                      </span>
                    )}
                  </div>
                </div>
                <div className="relative">
                  <input
                    type={showKey ? "text" : "password"}
                    value={apiKey}
                    onChange={e => {
                      setApiKey(e.target.value);
                      if (removeKey) setRemoveKey(false);
                    }}
                    placeholder={
                      removeKey
                        ? "Key marked for removal. Paste a new key to replace instead..."
                        : hasStoredKey
                        ? "Leave blank to keep current key, or paste new key..."
                        : "sk-or-v1-..."
                    }
                    className="w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-bg)] px-3.5 py-2.5 text-xs text-[var(--color-text)] placeholder:text-[var(--color-text-faint)] focus:border-[var(--color-primary)] focus:outline-none pr-10"
                  />
                  <button
                    type="button"
                    onClick={() => setShowKey(v => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--color-text-faint)] hover:text-[var(--color-text)] transition-colors"
                  >
                    {showKey ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>
                <p className="text-[11px] text-[var(--color-text-muted)] mt-1">
                  Get an API key from <a href="https://openrouter.ai/keys" target="_blank" rel="noopener noreferrer" className="text-[var(--color-primary)] underline">openrouter.ai/keys</a>.
                </p>
              </div>

              {/* Model selection presets */}
              <div>
                <label className="block text-xs font-medium text-[var(--color-text)] mb-1.5">
                  Choose Model
                </label>
                <div className="grid grid-cols-1 gap-1.5 mb-2">
                  {OPENROUTER_PRESETS.map(preset => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => setModel(preset.id)}
                      className={cn(
                        "flex items-center justify-between p-2.5 rounded-lg border text-left text-xs transition-colors",
                        model === preset.id
                          ? "border-[var(--color-primary)] bg-[var(--color-primary-highlight)]/60 text-[var(--color-primary)] font-medium"
                          : "border-[var(--color-border)] bg-[var(--color-bg)] text-[var(--color-text)] hover:border-[var(--color-primary)]/50"
                      )}
                    >
                      <span className="font-mono">{preset.label}</span>
                      <span className="text-[11px] text-[var(--color-text-muted)]">{preset.desc}</span>
                    </button>
                  ))}
                </div>

                {/* Custom Model slug input */}
                <div className="mt-2">
                  <span className="text-[11px] text-[var(--color-text-muted)] block mb-1">
                    Or specify any OpenRouter model slug:
                  </span>
                  <input
                    type="text"
                    value={model}
                    onChange={e => setModel(e.target.value)}
                    placeholder="e.g. meta-llama/llama-3.3-70b-instruct"
                    className="w-full font-mono text-xs rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-2 text-[var(--color-text)] focus:border-[var(--color-primary)] focus:outline-none"
                  />
                </div>
              </div>
            </div>
          )}

          {/* LM Studio specific fields */}
          {provider === "lmstudio" && (
            <div className="space-y-3">
              <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-offset)]/50 p-3.5 text-xs text-[var(--color-text-muted)] space-y-1">
                <p className="font-medium text-[var(--color-text)]">Local Offline Execution</p>
                <p>
                  Ensure LM Studio is open on your Mac with an instruction-tuned model loaded and the Local Server started on port 1234.
                </p>
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--color-text)] mb-1">
                  Local Server URL
                </label>
                <input
                  type="text"
                  value={baseUrl}
                  onChange={e => setBaseUrl(e.target.value)}
                  placeholder="http://localhost:1234/v1"
                  className="w-full font-mono text-xs rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-2 text-[var(--color-text)] focus:border-[var(--color-primary)] focus:outline-none"
                />
              </div>
            </div>
          )}

          {/* Custom Endpoint fields */}
          {provider === "custom" && (
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-[var(--color-text)] mb-1">
                  Endpoint Base URL
                </label>
                <input
                  type="text"
                  value={baseUrl}
                  onChange={e => setBaseUrl(e.target.value)}
                  placeholder="http://localhost:11434/v1"
                  className="w-full font-mono text-xs rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-2 text-[var(--color-text)] focus:border-[var(--color-primary)] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--color-text)] mb-1">
                  API Key (optional)
                </label>
                <input
                  type="password"
                  value={apiKey}
                  onChange={e => setApiKey(e.target.value)}
                  placeholder="Bearer token or API key if required"
                  className="w-full text-xs rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-2 text-[var(--color-text)] focus:border-[var(--color-primary)] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--color-text)] mb-1">
                  Model Identifier
                </label>
                <input
                  type="text"
                  value={model}
                  onChange={e => setModel(e.target.value)}
                  placeholder="model name"
                  className="w-full font-mono text-xs rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-2 text-[var(--color-text)] focus:border-[var(--color-primary)] focus:outline-none"
                />
              </div>
            </div>
          )}

          {/* Test connection alert */}
          {testResult && (
            <div className={cn(
              "flex items-start gap-2.5 p-3 rounded-xl border text-xs animate-in fade-in duration-150",
              testResult.ok
                ? "border-[var(--color-success)]/30 bg-[var(--color-success-highlight)] text-[var(--color-success)]"
                : "border-[var(--color-error)]/30 bg-[var(--color-error-highlight)] text-[var(--color-error)]"
            )}>
              {testResult.ok ? (
                <CheckCircle2 size={16} className="shrink-0 mt-0.5" />
              ) : (
                <AlertCircle size={16} className="shrink-0 mt-0.5" />
              )}
              <div className="flex-1 break-words">{testResult.message}</div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between px-6 py-4 border-t border-[var(--color-border)] bg-[var(--color-surface-offset)]/40">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={handleTest}
            loading={isTesting}
            disabled={isTesting || isLoading}
          >
            Test Connection
          </Button>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onClose}
              disabled={isLoading}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={handleSave}
              loading={isLoading}
              disabled={isLoading || isTesting}
            >
              Save & Apply
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
