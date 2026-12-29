import type { SupabaseClient } from "@supabase/supabase-js";
import type { ConnectorSlug } from "@/types/gamevault";

/**
 * A running sync job older than this threshold is considered abandoned
 * (e.g., serverless function hit its timeout before the catch block ran).
 */
export const STALE_SYNC_JOB_MS = 5 * 60 * 1000;

/**
 * Resolves a valid IANA timezone from request header or server env fallback.
 * Returns undefined when none is provided or when invalid.
 */
export function resolveRequestTimeZone(
  req?: { headers: { get(name: string): string | null } } | null
): string | undefined {
  const candidate =
    req?.headers.get("x-user-timezone")?.trim() ||
    process.env.GAMEVAULT_TIMEZONE?.trim();

  if (!candidate) return undefined;

  try {
    Intl.DateTimeFormat(undefined, { timeZone: candidate });
    return candidate;
  } catch {
    return undefined;
  }
}

/**
 * Marks any genuinely abandoned `running` sync jobs for this user (and optional
 * platform) as `failed`, persisting `finished_at`, `error_message`, and an error
 * log entry. Never touches fresh running jobs or completed/partial/failed jobs.
 */
export async function recoverStaleSyncJobs(
  admin: SupabaseClient,
  userId: string,
  platformSlug?: ConnectorSlug,
  staleThresholdMs: number = STALE_SYNC_JOB_MS
): Promise<number> {
  const cutoffIso = new Date(Date.now() - staleThresholdMs).toISOString();

  let query = admin
    .from("sync_jobs")
    .select("id, platform_slug, started_at")
    .eq("user_id", userId)
    .eq("status", "running")
    .lt("started_at", cutoffIso);

  if (platformSlug) {
    query = query.eq("platform_slug", platformSlug);
  }

  const { data: staleJobs, error: selectError } = await query;
  if (selectError || !staleJobs || staleJobs.length === 0) {
    return 0;
  }

  const finishedAt = new Date().toISOString();
  const reason =
    "Sync job timed out or was interrupted before completion. Please run a new sync.";

  let recovered = 0;
  for (const job of staleJobs) {
    const { error: updateError } = await admin
      .from("sync_jobs")
      .update({
        status: "failed",
        error_message: reason,
        finished_at: finishedAt,
      })
      .eq("id", job.id)
      .eq("user_id", userId)
      .eq("status", "running");

    if (!updateError) {
      recovered += 1;
      await admin.from("sync_logs").insert({
        sync_job_id: job.id,
        user_id: userId,
        level: "error",
        message: reason,
      });
    }
  }

  return recovered;
}

/**
 * Returns an active (non-stale) `running` sync job for `(userId, platformSlug)`
 * if one exists, so concurrent duplicate requests can return 409 safely.
 */
export async function findActiveSyncJob(
  admin: SupabaseClient,
  userId: string,
  platformSlug: ConnectorSlug
): Promise<{
  id: string;
  platform_slug: string;
  status: string;
  started_at: string;
} | null> {
  const cutoffIso = new Date(Date.now() - STALE_SYNC_JOB_MS).toISOString();

  const { data, error } = await admin
    .from("sync_jobs")
    .select("id, platform_slug, status, started_at")
    .eq("user_id", userId)
    .eq("platform_slug", platformSlug)
    .eq("status", "running")
    .gte("started_at", cutoffIso)
    .order("started_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error || !data) return null;
  return data;
}
