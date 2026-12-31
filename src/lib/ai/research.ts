import type { GuideConfidence, GuideSource, GuideStatus } from "@/lib/ai/types";

/**
 * Prioritized reference domains for research & link validation.
 * Tier 1: official platform/developer documentation.
 * Tier 2: dedicated trophy/achievement databases.
 * Tier 3: established gaming walkthrough publications.
 */
const PRIORITY_DOMAIN_RANKS: Array<{ domain: string; rank: number }> = [
  { domain: "playstation.com", rank: 1 },
  { domain: "xbox.com", rank: 1 },
  { domain: "support.rockstargames.com", rank: 1 },
  { domain: "psnprofiles.com", rank: 2 },
  { domain: "trueachievements.com", rank: 2 },
  { domain: "truetrophies.com", rank: 2 },
  { domain: "powerpyx.com", rank: 3 },
  { domain: "ign.com", rank: 3 },
  { domain: "polygon.com", rank: 3 },
  { domain: "eurogamer.net", rank: 3 },
  { domain: "gamespot.com", rank: 3 },
  { domain: "game8.co", rank: 3 },
  { domain: "fextralife.com", rank: 3 },
  { domain: "pushsquare.com", rank: 3 },
  { domain: "purexbox.com", rank: 3 },
  { domain: "guides4gamers.com", rank: 4 },
  { domain: "neoseeker.com", rank: 4 },
  { domain: "fandom.com", rank: 4 },
  { domain: "reddit.com", rank: 5 },
];

const ALLOWED_REFERENCE_DOMAINS = PRIORITY_DOMAIN_RANKS.map((d) => d.domain);

function isPublicHttpsUrl(rawUrl: string): URL | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:") return null;
    const host = parsed.hostname.toLowerCase();
    if (
      host === "localhost" ||
      host.startsWith("127.") ||
      host.startsWith("10.") ||
      host.startsWith("192.168.") ||
      host.startsWith("169.254.") ||
      host.endsWith(".local")
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function isSafeReferenceUrl(rawUrl: string): boolean {
  const parsed = isPublicHttpsUrl(rawUrl);
  if (!parsed) return false;
  const host = parsed.hostname.toLowerCase();
  return ALLOWED_REFERENCE_DOMAINS.some(
    (domain) => host === domain || host.endsWith(`.${domain}`)
  );
}

export function getDomainPriority(hostname: string): number {
  const host = hostname.toLowerCase().replace(/^www\./, "");
  const match = PRIORITY_DOMAIN_RANKS.find(
    (entry) => host === entry.domain || host.endsWith(`.${entry.domain}`)
  );
  return match ? match.rank : 6;
}

/**
 * Extracts, validates, deduplicates, and prioritizes real grounded sources
 * returned by the AI provider's search grounding tool.
 */
export function rankAndFilterGroundedSources(
  rawSources: Array<{ title?: string; url?: string; excerptLength?: number }>
): GuideSource[] {
  const seen = new Set<string>();
  const ranked: Array<{ source: GuideSource; rank: number }> = [];

  for (const raw of rawSources) {
    if (!raw.url) continue;
    const parsed = isPublicHttpsUrl(raw.url);
    if (!parsed) continue;
    const normalizedUrl = parsed.toString();
    if (seen.has(normalizedUrl)) continue;
    seen.add(normalizedUrl);

    const rawHost = parsed.hostname.toLowerCase().replace(/^www\./, "");
    const rawTitle = raw.title?.trim() ?? "";

    // Gemini Google Search grounding wraps URLs in vertexaisearch.cloud.google.com
    // redirect URIs while providing the real publisher domain in chunk.web.title.
    const isVertexRedirect =
      rawHost === "vertexaisearch.cloud.google.com" &&
      parsed.pathname.includes("grounding-api-redirect");
    const displayDomain =
      isVertexRedirect && rawTitle
        ? rawTitle.toLowerCase().replace(/^www\./, "")
        : rawHost;
    const title = rawTitle || displayDomain;

    ranked.push({
      source: {
        title,
        url: normalizedUrl,
        domain: displayDomain,
        sourceKind: "grounded",
        retrievalStatus: "verified",
        excerptLength: raw.excerptLength,
      },
      rank: getDomainPriority(displayDomain),
    });
  }

  ranked.sort((a, b) => a.rank - b.rank);
  return ranked.slice(0, 6).map((item) => item.source);
}

/**
 * Computes calibrated confidence based strictly on actual source backing:
 * - high: >= 2 distinct grounded sources and guide status is available
 * - medium: >= 1 grounded source (or model claims high/medium with corroboration)
 * - low: no grounded sources or guide is incomplete/unavailable
 */
export function computeVerifiedConfidence(
  modelConfidence: GuideConfidence,
  sources: GuideSource[],
  status: GuideStatus
): GuideConfidence {
  if (status === "unavailable" || status === "incomplete") {
    return "low";
  }

  // Only count sources whose webpage content was actually retrieved & extracted
  // (or verified via live grounding). Never boost confidence from bare search URLs.
  const distinctExtractedDomains = new Set(
    sources
      .filter(
        (s) =>
          s.retrievalStatus === "extracted" ||
          s.retrievalStatus === "verified" ||
          (s.sourceKind === "grounded" &&
            s.retrievalStatus !== "inaccessible" &&
            s.retrievalStatus !== "discovered")
      )
      .map((s) => s.domain.toLowerCase())
  );

  if (distinctExtractedDomains.size >= 2) {
    return modelConfidence === "low" ? "medium" : "high";
  }
  if (distinctExtractedDomains.size === 1) {
    return modelConfidence === "low" ? "low" : "medium";
  }
  // Without any successfully retrieved webpage content, confidence MUST stay LOW.
  return "low";
}

/**
 * Builds permitted search reference links for the player to verify directly.
 * Marked explicitly as sourceKind: "search" so the UI never presents them
 * as pages that were actually fetched/read.
 */
export function buildReferenceSources(params: {
  gameTitle: string;
  achievementTitle: string;
  platformSlug: "psn" | "xbox";
}): GuideSource[] {
  const q = encodeURIComponent(`${params.gameTitle} ${params.achievementTitle}`);
  const term = params.platformSlug === "psn" ? "trophy guide" : "achievement guide";
  const qFull = encodeURIComponent(
    `${params.gameTitle} ${params.achievementTitle} ${term}`
  );

  if (params.platformSlug === "psn") {
    return [
      {
        title: `Search PSNProfiles for "${params.achievementTitle}"`,
        url: `https://psnprofiles.com/search/guides?q=${q}`,
        domain: "psnprofiles.com",
        sourceKind: "search" as const,
      },
      {
        title: `Search TrueTrophies for "${params.achievementTitle}"`,
        url: `https://www.truetrophies.com/searchresults.aspx?search=${qFull}`,
        domain: "truetrophies.com",
        sourceKind: "search" as const,
      },
    ].filter((s) => isSafeReferenceUrl(s.url));
  }

  return [
    {
      title: `Search TrueAchievements for "${params.achievementTitle}"`,
      url: `https://www.trueachievements.com/searchresults.aspx?search=${qFull}`,
      domain: "trueachievements.com",
      sourceKind: "search" as const,
    },
  ].filter((s) => isSafeReferenceUrl(s.url));
}
