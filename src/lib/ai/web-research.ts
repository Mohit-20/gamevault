import { getDomainPriority } from "@/lib/ai/research";
import type { ExtractedSourceDocument, GuideSource } from "@/lib/ai/types";

const MAX_RESPONSE_BYTES = 750_000;
const PAGE_TIMEOUT_MS = 8_000;
const SEARCH_TIMEOUT_MS = 7_000;
const TOTAL_RESEARCH_BUDGET_MS = 16_000;
const MAX_REDIRECTS = 3;
const MAX_FETCH_CANDIDATES = 5;
const MAX_EXTRACTED_SOURCES = 3;
const MAX_EXCERPT_CHARS = 2_200;
const SOURCE_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const ROBOTS_CACHE_TTL_MS = 60 * 60 * 1000;
const MAX_CACHE_ENTRIES = 250;

const USER_AGENT =
  "GameVaultGuideBot/1.0 (+https://gamevault.app; read-only walkthrough research)";

/**
 * Separate in-memory cache for extracted webpage content (keyed by
 * gameId::achievementId::normalizedUrl) so raw page research is cached
 * independently from generated AI guides.
 */
const sourceCache = new Map<string, ExtractedSourceDocument>();
const robotsCache = new Map<
  string,
  { disallowedPrefixes: string[]; expiresAt: number }
>();

function makeSourceCacheKey(
  gameId: string,
  achievementId: string,
  url: string
): string {
  return `${gameId}::${achievementId}::${url}`;
}

function setBoundedCache<T>(map: Map<string, T>, key: string, value: T) {
  if (map.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = map.keys().next().value;
    if (oldestKey !== undefined) {
      map.delete(oldestKey);
    }
  }
  map.set(key, value);
}

/**
 * Strict SSRF guard: allows only public HTTPS hosts, rejects private/loopback
 * IPv4/IPv6 literals, local domains, and authenticated/admin paths.
 */
export function isSafePublicFetchUrl(rawUrl: string): URL | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:") return null;
    if (parsed.username || parsed.password) return null;

    const host = parsed.hostname.toLowerCase();
    if (!host || !host.includes(".")) return null;
    if (
      host === "localhost" ||
      host.endsWith(".local") ||
      host.endsWith(".internal") ||
      host.startsWith("[") ||
      host.startsWith("127.") ||
      host.startsWith("10.") ||
      host.startsWith("192.168.") ||
      host.startsWith("169.254.") ||
      host.startsWith("0.")
    ) {
      return null;
    }

    // Block RFC1918 172.16.0.0/12
    const octets = host.split(".").map((part) => Number(part));
    if (
      octets.length === 4 &&
      octets.every((n) => Number.isInteger(n) && n >= 0 && n <= 255)
    ) {
      const a = octets[0] ?? -1;
      const b = octets[1] ?? -1;
      if (a === 172 && b >= 16 && b <= 31) return null;
      // Reject raw IPv4 literals altogether to reduce DNS-rebinding/SSRF surface.
      return null;
    }

    const pathLower = parsed.pathname.toLowerCase();
    if (
      /\/(login|signin|sign-in|signup|account|checkout|cart|admin|paywall)\b/.test(
        pathLower
      )
    ) {
      return null;
    }

    return parsed;
  } catch {
    return null;
  }
}

async function readBodyWithLimit(
  res: Response,
  maxBytes: number
): Promise<string> {
  if (!res.body) {
    const text = await res.text();
    return text.slice(0, maxBytes);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: false });
  let total = 0;
  let result = "";

  try {
    while (total < maxBytes) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        const overflow = total - maxBytes;
        const slice = value.subarray(0, Math.max(0, value.byteLength - overflow));
        result += decoder.decode(slice, { stream: false });
        await reader.cancel().catch(() => {});
        break;
      }
      result += decoder.decode(value, { stream: true });
    }
    result += decoder.decode();
  } finally {
    reader.releaseLock();
  }
  return result;
}

/**
 * Checks host robots.txt (cached for 1 hour) and honors Disallow directives
 * for `*` and `GameVaultGuideBot`.
 */
async function isAllowedByRobots(url: URL): Promise<boolean> {
  const origin = url.origin;
  const cached = robotsCache.get(origin);
  if (cached && cached.expiresAt > Date.now()) {
    return !cached.disallowedPrefixes.some(
      (prefix) => prefix === "/" || url.pathname.startsWith(prefix)
    );
  }

  const disallowed: string[] = [];
  try {
    const robotsUrl = `${origin}/robots.txt`;
    const res = await fetch(robotsUrl, {
      method: "GET",
      headers: { "User-Agent": USER_AGENT },
      redirect: "manual",
      signal: AbortSignal.timeout(3_000),
      cache: "no-store",
    });

    if (res.ok) {
      const text = await readBodyWithLimit(res, 64_000);
      let appliesToUs = false;
      for (const rawLine of text.split(/\r?\n/)) {
        const line = rawLine.split("#")[0]?.trim() ?? "";
        if (!line) continue;
        const colonIdx = line.indexOf(":");
        if (colonIdx === -1) continue;
        const key = line.slice(0, colonIdx).trim().toLowerCase();
        const val = line.slice(colonIdx + 1).trim();
        if (key === "user-agent") {
          const agent = val.toLowerCase();
          appliesToUs = agent === "*" || agent.includes("gamevault");
        } else if (key === "disallow" && appliesToUs && val) {
          disallowed.push(val);
        }
      }
    }
  } catch {
    // If robots.txt cannot be reached, proceed cautiously with normal rate limits.
  }

  setBoundedCache(robotsCache, origin, {
    disallowedPrefixes: disallowed,
    expiresAt: Date.now() + ROBOTS_CACHE_TTL_MS,
  });

  return !disallowed.some(
    (prefix) => prefix === "/" || url.pathname.startsWith(prefix)
  );
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code < 0x10ffff
        ? String.fromCodePoint(code)
        : " ";
    })
    .replace(/&#([0-9]+);/g, (_, dec: string) => {
      const code = parseInt(dec, 10);
      return Number.isFinite(code) && code > 0 && code < 0x10ffff
        ? String.fromCodePoint(code)
        : " ";
    });
}

function extractPageTitle(html: string): string {
  const match = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  if (!match?.[1]) return "";
  return decodeHtmlEntities(match[1].replace(/\s+/g, " ").trim()).slice(0, 140);
}

/**
 * Extracts readable walkthrough content from HTML while removing navigation,
 * headers, footers, ads, scripts, cookie banners, and boilerplate.
 * Preserves headings and list structure.
 */
export function extractReadableWalkthrough(
  html: string,
  achievementTitle: string
): { title: string; text: string; isJsShell: boolean } {
  const title = extractPageTitle(html);

  let cleaned = html
    // Remove non-content tags and comments.
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(
      /<(script|style|noscript|svg|iframe|canvas|form|button|input|select|textarea)\b[\s\S]*?<\/\1>/gi,
      " "
    )
    .replace(
      /<(nav|header|footer|aside)\b[\s\S]*?<\/\1>/gi,
      " "
    );

  // Prefer <article> or <main> container when substantial.
  const articleMatch = cleaned.match(/<article\b[^>]*>([\s\S]*?)<\/article>/i);
  const mainMatch = cleaned.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i);
  const articleTextLen = articleMatch?.[1]
    ? articleMatch[1].replace(/<[^>]+>/g, " ").trim().length
    : 0;
  const mainTextLen = mainMatch?.[1]
    ? mainMatch[1].replace(/<[^>]+>/g, " ").trim().length
    : 0;

  if (articleMatch?.[1] && articleTextLen > 450) {
    cleaned = articleMatch[1];
  } else if (mainMatch?.[1] && mainTextLen > 450) {
    cleaned = mainMatch[1];
  }

  // Drop likely boilerplate blocks by class/id name.
  cleaned = cleaned.replace(
    /<(div|section)\b[^>]*(?:class|id)="[^"]*(?:cookie|consent|advert|ads-|ad-slot|sidebar|related-posts|comment|breadcrumb|newsletter|social-share|popup|modal)[^"]*"[^>]*>[\s\S]*?<\/\1>/gi,
    " "
  );

  // Preserve semantic headings, paragraphs, and list items.
  cleaned = cleaned
    .replace(/<h([1-4])\b[^>]*>/gi, "\n\n## ")
    .replace(/<\/h[1-4]>/gi, "\n")
    .replace(/<li\b[^>]*>/gi, "\n- ")
    .replace(/<\/li>/gi, "")
    .replace(/<(?:p|div|section|tr|br)\b[^>]*\/?>/gi, "\n")
    .replace(/<\/(?:p|div|section|tr)>/gi, "\n")
    .replace(/<[^>]+>/g, " ");

  cleaned = decodeHtmlEntities(cleaned)
    .replace(/\r/g, "")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length >= 3)
    .join("\n");

  const isJsShell =
    cleaned.length < 180 ||
    (/enable javascript|javascript is required|turn on javascript/i.test(cleaned) &&
      cleaned.length < 600);

  if (isJsShell || cleaned.length <= MAX_EXCERPT_CHARS) {
    return { title, text: cleaned.slice(0, MAX_EXCERPT_CHARS), isJsShell };
  }

  // Focus excerpt around the exact achievement title when found on a long guide page.
  const lower = cleaned.toLowerCase();
  const titleNorm = achievementTitle.toLowerCase().trim();
  let startIdx = titleNorm.length >= 3 ? lower.indexOf(titleNorm) : -1;

  if (startIdx === -1) {
    const words = titleNorm
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 4);
    for (const word of words) {
      const idx = lower.indexOf(word);
      if (idx !== -1) {
        startIdx = idx;
        break;
      }
    }
  }

  if (startIdx !== -1) {
    const windowStart = Math.max(0, startIdx - 320);
    const windowEnd = Math.min(cleaned.length, windowStart + MAX_EXCERPT_CHARS);
    const slice = cleaned.slice(windowStart, windowEnd).trim();
    return { title, text: slice, isJsShell: false };
  }

  return { title, text: cleaned.slice(0, MAX_EXCERPT_CHARS).trim(), isJsShell: false };
}

/**
 * Fetches a public HTTPS HTML page safely with manual redirect validation,
 * timeout, response-size cap, and robots.txt compliance.
 */
async function fetchPublicPageSafely(
  initialUrl: string,
  timeoutMs: number
): Promise<{
  ok: boolean;
  finalUrl: string;
  html?: string;
  statusCode?: number;
  reason?: string;
}> {
  let currentUrl = initialUrl;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const parsed = isSafePublicFetchUrl(currentUrl);
    if (!parsed) {
      return { ok: false, finalUrl: currentUrl, reason: "Blocked unsafe URL" };
    }

    const robotsOk = await isAllowedByRobots(parsed);
    if (!robotsOk) {
      return {
        ok: false,
        finalUrl: parsed.toString(),
        reason: "Disallowed by robots.txt",
      };
    }

    try {
      const res = await fetch(parsed.toString(), {
        method: "GET",
        headers: {
          "User-Agent": USER_AGENT,
          Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5",
          "Accept-Language": "en-US,en;q=0.8",
        },
        redirect: "manual",
        signal: AbortSignal.timeout(timeoutMs),
        cache: "no-store",
      });

      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get("location");
        if (!location) {
          return {
            ok: false,
            finalUrl: parsed.toString(),
            statusCode: res.status,
            reason: "Redirect missing location",
          };
        }
        const nextUrl = new URL(location, parsed.toString()).toString();
        currentUrl = nextUrl;
        continue;
      }

      if (res.status === 401 || res.status === 403) {
        return {
          ok: false,
          finalUrl: parsed.toString(),
          statusCode: res.status,
          reason: `Access blocked (HTTP ${res.status})`,
        };
      }
      if (res.status === 429) {
        return {
          ok: false,
          finalUrl: parsed.toString(),
          statusCode: res.status,
          reason: "Rate limited (HTTP 429)",
        };
      }
      if (!res.ok) {
        return {
          ok: false,
          finalUrl: parsed.toString(),
          statusCode: res.status,
          reason: `HTTP ${res.status}`,
        };
      }

      const contentType = res.headers.get("content-type")?.toLowerCase() ?? "";
      if (
        !contentType.includes("text/html") &&
        !contentType.includes("application/xhtml")
      ) {
        return {
          ok: false,
          finalUrl: parsed.toString(),
          statusCode: res.status,
          reason: "Non-HTML response",
        };
      }

      const html = await readBodyWithLimit(res, MAX_RESPONSE_BYTES);
      return { ok: true, finalUrl: parsed.toString(), html, statusCode: res.status };
    } catch {
      return {
        ok: false,
        finalUrl: parsed.toString(),
        reason: "Request timed out or failed",
      };
    }
  }

  return { ok: false, finalUrl: currentUrl, reason: "Too many redirects" };
}

function decodeDdgRedirect(rawHref: string): string | null {
  try {
    if (rawHref.startsWith("//")) {
      rawHref = `https:${rawHref}`;
    }
    const parsed = new URL(rawHref);
    const uddg = parsed.searchParams.get("uddg");
    if (uddg) return uddg;
    return parsed.toString();
  } catch {
    return null;
  }
}

/**
 * Discovers real walkthrough article URLs via DuckDuckGo's public HTML search
 * interface, ranked by domain authority (PSNProfiles, TrueTrophies,
 * TrueAchievements, official guides, PowerPyx, IGN, etc.).
 */
export async function discoverGuideUrls(params: {
  gameTitle: string;
  achievementTitle: string;
  platformSlug: "psn" | "xbox";
}): Promise<GuideSource[]> {
  const guideTerm =
    params.platformSlug === "psn" ? "trophy guide" : "achievement guide";
  const query = `"${params.gameTitle}" "${params.achievementTitle}" ${guideTerm}`;
  const searchUrl = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`;

  const seen = new Set<string>();
  const ranked: Array<{ source: GuideSource; rank: number }> = [];

  try {
    const res = await fetch(searchUrl, {
      method: "GET",
      headers: {
        "User-Agent": USER_AGENT,
        Accept: "text/html,application/xhtml+xml",
        "Accept-Language": "en-US,en;q=0.8",
      },
      redirect: "manual",
      signal: AbortSignal.timeout(SEARCH_TIMEOUT_MS),
      cache: "no-store",
    });

    if (res.ok) {
      const html = await readBodyWithLimit(res, 350_000);
      const linkRegex =
        /<a[^>]*class="[^"]*result__a[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
      let match: RegExpExecArray | null;
      while ((match = linkRegex.exec(html)) !== null) {
        const rawHref = decodeHtmlEntities(match[1] ?? "");
        const decoded = decodeDdgRedirect(rawHref);
        if (!decoded) continue;
        const safeUrl = isSafePublicFetchUrl(decoded);
        if (!safeUrl) continue;
        const normalized = safeUrl.toString();
        if (seen.has(normalized)) continue;
        seen.add(normalized);

        const domain = safeUrl.hostname.toLowerCase().replace(/^www\./, "");
        if (domain.includes("duckduckgo.com")) continue;

        const cleanTitle = decodeHtmlEntities(
          (match[2] ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()
        ).slice(0, 140);

        ranked.push({
          source: {
            title: cleanTitle || domain,
            url: normalized,
            domain,
            sourceKind: "grounded",
            retrievalStatus: "discovered",
          },
          rank: getDomainPriority(domain),
        });
      }
    }
  } catch {
    // Non-fatal: caller will still handle empty discovered list cleanly.
  }

  ranked.sort((a, b) => a.rank - b.rank);
  return ranked.slice(0, MAX_FETCH_CANDIDATES).map((item) => item.source);
}

/**
 * Full live research pipeline:
 * 1. Discovers candidate walkthrough URLs (plus any already-discovered seed URLs).
 * 2. Checks the separate per-(gameId, achievementId, url) research cache.
 * 3. Fetches accessible public HTML pages with SSRF, size, timeout & robots guards.
 * 4. Extracts readable walkthrough text (rejecting JS-only shells & boilerplate).
 * 5. Returns BOTH the extracted notes for Gemini/Groq and honest per-source statuses.
 */
export async function runLiveWalkthroughResearch(params: {
  gameId: string;
  achievementId: string;
  gameTitle: string;
  achievementTitle: string;
  platformSlug: "psn" | "xbox";
  force?: boolean;
}): Promise<{
  extractedDocuments: ExtractedSourceDocument[];
  sourceStatuses: GuideSource[];
  extractedCount: number;
}> {
  const startedAt = Date.now();
  const discovered = await discoverGuideUrls({
    gameTitle: params.gameTitle,
    achievementTitle: params.achievementTitle,
    platformSlug: params.platformSlug,
  });

  const sourceStatuses: GuideSource[] = [];
  const extractedDocuments: ExtractedSourceDocument[] = [];
  let extractedCount = 0;

  for (const candidate of discovered) {
    if (extractedCount >= MAX_EXTRACTED_SOURCES) {
      sourceStatuses.push({
        ...candidate,
        retrievalStatus: "discovered",
        statusReason: "Skipped (source limit reached)",
      });
      continue;
    }

    const elapsed = Date.now() - startedAt;
    if (elapsed >= TOTAL_RESEARCH_BUDGET_MS) {
      sourceStatuses.push({
        ...candidate,
        retrievalStatus: "inaccessible",
        statusReason: "Skipped (research timeout budget)",
      });
      continue;
    }

    const cacheKey = makeSourceCacheKey(
      params.gameId,
      params.achievementId,
      candidate.url
    );
    if (!params.force) {
      const cachedDoc = sourceCache.get(cacheKey);
      if (cachedDoc && new Date(cachedDoc.expiresAt).getTime() > Date.now()) {
        if (
          cachedDoc.retrievalStatus === "extracted" ||
          cachedDoc.retrievalStatus === "verified"
        ) {
          extractedDocuments.push(cachedDoc);
          extractedCount++;
        }
        sourceStatuses.push({
          title: cachedDoc.title || candidate.title,
          url: cachedDoc.url,
          domain: cachedDoc.domain,
          sourceKind:
            cachedDoc.retrievalStatus === "extracted" ||
            cachedDoc.retrievalStatus === "verified"
              ? "grounded"
              : "search",
          retrievalStatus: cachedDoc.retrievalStatus,
          statusReason: cachedDoc.statusReason,
          retrievedAt: cachedDoc.retrievedAt,
          excerptLength: cachedDoc.excerpt.length,
        });
        continue;
      }
    }

    const remainingMs = Math.max(2_000, TOTAL_RESEARCH_BUDGET_MS - elapsed);
    const page = await fetchPublicPageSafely(
      candidate.url,
      Math.min(PAGE_TIMEOUT_MS, remainingMs)
    );
    const nowIso = new Date().toISOString();
    const expiresIso = new Date(Date.now() + SOURCE_CACHE_TTL_MS).toISOString();

    if (!page.ok || !page.html) {
      const doc: ExtractedSourceDocument = {
        gameId: params.gameId,
        achievementId: params.achievementId,
        url: page.finalUrl,
        domain: candidate.domain,
        title: candidate.title,
        excerpt: "",
        retrievalStatus: "inaccessible",
        statusReason: page.reason ?? "Could not retrieve page",
        retrievedAt: nowIso,
        expiresAt: expiresIso,
      };
      setBoundedCache(sourceCache, cacheKey, doc);
      sourceStatuses.push({
        title: candidate.title,
        url: candidate.url,
        domain: candidate.domain,
        sourceKind: "search",
        retrievalStatus: "inaccessible",
        statusReason: doc.statusReason,
        retrievedAt: nowIso,
      });
      continue;
    }

    const extracted = extractReadableWalkthrough(
      page.html,
      params.achievementTitle
    );

    if (extracted.isJsShell || extracted.text.length < 180) {
      const reason = extracted.isJsShell
        ? "Requires JavaScript rendering"
        : "Insufficient readable content";
      const doc: ExtractedSourceDocument = {
        gameId: params.gameId,
        achievementId: params.achievementId,
        url: page.finalUrl,
        domain: candidate.domain,
        title: extracted.title || candidate.title,
        excerpt: "",
        retrievalStatus: "inaccessible",
        statusReason: reason,
        retrievedAt: nowIso,
        expiresAt: expiresIso,
      };
      setBoundedCache(sourceCache, cacheKey, doc);
      sourceStatuses.push({
        title: extracted.title || candidate.title,
        url: page.finalUrl,
        domain: candidate.domain,
        sourceKind: "search",
        retrievalStatus: "inaccessible",
        statusReason: reason,
        retrievedAt: nowIso,
      });
      continue;
    }

    const doc: ExtractedSourceDocument = {
      gameId: params.gameId,
      achievementId: params.achievementId,
      url: page.finalUrl,
      domain: candidate.domain,
      title: extracted.title || candidate.title,
      excerpt: extracted.text,
      retrievalStatus: "extracted",
      retrievedAt: nowIso,
      expiresAt: expiresIso,
    };
    setBoundedCache(sourceCache, cacheKey, doc);
    extractedDocuments.push(doc);
    extractedCount++;

    sourceStatuses.push({
      title: doc.title,
      url: doc.url,
      domain: doc.domain,
      sourceKind: "grounded",
      retrievalStatus: "extracted",
      retrievedAt: nowIso,
      excerptLength: doc.excerpt.length,
    });
  }

  return { extractedDocuments, sourceStatuses, extractedCount };
}
