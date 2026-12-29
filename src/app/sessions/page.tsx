"use client";

import * as React from "react";
import Link from "next/link";
import { Pause, Play, Plus, Square, Timer, Trash2 } from "lucide-react";
import { useGameVault } from "@/components/providers/gamevault-provider";
import {
  Button,
  Card,
  CoverArt,
  Input,
  PageHeader,
  PlatformBadge,
  Select,
  Skeleton,
  SourceBadge,
  Textarea,
} from "@/components/ui/primitives";
import { formatMinutes, formatRelativeDate, formatTimer } from "@/lib/utils";
import type { PlatformSlug } from "@/types/gamevault";

export default function SessionsPage() {
  const {
    data,
    loading,
    refresh,
    toast,
    activeSession,
    elapsedSeconds,
    startSession,
    pauseSession,
    resumeSession,
    updateSessionNotes,
    stopAndSaveSession,
    discardSession,
  } = useGameVault();

  const [selectedRecordId, setSelectedRecordId] = React.useState("");
  const [manualMinutes, setManualMinutes] = React.useState("60");
  const [manualNotes, setManualNotes] = React.useState("");
  const [savingManual, setSavingManual] = React.useState(false);

  React.useEffect(() => {
    if (!selectedRecordId && data?.userGames[0]) {
      setSelectedRecordId(data.userGames[0].id);
    }
  }, [data, selectedRecordId]);

  if (loading || !data) {
    return (
      <div className="gv-history-page space-y-6">
        <Skeleton className="h-14 w-1/2" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  const gameById = new Map(data.games.map((g) => [g.id, g]));
  const selectedRecord =
    data.userGames.find((ug) => ug.id === selectedRecordId) ?? data.userGames[0];
  const activeGame = activeSession ? gameById.get(activeSession.gameId) : null;

  const handleStart = () => {
    if (!selectedRecord) return;
    startSession({
      gameId: selectedRecord.gameId,
      userGameId: selectedRecord.id,
      platformSlug: selectedRecord.platformSlug,
    });
  };

  const handleLogManual = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRecord) return;
    const mins = Math.max(1, Math.round(Number(manualMinutes || 0)));
    setSavingManual(true);
    try {
      const now = Date.now();
      const startedAt = new Date(now - mins * 60_000).toISOString();
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      try {
        const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
        if (tz) headers["x-user-timezone"] = tz;
      } catch {
        // Ignore missing Intl timezone
      }
      const res = await fetch("/api/sessions", {
        method: "POST",
        headers,
        body: JSON.stringify({
          userGameId: selectedRecord.id,
          gameId: selectedRecord.gameId,
          platformSlug: selectedRecord.platformSlug as PlatformSlug,
          startedAt,
          endedAt: new Date(now).toISOString(),
          durationSeconds: mins * 60,
          pausedSeconds: 0,
          notes: manualNotes.trim() || null,
          source: "manual",
        }),
      });
      if (res.ok) {
        setManualNotes("");
        toast(`Logged ${formatMinutes(mins)} manually.`, "success");
        await refresh();
      }
    } finally {
      setSavingManual(false);
    }
  };

  const deleteSession = async (id: string) => {
    const headers: Record<string, string> = {};
    try {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (tz) headers["x-user-timezone"] = tz;
    } catch {
      // Ignore missing Intl timezone
    }
    const res = await fetch(`/api/sessions/${id}`, { method: "DELETE", headers });
    if (res.ok) {
      toast("Session removed.");
      await refresh();
    }
  };

  return (
    <div className="gv-history-page space-y-6">
      <PageHeader
        eyebrow="Independent Tracker"
        title="Gaming Sessions"
        description="Track sessions live even without external platform APIs. Active sessions persist automatically in your browser so refreshes never lose progress."
      />

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-5">
        {/* Live Timer Card */}
        <Card className="lg:col-span-3 p-6 sm:p-8 flex flex-col justify-between gap-6 bg-gradient-to-br from-[var(--surface)] to-[var(--surface-subtle)]">
          {activeSession && activeGame ? (
            <>
              <div className="flex items-start justify-between gap-4">
                <div className="flex items-center gap-4">
                  <div className="w-16 sm:w-20 shrink-0">
                    <CoverArt src={activeGame.coverUrl} title={activeGame.title} />
                  </div>
                  <div>
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                      <span
                        className={`h-1.5 w-1.5 rounded-full bg-emerald-500 ${
                          activeSession.state === "active" ? "animate-pulse" : ""
                        }`}
                      />
                      {activeSession.state === "active" ? "Recording" : "Paused"}
                    </span>
                    <h2 className="text-2xl font-extrabold mt-2">{activeGame.title}</h2>
                    <div className="mt-1">
                      <PlatformBadge slug={activeSession.platformSlug} />
                    </div>
                  </div>
                </div>
              </div>

              <div className="text-center py-4">
                <p className="font-mono text-5xl sm:text-6xl font-bold tracking-tight tabular-nums">
                  {formatTimer(elapsedSeconds)}
                </p>
                <p className="mt-2 text-xs text-[var(--text-muted)]">
                  Started {formatRelativeDate(activeSession.startedAt)} · Persisted locally across reloads
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold mb-1.5">Session Notes</label>
                <Textarea
                  rows={2}
                  value={activeSession.notes}
                  onChange={(e) => updateSessionNotes(e.target.value)}
                  placeholder="Bosses beaten, trophies earned, impressions..."
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <Button variant="ghost" onClick={discardSession} className="text-red-600">
                  <Trash2 className="h-4 w-4" />
                  Discard
                </Button>
                <div className="flex items-center gap-2">
                  {activeSession.state === "active" ? (
                    <Button variant="secondary" size="lg" onClick={pauseSession}>
                      <Pause className="h-4 w-4" />
                      Pause
                    </Button>
                  ) : (
                    <Button variant="secondary" size="lg" onClick={resumeSession}>
                      <Play className="h-4 w-4 fill-current" />
                      Resume
                    </Button>
                  )}
                  <Button
                    variant="primary"
                    size="lg"
                    onClick={() => void stopAndSaveSession()}
                  >
                    <Square className="h-4 w-4 fill-current" />
                    Stop & Save
                  </Button>
                </div>
              </div>
            </>
          ) : (
            <div className="space-y-6 my-auto">
              <div className="flex items-center gap-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--text)] text-[var(--bg)]">
                  <Timer className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-lg font-bold">Ready to play?</h2>
                  <p className="text-xs text-[var(--text-secondary)]">
                    Select a game and platform to start the live stopwatch.
                  </p>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold mb-1.5">
                  Game & Platform
                </label>
                <Select
                  className="w-full"
                  value={selectedRecordId}
                  onChange={(e) => setSelectedRecordId(e.target.value)}
                >
                  {data.userGames.map((ug) => {
                    const g = gameById.get(ug.gameId);
                    return (
                      <option key={ug.id} value={ug.id}>
                        {g?.title ?? "Unknown"} — {ug.platformSlug.toUpperCase()}
                      </option>
                    );
                  })}
                </Select>
              </div>

              <div className="flex items-center justify-between pt-2">
                <p className="font-mono text-4xl font-bold text-[var(--text-muted)] tabular-nums">
                  00:00:00
                </p>
                <Button size="lg" onClick={handleStart} disabled={!selectedRecord}>
                  <Play className="h-4 w-4 fill-current" />
                  Start session
                </Button>
              </div>
            </div>
          )}
        </Card>

        {/* Manual Past Session Entry */}
        <Card className="lg:col-span-2 flex flex-col justify-between">
          <div>
            <h2 className="text-base font-bold">Log Past Session</h2>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5 mb-4">
              Record an earlier play session manually. Tagged accurately as Manual entry.
            </p>
            <form onSubmit={handleLogManual} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold mb-1.5">Game & Platform</label>
                <Select
                  className="w-full"
                  value={selectedRecordId}
                  onChange={(e) => setSelectedRecordId(e.target.value)}
                >
                  {data.userGames.map((ug) => {
                    const g = gameById.get(ug.gameId);
                    return (
                      <option key={ug.id} value={ug.id}>
                        {g?.title ?? "Unknown"} — {ug.platformSlug.toUpperCase()}
                      </option>
                    );
                  })}
                </Select>
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1.5">Duration (minutes)</label>
                <Input
                  type="number"
                  min="1"
                  max="1440"
                  value={manualMinutes}
                  onChange={(e) => setManualMinutes(e.target.value)}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1.5">Notes</label>
                <Textarea
                  rows={3}
                  value={manualNotes}
                  onChange={(e) => setManualNotes(e.target.value)}
                  placeholder="Optional recap of this session..."
                />
              </div>
              <Button type="submit" variant="secondary" className="w-full" disabled={savingManual}>
                <Plus className="h-4 w-4" />
                {savingManual ? "Saving..." : "Log session"}
              </Button>
            </form>
          </div>
        </Card>
      </div>

      {/* Session History */}
      <Card className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold">Session History</h2>
          <span className="text-xs text-[var(--text-muted)]">
            {data.playSessions.length} recorded
          </span>
        </div>
        <div className="divide-y divide-[var(--border)]">
          {data.playSessions.map((ses) => {
            const game = gameById.get(ses.gameId);
            return (
              <div
                key={ses.id}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 py-3.5"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 shrink-0">
                    <CoverArt src={game?.coverUrl ?? null} title={game?.title ?? "Game"} />
                  </div>
                  <div className="min-w-0">
                    <Link
                      href={`/library/${ses.gameId}`}
                      className="text-sm font-semibold hover:underline truncate block"
                    >
                      {game?.title ?? "Unknown"}
                    </Link>
                    <p className="text-xs text-[var(--text-secondary)] line-clamp-1">
                      {ses.notes ?? "No session notes"}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2.5 sm:justify-end">
                  <PlatformBadge slug={ses.platformSlug} compact />
                  <SourceBadge source={ses.source} />
                  <span className="font-mono text-sm font-bold tabular-nums min-w-[56px] text-right">
                    {formatMinutes(Math.round(ses.durationSeconds / 60))}
                  </span>
                  <span className="text-xs text-[var(--text-muted)] min-w-[78px] text-right">
                    {formatRelativeDate(ses.startedAt)}
                  </span>
                  <button
                    onClick={() => void deleteSession(ses.id)}
                    aria-label="Delete session"
                    className="rounded-lg p-1.5 text-[var(--text-muted)] hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </Card>
    </div>
  );
}
