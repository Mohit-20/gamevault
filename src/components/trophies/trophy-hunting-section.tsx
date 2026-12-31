"use client";

import * as React from "react";
import {
  AlertTriangle,
  Award,
  Bookmark,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Circle,
  ExternalLink,
  Eye,
  EyeOff,
  Loader2,
  RefreshCw,
  Sparkles,
  Trophy,
} from "lucide-react";
import { Button, Card, Select, TrophyTierBadge } from "@/components/ui/primitives";
import { cn, formatRelativeDate, formatShortDate } from "@/lib/utils";
import type { Achievement, UserAchievement } from "@/types/gamevault";
import type { GuideConfidence, GuideSource, GuideStage, HuntingStage } from "@/lib/ai/types";

interface HuntingNoteRow {
  achievement_id: string;
  hunting_stage: HuntingStage;
  is_flagged_target: boolean;
  checklist_completed: boolean;
  user_note: string | null;
}

interface CachedGuide {
  provider: string;
  modelName: string | null;
  status: "available" | "incomplete" | "unavailable";
  summary: string | null;
  steps: string[];
  prerequisites: string[];
  stage: GuideStage;
  isMissable: boolean | null;
  difficultyRequirement: string | null;
  containsSpoilers: boolean;
  confidence: GuideConfidence;
  verifiedFacts: string[];
  aiInferences: string[];
  sources: GuideSource[];
  retrievedAt: string;
  errorMessage?: string;
}

const STAGE_OPTIONS: Array<{ value: HuntingStage; label: string }> = [
  { value: "unassigned", label: "Unassigned" },
  { value: "story", label: "Story" },
  { value: "missable", label: "Missable" },
  { value: "collectible", label: "Collectible" },
  { value: "difficulty", label: "Difficulty" },
  { value: "multiplayer", label: "Multiplayer" },
  { value: "post_game", label: "Post-Game" },
  { value: "cleanup", label: "Cleanup" },
];

type FilterTab =
  | "all"
  | "locked"
  | "unlocked"
  | "targets"
  | "missable"
  | "collectible"
  | "difficulty"
  | "multiplayer"
  | "post_game";

export function TrophyHuntingSection({
  gameId,
  achievements,
  userAchievements,
  onToast,
}: {
  gameId: string;
  achievements: Achievement[];
  userAchievements: UserAchievement[];
  onToast?: (msg: string, tone?: "default" | "error" | "success") => void;
}) {
  const [expanded, setExpanded] = React.useState(true);
  const [filter, setFilter] = React.useState<FilterTab>("all");
  const [showSpoilers, setShowSpoilers] = React.useState(false);
  const [notesByAch, setNotesByAch] = React.useState<Record<string, HuntingNoteRow>>({});
  const [guidesByAch, setGuidesByAch] = React.useState<Record<string, CachedGuide>>({});
  const [guideOpenId, setGuideOpenId] = React.useState<string | null>(null);
  const [guideLoadingId, setGuideLoadingId] = React.useState<string | null>(null);
  const [revealedSpoilerIds, setRevealedSpoilerIds] = React.useState<Record<string, boolean>>({});
  const [migrationPending, setMigrationPending] = React.useState(false);

  const uaByAch = React.useMemo(
    () => new Map(userAchievements.map((u) => [u.achievementId, u])),
    [userAchievements]
  );

  React.useEffect(() => {
    if (achievements.length === 0) return;
    let cancelled = false;
    fetch(`/api/trophies/hunting?gameId=${encodeURIComponent(gameId)}`)
      .then(async (res) => {
        if (!res.ok) return null;
        return (await res.json()) as {
          notes?: HuntingNoteRow[];
          guides?: Array<Record<string, unknown>>;
          migrationPending?: boolean;
        };
      })
      .then((json) => {
        if (cancelled || !json) return;
        setMigrationPending(Boolean(json.migrationPending));
        const nextNotes: Record<string, HuntingNoteRow> = {};
        for (const n of json.notes ?? []) {
          nextNotes[n.achievement_id] = n;
        }
        setNotesByAch(nextNotes);

        const nextGuides: Record<string, CachedGuide> = {};
        for (const row of json.guides ?? []) {
          const achId = String(row.achievement_id ?? "");
          if (!achId) continue;
          nextGuides[achId] = {
            provider: String(row.provider ?? "unavailable"),
            modelName: row.model_name ? String(row.model_name) : null,
            status: (row.status as CachedGuide["status"]) ?? "unavailable",
            summary: row.summary ? String(row.summary) : null,
            steps: Array.isArray(row.steps) ? (row.steps as string[]) : [],
            prerequisites: Array.isArray(row.prerequisites)
              ? (row.prerequisites as string[])
              : [],
            stage: (row.stage as GuideStage) ?? "unknown",
            isMissable: typeof row.is_missable === "boolean" ? row.is_missable : null,
            difficultyRequirement: row.difficulty_requirement
              ? String(row.difficulty_requirement)
              : null,
            containsSpoilers: Boolean(row.contains_spoilers),
            confidence: (row.confidence as GuideConfidence) ?? "low",
            verifiedFacts: Array.isArray(row.verified_facts)
              ? (row.verified_facts as string[])
              : [],
            aiInferences: Array.isArray(row.ai_inferences)
              ? (row.ai_inferences as string[])
              : [],
            sources: Array.isArray(row.sources) ? (row.sources as GuideSource[]) : [],
            retrievedAt: String(row.retrieved_at ?? new Date().toISOString()),
          };
        }
        setGuidesByAch(nextGuides);
      })
      .catch(() => {
        // Non-blocking: UI still renders verified platform unlock state.
      });
    return () => {
      cancelled = true;
    };
  }, [gameId, achievements.length]);

  const psCount = achievements.filter((a) => a.platformSlug === "psn").length;
  const xboxCount = achievements.filter((a) => a.platformSlug === "xbox").length;
  const headingLabel =
    psCount > 0 && xboxCount > 0
      ? "Trophy & Achievement Hunting"
      : psCount > 0
      ? "Trophy Hunting"
      : "Achievement Hunting";

  const unlockedCount = achievements.filter((a) => uaByAch.get(a.id)?.unlocked).length;
  const completionPct =
    achievements.length > 0
      ? Math.round((unlockedCount / achievements.length) * 100)
      : 0;

  const updateNote = async (
    achievementId: string,
    patch: { huntingStage?: HuntingStage; isFlaggedTarget?: boolean; checklistCompleted?: boolean }
  ) => {
    const existing = notesByAch[achievementId] ?? {
      achievement_id: achievementId,
      hunting_stage: "unassigned" as HuntingStage,
      is_flagged_target: false,
      checklist_completed: false,
      user_note: null,
    };
    const optimistic: HuntingNoteRow = {
      ...existing,
      hunting_stage: patch.huntingStage ?? existing.hunting_stage,
      is_flagged_target: patch.isFlaggedTarget ?? existing.is_flagged_target,
      checklist_completed: patch.checklistCompleted ?? existing.checklist_completed,
    };
    setNotesByAch((prev) => ({ ...prev, [achievementId]: optimistic }));

    try {
      const res = await fetch("/api/trophies/hunting", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          achievementId,
          gameId,
          ...patch,
        }),
      });
      if (!res.ok) {
        setNotesByAch((prev) => ({ ...prev, [achievementId]: existing }));
        onToast?.("Could not save hunting note.", "error");
      }
    } catch {
      setNotesByAch((prev) => ({ ...prev, [achievementId]: existing }));
      onToast?.("Network error while saving hunting note.", "error");
    }
  };

  const fetchGuide = async (achievementId: string, force = false) => {
    setGuideOpenId(achievementId);
    if (!force && guidesByAch[achievementId]) return;
    setGuideLoadingId(achievementId);
    try {
      const res = await fetch(`/api/guides/${encodeURIComponent(achievementId)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ force }),
      });
      const json = (await res.json()) as { guide?: CachedGuide; error?: string };
      if (!res.ok || !json.guide) {
        onToast?.(json.error ?? "Guide unavailable right now.", "error");
        return;
      }
      setGuidesByAch((prev) => ({ ...prev, [achievementId]: json.guide! }));
    } catch {
      onToast?.("Could not reach AI guide service.", "error");
    } finally {
      setGuideLoadingId(null);
    }
  };

  const filtered = achievements.filter((a) => {
    const unlocked = Boolean(uaByAch.get(a.id)?.unlocked);
    const note = notesByAch[a.id];
    const stage =
      note && note.hunting_stage !== "unassigned"
        ? note.hunting_stage
        : guidesByAch[a.id]?.stage ?? "unassigned";

    if (filter === "locked") return !unlocked;
    if (filter === "unlocked") return unlocked;
    if (filter === "targets") return Boolean(note?.is_flagged_target);
    if (filter === "missable")
      return stage === "missable" || guidesByAch[a.id]?.isMissable === true;
    if (filter === "collectible") return stage === "collectible";
    if (filter === "difficulty") return stage === "difficulty";
    if (filter === "multiplayer") return stage === "multiplayer";
    if (filter === "post_game") return stage === "post_game";
    return true;
  });

  const tabs: Array<{ id: FilterTab; label: string }> = [
    { id: "all", label: "All" },
    { id: "locked", label: "Locked" },
    { id: "unlocked", label: "Unlocked" },
    { id: "targets", label: "Targets" },
    { id: "missable", label: "Missable" },
    { id: "collectible", label: "Collectible" },
    { id: "difficulty", label: "Difficulty" },
    { id: "multiplayer", label: "Multiplayer" },
    { id: "post_game", label: "Post-Game" },
  ];

  return (
    <Card className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => setExpanded((e) => !e)}
          aria-expanded={expanded}
          className="flex items-center gap-2 text-left text-base font-bold text-[var(--text)] cursor-pointer"
        >
          {psCount > 0 ? (
            <Trophy className="h-4 w-4 text-[#0052CC]" aria-hidden="true" />
          ) : (
            <Award className="h-4 w-4 text-[#107C41]" aria-hidden="true" />
          )}
          <span>{headingLabel}</span>
          {expanded ? (
            <ChevronUp className="h-4 w-4 text-[var(--text-muted)]" />
          ) : (
            <ChevronDown className="h-4 w-4 text-[var(--text-muted)]" />
          )}
        </button>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowSpoilers((s) => !s)}
            className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface-subtle)] px-2.5 py-1 text-[11px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text)] cursor-pointer"
          >
            {showSpoilers ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
            {showSpoilers ? "Spoilers shown" : "Spoilers hidden"}
          </button>
          <span className="font-mono text-xs font-semibold tabular-nums text-[var(--text-muted)]">
            {unlockedCount}/{achievements.length} ({completionPct}%)
          </span>
        </div>
      </div>

      {/* Completion progress bar */}
      {achievements.length > 0 && (
        <div className="space-y-1.5">
          <div
            className="h-2 w-full overflow-hidden rounded-full bg-[var(--surface-subtle)]"
            role="progressbar"
            aria-valuenow={completionPct}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label={`${headingLabel} completion`}
          >
            <div
              className="h-full rounded-full bg-[var(--accent)] transition-all duration-300"
              style={{ width: `${completionPct}%` }}
            />
          </div>
          <p className="text-[11px] text-[var(--text-muted)]">
            Unlock states reflect verified platform sync only. Hunting stages and AI guides never change unlock status.
          </p>
          {migrationPending && (
            <p className="text-[11px] text-[var(--warning)]">
              Apply Supabase migrations 0006 &amp; 0007 to persist hunting notes and cached AI guides across devices.
            </p>
          )}
        </div>
      )}

      {expanded && (
        <>
          {achievements.length === 0 ? (
            <p className="py-6 text-center text-xs text-[var(--text-muted)]">
              No achievements synced yet for this title.
            </p>
          ) : (
            <>
              <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Filter hunting list">
                {tabs.map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={filter === tab.id}
                    onClick={() => setFilter(tab.id)}
                    className={cn(
                      "rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer",
                      filter === tab.id
                        ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                        : "border-[var(--border)] bg-[var(--surface)] text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)]"
                    )}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {filtered.length === 0 ? (
                <p className="py-6 text-center text-xs text-[var(--text-muted)]">
                  No items match this filter.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {filtered.map((a) => {
                    const ua = uaByAch.get(a.id);
                    const note = notesByAch[a.id];
                    const guide = guidesByAch[a.id];
                    const isGuideOpen = guideOpenId === a.id;
                    const isLoadingGuide = guideLoadingId === a.id;
                    const isHiddenLocked = a.isHidden && !ua?.unlocked && !showSpoilers;
                    const stageVal: HuntingStage = note?.hunting_stage ?? "unassigned";
                    const guideSpoilersBlocked =
                      Boolean(guide?.containsSpoilers) && !showSpoilers && !revealedSpoilerIds[a.id];

                    return (
                      <div
                        key={a.id}
                        className="rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)]/40 p-3 space-y-2.5"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-start gap-2.5 min-w-0">
                            {ua?.unlocked ? (
                              <CheckCircle2
                                className="mt-0.5 h-4 w-4 shrink-0 text-[var(--success)]"
                                aria-label="Unlocked"
                              />
                            ) : (
                              <Circle
                                className="mt-0.5 h-4 w-4 shrink-0 text-[var(--text-muted)]"
                                aria-label="Locked"
                              />
                            )}
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <p className="text-xs font-semibold text-[var(--text)]">
                                  {a.title}
                                </p>
                                {(stageVal === "missable" || guide?.isMissable === true) && (
                                  <span className="inline-flex items-center gap-1 rounded-full bg-[var(--warning-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--warning)]">
                                    <AlertTriangle className="h-3 w-3" /> Missable
                                  </span>
                                )}
                              </div>
                              <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
                                {isHiddenLocked
                                  ? "Hidden detail — toggle Spoilers shown to view."
                                  : a.description ?? "No official description provided."}
                              </p>
                              {ua?.unlockedAt && (
                                <p className="mt-1 text-[10px] text-[var(--text-muted)] tabular-nums">
                                  Unlocked {formatRelativeDate(ua.unlockedAt)}
                                </p>
                              )}
                            </div>
                          </div>

                          <div className="shrink-0">
                            {a.platformSlug === "psn" && a.trophyTier ? (
                              <TrophyTierBadge tier={a.trophyTier} />
                            ) : (
                              <span className="rounded-full border border-[#107C41]/25 bg-[#107C41]/10 px-2 py-0.5 text-[11px] font-semibold text-[#0C6635] dark:text-[#6EE7A0] tabular-nums">
                                {a.gamerscore ?? 0}G
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Hunting controls (decoupled from actual unlock status) */}
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <Select
                            aria-label={`Hunting stage for ${a.title}`}
                            value={stageVal}
                            onChange={(e) =>
                              void updateNote(a.id, {
                                huntingStage: e.target.value as HuntingStage,
                              })
                            }
                            className="h-8 min-w-[126px] text-[11px]"
                          >
                            {STAGE_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </Select>

                          <button
                            type="button"
                            onClick={() =>
                              void updateNote(a.id, {
                                isFlaggedTarget: !note?.is_flagged_target,
                              })
                            }
                            className={cn(
                              "inline-flex h-8 items-center gap-1 rounded-lg border px-2.5 text-[11px] font-semibold transition-colors cursor-pointer",
                              note?.is_flagged_target
                                ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                                : "border-[var(--border)] bg-[var(--surface)] text-[var(--text-secondary)] hover:bg-[var(--surface-hover)]"
                            )}
                          >
                            <Bookmark className="h-3 w-3" />
                            {note?.is_flagged_target ? "Targeted" : "Target"}
                          </button>

                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            onClick={() => {
                              if (isGuideOpen && !isLoadingGuide) {
                                setGuideOpenId(null);
                              } else {
                                void fetchGuide(a.id, false);
                              }
                            }}
                          >
                            <Sparkles className="h-3 w-3" />
                            {isGuideOpen ? "Hide guide" : "How to unlock"}
                          </Button>
                        </div>

                        {/* AI Guide Panel */}
                        {isGuideOpen && (
                          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 text-xs space-y-2.5">
                            {isLoadingGuide ? (
                              <div className="flex items-center gap-2 py-2 text-[var(--text-muted)]">
                                <Loader2 className="h-4 w-4 animate-spin" />
                                Researching unlock steps...
                              </div>
                            ) : !guide ? (
                              <p className="text-[var(--text-muted)]">
                                No guide loaded yet. Try again.
                              </p>
                            ) : guideSpoilersBlocked ? (
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <p className="text-[var(--warning)]">
                                  This guide may contain story spoilers.
                                </p>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() =>
                                    setRevealedSpoilerIds((prev) => ({
                                      ...prev,
                                      [a.id]: true,
                                    }))
                                  }
                                >
                                  Reveal spoiler guide
                                </Button>
                              </div>
                            ) : (
                              <>
                                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] pb-2">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="rounded-full bg-[var(--surface-subtle)] px-2 py-0.5 text-[10px] font-semibold capitalize text-[var(--text-secondary)]">
                                      Confidence: {guide.confidence}
                                    </span>
                                    <span className="rounded-full bg-[var(--surface-subtle)] px-2 py-0.5 text-[10px] font-semibold uppercase text-[var(--text-muted)]">
                                      {guide.provider}
                                    </span>
                                    {guide.difficultyRequirement && (
                                      <span className="rounded-full bg-[var(--warning-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--warning)]">
                                        {guide.difficultyRequirement}
                                      </span>
                                    )}
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => void fetchGuide(a.id, true)}
                                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--accent)] hover:underline cursor-pointer"
                                  >
                                    <RefreshCw className="h-3 w-3" /> Refresh
                                  </button>
                                </div>

                                {guide.summary && (
                                  <p className="text-[var(--text)] leading-relaxed">
                                    {guide.summary}
                                  </p>
                                )}

                                {guide.steps.length > 0 && (
                                  <ol className="list-decimal space-y-1 pl-4 text-[var(--text-secondary)]">
                                    {guide.steps.map((step, i) => (
                                      <li key={i}>{step}</li>
                                    ))}
                                  </ol>
                                )}

                                {guide.prerequisites.length > 0 && (
                                  <p className="text-[11px] text-[var(--text-secondary)]">
                                    <strong className="text-[var(--text)]">Prerequisites: </strong>
                                    {guide.prerequisites.join(" · ")}
                                  </p>
                                )}

                                {guide.verifiedFacts.length > 0 && (
                                  <div className="rounded-lg bg-[var(--success-soft)]/60 p-2 text-[11px] text-[var(--text)]">
                                    <strong>Verified facts: </strong>
                                    {guide.verifiedFacts.join(" ")}
                                  </div>
                                )}

                                {guide.aiInferences.length > 0 && (
                                  <div className="rounded-lg bg-[var(--surface-subtle)] p-2 text-[11px] text-[var(--text-secondary)]">
                                    <strong>AI guidance / inference: </strong>
                                    {guide.aiInferences.join(" ")}
                                  </div>
                                )}

                                {guide.sources.length > 0 && (
                                  <div className="flex flex-wrap items-center gap-2 pt-1">
                                    <span className="text-[10px] font-semibold text-[var(--text-muted)]">
                                      Sources:
                                    </span>
                                    {guide.sources.map((src) => (
                                      <a
                                        key={src.url}
                                        href={src.url}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--accent)] hover:underline"
                                      >
                                        {src.domain}
                                        <ExternalLink className="h-3 w-3" />
                                      </a>
                                    ))}
                                  </div>
                                )}

                                <p className="text-[10px] text-[var(--text-muted)] tabular-nums">
                                  Retrieved {formatShortDate(guide.retrievedAt)} · Does not alter unlock status.
                                </p>
                              </>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </>
      )}
    </Card>
  );
}
