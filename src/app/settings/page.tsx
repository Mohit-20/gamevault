"use client";

import * as React from "react";
import { useTheme } from "next-themes";
import {
  AlertTriangle,
  Download,
  Monitor,
  Moon,
  RefreshCw,
  ShieldCheck,
  Sun,
  Trash2,
  Upload,
} from "lucide-react";
import { useGameVault } from "@/components/providers/gamevault-provider";
import { AiProviderCard } from "@/components/settings/ai-provider-card";
import {
  Button,
  Card,
  Input,
  Modal,
  PageHeader,
  Select,
  Skeleton,
  Textarea,
} from "@/components/ui/primitives";
import { cn, formatRelativeDate, getBrowserTimeZone } from "@/lib/utils";
import type { ProfileVisibility, ThemePreference } from "@/types/gamevault";

export default function SettingsPage() {
  const { data, loading, refresh, toast } = useGameVault();
  const { theme, setTheme } = useTheme();

  const [displayName, setDisplayName] = React.useState("");
  const [username, setUsername] = React.useState("");
  const [bio, setBio] = React.useState("");
  const [visibility, setVisibility] = React.useState<ProfileVisibility>("public");
  const [savingProfile, setSavingProfile] = React.useState(false);

  // Connected accounts forms
  const [npsso, setNpsso] = React.useState("");
  const [connectingPsn, setConnectingPsn] = React.useState(false);
  const [syncingPsn, setSyncingPsn] = React.useState(false);
  const [psnProgress, setPsnProgress] = React.useState<string | null>(null);

  const [xboxGamertag, setXboxGamertag] = React.useState("");
  const [openXblKey, setOpenXblKey] = React.useState("");
  const [connectingXbox, setConnectingXbox] = React.useState(false);
  const [syncingXbox, setSyncingXbox] = React.useState(false);
  const [xboxProgress, setXboxProgress] = React.useState<string | null>(null);

  // CSV importer
  const [csvText, setCsvText] = React.useState(
    "title,platform,playtime_minutes,status\nHades II,pc,780,playing"
  );
  const [importing, setImporting] = React.useState(false);

  // Delete / reset confirmation
  const [resetOpen, setResetOpen] = React.useState(false);

  React.useEffect(() => {
    if (!data) return;
    setDisplayName(data.profile.displayName);
    setUsername(data.profile.username);
    setBio(data.profile.bio ?? "");
    setVisibility(data.profile.visibility);
  }, [data]);

  if (loading || !data) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-14 w-1/2" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  const psConn = data.connectedAccounts.find((c) => c.platformSlug === "psn");
  const xboxConn = data.connectedAccounts.find((c) => c.platformSlug === "xbox");

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    try {
      const res = await fetch("/api/preferences", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          profile: { displayName, username, bio: bio || null, visibility },
        }),
      });
      if (!res.ok) {
        toast("Could not save profile changes.", "error");
        return;
      }
      toast("Profile updated.", "success");
      await refresh();
    } finally {
      setSavingProfile(false);
    }
  };

  const updatePref = async (patch: Record<string, unknown>) => {
    const res = await fetch("/api/preferences", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ preferences: patch }),
    });
    if (res.ok) {
      toast("Preferences saved.", "success");
      await refresh();
    }
  };

  const selectTheme = (next: ThemePreference) => {
    setTheme(next);
    void updatePref({ theme: next });
  };

  const connectPsn = async (e: React.FormEvent) => {
    e.preventDefault();
    setConnectingPsn(true);
    try {
      const res = await fetch("/api/integrations/psn/connect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ npsso }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        toast(json.error ?? "PSN connection failed.", "error");
        return;
      }
      setNpsso("");
      toast("PlayStation Network connected securely.", "success");
      await refresh();
    } finally {
      setConnectingPsn(false);
    }
  };

  const runBatchedSync = async (
    platform: "psn" | "xbox",
    setProgress: (msg: string | null) => void
  ) => {
    const label = platform === "psn" ? "PSN" : "Xbox";
    const endpoint = `/api/integrations/${platform}/sync`;
    const tz = getBrowserTimeZone();
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (tz) headers["x-user-timezone"] = tz;

    setProgress(`Syncing ${label} games...`);
    const phase1Res = await fetch(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify({ phase: "games" }),
    });
    const phase1 = (await phase1Res.json().catch(() => ({}))) as {
      error?: string;
      hasMore?: boolean;
      job?: { id?: string; status?: string; error_message?: string; errorMessage?: string };
      titles?: Array<Record<string, unknown>>;
      batchSize?: number;
      warnings?: string[];
    };

    if (!phase1Res.ok) {
      toast(
        phase1.error ??
          phase1.job?.error_message ??
          phase1.job?.errorMessage ??
          `${label} sync failed.`,
        "error"
      );
      await refresh();
      return;
    }

    const titles = phase1.titles ?? [];
    const jobId = phase1.job?.id;
    const batchSize = phase1.batchSize ?? (platform === "psn" ? 4 : 5);
    let warningsCount = phase1.warnings?.length ?? 0;
    let finalStatus = phase1.job?.status ?? "succeeded";

    if (phase1.hasMore && jobId && titles.length > 0) {
      for (let i = 0; i < titles.length; i += batchSize) {
        const batch = titles.slice(i, i + batchSize);
        const isFinal = i + batchSize >= titles.length;
        setProgress(
          `Syncing ${label} achievements (${Math.min(i + batch.length, titles.length)} / ${titles.length})...`
        );
        const batchRes = await fetch(endpoint, {
          method: "POST",
          headers,
          body: JSON.stringify({
            phase: "achievements",
            jobId,
            batch,
            isFinal,
            warningsCount,
          }),
        });
        const batchJson = (await batchRes.json().catch(() => ({}))) as {
          error?: string;
          job?: { status?: string };
          batchWarnings?: string[];
          rateLimited?: boolean;
          stopped?: boolean;
        };
        warningsCount += batchJson.batchWarnings?.length ?? 0;
        if (!batchRes.ok || batchJson.rateLimited || batchJson.stopped) {
          finalStatus = batchJson.job?.status ?? (batchJson.rateLimited ? "partial" : "failed");
          if (batchJson.error) {
            toast(`${label} sync paused: ${batchJson.error}`, "error");
          }
          await refresh();
          return;
        }
        if (isFinal) {
          finalStatus = batchJson.job?.status ?? (warningsCount > 0 ? "partial" : "succeeded");
        }
      }
    }

    toast(`${label} sync finished (${finalStatus}).`, "success");
    await refresh();
  };

  const syncPsn = async () => {
    setSyncingPsn(true);
    try {
      await runBatchedSync("psn", setPsnProgress);
    } finally {
      setPsnProgress(null);
      setSyncingPsn(false);
    }
  };

  const disconnectPsn = async () => {
    await fetch("/api/integrations/psn/connect", { method: "DELETE" });
    toast("PlayStation Network disconnected and token cleared.");
    await refresh();
  };

  const connectXbox = async (e: React.FormEvent) => {
    e.preventDefault();
    setConnectingXbox(true);
    try {
      const res = await fetch("/api/integrations/xbox/connect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          gamertag: xboxGamertag,
          apiKey: openXblKey || undefined,
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        toast(json.error ?? "Xbox connection failed.", "error");
        return;
      }
      setOpenXblKey("");
      toast("Xbox Live profile linked via OpenXBL.", "success");
      await refresh();
    } finally {
      setConnectingXbox(false);
    }
  };

  const syncXbox = async () => {
    setSyncingXbox(true);
    try {
      await runBatchedSync("xbox", setXboxProgress);
    } finally {
      setXboxProgress(null);
      setSyncingXbox(false);
    }
  };

  const disconnectXbox = async () => {
    await fetch("/api/integrations/xbox/connect", { method: "DELETE" });
    toast("Xbox Live disconnected.");
    await refresh();
  };

  const handleImportCsv = async () => {
    setImporting(true);
    try {
      const tz = getBrowserTimeZone();
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (tz) headers["x-user-timezone"] = tz;
      const res = await fetch("/api/import", {
        method: "POST",
        headers,
        body: JSON.stringify({ csv: csvText }),
      });
      const json = (await res.json()) as {
        error?: string;
        processed?: number;
        created?: number;
        updated?: number;
      };
      if (!res.ok) {
        toast(json.error ?? "CSV import failed.", "error");
        return;
      }
      toast(
        `Imported ${json.processed} rows (${json.created} added, ${json.updated} updated).`,
        "success"
      );
      await refresh();
    } finally {
      setImporting(false);
    }
  };

  const handleReset = async () => {
    const res = await fetch("/api/account/reset", { method: "POST" });
    const json = (await res.json().catch(() => ({}))) as {
      error?: string;
      message?: string;
    };
    if (res.ok) {
      setResetOpen(false);
      toast(json.message ?? "Workspace reset to clean defaults.", "success");
      await refresh();
    } else {
      toast(json.error ?? "Could not reset workspace data.", "error");
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <PageHeader
        eyebrow="Account & Integrations"
        title="Settings"
        description="Manage your profile, theme, privacy, platform connections, CSV imports, and data export."
      />

      {/* Profile */}
      <Card className="space-y-4">
        <h2 className="text-base font-bold">Profile</h2>
        <form onSubmit={saveProfile} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold mb-1.5">Display Name</label>
              <Input value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1.5">Username</label>
              <Input value={username} onChange={(e) => setUsername(e.target.value)} />
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1.5">Bio</label>
            <Textarea rows={2} value={bio} onChange={(e) => setBio(e.target.value)} />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold">Profile visibility:</span>
              <Select
                className="h-9 text-xs"
                value={visibility}
                onChange={(e) => setVisibility(e.target.value as ProfileVisibility)}
              >
                <option value="public">Public</option>
                <option value="friends">Friends only</option>
                <option value="private">Private</option>
              </Select>
            </div>
            <Button type="submit" disabled={savingProfile}>
              {savingProfile ? "Saving..." : "Save profile"}
            </Button>
          </div>
        </form>
      </Card>

      {/* Theme */}
      <Card className="space-y-4">
        <h2 className="text-base font-bold">Appearance</h2>
        <div className="grid grid-cols-3 gap-3">
          {[
            { id: "light", label: "Light", icon: Sun },
            { id: "dark", label: "Dark", icon: Moon },
            { id: "system", label: "System", icon: Monitor },
          ].map((opt) => {
            const Icon = opt.icon;
            const active = (theme ?? data.preferences.theme) === opt.id;
            return (
              <button
                key={opt.id}
                onClick={() => selectTheme(opt.id as ThemePreference)}
                className={cn(
                  "flex items-center justify-center gap-2 rounded-xl border py-3 text-sm font-semibold transition cursor-pointer",
                  active
                    ? "border-[var(--text)] bg-[var(--text)] text-[var(--bg)]"
                    : "border-[var(--border)] bg-[var(--surface-subtle)]/50 hover:bg-[var(--surface-subtle)]"
                )}
              >
                <Icon className="h-4 w-4" />
                {opt.label}
              </button>
            );
          })}
        </div>
      </Card>

      {/* Connected Accounts */}
      <Card className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold">Connected Gaming Accounts</h2>
            <p className="text-xs text-[var(--text-secondary)]">
              Tokens are encrypted server-side with AES-256-GCM. GameVault never asks for your PSN or Microsoft password.
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 dark:bg-emerald-950/40 dark:border-emerald-800 dark:text-emerald-300">
            <ShieldCheck className="h-3.5 w-3.5" />
            Server-side only
          </span>
        </div>

        {/* PlayStation Network */}
        <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-subtle)]/40 p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <span className="h-2.5 w-2.5 rounded-full bg-[#0052CC]" />
                <h3 className="text-sm font-bold">PlayStation Network</h3>
                <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                  Unofficial · psn-api
                </span>
              </div>
              <p className="text-xs text-[var(--text-secondary)] mt-1 max-w-xl">
                {psConn?.capabilities.notes}
              </p>
            </div>
            <span className="text-xs font-semibold text-[var(--text-muted)]">
              {psConn?.status === "connected"
                ? `Connected: ${psConn.externalUsername}`
                : "Disconnected"}
            </span>
          </div>

          {psConn?.status === "connected" ? (
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" onClick={() => void syncPsn()} disabled={syncingPsn}>
                <RefreshCw className={cn("h-3.5 w-3.5", syncingPsn && "animate-spin")} />
                {syncingPsn ? (psnProgress ?? "Syncing...") : "Sync PSN now"}
              </Button>
              <Button size="sm" variant="outline" onClick={() => void disconnectPsn()}>
                Disconnect & revoke
              </Button>
              {psConn.lastSyncedAt && (
                <span className="text-xs text-[var(--text-muted)] ml-auto">
                  Last synced {formatRelativeDate(psConn.lastSyncedAt)}
                </span>
              )}
            </div>
          ) : (
            <form onSubmit={connectPsn} className="flex flex-col sm:flex-row gap-2">
              <Input
                type="password"
                value={npsso}
                onChange={(e) => setNpsso(e.target.value)}
                placeholder="Paste 64-character NPSSO token"
                className="font-mono text-xs"
              />
              <Button type="submit" disabled={connectingPsn || npsso.trim().length !== 64}>
                {connectingPsn ? "Verifying..." : "Connect PSN"}
              </Button>
            </form>
          )}
        </div>

        {/* Xbox Live */}
        <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-subtle)]/40 p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <span className="h-2.5 w-2.5 rounded-full bg-[#107C41]" />
                <h3 className="text-sm font-bold">Xbox Live</h3>
                <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                  Unofficial · OpenXBL
                </span>
              </div>
              <p className="text-xs text-[var(--text-secondary)] mt-1 max-w-xl">
                {xboxConn?.capabilities.notes}
              </p>
            </div>
            <span className="text-xs font-semibold text-[var(--text-muted)]">
              {xboxConn?.status === "connected"
                ? `Connected: ${xboxConn.externalUsername}`
                : "Disconnected"}
            </span>
          </div>

          {xboxConn?.status === "connected" ? (
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" onClick={() => void syncXbox()} disabled={syncingXbox}>
                <RefreshCw className={cn("h-3.5 w-3.5", syncingXbox && "animate-spin")} />
                {syncingXbox ? (xboxProgress ?? "Syncing...") : "Sync Xbox now"}
              </Button>
              <Button size="sm" variant="outline" onClick={() => void disconnectXbox()}>
                Disconnect
              </Button>
            </div>
          ) : (
            <form onSubmit={connectXbox} className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <Input
                value={xboxGamertag}
                onChange={(e) => setXboxGamertag(e.target.value)}
                placeholder="Xbox Gamertag"
              />
              <Input
                type="password"
                value={openXblKey}
                onChange={(e) => setOpenXblKey(e.target.value)}
                placeholder="OpenXBL API key (optional if set in .env)"
                className="font-mono text-xs"
              />
              <Button type="submit" disabled={connectingXbox || !xboxGamertag.trim()}>
                {connectingXbox ? "Verifying..." : "Connect Xbox"}
              </Button>
            </form>
          )}
        </div>

        {/* IGDB & Supabase Status */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div className="rounded-xl border border-[var(--border)] p-3.5 flex items-center justify-between">
            <span className="font-semibold">IGDB Metadata (Twitch OAuth)</span>
            <span className={data.meta.igdbConfigured ? "text-emerald-700 font-semibold" : "text-[var(--text-muted)]"}>
              {data.meta.igdbConfigured ? "Configured" : "Fallback catalog"}
            </span>
          </div>
          <div className="rounded-xl border border-[var(--border)] p-3.5 flex items-center justify-between">
            <span className="font-semibold">Database Mode</span>
            <span className={data.meta.mode === "supabase" ? "text-emerald-700 font-semibold" : "text-amber-700 font-semibold"}>
              {data.meta.mode === "supabase" ? "Supabase Cloud" : "Local Demo Store"}
            </span>
          </div>
        </div>
      </Card>

      {/* AI Gaming Guide (Per-User Encrypted Provider Keys) */}
      <AiProviderCard onToast={toast} />

      {/* CSV Playtime Import */}
      <Card className="space-y-4">
        <div>
          <h2 className="text-base font-bold flex items-center gap-2">
            <Upload className="h-4 w-4" />
            Import Playtime (CSV)
          </h2>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">
            Useful for Xbox or legacy history where playtime APIs are unavailable. All rows are tagged honestly as <strong>Imported data</strong>.
          </p>
        </div>
        <Textarea
          rows={4}
          value={csvText}
          onChange={(e) => setCsvText(e.target.value)}
          className="font-mono text-xs"
        />
        <div className="flex justify-end">
          <Button variant="secondary" onClick={() => void handleImportCsv()} disabled={importing}>
            {importing ? "Importing..." : "Import CSV rows"}
          </Button>
        </div>
      </Card>

      {/* Privacy & Notifications */}
      <Card className="space-y-4">
        <h2 className="text-base font-bold">Privacy & Notifications</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
          {(
            [
              ["showPlaytimePublicly", "Show playtime on public profile & leaderboards"],
              ["showAchievementsPublicly", "Show achievements & trophies publicly"],
              ["notifyFriendRequests", "Notify on friend requests"],
              ["notifySyncErrors", "Notify when a platform sync fails"],
            ] as const
          ).map(([key, label]) => (
            <label
              key={key}
              className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)]/40 p-3 cursor-pointer"
            >
              <span className="text-xs font-medium">{label}</span>
              <input
                type="checkbox"
                checked={Boolean(data.preferences[key])}
                onChange={(e) => void updatePref({ [key]: e.target.checked })}
                className="h-4 w-4 accent-[var(--text)]"
              />
            </label>
          ))}
        </div>
      </Card>

      {/* Sync Logs */}
      {data.syncJobs.length > 0 && (
        <Card className="space-y-3">
          <h2 className="text-base font-bold">Recent Sync Jobs</h2>
          <div className="space-y-2 text-xs">
            {data.syncJobs.slice(0, 6).map((j) => (
              <div
                key={j.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border)] px-3 py-2"
              >
                <span className="font-semibold uppercase">{j.platformSlug}</span>
                <span className="capitalize">{j.status}</span>
                <span className="text-[var(--text-muted)]">
                  {j.itemsProcessed} processed · {formatRelativeDate(j.startedAt)}
                </span>
                {j.errorMessage && (
                  <span className="w-full text-red-600">{j.errorMessage}</span>
                )}
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Export & Reset */}
      <Card className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-bold">Data Export & Account</h2>
          <p className="text-xs text-[var(--text-secondary)]">
            Download your complete library, sessions, snapshots, and reviews as JSON.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a href="/api/export">
            <Button variant="secondary">
              <Download className="h-4 w-4" />
              Export JSON
            </Button>
          </a>
          <Button
            variant="outline"
            className="text-red-600 border-red-200 hover:bg-red-50 dark:border-red-900 dark:hover:bg-red-950/30"
            onClick={() => setResetOpen(true)}
          >
            <Trash2 className="h-4 w-4" />
            Reset / Delete data
          </Button>
        </div>
      </Card>

      <Modal
        open={resetOpen}
        onClose={() => setResetOpen(false)}
        title="Reset workspace data?"
        description="This permanently clears your library, sessions, snapshots, reviews, friendships, sync history, and connected accounts. Export your JSON backup first if needed."
      >
        <div className="flex items-center gap-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 p-3 text-xs text-amber-900 dark:text-amber-200 mb-5">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>In Supabase mode, only your user-owned data is cleared. Your login account, profile, preferences, and other users&apos; data remain untouched.</span>
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={() => setResetOpen(false)}>
            Cancel
          </Button>
          <Button variant="danger" onClick={() => void handleReset()}>
            Confirm reset
          </Button>
        </div>
      </Modal>
    </div>
  );
}
