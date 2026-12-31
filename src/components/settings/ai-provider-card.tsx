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
import { Button, Card, Input } from "@/components/ui/primitives";
import { cn, formatRelativeDate } from "@/lib/utils";
import type {
  UserAiProviderSafe,
  UserAiProvidersState,
  UserAiProviderSlug,
} from "@/lib/ai/types";

interface AiProviderCardProps {
  onToast: (message: string, tone?: "default" | "error" | "success") => void;
}

interface AiStatusResponse {
  providers?: UserAiProvidersState;
  encryptionReady?: boolean;
  migrationPending?: boolean;
  mode?: "supabase" | "local-demo";
  error?: string;
}

const PROVIDER_META: Record<
  UserAiProviderSlug,
  {
    label: string;
    subtitle: string;
    keyUrl: string;
    keyLabel: string;
    placeholder: string;
  }
> = {
  gemini: {
    label: "Google Gemini",
    subtitle: "Native Google Search grounding with cited walkthrough sources.",
    keyUrl: "https://aistudio.google.com/apikey",
    keyLabel: "Get Gemini API key",
    placeholder: "AIza...",
  },
  groq: {
    label: "Groq",
    subtitle: "Fast inference paired with GameVault live webpage retrieval.",
    keyUrl: "https://console.groq.com/keys",
    keyLabel: "Get Groq API key",
    placeholder: "gsk_...",
  },
};

const EMPTY_STATE: UserAiProvidersState = {
  gemini: null,
  groq: null,
  defaultProvider: null,
};

function ProviderTile({
  slug,
  config,
  isDefault,
  isLocalDemo,
  encryptionReady,
  switchingDefault,
  onStateUpdate,
  onSetDefault,
  onToast,
}: {
  slug: UserAiProviderSlug;
  config: UserAiProviderSafe | null;
  isDefault: boolean;
  isLocalDemo: boolean;
  encryptionReady: boolean;
  switchingDefault: boolean;
  onStateUpdate: (next: UserAiProvidersState) => void;
  onSetDefault: (slug: UserAiProviderSlug) => Promise<void>;
  onToast: (message: string, tone?: "default" | "error" | "success") => void;
}) {
  const meta = PROVIDER_META[slug];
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

  const hasSaved = Boolean(config);
  const showForm = !hasSaved || replacing;
  const busy = testing || saving || disconnecting || switchingDefault;

  const badge = (() => {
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

  const handleTest = async () => {
    setTesting(true);
    setFeedback(null);
    try {
      const trimmed = apiKey.trim();
      const payload: {
        action: "test";
        provider: UserAiProviderSlug;
        apiKey?: string;
      } = { action: "test", provider: slug };
      if (trimmed) payload.apiKey = trimmed;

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
        return;
      }

      const okMsg = json.message ?? `Connected to ${meta.label} successfully.`;
      setFeedback({ tone: "success", message: okMsg });
      onToast(okMsg, "success");
    } catch {
      const msg = `Network error while testing ${meta.label}.`;
      setFeedback({ tone: "error", message: msg });
      onToast(msg, "error");
    } finally {
      setTesting(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = apiKey.trim();
    if (!trimmed) {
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
          provider: slug,
          apiKey: trimmed,
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        providers?: UserAiProvidersState;
        error?: string;
      };

      if (!res.ok || !json.ok || !json.providers) {
        const msg = json.error ?? `Could not save ${meta.label} configuration.`;
        setFeedback({ tone: "error", message: msg });
        onToast(msg, "error");
        return;
      }

      onStateUpdate(json.providers);
      setApiKey("");
      setShowKey(false);
      setReplacing(false);
      const okMsg = `${meta.label} saved securely without affecting your other AI provider.`;
      setFeedback({ tone: "success", message: okMsg });
      onToast(okMsg, "success");
    } catch {
      const msg = `Network error while saving ${meta.label}.`;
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
      const res = await fetch(
        `/api/integrations/ai?provider=${encodeURIComponent(slug)}`,
        { method: "DELETE" }
      );
      const json = (await res.json()) as {
        ok?: boolean;
        providers?: UserAiProvidersState;
        error?: string;
      };
      if (!res.ok || !json.providers) {
        const msg = json.error ?? `Could not disconnect ${meta.label}.`;
        setFeedback({ tone: "error", message: msg });
        onToast(msg, "error");
        return;
      }

      onStateUpdate(json.providers);
      setApiKey("");
      setShowKey(false);
      setReplacing(false);
      onToast(`${meta.label} disconnected.`, "success");
    } catch {
      onToast(`Network error while disconnecting ${meta.label}.`, "error");
    } finally {
      setDisconnecting(false);
    }
  };

  return (
    <div
      className={cn(
        "rounded-xl border p-4 space-y-3.5 bg-[var(--surface)] transition-colors",
        isDefault ? "border-[var(--accent)]" : "border-[var(--border)]"
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-0.5 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-bold text-[var(--text-primary)]">
              {meta.label}
            </h3>
            {isDefault && (
              <span className="rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[var(--accent)]">
                Default
              </span>
            )}
          </div>
          <p className="text-[11px] text-[var(--text-secondary)]">
            {meta.subtitle}
          </p>
        </div>

        <span
          className={cn(
            "inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-semibold shrink-0",
            badge.className
          )}
        >
          <span className={cn("h-1.5 w-1.5 rounded-full", badge.dot)} />
          {badge.label}
        </span>
      </div>

      {hasSaved && config && !showForm && (
        <div className="space-y-3">
          <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-sunken)] p-3 text-xs space-y-1">
            <div className="flex flex-wrap items-center gap-2 font-semibold text-[var(--text-primary)]">
              <KeyRound className="h-3.5 w-3.5 text-[var(--accent)]" />
              <code className="rounded bg-[var(--surface)] border border-[var(--border)] px-1.5 py-0.5 font-mono text-[11px]">
                {config.keyHint}
              </code>
            </div>
            <p className="text-[11px] text-[var(--text-secondary)]">
              {config.lastTestedAt
                ? `Last verified ${formatRelativeDate(config.lastTestedAt)}`
                : "Encrypted in your account vault"}
            </p>
            {config.lastError && config.status === "error" && (
              <p className="text-[11px] text-red-700">{config.lastError}</p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!isDefault && (
              <Button
                type="button"
                size="sm"
                onClick={() => void onSetDefault(slug)}
                disabled={isLocalDemo || busy}
              >
                Use as default
              </Button>
            )}
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => void handleTest()}
              disabled={isLocalDemo || busy}
            >
              <RefreshCw
                className={cn("h-3.5 w-3.5", testing && "animate-spin")}
              />
              {testing ? "Testing..." : "Test Connection"}
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => {
                setReplacing(true);
                setFeedback(null);
              }}
              disabled={isLocalDemo || busy}
            >
              Update Key
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => void handleDisconnect()}
              disabled={isLocalDemo || busy}
              className="text-red-700 hover:text-red-800"
            >
              <Trash2 className="h-3.5 w-3.5" />
              {disconnecting ? "Disconnecting..." : "Disconnect"}
            </Button>
          </div>
        </div>
      )}

      {showForm && (
        <form onSubmit={(e) => void handleSave(e)} className="space-y-3">
          <div className="space-y-1.5">
            <label
              htmlFor={`ai-key-${slug}`}
              className="block text-xs font-semibold text-[var(--text-primary)]"
            >
              {meta.label} API Key
            </label>
            <div className="relative flex items-center">
              <Input
                id={`ai-key-${slug}`}
                type={showKey ? "text" : "password"}
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder={meta.placeholder}
                autoComplete="off"
                spellCheck={false}
                disabled={isLocalDemo || busy}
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
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => void handleTest()}
              disabled={isLocalDemo || busy || !apiKey.trim()}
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
              size="sm"
              disabled={
                isLocalDemo || busy || !encryptionReady || !apiKey.trim()
              }
            >
              {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {saving ? "Saving..." : `Save ${meta.label}`}
            </Button>
            {hasSaved && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setReplacing(false);
                  setApiKey("");
                  setShowKey(false);
                  setFeedback(null);
                }}
                disabled={busy}
              >
                Cancel
              </Button>
            )}
          </div>
        </form>
      )}

      <div className="pt-1 border-t border-[var(--border)] flex items-center justify-between gap-2 text-[11px]">
        <a
          href={meta.keyUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 font-semibold text-[var(--accent)] hover:underline"
        >
          {meta.keyLabel}
          <ExternalLink className="h-3 w-3" />
        </a>
        <span className="text-[var(--text-muted)]">AES-256-GCM encrypted</span>
      </div>

      {feedback && (
        <div
          role="status"
          className={cn(
            "rounded-lg border p-2.5 text-[11px] flex items-start gap-2",
            feedback.tone === "success"
              ? "border-emerald-500/25 bg-emerald-500/10 text-emerald-800"
              : "border-red-500/25 bg-red-500/10 text-red-700"
          )}
        >
          {feedback.tone === "success" ? (
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 mt-0.5" />
          ) : (
            <XCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
          )}
          <span>{feedback.message}</span>
        </div>
      )}
    </div>
  );
}

export function AiProviderCard({ onToast }: AiProviderCardProps) {
  const [loading, setLoading] = React.useState(true);
  const [providers, setProviders] =
    React.useState<UserAiProvidersState>(EMPTY_STATE);
  const [encryptionReady, setEncryptionReady] = React.useState(true);
  const [migrationPending, setMigrationPending] = React.useState(false);
  const [mode, setMode] = React.useState<"supabase" | "local-demo">("supabase");
  const [switchingDefault, setSwitchingDefault] = React.useState(false);

  const loadConfig = React.useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/integrations/ai", { cache: "no-store" });
      if (!res.ok) return;
      const json = (await res.json()) as AiStatusResponse;
      if (json.providers) setProviders(json.providers);
      setEncryptionReady(json.encryptionReady ?? true);
      setMigrationPending(Boolean(json.migrationPending));
      if (json.mode) setMode(json.mode);
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void loadConfig();
  }, [loadConfig]);

  const handleSetDefault = async (slug: UserAiProviderSlug) => {
    setSwitchingDefault(true);
    try {
      const res = await fetch("/api/integrations/ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "set_default", provider: slug }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        providers?: UserAiProvidersState;
        error?: string;
      };
      if (!res.ok || !json.providers) {
        onToast(json.error ?? "Could not switch default provider.", "error");
        return;
      }
      setProviders(json.providers);
      onToast(
        `${PROVIDER_META[slug].label} is now your default AI provider.`,
        "success"
      );
    } catch {
      onToast("Network error while switching default provider.", "error");
    } finally {
      setSwitchingDefault(false);
    }
  };

  const isLocalDemo = mode === "local-demo";
  const configuredCount =
    (providers.gemini ? 1 : 0) + (providers.groq ? 1 : 0);

  return (
    <Card className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-bold flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-[var(--accent)]" />
            AI Gaming Guide
          </h2>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5 max-w-2xl">
            Configure Google Gemini and Groq independently. Both keys stay saved
            simultaneously in your encrypted account vault — separate from your
            PlayStation and Xbox connected accounts.
          </p>
        </div>

        {configuredCount > 0 && (
          <div className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface-sunken)] px-2.5 py-1 text-[11px] font-semibold text-[var(--text-secondary)]">
            <span>Default:</span>
            <span className="text-[var(--text-primary)]">
              {providers.defaultProvider
                ? PROVIDER_META[providers.defaultProvider].label
                : "None"}
            </span>
          </div>
        )}
      </div>

      {isLocalDemo && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-800 flex items-start gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
          <p>
            Supabase is not configured in this local demo environment. Sign in
            with Supabase configured to encrypt and persist your personal AI
            provider keys.
          </p>
        </div>
      )}

      {migrationPending && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-800 flex items-start gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
          <p>
            Apply Supabase migration{" "}
            <code className="font-mono">0009_multi_ai_providers.sql</code> in
            SQL Editor to enable simultaneous Gemini and Groq keys with a
            default provider selector.
          </p>
        </div>
      )}

      {!isLocalDemo && !encryptionReady && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-700 flex items-start gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
          <p>
            Server encryption secret (
            <code className="font-mono">ENCRYPTION_KEY</code>) is not
            configured. An administrator must set it in the server environment
            before API keys can be saved.
          </p>
        </div>
      )}

      {loading ? (
        <div className="flex items-center gap-2 text-xs text-[var(--text-muted)] py-2">
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          Checking AI provider configurations...
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <ProviderTile
            slug="gemini"
            config={providers.gemini}
            isDefault={providers.defaultProvider === "gemini"}
            isLocalDemo={isLocalDemo}
            encryptionReady={encryptionReady}
            switchingDefault={switchingDefault}
            onStateUpdate={setProviders}
            onSetDefault={handleSetDefault}
            onToast={onToast}
          />
          <ProviderTile
            slug="groq"
            config={providers.groq}
            isDefault={providers.defaultProvider === "groq"}
            isLocalDemo={isLocalDemo}
            encryptionReady={encryptionReady}
            switchingDefault={switchingDefault}
            onStateUpdate={setProviders}
            onSetDefault={handleSetDefault}
            onToast={onToast}
          />
        </div>
      )}
    </Card>
  );
}
