import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";
import type { DataSource, GameStatus, PlatformSlug, UserGame } from "@/types/gamevault";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatMinutes(totalMinutes: number): string {
  const safe = Math.max(0, Math.round(totalMinutes));
  const hours = Math.floor(safe / 60);
  const minutes = safe % 60;
  if (hours === 0) return `${minutes}m`;
  if (minutes === 0) return `${hours}h`;
  return `${hours}h ${minutes}m`;
}

export function formatHours(totalMinutes: number, decimals = 1): string {
  const hours = Math.max(0, totalMinutes) / 60;
  return `${hours.toFixed(hours >= 100 ? 0 : decimals)}h`;
}

export function formatTimer(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  return [h, m, s].map((v) => String(v).padStart(2, "0")).join(":");
}

export function formatRelativeDate(iso: string | null): string {
  if (!iso) return "Never";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "Unknown";
  const diffMs = Date.now() - date.getTime();
  const diffMin = Math.floor(diffMs / 60_000);
  if (diffMin < 1) return "Just now";
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  if (diffDays === 1) return "Yesterday";
  if (diffDays < 30) return `${diffDays}d ago`;
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: date.getFullYear() !== new Date().getFullYear() ? "numeric" : undefined,
  });
}

export function formatShortDate(iso: string | null): string {
  if (!iso) return "TBA";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "TBA";
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

/**
 * Formats a Date or ISO timestamp as a YYYY-MM-DD calendar date in a consistent
 * timezone (browser/runtime local timezone when `timeZone` is omitted).
 * Bare YYYY-MM-DD strings are returned unchanged so date-only columns never shift.
 */
export function localDateKey(
  input: Date | string = new Date(),
  timeZone?: string
): string {
  if (typeof input === "string" && /^\d{4}-\d{2}-\d{2}$/.test(input)) {
    return input;
  }

  const d = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(d.getTime())) {
    const fallback = new Date();
    return `${fallback.getFullYear()}-${String(fallback.getMonth() + 1).padStart(2, "0")}-${String(fallback.getDate()).padStart(2, "0")}`;
  }

  if (timeZone) {
    try {
      const parts = new Intl.DateTimeFormat("en-CA", {
        timeZone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).formatToParts(d);
      const year = parts.find((p) => p.type === "year")?.value;
      const month = parts.find((p) => p.type === "month")?.value;
      const day = parts.find((p) => p.type === "day")?.value;
      if (year && month && day) return `${year}-${month}-${day}`;
    } catch {
      // Fall through to local Date getters when an invalid timeZone is supplied.
    }
  }

  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/**
 * Formats a Date or ISO timestamp as YYYY-MM in the given/local timezone.
 */
export function localMonthKey(
  input: Date | string = new Date(),
  timeZone?: string
): string {
  return localDateKey(input, timeZone).slice(0, 7);
}

/**
 * Returns the browser's IANA timezone name when available.
 */
export function getBrowserTimeZone(): string | undefined {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || undefined;
  } catch {
    return undefined;
  }
}

/**
 * Validates a redirect `next` path to prevent open redirects.
 * Only permits same-origin relative paths (never protocol-relative `//`,
 * backslashes, or auth loop paths).
 */
export function getSafeNextPath(raw: string | null | undefined): string {
  if (!raw) return "/";
  const trimmed = raw.trim();
  if (
    !trimmed.startsWith("/") ||
    trimmed.startsWith("//") ||
    trimmed.includes("\\") ||
    trimmed.startsWith("/auth/")
  ) {
    return "/";
  }
  return trimmed;
}

/**
 * Parses Sony PSN ISO-8601 durations (e.g. "PT42H15M30S", "PT125M") to minutes.
 */
export function parseIsoDurationToMinutes(iso?: string | null): number {
  if (!iso) return 0;
  const match = iso.match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/i);
  if (!match) return 0;
  const hours = Number(match[1] ?? 0);
  const minutes = Number(match[2] ?? 0);
  const seconds = Number(match[3] ?? 0);
  return Math.round(hours * 60 + minutes + seconds / 60);
}

/**
 * Computes non-double-counted total playtime for a single user_game record.
 * When platform_sync exists, synced playtime is authoritative and we only add
 * explicit extras if users recorded sessions/manual/imported entries separately
 * — callers can always inspect individual source buckets in sourceBreakdown.
 */
export function getUserGamePlaytimeBreakdown(record: UserGame): {
  totalMinutes: number;
  bySource: Record<DataSource, number>;
} {
  const bySource: Record<DataSource, number> = {
    platform_sync: record.syncedPlaytimeMinutes,
    session_tracker: record.sessionPlaytimeMinutes,
    manual: record.manualPlaytimeMinutes,
    imported: record.importedPlaytimeMinutes,
  };
  const totalMinutes =
    bySource.platform_sync +
    bySource.session_tracker +
    bySource.manual +
    bySource.imported;
  return { totalMinutes, bySource };
}

export function getDataSourceMeta(source: DataSource): {
  label: string;
  shortLabel: string;
  description: string;
  className: string;
} {
  switch (source) {
    case "platform_sync":
      return {
        label: "Platform synced",
        shortLabel: "Synced",
        description: "Retrieved from a connected PlayStation or Xbox account.",
        className:
          "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/60",
      };
    case "session_tracker":
      return {
        label: "Session tracker",
        shortLabel: "Tracked",
        description: "Recorded directly with the GameVault live timer.",
        className:
          "bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800/60",
      };
    case "manual":
      return {
        label: "Manual entry",
        shortLabel: "Manual",
        description: "Entered manually by the player.",
        className:
          "bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/60",
      };
    case "imported":
      return {
        label: "Imported data",
        shortLabel: "Imported",
        description: "Loaded from a user-provided CSV or JSON export.",
        className:
          "bg-stone-100 text-stone-700 border-stone-200 dark:bg-stone-800/60 dark:text-stone-300 dark:border-stone-700",
      };
  }
}

export function getPlatformMeta(slug: PlatformSlug): {
  name: string;
  shortName: string;
  family: "playstation" | "xbox" | "pc" | "nintendo";
  badgeClass: string;
  dotColor: string;
} {
  switch (slug) {
    case "ps5":
      return {
        name: "PlayStation 5",
        shortName: "PS5",
        family: "playstation",
        badgeClass:
          "bg-[#0052CC]/10 text-[#0046B0] border-[#0052CC]/25 dark:bg-[#2E74E6]/20 dark:text-[#7EB2FF] dark:border-[#2E74E6]/40",
        dotColor: "#0052CC",
      };
    case "ps4":
      return {
        name: "PlayStation 4",
        shortName: "PS4",
        family: "playstation",
        badgeClass:
          "bg-[#003791]/10 text-[#003791] border-[#003791]/25 dark:bg-[#2E74E6]/20 dark:text-[#93C0FF] dark:border-[#2E74E6]/40",
        dotColor: "#003791",
      };
    case "xbox-series-x":
      return {
        name: "Xbox Series X|S",
        shortName: "XSX",
        family: "xbox",
        badgeClass:
          "bg-[#107C41]/10 text-[#0C6635] border-[#107C41]/25 dark:bg-[#1EA85B]/20 dark:text-[#6EE7A0] dark:border-[#1EA85B]/40",
        dotColor: "#107C41",
      };
    case "xbox-one":
      return {
        name: "Xbox One",
        shortName: "XB1",
        family: "xbox",
        badgeClass:
          "bg-[#0E6A36]/10 text-[#0E6A36] border-[#0E6A36]/25 dark:bg-[#1EA85B]/20 dark:text-[#86EFAC] dark:border-[#1EA85B]/40",
        dotColor: "#0E6A36",
      };
    case "switch":
      return {
        name: "Nintendo Switch",
        shortName: "Switch",
        family: "nintendo",
        badgeClass:
          "bg-red-50 text-red-700 border-red-200 dark:bg-red-950/40 dark:text-red-300 dark:border-red-800/60",
        dotColor: "#C43A2F",
      };
    default:
      return {
        name: "PC",
        shortName: "PC",
        family: "pc",
        badgeClass:
          "bg-stone-100 text-stone-700 border-stone-300 dark:bg-stone-800 dark:text-stone-300 dark:border-stone-700",
        dotColor: "#57534E",
      };
  }
}

export function getStatusMeta(status: GameStatus): {
  label: string;
  className: string;
} {
  switch (status) {
    case "playing":
      return {
        label: "Playing",
        className:
          "bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-800/60",
      };
    case "completed":
      return {
        label: "Completed",
        className:
          "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/60",
      };
    case "backlog":
      return {
        label: "Backlog",
        className:
          "bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/60",
      };
    case "wishlist":
      return {
        label: "Wishlist",
        className:
          "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800/60",
      };
    case "paused":
      return {
        label: "Paused",
        className:
          "bg-stone-100 text-stone-700 border-stone-200 dark:bg-stone-800/70 dark:text-stone-300 dark:border-stone-700",
      };
    case "dropped":
      return {
        label: "Dropped",
        className:
          "bg-zinc-100 text-zinc-600 border-zinc-200 dark:bg-zinc-900 dark:text-zinc-400 dark:border-zinc-700",
      };
  }
}

export function slugify(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function getEnvMode(): "supabase" | "local-demo" {
  return process.env.NEXT_PUBLIC_SUPABASE_URL &&
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
    ? "supabase"
    : "local-demo";
}
