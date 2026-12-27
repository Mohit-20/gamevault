import { PSN_CAPABILITIES } from "@/lib/integrations/psn";
import { XBOX_CAPABILITIES } from "@/lib/integrations/xbox";
import type {
  ConnectorCapabilities,
  ConnectorSlug,
  SyncJob,
  SyncLog,
} from "@/types/gamevault";

export interface SyncRunResult {
  status: "succeeded" | "partial" | "failed";
  itemsProcessed: number;
  itemsCreated: number;
  itemsUpdated: number;
  warnings: string[];
  errorMessage: string | null;
}

export interface PlatformConnector {
  readonly slug: ConnectorSlug;
  readonly displayName: string;
  readonly isOfficial: boolean;
  getCapabilities(): ConnectorCapabilities;
}

export const PLATFORM_CONNECTORS: Record<ConnectorSlug, PlatformConnector> = {
  psn: {
    slug: "psn",
    displayName: "PlayStation Network (psn-api)",
    isOfficial: false,
    getCapabilities: () => PSN_CAPABILITIES,
  },
  xbox: {
    slug: "xbox",
    displayName: "Xbox Live (OpenXBL Read-Only)",
    isOfficial: false,
    getCapabilities: () => XBOX_CAPABILITIES,
  },
};

export function createSyncJobRecord(
  userId: string,
  platformSlug: ConnectorSlug | "igdb",
  mode: SyncJob["mode"]
): SyncJob {
  return {
    id: `sync-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    userId,
    platformSlug,
    mode,
    status: "running",
    itemsProcessed: 0,
    itemsCreated: 0,
    itemsUpdated: 0,
    errorMessage: null,
    startedAt: new Date().toISOString(),
    finishedAt: null,
  };
}

export function createSyncLogEntry(
  syncJobId: string,
  level: SyncLog["level"],
  message: string
): SyncLog {
  return {
    id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    syncJobId,
    level,
    message,
    createdAt: new Date().toISOString(),
  };
}

/**
 * Isolates a connector sync so a failure in PSN never affects Xbox or the app UI.
 */
export async function executeIsolatedSync(
  job: SyncJob,
  runner: () => Promise<SyncRunResult>
): Promise<{ job: SyncJob; logs: SyncLog[] }> {
  const logs: SyncLog[] = [
    createSyncLogEntry(job.id, "info", `Started ${job.mode} sync for ${job.platformSlug.toUpperCase()}.`),
  ];

  try {
    const result = await runner();
    job.status = result.status;
    job.itemsProcessed = result.itemsProcessed;
    job.itemsCreated = result.itemsCreated;
    job.itemsUpdated = result.itemsUpdated;
    job.errorMessage = result.errorMessage;
    job.finishedAt = new Date().toISOString();

    for (const warning of result.warnings) {
      logs.push(createSyncLogEntry(job.id, "warn", warning));
    }
    logs.push(
      createSyncLogEntry(
        job.id,
        result.status === "failed" ? "error" : "info",
        `Finished with status "${result.status}": ${result.itemsProcessed} processed (${result.itemsCreated} created, ${result.itemsUpdated} updated).`
      )
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unexpected synchronization error.";
    job.status = "failed";
    job.errorMessage = message;
    job.finishedAt = new Date().toISOString();
    logs.push(createSyncLogEntry(job.id, "error", message));
  }

  return { job, logs };
}
