# GameVault — Architecture & API Research Report

**Tagline:** Track. Play. Complete. Compete.

## 1. Real-World Platform API Research Findings

Before implementing connectors, GameVault audited the actual accessibility of PlayStation, Xbox, and IGDB APIs for an independent third-party consumer web application.

### PlayStation Network (PSN)
- **Official consumer API?** No. Sony does not provide a public developer portal or consumer OAuth API for personal trophy/playtime data.
- **Selected approach:** Modular wrapper around community-maintained `psn-api` (v2.18.1), **explicitly marked as unofficial (`isOfficial: false`)**.
- **Auth flow:** User supplies their own 64-character `NPSSO` session cookie obtained after signing in directly on `playstation.com` (never enters a PlayStation password in GameVault). Exchanged server-side for short-lived `accessToken` + `refreshToken`.
- **Security:** `NPSSO` and tokens are encrypted server-side with **AES-256-GCM** using `ENCRYPTION_KEY`. Never sent to the browser, never logged, revocable on disconnect.
- **Accessible capabilities (subject to user privacy & Sony endpoint stability):**
  - ✅ Online ID, profile avatar, trophy level
  - ✅ Trophy titles (PS3/PS4 v1 & PS5 `trophy2` v2)
  - ✅ Individual trophies, earned status, unlock timestamps, rarity, completion %
  - ✅ Played games & `playDuration` (ISO-8601 duration) via `getUserPlayedGames`
  - ❌ Historical daily playtime timeline (not exposed; GameVault builds it via forward-only `playtime_snapshots`!)
- **Risks:** Unofficial endpoints may change or expire; NPSSO tokens periodically expire (~60 days) requiring re-authorization.

### Xbox Live
- **Official consumer API?** No for independent consumer apps. Microsoft GDK / XSAPI (`learn.microsoft.com/en-us/gaming/gdk/`) is designed for approved game studios (Partner Center / ID@Xbox) inside a game title context — not standalone consumer stat-tracking websites.
- **Optional third-party read-only adapter:** **OpenXBL (`xbl.io`)** via `OPENXBL_API_KEY` (free tier: 150 req/hr, plus Microsoft's underlying FGRL burst/sustain limits). Explicitly labeled **unofficial (`isOfficial: false`)**.
- **Accessible capabilities via OpenXBL:**
  - ✅ Gamertag, XUID, avatar, total Gamerscore
  - ✅ Player achievement lists, unlock status, progress %, unlock timestamps
  - ✅ Title history (`/v2/titles/{xuid}`)
  - ⚠️ **Playtime:** Best-effort/incomplete depending on title & privacy settings — always flagged accurately as incomplete when absent.
- **First-class fallbacks (no scraping, no Microsoft passwords):**
  - Manual playtime entry (kept separate from synced playtime)
  - Independent GameVault session timer
  - CSV / JSON import (source tagged as `imported`)

### IGDB API v4 (Primary Metadata Provider)
- **Auth:** Twitch OAuth 2.0 `client_credentials` flow (`TWITCH_CLIENT_ID` + `TWITCH_CLIENT_SECRET`), cached server-side until near expiry.
- **Rate Limits:** **4 requests/second**, max **8 concurrent open requests** per Twitch app. Enforced via a server-side token-bucket/queue limiter.
- **Capabilities:** Game search, summaries, cover/artwork URLs (`t_cover_big`, `t_1080p`), genres, developers, publishers, release dates, platforms.
- **Caching & fallback:** Responses cached in `games` table (`game_external_ids` prevents duplicates across PS5/Xbox). When Twitch credentials are absent, falls back transparently to local catalog data (tagged `catalog_cache`, never pretending to be live IGDB).

## 2. Data Accuracy & Source Separation

Every `user_games` record stores four distinct playtime buckets instead of a single opaque number:
1. `synced_playtime_minutes` (`platform_sync`) — verified from PSN/Xbox sync
2. `session_playtime_minutes` (`session_tracker`) — tracked live in GameVault
3. `manual_playtime_minutes` (`manual`) — entered by user
4. `imported_playtime_minutes` (`imported`) — imported from CSV/JSON

When `primary_source` is `platform_sync`, UI displays verified playtime clearly separated from additional tracked/manual minutes to avoid silent double-counting. PlayStation trophies (`bronze`, `silver`, `gold`, `platinum`) and Xbox `gamerscore` are constrained at the database level so incompatible scoring systems can never be conflated.

## 3. Dual-Mode Persistence Layer

- **Cloud Production Mode (Supabase configured):** Next.js App Router + `@supabase/ssr` with Next.js 16 `proxy.ts`, PostgreSQL with strict Row Level Security, AES-256-GCM encrypted connected-account credentials.
- **Local Preview Mode (no Supabase env vars):** Automatically persists all mutations to `.data/gamevault-local.json` on the server using the exact same TypeScript domain types and Zod validation schemas — clearly labeled as Local Demo Mode in the UI.
- Never fakes external API connections: PSN and Xbox show honest disconnected/unofficial statuses until real credentials are supplied.
