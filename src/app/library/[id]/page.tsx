"use client";

import * as React from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  ArrowLeft,
  Award,
  CheckCircle2,
  Circle,
  Clock,
  Play,
  Star,
  Trash2,
  Trophy,
} from "lucide-react";
import { useGameVault } from "@/components/providers/gamevault-provider";
import {
  Button,
  Card,
  Input,
  PlatformBadge,
  Select,
  Skeleton,
  SourceBadge,
  StatusBadge,
  Textarea,
  TrophyTierBadge,
} from "@/components/ui/primitives";
import {
  formatHours,
  formatMinutes,
  formatRelativeDate,
  formatShortDate,
  getUserGamePlaytimeBreakdown,
} from "@/lib/utils";
import type { GameStatus } from "@/types/gamevault";

export default function GameDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const { data, loading, refresh, startSession, toast } = useGameVault();
  const [selectedRecordId, setSelectedRecordId] = React.useState<string>("");

  const entry = React.useMemo(
    () => data?.unifiedLibrary.find((e) => e.game.id === params.id) ?? null,
    [data, params.id]
  );

  const activeRecord = React.useMemo(() => {
    if (!entry) return null;
    return (
      entry.records.find((r) => r.id === selectedRecordId) ?? entry.records[0]!
    );
  }, [entry, selectedRecordId]);

  const [manualHours, setManualHours] = React.useState("0");
  const [status, setStatus] = React.useState<GameStatus>("backlog");
  const [notes, setNotes] = React.useState("");
  const [rating, setRating] = React.useState("9");
  const [reviewHeadline, setReviewHeadline] = React.useState("");
  const [reviewBody, setReviewBody] = React.useState("");
  const [savingRecord, setSavingRecord] = React.useState(false);
  const [savingReview, setSavingReview] = React.useState(false);

  React.useEffect(() => {
    if (!activeRecord) return;
    setManualHours(String(Number((activeRecord.manualPlaytimeMinutes / 60).toFixed(1))));
    setStatus(activeRecord.status);
    setNotes(activeRecord.notes ?? "");
  }, [activeRecord]);

  React.useEffect(() => {
    if (!entry) return;
    setRating(String(entry.review?.rating ?? entry.records[0]?.personalRating ?? 8.5));
    setReviewHeadline(entry.review?.headline ?? "");
    setReviewBody(entry.review?.body ?? "");
  }, [entry]);

  if (loading || !data) {
    return (
      <div className="gv-game-detail space-y-6">
        <Skeleton className="h-64 w-full" />
        <Skeleton className="h-40 w-full" />
      </div>
    );
  }

  if (!entry || !activeRecord) {
    return (
      <Card className="py-16 text-center space-y-4">
        <h1 className="text-xl font-bold">Game not found in your library</h1>
        <Link href="/library">
          <Button variant="secondary">
            <ArrowLeft className="h-4 w-4" />
            Back to Library
          </Button>
        </Link>
      </Card>
    );
  }

  const gameSessions = data.playSessions.filter((s) => s.gameId === entry.game.id);
  const gameAchievements = data.achievements.filter((a) => a.gameId === entry.game.id);
  const uaByAch = new Map(data.userAchievements.map((u) => [u.achievementId, u]));
  const psAchievements = gameAchievements.filter((a) => a.platformSlug === "psn");
  const xboxAchievements = gameAchievements.filter((a) => a.platformSlug === "xbox");

  const saveRecord = async () => {
    setSavingRecord(true);
    try {
      const res = await fetch(`/api/library/${activeRecord.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status,
          manualPlaytimeMinutes: Math.max(0, Math.round(Number(manualHours || 0) * 60)),
          notes: notes.trim() || null,
        }),
      });
      if (!res.ok) {
        toast("Failed to update record.", "error");
        return;
      }
      toast("Platform record updated.", "success");
      await refresh();
    } finally {
      setSavingRecord(false);
    }
  };

  const deleteRecord = async () => {
    const res = await fetch(`/api/library/${activeRecord.id}`, { method: "DELETE" });
    if (res.ok) {
      toast("Removed platform record.");
      await refresh();
      if (entry.records.length <= 1) router.push("/library");
    }
  };

  const saveReview = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingReview(true);
    try {
      const res = await fetch("/api/reviews", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          gameId: entry.game.id,
          rating: Math.min(10, Math.max(0, Number(rating))),
          headline: reviewHeadline.trim() || null,
          body: reviewBody.trim() || null,
          containsSpoilers: false,
          isPublic: true,
        }),
      });
      if (res.ok) {
        toast("Personal review saved.", "success");
        await refresh();
      }
    } finally {
      setSavingReview(false);
    }
  };

  return (
    <div className="gv-game-detail space-y-6">
      <Link
        href="/library"
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text)]"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        Back to Library
      </Link>

      {/* Cinematic game identity hero — all values come from the existing library record. */}
      <section className="gv-game-hero" style={{ backgroundImage: (entry.game.heroUrl || entry.game.coverUrl) ? `url(${entry.game.heroUrl || entry.game.coverUrl})` : undefined }}>
        <div className="gv-game-hero-top">
          <Link href="/library" className="gv-game-back"><ArrowLeft className="h-4 w-4" /> Back to Library</Link>
          <div className="flex flex-wrap gap-2">{entry.records.map((r) => <PlatformBadge key={r.id} slug={r.platformSlug} />)}</div>
        </div>
        <div className="gv-game-hero-copy">
          <div className="flex flex-wrap items-center gap-2 mb-4">
            <StatusBadge status={entry.primaryStatus} />
            {entry.review && <span className="gv-game-rating"><Star className="h-3.5 w-3.5 fill-current" /> {entry.review.rating.toFixed(1)} / 10 · Your rating</span>}
          </div>
          <p className="gv-eyebrow">YOUR GAME PROFILE</p>
          <h1>{entry.game.title}</h1>
          <p className="gv-game-summary">{entry.game.summary ?? "No description available yet."}</p>
          <div className="flex flex-wrap gap-2 mt-4">{entry.game.genres.map((g) => <span key={g} className="gv-game-genre">{g}</span>)}</div>
          <div className="gv-game-hero-meta">
            <div><span>Total playtime</span><strong>{entry.totalPlaytimeMinutes === 0 && entry.records.every((record) => record.isPlaytimeIncomplete) ? "Unavailable" : formatHours(entry.totalPlaytimeMinutes)}</strong></div>
            <div><span>Developer</span><strong>{entry.game.developer ?? "—"}</strong></div>
            <div><span>Publisher</span><strong>{entry.game.publisher ?? "—"}</strong></div>
            <div><span>Release date</span><strong>{formatShortDate(entry.game.releaseDate)}</strong></div>
          </div>
          <div className="mt-6"><Button onClick={() => startSession({ gameId: entry.game.id, userGameId: activeRecord.id, platformSlug: activeRecord.platformSlug })}><Play className="h-4 w-4 fill-current" /> Start session</Button></div>
        </div>
        <div className="gv-game-hero-foot"><span>OWNED ON</span>{entry.records.map((r) => <PlatformBadge key={r.id} slug={r.platformSlug} />)}</div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Platform-specific record editor */}
        <Card className="lg:col-span-2 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold">Platform Records & Playtime Sources</h2>
              <p className="text-xs text-[var(--text-secondary)]">
                Synced, session-tracked, manual, and imported minutes are stored separately.
              </p>
            </div>
            {entry.records.length > 1 && (
              <div className="flex gap-1.5">
                {entry.records.map((r) => (
                  <button
                    key={r.id}
                    onClick={() => setSelectedRecordId(r.id)}
                    className={`rounded-lg px-2.5 py-1 text-xs font-semibold border cursor-pointer ${
                      activeRecord.id === r.id
                        ? "border-[var(--text)] bg-[var(--text)] text-[var(--bg)]"
                        : "border-[var(--border)] text-[var(--text-secondary)]"
                    }`}
                  >
                    {r.platformSlug.toUpperCase()}
                  </button>
                ))}
              </div>
            )}
          </div>

          {(() => {
            const b = getUserGamePlaytimeBreakdown(activeRecord);
            return (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {(
                  [
                    ["platform_sync", b.bySource.platform_sync],
                    ["session_tracker", b.bySource.session_tracker],
                    ["manual", b.bySource.manual],
                    ["imported", b.bySource.imported],
                  ] as const
                ).map(([source, mins]) => (
                  <div
                    key={source}
                    className="rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)]/55 p-3 space-y-1.5"
                  >
                    <SourceBadge source={source} />
                    <p className="font-mono text-lg font-bold tabular-nums">
                      {formatHours(mins)}
                    </p>
                  </div>
                ))}
              </div>
            );
          })()}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-[var(--border)]">
            <div>
              <label className="block text-xs font-semibold mb-1.5">Completion Status</label>
              <Select
                className="w-full"
                value={status}
                onChange={(e) => setStatus(e.target.value as GameStatus)}
              >
                <option value="playing">Currently Playing</option>
                <option value="completed">Completed</option>
                <option value="backlog">Backlog</option>
                <option value="wishlist">Wishlist</option>
                <option value="paused">Paused</option>
                <option value="dropped">Dropped</option>
              </Select>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1.5">
                Manual Playtime Bucket (hours)
              </label>
              <Input
                type="number"
                min="0"
                step="0.5"
                value={manualHours}
                onChange={(e) => setManualHours(e.target.value)}
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1.5">Notes</label>
            <Textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Build notes, trophy goals, co-op details..."
            />
          </div>
          <div className="flex items-center justify-between pt-2">
            <Button variant="ghost" size="sm" onClick={deleteRecord} className="text-red-600 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-950/30">
              <Trash2 className="h-3.5 w-3.5" />
              Remove record
            </Button>
            <Button onClick={saveRecord} disabled={savingRecord}>
              {savingRecord ? "Saving..." : "Save changes"}
            </Button>
          </div>
        </Card>

        {/* Personal Review Card */}
        <Card>
          <h2 className="text-base font-bold mb-1">Personal Review</h2>
          <p className="text-xs text-[var(--text-secondary)] mb-4">
            Rate and reflect on your playthrough.
          </p>
          <form onSubmit={saveReview} className="space-y-3.5">
            <div>
              <label className="block text-xs font-semibold mb-1.5">
                Rating (0 – 10)
              </label>
              <Input
                type="number"
                min="0"
                max="10"
                step="0.1"
                value={rating}
                onChange={(e) => setRating(e.target.value)}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1.5">Headline</label>
              <Input
                value={reviewHeadline}
                onChange={(e) => setReviewHeadline(e.target.value)}
                placeholder="One-line takeaway"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1.5">Review</label>
              <Textarea
                rows={5}
                value={reviewBody}
                onChange={(e) => setReviewBody(e.target.value)}
                placeholder="What stood out about gameplay, story, art direction..."
              />
            </div>
            <Button type="submit" className="w-full" disabled={savingReview}>
              {savingReview ? "Saving..." : "Save review"}
            </Button>
          </form>
        </Card>
      </div>

      {/* Achievements / Trophies & Session History */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <Card className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold flex items-center gap-2">
              {psAchievements.length > 0 ? (
                <Trophy className="h-4 w-4 text-[#0052CC]" />
              ) : (
                <Award className="h-4 w-4 text-[#107C41]" />
              )}
              Trophies & Achievements
            </h2>
            <span className="text-xs text-[var(--text-muted)]">
              {gameAchievements.length} tracked
            </span>
          </div>
          {gameAchievements.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)] py-6 text-center">
              No achievements synced yet for this title.
            </p>
          ) : (
            <div className="space-y-2.5">
              {[...psAchievements, ...xboxAchievements].map((a) => {
                const ua = uaByAch.get(a.id);
                return (
                  <div
                    key={a.id}
                    className="flex items-start justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)]/40 p-3"
                  >
                    <div className="flex items-start gap-2.5 min-w-0">
                      {ua?.unlocked ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                      ) : (
                        <Circle className="h-4 w-4 text-[var(--text-muted)] shrink-0 mt-0.5" />
                      )}
                      <div className="min-w-0">
                        <p className="text-xs font-semibold">{a.title}</p>
                        <p className="text-[11px] text-[var(--text-secondary)]">
                          {a.description}
                        </p>
                        {ua?.unlockedAt && (
                          <p className="text-[10px] text-[var(--text-muted)] mt-1">
                            Unlocked {formatRelativeDate(ua.unlockedAt)}
                          </p>
                        )}
                      </div>
                    </div>
                    <div className="shrink-0">
                      {a.platformSlug === "psn" && a.trophyTier ? (
                        <TrophyTierBadge tier={a.trophyTier} />
                      ) : (
                        <span className="rounded-full border border-[#107C41]/25 bg-[#107C41]/10 px-2 py-0.5 text-[11px] font-semibold text-[#0C6635] dark:text-[#6EE7A0]">
                          {a.gamerscore}G
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Card>

        <Card className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold flex items-center gap-2">
              <Clock className="h-4 w-4 text-[var(--text-muted)]" />
              Session History
            </h2>
            <span className="text-xs text-[var(--text-muted)]">
              {gameSessions.length} sessions
            </span>
          </div>
          {gameSessions.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)] py-6 text-center">
              No tracked sessions yet. Click &quot;Start session&quot; above to begin.
            </p>
          ) : (
            <div className="space-y-2.5">
              {gameSessions.map((ses) => (
                <div
                  key={ses.id}
                  className="rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)]/40 p-3 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <PlatformBadge slug={ses.platformSlug} compact />
                      <span className="font-mono text-xs font-bold tabular-nums">
                        {formatMinutes(Math.round(ses.durationSeconds / 60))}
                      </span>
                    </div>
                    <span className="text-[11px] text-[var(--text-muted)]">
                      {formatRelativeDate(ses.startedAt)}
                    </span>
                  </div>
                  {ses.notes && (
                    <p className="text-xs text-[var(--text-secondary)]">{ses.notes}</p>
                  )}
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
