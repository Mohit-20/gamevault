"use client";

import * as React from "react";
import { useGameVaultRealtime } from "@/lib/supabase/realtime";
import type {
  Achievement,
  ActiveSessionDraft,
  AppBootstrapMeta,
  ConnectedAccountSafe,
  FriendProfileSummary,
  Game,
  LeaderboardEntry,
  NotificationItem,
  Platform,
  PlatformSlug,
  PlaySession,
  PlaytimeSnapshot,
  Profile,
  Review,
  SyncJob,
  SyncLog,
  UnifiedGameEntry,
  UserAchievement,
  UserGame,
  UserPreferences,
} from "@/types/gamevault";

export interface DashboardSummaryData {
  totalPlaytimeMinutes: number;
  gamesPlayed: number;
  gamesCompleted: number;
  totalLibraryCount: number;
  psTrophies: {
    bronze: number;
    silver: number;
    gold: number;
    platinum: number;
    total: number;
    available: number;
  };
  xboxStats: {
    gamerscoreEarned: number;
    gamerscoreTotal: number;
    unlocked: number;
    total: number;
  };
  platformBreakdown: Array<{
    name: string;
    slug: string;
    minutes: number;
    hours: number;
    color: string;
  }>;
  sourceTotals: {
    platform_sync: number;
    session_tracker: number;
    manual: number;
    imported: number;
  };
  weeklyActivity: Array<{
    date: string;
    label: string;
    psHours: number;
    xboxHours: number;
    totalMinutes: number;
  }>;
  monthlyActivity: Array<{
    label: string;
    psHours: number;
    xboxHours: number;
    totalMinutes: number;
  }>;
  recentlyPlayed: UnifiedGameEntry[];
  mostPlayed: UnifiedGameEntry[];
  recentAchievements: Array<{
    id: string;
    title: string;
    description: string | null;
    platformSlug: "psn" | "xbox";
    trophyTier: "bronze" | "silver" | "gold" | "platinum" | null;
    gamerscore: number | null;
    rarityPercent: number | null;
    unlockedAt: string | null;
    gameTitle: string;
    gameId: string;
  }>;
}

export interface WrappedData {
  year: number;
  playerName: string;
  totalHours: number;
  totalGamesPlayed: number;
  gamesCompleted: number;
  psTrophiesTotal: number;
  psPlatinums: number;
  xboxGamerscore: number;
  mostPlayedGame: {
    title: string;
    coverUrl: string | null;
    hours: number;
    developer: string | null;
  } | null;
  mostPlayedPlatform: { name: string; minutes: number; color: string };
  favoriteGenres: Array<{ genre: string; hours: number }>;
  mostActiveMonth: { month: string; hours: number };
  longestSession: { gameTitle: string; minutes: number; notes: string | null } | null;
  hasEstimatedData: boolean;
}

export interface WorkspacePayload {
  meta: AppBootstrapMeta;
  profile: Profile;
  preferences: UserPreferences;
  platforms: Platform[];
  connectedAccounts: ConnectedAccountSafe[];
  games: Game[];
  userGames: UserGame[];
  unifiedLibrary: UnifiedGameEntry[];
  playSessions: PlaySession[];
  playtimeSnapshots: PlaytimeSnapshot[];
  achievements: Achievement[];
  userAchievements: UserAchievement[];
  reviews: Review[];
  friends: FriendProfileSummary[];
  notifications: NotificationItem[];
  syncJobs: SyncJob[];
  syncLogs: SyncLog[];
  summary: DashboardSummaryData;
  leaderboard: LeaderboardEntry[];
  wrapped: WrappedData;
}

const ACTIVE_SESSION_KEY = "gamevault-active-session-v1";

interface GameVaultContextValue {
  data: WorkspacePayload | null;
  loading: boolean;
  error: string | null;
  errorStatus: number | null;
  refresh: () => Promise<void>;
  toast: (message: string, tone?: "default" | "error" | "success") => void;
  // Active persistent session timer
  activeSession: ActiveSessionDraft | null;
  elapsedSeconds: number;
  startSession: (params: { gameId: string; userGameId: string; platformSlug: PlatformSlug; notes?: string }) => void;
  pauseSession: () => void;
  resumeSession: () => void;
  updateSessionNotes: (notes: string) => void;
  stopAndSaveSession: (notesOverride?: string) => Promise<boolean>;
  discardSession: () => void;
}

const GameVaultContext = React.createContext<GameVaultContextValue | null>(null);

export function GameVaultProvider({ children }: { children: React.ReactNode }) {
  const [data, setData] = React.useState<WorkspacePayload | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [errorStatus, setErrorStatus] = React.useState<number | null>(null);
  const [toastMsg, setToastMsg] = React.useState<{
    message: string;
    tone: "default" | "error" | "success";
  } | null>(null);

  const [activeSession, setActiveSession] =
    React.useState<ActiveSessionDraft | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = React.useState(0);

  const toast = React.useCallback(
    (message: string, tone: "default" | "error" | "success" = "default") => {
      setToastMsg({ message, tone });
    },
    []
  );

  React.useEffect(() => {
    if (!toastMsg) return;
    const t = setTimeout(() => setToastMsg(null), 3600);
    return () => clearTimeout(t);
  }, [toastMsg]);

  const refresh = React.useCallback(async () => {
    try {
      const res = await fetch("/api/workspace", { cache: "no-store" });
      if (!res.ok) {
        setErrorStatus(res.status);
        throw new Error(`Failed to load workspace (${res.status})`);
      }
      const json = (await res.json()) as WorkspacePayload;
      setData(json);
      setError(null);
      setErrorStatus(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load GameVault.");
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void refresh();
  }, [refresh]);

  useGameVaultRealtime(
    data?.profile.id,
    data?.meta.mode === "supabase",
    () => {
      void refresh();
    }
  );

  // Restore active session from localStorage so browser refreshes never lose it
  React.useEffect(() => {
    try {
      const raw = window.localStorage.getItem(ACTIVE_SESSION_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as ActiveSessionDraft;
        if (parsed && parsed.gameId && parsed.startedAt) {
          setActiveSession(parsed);
        }
      }
    } catch {
      // Ignore storage errors
    }
  }, []);

  const persistSessionDraft = React.useCallback(
    (draft: ActiveSessionDraft | null) => {
      setActiveSession(draft);
      try {
        if (draft) {
          window.localStorage.setItem(ACTIVE_SESSION_KEY, JSON.stringify(draft));
        } else {
          window.localStorage.removeItem(ACTIVE_SESSION_KEY);
        }
      } catch {
        // Ignore storage errors
      }
    },
    []
  );

  // Live ticking timer
  React.useEffect(() => {
    if (!activeSession) {
      setElapsedSeconds(0);
      return;
    }

    const compute = () => {
      if (activeSession.state === "paused" || !activeSession.lastResumedAt) {
        return activeSession.accumulatedSeconds;
      }
      const delta = Math.floor(
        (Date.now() - new Date(activeSession.lastResumedAt).getTime()) / 1000
      );
      return activeSession.accumulatedSeconds + Math.max(0, delta);
    };

    setElapsedSeconds(compute());
    if (activeSession.state !== "active") return;
    const id = window.setInterval(() => setElapsedSeconds(compute()), 1000);
    return () => window.clearInterval(id);
  }, [activeSession]);

  const startSession = React.useCallback(
    (params: {
      gameId: string;
      userGameId: string;
      platformSlug: PlatformSlug;
      notes?: string;
    }) => {
      const now = new Date().toISOString();
      persistSessionDraft({
        gameId: params.gameId,
        userGameId: params.userGameId,
        platformSlug: params.platformSlug,
        startedAt: now,
        accumulatedSeconds: 0,
        lastResumedAt: now,
        state: "active",
        notes: params.notes ?? "",
      });
      toast("Session timer started — saved automatically on refresh.", "success");
    },
    [persistSessionDraft, toast]
  );

  const pauseSession = React.useCallback(() => {
    if (!activeSession || activeSession.state !== "active") return;
    const delta = activeSession.lastResumedAt
      ? Math.max(
          0,
          Math.floor(
            (Date.now() - new Date(activeSession.lastResumedAt).getTime()) / 1000
          )
        )
      : 0;
    persistSessionDraft({
      ...activeSession,
      accumulatedSeconds: activeSession.accumulatedSeconds + delta,
      lastResumedAt: null,
      state: "paused",
    });
  }, [activeSession, persistSessionDraft]);

  const resumeSession = React.useCallback(() => {
    if (!activeSession || activeSession.state !== "paused") return;
    persistSessionDraft({
      ...activeSession,
      lastResumedAt: new Date().toISOString(),
      state: "active",
    });
  }, [activeSession, persistSessionDraft]);

  const updateSessionNotes = React.useCallback(
    (notes: string) => {
      if (!activeSession) return;
      persistSessionDraft({ ...activeSession, notes });
    },
    [activeSession, persistSessionDraft]
  );

  const stopAndSaveSession = React.useCallback(
    async (notesOverride?: string) => {
      if (!activeSession) return false;
      const now = Date.now();
      const extra =
        activeSession.state === "active" && activeSession.lastResumedAt
          ? Math.max(
              0,
              Math.floor(
                (now - new Date(activeSession.lastResumedAt).getTime()) / 1000
              )
            )
          : 0;
      const durationSeconds = Math.max(60, activeSession.accumulatedSeconds + extra);
      const wallSeconds = Math.max(
        durationSeconds,
        Math.floor((now - new Date(activeSession.startedAt).getTime()) / 1000)
      );
      const pausedSeconds = Math.max(0, wallSeconds - durationSeconds);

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
          userGameId: activeSession.userGameId,
          gameId: activeSession.gameId,
          platformSlug: activeSession.platformSlug,
          startedAt: activeSession.startedAt,
          endedAt: new Date(now).toISOString(),
          durationSeconds,
          pausedSeconds,
          notes: (notesOverride ?? activeSession.notes).trim() || null,
          source: "session_tracker",
        }),
      });

      if (!res.ok) {
        toast("Could not save session. Please try again.", "error");
        return false;
      }

      persistSessionDraft(null);
      await refresh();
      toast("Session saved to your timeline.", "success");
      return true;
    },
    [activeSession, persistSessionDraft, refresh, toast]
  );

  const discardSession = React.useCallback(() => {
    persistSessionDraft(null);
    toast("Active session discarded.");
  }, [persistSessionDraft, toast]);

  return (
    <GameVaultContext.Provider
      value={{
        data,
        loading,
        error,
        errorStatus,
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
      }}
    >
      {children}
      {toastMsg && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-20 right-4 z-[80] md:bottom-6 md:right-6 rounded-xl border px-4 py-2.5 text-sm font-medium shadow-lg backdrop-blur-sm transition-all ${
            toastMsg.tone === "error"
              ? "border-red-300 bg-red-50 text-red-900 dark:border-red-800 dark:bg-red-950/90 dark:text-red-100"
              : toastMsg.tone === "success"
              ? "border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/90 dark:text-emerald-100"
              : "border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
          }`}
        >
          {toastMsg.message}
        </div>
      )}
    </GameVaultContext.Provider>
  );
}

export function useGameVault() {
  const ctx = React.useContext(GameVaultContext);
  if (!ctx) {
    throw new Error("useGameVault must be used within GameVaultProvider");
  }
  return ctx;
}
