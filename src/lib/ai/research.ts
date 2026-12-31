import type { GuideSource } from "@/lib/ai/types";

/**
 * Permitted reference domains for search links (no unrestricted scraping of
 * arbitrary/private hosts, and no wholesale reproduction of copyrighted guides).
 */
const ALLOWED_REFERENCE_DOMAINS = [
  "psnprofiles.com",
  "trueachievements.com",
  "truetrophies.com",
  "powerpyx.com",
  "ign.com",
  "polygon.com",
  "eurogamer.net",
  "playstation.com",
  "xbox.com",
];

export function isSafeReferenceUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === "localhost" ||
      host.startsWith("127.") ||
      host.startsWith("10.") ||
      host.startsWith("192.168.") ||
      host.startsWith("169.254.")
    ) {
      return false;
    }
    return ALLOWED_REFERENCE_DOMAINS.some(
      (domain) => host === domain || host.endsWith(`.${domain}`)
    );
  } catch {
    return false;
  }
}

/**
 * Builds permitted search reference links for the player to verify directly.
 * Does not scrape restricted pages or bypass paywalls/robots policies.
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
      },
      {
        title: `Search TrueTrophies for "${params.achievementTitle}"`,
        url: `https://www.truetrophies.com/searchresults.aspx?search=${qFull}`,
        domain: "truetrophies.com",
      },
    ].filter((s) => isSafeReferenceUrl(s.url));
  }

  return [
    {
      title: `Search TrueAchievements for "${params.achievementTitle}"`,
      url: `https://www.trueachievements.com/searchresults.aspx?search=${qFull}`,
      domain: "trueachievements.com",
    },
  ].filter((s) => isSafeReferenceUrl(s.url));
}
