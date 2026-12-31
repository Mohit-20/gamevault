"use client";

import * as React from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  RefreshCw,
  Sparkles,
  Trash2,
  XCircle,
} from "lucide-react";
import { Button, Card, Input, Select } from "@/components/ui/primitives";
import { cn, formatRelativeDate } from "@/lib/utils";
import type { UserAiProviderSafe, UserAiProviderSlug } from "@/lib/ai/types";

interface AiProviderCardProps {
  onToast: (message: string, tone?: "default" | "error" | "success") => void;
}

interface AiStatusResponse {
  config: UserAiProviderSafe | null;
  encryptionReady?: boolean;
  migrationPending?: boolean;
  mode?: "supabase" | "local-demo";
  error?: string;
}

const PROVIDER_META: Record<
  UserAiProviderSlug,
  {
    label: string;
    keyUrl: string;
    keyLabel: string;
    placeholder: string;
  }
> = {
  gemini: {
    label: "Google Gemini",
    keyUrl: "https://aistudio.google.com/apikey",
    keyLabel: "Get Gemini API Key",
    placeholder: "AIza...",
  },
  groq: {
    label: "Groq",
    keyUrl: "https://console.groq.com/keys",
    keyLabel: "Get Groq API Key",
    placeholder: "gsk_...",
  },
};

export function AiProviderCard({ onToast }: AiProviderCardProps) {
  const [loading, setLoading] = React.useState(true);
  const [config, setConfig] = React.useState<UserAiProviderSafe | null>(null);
  const [encryptionReady, setEncryptionReady] = React.useState(true);
  const [migrationPending, setMigrationPending] = React.useState(false);
  const [mode, setMode] = React.useState<"supabase" | "local-demo">("supabase");

  const [provider, setProvider] = React.useState<UserAiProviderSlug>("gemini");
  const [apiKey, setApiKey] = React.useState("");
  const [showKey, setShowKey] = React.useState(false);
  const [replacing, setReplacing] = React.useState(false);

  const [testing, setTesting] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [disconnecting, setDisconnecting] = React.useState(false);
  const [feedback, setFeedback] = React.useState<{
    tone: "success" | "error";
    message: string;
  } | null>(null);

  const loadConfig = React.useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/integrations/ai", { cache: "no-store" });
      if (!res.ok) {
        return;
      }
      const json = (await res.json()) as AiStatusResponse;
      setConfig(json.config ?? null);
      if (json.config?.provider) {
        setProvider(json.config.provider);
      }
      setEncryptionReady(json.encryptionReady ?? true);
      setMigrationPending(Boolean(json.migrationPending));
      if (json.mode) {
        setMode(json.mode);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void loadConfig();
  }, [loadConfig]);

  const isLocalDemo = mode === "local-demo";
  const hasSavedConfig = Boolean(config);
  const showKeyForm = !hasSavedConfig || replacing || provider !== config?.provider;
  const activeMeta = PROVIDER_META[provider];

  const handleProviderChange = (next: UserAiProviderSlug) => {
    setProvider(next);
    setFeedback(null);
    setApiKey("");
    setShowKey(false);
    if (hasSavedConfig && next !== config?.provider) {
      setReplacing(true);
    }
  };

  const handleTest = async () => {
    setTesting(true);
    setFeedback(null);
    try {
      const trimmedKey = apiKey.trim();
      const payload: {
        action: "test";
        provider: UserAiProviderSlug;
        apiKey?: string;
      } = {
        action: "test",
        provider,
      };
      if (trimmedKey) {
        payload.apiKey = trimmedKey;
      }

      const res = await fetch("/api/integrations/ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        message?: string;
        error?: string;
      };

      if (!res.ok || !json.ok) {
        const msg = json.message ?? json.error ?? "Connection test failed.";
        setFeedback({ tone: "error", message: msg });
        onToast(msg, "error");
        if (!trimmedKey) {
          await loadConfig();
        }
        return;
      }

      const okMsg =
        json.message ?? `Connected to ${activeMeta.label} successfully.`;
      setFeedback({ tone: "success", message: okMsg });
      onToast(okMsg, "success");
      if (!trimmedKey) {
        await loadConfig();
      }
    } catch {
      const msg = "Network error while testing the AI provider connection.";
      setFeedback({ tone: "error", message: msg });
      onToast(msg, "error");
    } finally {
      setTesting(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedKey = apiKey.trim();
    if (!trimmedKey) {
      setFeedback({ tone: "error", message: "Enter your API key before saving." });
      return;
    }

    setSaving(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/integrations/ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "save",
          provider,
          apiKey: trimmedKey,
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        config?: UserAiProviderSafe;
        error?: string;
      };

      if (!res.ok || !json.ok || !json.config) {
        const msg = json.error ?? "Could not save AI configuration.";
        setFeedback({ tone: "error", message: msg });
        onToast(msg, "error");
        return;
      }

      setConfig(json.config);
      setProvider(json.config.provider);
      setApiKey("");
      setShowKey(false);
      setReplacing(false);
      const okMsg = `${PROVIDER_META[json.config.provider].label} configuration saved securely.`;
      setFeedback({ tone: "success", message: okMsg });
      onToast(okMsg, "success");
    } catch {
      const msg = "Network error while saving AI configuration.";
      setFeedback({ tone: "error", message: msg });
      onToast(msg, "error");
    } finally {
      setSaving(false);
    }
  };

  const handleDisconnect = async () => {
    setDisconnecting(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/integrations/ai", { method: "DELETE" });
      if (!res.ok) {
        const json = (await res.json()) as { error?: string };
        const msg = json.error ?? "Could not disconnect AI provider.";
        setFeedback({ tone: "error", message: msg });
        onToast(msg, "error");
        return;
      }
      setConfig(null);
      setApiKey("");
      setShowKey(false);
      setReplacing(false);
      onToast("AI provider disconnected.", "success");
    } catch {
      onToast("Network error while disconnecting AI provider.", "error");
    } finally {
      setDisconnecting(false);
    }
  };

  const statusBadge = (() => {
    if (!config) {
      return {
        label: "Not configured",
        className:
          "bg-[var(--surface-sunken)] text-[var(--text-secondary)] border-[var(--border)]",
        dot: "bg-[var(--text-muted)]",
      };
    }
    if (config.status === "error") {
      return {
        label: "Connection error",
        className: "bg-red-500/10 text-red-700 border-red-500/20",
        dot: "bg-red-600",
      };
    }
    return {
      label: "Connected",
      className: "bg-emerald-500/10 text-emerald-700 border-emerald-500/20",
      dot: "bg-emerald-600",
    };
  })();

  return (
    <Card className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-bold flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-[var(--accent)]" />
            AI Gaming Guide
          </h2>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5 max-w-2xl">
            Connect your own Google Gemini or Groq API key to generate trophy and
            achievement guides. Keys are encrypted server-side with AES-256-GCM
            and never stored in your browser.
          </p>
        </div>
        <span
          className={cn(
            "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold",
            statusBadge.className
          )}
        >
          <span className={cn("h-1.5 w-1.5 rounded-full", statusBadge.dot)} />
          {statusBadge.label}
        </span>
      </div>

      {isLocalDemo && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-800 flex items-start gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
          <p>
            Supabase is not configured in this local demo environment. Sign in
            with Supabase configured to encrypt and persist your personal AI
            provider key.
          </p>
        </div>
      )}

      {migrationPending && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-800 flex items-start gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
          <p>
            Database migration <code className="font-mono">0008_user_ai_providers.sql</code>{" "}
            has not been applied yet. Apply it in Supabase SQL Editor to enable
            per-user AI provider storage.
          </p>
        </div>
      )}

      {!isLocalDemo && !encryptionReady && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-700 flex items-start gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
          <p>
            Server encryption secret (<code className="font-mono">ENCRYPTION_KEY</code>)
            is not configured. An administrator must set it in the server
            environment before API keys can be saved.
          </p>
        </div>
      )}

      {loading ? (
        <div className="flex items-center gap-2 text-xs text-[var(--text-muted)] py-2">
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          Checking AI provider configuration...
        </div>
      ) : (
        <form onSubmit={(e) => void handleSave(e)} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label
                htmlFor="ai-provider-select"
                className="block text-xs font-semibold text-[var(--text-primary)]"
              >
                AI Provider
              </label>
              <Select
                id="ai-provider-select"
                value={provider}
                onChange={(e) =>
                  handleProviderChange(e.target.value as UserAiProviderSlug)
                }
                disabled={isLocalDemo || testing || saving || disconnecting}
              >
                <option value="gemini">Google Gemini</option>
                <option value="groq">Groq</option>
              </Select>
            </div>

            <div className="space-y-1.5">
              <span className="block text-xs font-semibold text-[var(--text-primary)]">
                Official API Key Links
              </span>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <a
                  href={PROVIDER_META.gemini.keyUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={cn(
                    "inline-flex items-center gap-1 rounded-lg border border-[var(--border)] px-2.5 py-1.5 text-xs font-medium hover:bg-[var(--surface-hover)] transition-colors",
                    provider === "gemini" && "border-[var(--accent)] text-[var(--accent)]"
                  )}
                >
                  Gemini Key
                  <ExternalLink className="h-3 w-3" />
                </a>
                <a
                  href={PROVIDER_META.groq.keyUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={cn(
                    "inline-flex items-center gap-1 rounded-lg border border-[var(--border)] px-2.5 py-1.5 text-xs font-medium hover:bg-[var(--surface-hover)] transition-colors",
                    provider === "groq" && "border-[var(--accent)] text-[var(--accent)]"
                  )}
                >
                  Groq Key
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            </div>
          </div>

          {hasSavedConfig && config && !showKeyForm && (
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-sunken)] p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-0.5 text-xs">
                <div className="flex items-center gap-2 font-semibold text-[var(--text-primary)]">
                  <KeyRound className="h-3.5 w-3.5 text-[var(--accent)]" />
                  <span>{PROVIDER_META[config.provider].label}</span>
                  <code className="rounded bg-[var(--surface)] border border-[var(--border)] px-1.5 py-0.5 font-mono text-[11px]">
                    {config.keyHint}
                  </code>
                </div>
                <p className="text-[var(--text-secondary)]">
                  {config.lastTestedAt
                    ? `Last verified ${formatRelativeDate(config.lastTestedAt)}`
                    : "Saved in your encrypted account vault"}
                  {config.modelName ? ` • Model: ${config.modelName}` : ""}
                </p>
                {config.lastError && config.status === "error" && (
                  <p className="text-red-700 mt-1">{config.lastError}</p>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => void handleTest()}
                  disabled={testing || disconnecting}
                >
                  <RefreshCw
                    className={cn("h-3.5 w-3.5", testing && "animate-spin")}
                  />
                  {testing ? "Testing..." : "Test Connection"}
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => {
                    setReplacing(true);
                    setFeedback(null);
                  }}
                  disabled={testing || disconnecting}
                >
                  Replace API Key
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => void handleDisconnect()}
                  disabled={testing || disconnecting}
                  className="text-red-700 hover:text-red-800"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  {disconnecting ? "Disconnecting..." : "Disconnect"}
                </Button>
              </div>
            </div>
          )}

          {showKeyForm && (
            <div className="space-y-3 rounded-xl border border-[var(--border)] p-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="ai-api-key-input"
                  className="block text-xs font-semibold text-[var(--text-primary)]"
                >
                  {activeMeta.label} API Key
                </label>
                <div className="relative flex items-center">
                  <Input
                    id="ai-api-key-input"
                    type={showKey ? "text" : "password"}
                    value={apiKey}
                    onChange={(e) => setApiKey(e.target.value)}
                    placeholder={activeMeta.placeholder}
                    autoComplete="off"
                    spellCheck={false}
                    disabled={isLocalDemo || testing || saving}
                    className="pr-10 font-mono text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => setShowKey((prev) => !prev)}
                    aria-label={showKey ? "Hide API key" : "Show API key"}
                    className="absolute right-2.5 p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                  >
                    {showKey ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>
                <p className="text-[11px] text-[var(--text-muted)]">
                  Don&apos;t have a key?{" "}
                  <a
                    href={activeMeta.keyUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-semibold text-[var(--accent)] hover:underline"
                  >
                    {activeMeta.keyLabel}
                  </a>
                  . Your key is encrypted before storage and never exposed back
                  to the browser.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => void handleTest()}
                  disabled={
                    isLocalDemo || testing || saving || !apiKey.trim()
                  }
                >
                  {testing ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="h-3.5 w-3.5" />
                  )}
                  {testing ? "Testing..." : "Test Connection"}
                </Button>
                <Button
                  type="submit"
                  disabled={
                    isLocalDemo ||
                    saving ||
                    testing ||
                    !encryptionReady ||
                    !apiKey.trim()
                  }
                >
                  {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  {saving ? "Saving..." : "Save Configuration"}
                </Button>
                {hasSavedConfig && (
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => {
                      setReplacing(false);
                      setApiKey("");
                      setShowKey(false);
                      if (config?.provider) {
                        setProvider(config.provider);
                      }
                      setFeedback(null);
                    }}
                    disabled={saving || testing}
                  >
                    Cancel
                  </Button>
                )}
              </div>
            </div>
          )}

          {feedback && (
            <div
              role="status"
              className={cn(
                "rounded-xl border p-3 text-xs flex items-start gap-2",
                feedback.tone === "success"
                  ? "border-emerald-500/25 bg-emerald-500/10 text-emerald-800"
                  : "border-red-500/25 bg-red-500/10 text-red-700"
              )}
            >
              {feedback.tone === "success" ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
              ) : (
                <XCircle className="h-4 w-4 shrink-0 mt-0.5" />
              )}
              <span>{feedback.message}</span>
            </div>
          )}
        </form>
      )}
    </Card>
  );
}
