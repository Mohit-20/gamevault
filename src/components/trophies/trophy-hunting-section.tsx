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
  Lightbulb,
  ListChecks,
  Loader2,
  MapPin,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trophy,
} from "lucide-react";
import { Button, Card, Select, TrophyTierBadge } from "@/components/ui/primitives";
import { cn, formatRelativeDate, formatShortDate } from "@/lib/utils";
import type { Achievement, UserAchievement } from "@/types/gamevault";
import type {
  GuideConfidence,
  GuideSource,
  GuideSourceStatus,
  GuideStage,
  HuntingStage,
} from "@/lib/ai/types";

interface HuntingNoteRow {
  achievement_id: string;
  hunting_stage: HuntingStage;
  is_flagged_target: boolean;
  checklist_completed: boolean;
  user_note: string | null;
}

interface CachedGuide {
  achievementId?: string;
  gameId?: string;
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

interface ParsedGuideSections {
  locationLine: string | null;
  postGameLine: string | null;
  playthroughLine: string | null;
  verifiedFacts: string[];
  proTips: string[];
  commonMistakes: string[];
  otherInferences: string[];
  groundedSources: GuideSource[];
  searchSources: GuideSource[];
}

function extractGuideSections(guide: CachedGuide): ParsedGuideSections {
  let locationLine: string | null = null;
  let postGameLine: string | null = null;
  let playthroughLine: string | null = null;
  const verifiedFacts: string[] = [];

  for (const fact of guide.verifiedFacts) {
    const clean = fact.trim();
    if (!clean) continue;
    if (/^location\s*\/\s*mission:/i.test(clean)) {
      locationLine = clean.replace(/^location\s*\/\s*mission:\s*/i, "").trim();
    } else if (/^post-game:/i.test(clean)) {
      postGameLine = clean.replace(/^post-game:\s*/i, "").trim();
    } else if (/^playthroughs:/i.test(clean)) {
      playthroughLine = clean.replace(/^playthroughs:\s*/i, "").trim();
    } else {
      verifiedFacts.push(clean);
    }
  }

  const proTips: string[] = [];
  const commonMistakes: string[] = [];
  const otherInferences: string[] = [];

  for (const item of guide.aiInferences) {
    const clean = item.trim();
    if (!clean) continue;
    if (/^pro tip:/i.test(clean)) {
      proTips.push(clean.replace(/^pro tip:\s*/i, "").trim());
    } else if (/^common mistake:/i.test(clean)) {
      commonMistakes.push(clean.replace(/^common mistake:\s*/i, "").trim());
    } else {
      otherInferences.push(clean);
    }
  }

  const isReadSource = (s: GuideSource) =>
    s.retrievalStatus === "extracted" ||
    s.retrievalStatus === "verified" ||
    (s.sourceKind === "grounded" &&
      s.retrievalStatus !== "inaccessible" &&
      s.retrievalStatus !== "discovered");

  const groundedSources = guide.sources.filter(isReadSource);
  const searchSources = guide.sources.filter((s) => !isReadSource(s));

  return {
    locationLine,
    postGameLine,
    playthroughLine,
    verifiedFacts,
    proTips,
    commonMistakes,
    otherInferences,
    groundedSources,
    searchSources,
  };
}

function renderInlineMarkdown(text: string): React.ReactNode[] {
  const tokens = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return tokens.map((tok, i) => {
    if (tok.startsWith("**") && tok.endsWith("**") && tok.length > 4) {
      return (
        <strong key={i} className="font-semibold text-[var(--text)]">
          {tok.slice(2, -2)}
        </strong>
      );
    }
    if (tok.startsWith("`") && tok.endsWith("`") && tok.length > 2) {
      return (
        <code
          key={i}
          className="rounded bg-[var(--surface-subtle)] px-1 py-0.5 font-mono text-[11px]"
        >
          {tok.slice(1, -1)}
        </code>
      );
    }
    return tok;
  });
}

function GuideMarkdown({ text }: { text: string }) {
  const lines = text.replace(/\r/g, "").split("\n");
  const blocks: React.ReactNode[] = [];
  let bullets: string[] = [];
  let numbered: string[] = [];
  let keyIdx = 0;

  const flushLists = () => {
    if (bullets.length > 0) {
      blocks.push(
        <ul
          key={`ul-${keyIdx++}`}
          className="list-disc space-y-1 pl-5 text-[12px] leading-relaxed text-[var(--text-secondary)]"
        >
          {bullets.map((item, idx) => (
            <li key={idx}>{renderInlineMarkdown(item)}</li>
          ))}
        </ul>
      );
      bullets = [];
    }
    if (numbered.length > 0) {
      blocks.push(
        <ol
          key={`ol-${keyIdx++}`}
          className="list-decimal space-y-1.5 pl-5 text-[12px] leading-relaxed text-[var(--text)]"
        >
          {numbered.map((item, idx) => (
            <li key={idx}>{renderInlineMarkdown(item)}</li>
          ))}
        </ol>
      );
      numbered = [];
    }
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      flushLists();
      continue;
    }
    const headingMatch = line.match(/^#{1,4}\s+(.+)$/);
    if (headingMatch?.[1]) {
      flushLists();
      blocks.push(
        <h4
          key={`h-${keyIdx++}`}
          className="pt-2 text-[12px] font-bold text-[var(--text)] first:pt-0"
        >
          {renderInlineMarkdown(headingMatch[1])}
        </h4>
      );
      continue;
    }
    const bulletMatch = line.match(/^[-*•]\s+(.+)$/);
    if (bulletMatch?.[1]) {
      if (numbered.length > 0) flushLists();
      bullets.push(bulletMatch[1]);
      continue;
    }
    const numMatch = line.match(/^\d+\.\s+(.+)$/);
    if (numMatch?.[1]) {
      if (bullets.length > 0) flushLists();
      numbered.push(numMatch[1]);
      continue;
    }
    flushLists();
    blocks.push(
      <p
        key={`p-${keyIdx++}`}
        className="text-[12px] leading-relaxed text-[var(--text)]"
      >
        {renderInlineMarkdown(line)}
      </p>
    );
  }
  flushLists();

  return <div className="space-y-2">{blocks}</div>;
}

function GuideSection({
  id,
  title,
  icon,
  defaultOpen = true,
  tone = "default",
  children,
}: {
  id: string;
  title: string;
  icon?: React.ReactNode;
  defaultOpen?: boolean;
  tone?: "default" | "warning" | "success" | "muted";
  children: React.ReactNode;
}) {
  const [open, setOpen] = React.useState(defaultOpen);
  const toneClass =
    tone === "warning"
      ? "border-amber-500/25 bg-amber-500/10"
      : tone === "success"
      ? "border-emerald-500/20 bg-emerald-500/5"
      : tone === "muted"
      ? "border-[var(--border)] bg-[var(--surface-subtle)]/60"
      : "border-[var(--border)] bg-[var(--surface)]";

  return (
    <div className={cn("rounded-lg border overflow-hidden", toneClass)}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-controls={`guide-section-${id}`}
        className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-[11px] font-semibold text-[var(--text)] hover:bg-[var(--surface-hover)]/40 cursor-pointer"
      >
        <span className="inline-flex items-center gap-1.5 min-w-0">
          {icon}
          <span className="truncate">{title}</span>
        </span>
        {open ? (
          <ChevronUp className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
        ) : (
          <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
        )}
      </button>
      {open && (
        <div
          id={`guide-section-${id}`}
          className="px-3 pb-2.5 pt-0.5 text-[11px] leading-relaxed"
        >
          {children}
        </div>
      )}
    </div>
  );
}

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
  const [guideLoadingIds, setGuideLoadingIds] = React.useState<Record<string, boolean>>({});
  const [revealedSpoilerIds, setRevealedSpoilerIds] = React.useState<Record<string, boolean>>({});
  const [migrationPending, setMigrationPending] = React.useState(false);

  const activeGameIdRef = React.useRef(gameId);
  const requestSeqRef = React.useRef<Record<string, number>>({});

  React.useEffect(() => {
    activeGameIdRef.current = gameId;
    setNotesByAch({});
    setGuidesByAch({});
    setGuideOpenId(null);
    setGuideLoadingIds({});
    setRevealedSpoilerIds({});
  }, [gameId]);

  const uaByAch = React.useMemo(
    () => new Map(userAchievements.map((u) => [u.achievementId, u])),
    [userAchievements]
  );

  React.useEffect(() => {
    if (achievements.length === 0) return;
    let cancelled = false;
    const requestedGameId = gameId;

    fetch(`/api/trophies/hunting?gameId=${encodeURIComponent(requestedGameId)}`)
      .then(async (res) => {
        if (!res.ok) return null;
        return (await res.json()) as {
          notes?: HuntingNoteRow[];
          guides?: Array<Record<string, unknown>>;
          migrationPending?: boolean;
        };
      })
      .then((json) => {
        if (cancelled || !json || activeGameIdRef.current !== requestedGameId) return;
        setMigrationPending(Boolean(json.migrationPending));
        const nextNotes: Record<string, HuntingNoteRow> = {};
        for (const n of json.notes ?? []) {
          nextNotes[n.achievement_id] = n;
        }
        setNotesByAch(nextNotes);

        const nextGuides: Record<string, CachedGuide> = {};
        for (const row of json.guides ?? []) {
          const achId = String(row.achievement_id ?? "");
          const rowGameId = row.game_id ? String(row.game_id) : "";
          if (!achId) continue;
          // Ignore any cached row that does not match the current game.
          if (rowGameId && rowGameId !== requestedGameId) continue;
          nextGuides[achId] = {
            achievementId: achId,
            gameId: rowGameId || requestedGameId,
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
    patch: {
      huntingStage?: HuntingStage;
      isFlaggedTarget?: boolean;
      checklistCompleted?: boolean;
    }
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

    const reqGameId = gameId;
    const nextSeq = (requestSeqRef.current[achievementId] ?? 0) + 1;
    requestSeqRef.current[achievementId] = nextSeq;

    setGuideLoadingIds((prev) => ({ ...prev, [achievementId]: true }));
    try {
      const res = await fetch(`/api/guides/${encodeURIComponent(achievementId)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ force, gameId: reqGameId }),
      });
      const json = (await res.json()) as { guide?: CachedGuide; error?: string };

      // Ignore stale responses if the user switched games or issued a newer request for this achievement.
      if (
        activeGameIdRef.current !== reqGameId ||
        requestSeqRef.current[achievementId] !== nextSeq
      ) {
        return;
      }

      if (!res.ok || !json.guide) {
        onToast?.(json.error ?? "Guide unavailable right now.", "error");
        return;
      }

      // Guard against cross-achievement or cross-game contamination.
      if (
        (json.guide.achievementId && json.guide.achievementId !== achievementId) ||
        (json.guide.gameId && json.guide.gameId !== reqGameId)
      ) {
        onToast?.("Received a mismatched guide response. Please refresh.", "error");
        return;
      }

      const verifiedGuide: CachedGuide = {
        ...json.guide,
        achievementId,
        gameId: reqGameId,
      };
      setGuidesByAch((prev) => ({ ...prev, [achievementId]: verifiedGuide }));
    } catch {
      if (
        activeGameIdRef.current === reqGameId &&
        requestSeqRef.current[achievementId] === nextSeq
      ) {
        onToast?.("Could not reach AI guide service.", "error");
      }
    } finally {
      if (
        activeGameIdRef.current === reqGameId &&
        requestSeqRef.current[achievementId] === nextSeq
      ) {
        setGuideLoadingIds((prev) => {
          const next = { ...prev };
          delete next[achievementId];
          return next;
        });
      }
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
            {showSpoilers ? (
              <Eye className="h-3.5 w-3.5" />
            ) : (
              <EyeOff className="h-3.5 w-3.5" />
            )}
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
            Unlock states reflect verified platform sync only. Hunting stages and AI
            guides never change unlock status.
          </p>
          {migrationPending && (
            <p className="text-[11px] text-[var(--warning)]">
              Apply Supabase migrations 0006 &amp; 0007 to persist hunting notes and
              cached AI guides across devices.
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
              <div
                className="flex flex-wrap gap-1.5"
                role="tablist"
                aria-label="Filter hunting list"
              >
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
                    const isLoadingGuide = Boolean(guideLoadingIds[a.id]);
                    const isHiddenLocked = a.isHidden && !ua?.unlocked && !showSpoilers;
                    const stageVal: HuntingStage = note?.hunting_stage ?? "unassigned";
                    const guideSpoilersBlocked =
                      Boolean(guide?.containsSpoilers) &&
                      !showSpoilers &&
                      !revealedSpoilerIds[a.id];
                    const sections = guide ? extractGuideSections(guide) : null;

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
                                {(stageVal === "missable" ||
                                  guide?.isMissable === true) && (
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
                              <div className="flex items-center gap-2 py-3 text-[var(--text-muted)]">
                                <Loader2 className="h-4 w-4 animate-spin" />
                                Researching verified walkthrough steps for &ldquo;{a.title}&rdquo;...
                              </div>
                            ) : !guide || !sections ? (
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
                                {/* Header metadata bar */}
                                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] pb-2">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="rounded-full bg-[var(--surface-subtle)] px-2 py-0.5 text-[10px] font-semibold uppercase text-[var(--text-muted)]">
                                      {guide.provider}
                                    </span>
                                    {guide.difficultyRequirement && (
                                      <span className="rounded-full bg-[var(--warning-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--warning)]">
                                        {guide.difficultyRequirement}
                                      </span>
                                    )}
                                    {guide.status === "incomplete" && (
                                      <span className="rounded-full bg-amber-500/10 border border-amber-500/25 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                                        Incomplete info
                                      </span>
                                    )}
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => void fetchGuide(a.id, true)}
                                    disabled={isLoadingGuide}
                                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--accent)] hover:underline cursor-pointer disabled:opacity-50"
                                  >
                                    <RefreshCw className="h-3 w-3" /> Refresh
                                  </button>
                                </div>

                                {/* Missable warning */}
                                {guide.isMissable === true && (
                                  <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-900 flex items-start gap-2">
                                    <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                                    <span>
                                      <strong>Missable:</strong> Complete this before the
                                      point of no return or it may require another
                                      playthrough.
                                    </span>
                                  </div>
                                )}

                                {/* Quick Overview */}
                                {guide.summary && (
                                  <GuideMarkdown text={guide.summary} />
                                )}

                                {/* Compact key facts pills (Location, Post-game, Playthroughs) */}
                                {(sections.locationLine ||
                                  sections.postGameLine ||
                                  sections.playthroughLine) && (
                                  <div className="flex flex-col gap-1.5 rounded-lg bg-[var(--surface-subtle)]/70 p-2.5 text-[11px] text-[var(--text-secondary)]">
                                    {sections.locationLine && (
                                      <div className="flex items-start gap-1.5">
                                        <MapPin className="h-3.5 w-3.5 shrink-0 mt-0.5 text-[var(--accent)]" />
                                        <span>
                                          <strong className="text-[var(--text)]">
                                            Where:{" "}
                                          </strong>
                                          {sections.locationLine}
                                        </span>
                                      </div>
                                    )}
                                    {sections.postGameLine && (
                                      <p>
                                        <strong className="text-[var(--text)]">
                                          Post-game:{" "}
                                        </strong>
                                        {sections.postGameLine}
                                      </p>
                                    )}
                                    {sections.playthroughLine && (
                                      <p>
                                        <strong className="text-[var(--text)]">
                                          Playthroughs:{" "}
                                        </strong>
                                        {sections.playthroughLine}
                                      </p>
                                    )}
                                  </div>
                                )}

                                {/* Prerequisites */}
                                {guide.prerequisites.length > 0 && (
                                  <GuideSection
                                    id={`${a.id}-prereqs`}
                                    title={`Prerequisites (${guide.prerequisites.length})`}
                                    icon={
                                      <ListChecks className="h-3.5 w-3.5 text-[var(--accent)]" />
                                    }
                                    defaultOpen={true}
                                  >
                                    <ul className="list-disc space-y-1 pl-4 text-[var(--text-secondary)]">
                                      {guide.prerequisites.map((item, idx) => (
                                        <li key={idx}>{item}</li>
                                      ))}
                                    </ul>
                                  </GuideSection>
                                )}

                                {/* Step-by-step walkthrough */}
                                {guide.steps.length > 0 && (
                                  <GuideSection
                                    id={`${a.id}-steps`}
                                    title={`Step-by-step walkthrough (${guide.steps.length})`}
                                    icon={
                                      <Sparkles className="h-3.5 w-3.5 text-[var(--accent)]" />
                                    }
                                    defaultOpen={true}
                                  >
                                    <ol className="list-decimal space-y-1.5 pl-4 text-[var(--text)]">
                                      {guide.steps.map((step, i) => (
                                        <li key={i}>{step}</li>
                                      ))}
                                    </ol>
                                  </GuideSection>
                                )}

                                {/* Pro Tips & Strategy */}
                                {(sections.proTips.length > 0 ||
                                  sections.otherInferences.length > 0) && (
                                  <GuideSection
                                    id={`${a.id}-tips`}
                                    title="Pro tips & strategy (AI guidance)"
                                    icon={
                                      <Lightbulb className="h-3.5 w-3.5 text-[var(--accent)]" />
                                    }
                                    defaultOpen={false}
                                    tone="muted"
                                  >
                                    <ul className="list-disc space-y-1 pl-4 text-[var(--text-secondary)]">
                                      {sections.proTips.map((tip, i) => (
                                        <li key={`tip-${i}`}>{tip}</li>
                                      ))}
                                      {sections.otherInferences.map((inf, i) => (
                                        <li key={`inf-${i}`}>{inf}</li>
                                      ))}
                                    </ul>
                                  </GuideSection>
                                )}

                                {/* Common Mistakes */}
                                {sections.commonMistakes.length > 0 && (
                                  <GuideSection
                                    id={`${a.id}-mistakes`}
                                    title={`Common mistakes to avoid (${sections.commonMistakes.length})`}
                                    icon={
                                      <AlertTriangle className="h-3.5 w-3.5 text-amber-700" />
                                    }
                                    defaultOpen={false}
                                    tone="warning"
                                  >
                                    <ul className="list-disc space-y-1 pl-4 text-amber-900">
                                      {sections.commonMistakes.map((mistake, i) => (
                                        <li key={i}>{mistake}</li>
                                      ))}
                                    </ul>
                                  </GuideSection>
                                )}

                                {/* Verified Facts */}
                                {sections.verifiedFacts.length > 0 && (
                                  <GuideSection
                                    id={`${a.id}-facts`}
                                    title={`Verified facts (${sections.verifiedFacts.length})`}
                                    icon={
                                      <ShieldCheck className="h-3.5 w-3.5 text-emerald-700" />
                                    }
                                    defaultOpen={false}
                                    tone="success"
                                  >
                                    <ul className="list-disc space-y-1 pl-4 text-[var(--text)]">
                                      {sections.verifiedFacts.map((fact, i) => (
                                        <li key={i}>{fact}</li>
                                      ))}
                                    </ul>
                                  </GuideSection>
                                )}

                                {/* Sources & References with transparent retrieval status */}
                                {guide.sources.length > 0 && (
                                  <div className="space-y-2 pt-2 border-t border-[var(--border)]">
                                    {sections.groundedSources.length === 0 && (
                                      <p className="rounded-md border border-amber-500/25 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-900">
                                        No webpage content could be retrieved. Guide generated using available information only.
                                      </p>
                                    )}
                                    {sections.groundedSources.length > 0 && (
                                      <div className="space-y-1">
                                        <span className="block text-[10px] font-semibold uppercase tracking-wide text-emerald-800">
                                          Sources read ({sections.groundedSources.length})
                                        </span>
                                        <div className="flex flex-col gap-1">
                                          {sections.groundedSources.map((src) => {
                                            const st: GuideSourceStatus =
                                              src.retrievalStatus ?? "verified";
                                            return (
                                              <div
                                                key={src.url}
                                                className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-emerald-500/20 bg-emerald-500/5 px-2 py-1 text-[11px]"
                                              >
                                                <a
                                                  href={src.url}
                                                  target="_blank"
                                                  rel="noopener noreferrer"
                                                  className="inline-flex items-center gap-1 font-medium text-[var(--accent)] hover:underline truncate max-w-full"
                                                >
                                                  {src.domain}
                                                  <ExternalLink className="h-3 w-3 shrink-0" />
                                                </a>
                                                <span className="rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-semibold uppercase text-emerald-800">
                                                  {st}
                                                </span>
                                              </div>
                                            );
                                          })}
                                        </div>
                                      </div>
                                    )}
                                    {sections.searchSources.length > 0 && (
                                      <div className="space-y-1">
                                        <span className="block text-[10px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                                          Other discovered / inaccessible links
                                        </span>
                                        <div className="flex flex-col gap-1">
                                          {sections.searchSources.map((src) => {
                                            const st: GuideSourceStatus =
                                              src.retrievalStatus ?? "discovered";
                                            const badgeClass =
                                              st === "inaccessible"
                                                ? "bg-amber-500/15 text-amber-800"
                                                : st === "retrieved"
                                                ? "bg-blue-500/15 text-blue-800"
                                                : "bg-[var(--surface-subtle)] text-[var(--text-muted)]";
                                            return (
                                              <div
                                                key={src.url}
                                                className="flex flex-wrap items-center justify-between gap-2 text-[11px]"
                                              >
                                                <a
                                                  href={src.url}
                                                  target="_blank"
                                                  rel="noopener noreferrer"
                                                  className="inline-flex items-center gap-1 font-medium text-[var(--accent)] hover:underline"
                                                >
                                                  {src.domain}
                                                  <ExternalLink className="h-3 w-3 shrink-0" />
                                                </a>
                                                <span className="inline-flex items-center gap-1.5">
                                                  {src.statusReason && (
                                                    <span className="text-[10px] text-[var(--text-muted)]">
                                                      {src.statusReason}
                                                    </span>
                                                  )}
                                                  <span
                                                    className={cn(
                                                      "rounded-full px-1.5 py-0.5 text-[9px] font-semibold uppercase",
                                                      badgeClass
                                                    )}
                                                  >
                                                    {st}
                                                  </span>
                                                </span>
                                              </div>
                                            );
                                          })}
                                        </div>
                                      </div>
                                    )}
                                  </div>
                                )}

                                <p className="text-[10px] text-[var(--text-muted)] tabular-nums">
                                  Retrieved {formatShortDate(guide.retrievedAt)}
                                  {guide.modelName ? ` · ${guide.modelName}` : ""} ·
                                  Does not alter unlock status.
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
