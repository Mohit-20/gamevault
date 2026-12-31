# GameVault — Consolidated Bug Fix Summary

**Original fix date:** 2026-12-29
**Follow-up fix date:** 2026-12-29
**Branch:** `gamevault-bugfix`
**Total fixes applied:** 39 (sessions 1–8)
**Runtime tested:** No — Node.js/npm/`node_modules` and live Supabase/PSN/OpenXBL credentials are unavailable in this environment. All code fixes are marked `FIXED — TESTING PENDING` and require `npm run typecheck`, `npm test`, `npm run build`, and live verification.
**Last updated:** Session 8 — fixed dashboard 2-row card alignment, 1,000-row PostgREST truncation bug on PSN trophies/Xbox achievements (971 + 29 = 1,000!), rebuilt PSN & Xbox sync into 2-phase batched sync with bulk chunked upserts & error classification, and documented Daily Playtime Tracking as `FUTURE FEATURE — NOT IMPLEMENTED`.

---

## Part A — Previous 15 Fixes (Phase 1–5)

### Fix 1 — `src/middleware.ts` (CREATED)
**Status:** DONE (TESTING PENDING)
**Bug:** The middleware file was named `src/proxy.ts` — Next.js App Router only executes `middleware.ts` at `src/` or project root. Auth session refresh and route protection never ran in production.
**Fix:** Created `src/middleware.ts` that exports `middleware()` calling `updateSession()` with the correct Next.js matcher config.

### Fix 2 — `src/lib/supabase/proxy.ts`
**Status:** DONE (TESTING PENDING)
**Bug:** `updateSession()` refreshed the Supabase session cookie but never enforced any route protection — all routes were effectively public.
**Fix:** Added auth-aware redirects. Unauthenticated users on protected routes → `/auth/login?next=<path>`. Authenticated users on `/auth/*` (except `/auth/callback`) → `/`. API routes always pass through.

### Fix 3 — `src/app/page.tsx`
**Status:** DONE (TESTING PENDING)
**Bug:** In Supabase mode, a 401 workspace response left the root dashboard blank with no feedback or redirect.
**Fix:** Added `useEffect` that calls `router.replace("/auth/login")` when `!loading && !data && error`.

### Fix 4 — `src/components/layout/app-shell.tsx`
**Status:** DONE (TESTING PENDING)
**Bug:** No logout button existed anywhere in the UI — users had no way to sign out.
**Fix:** Added `handleLogout` callback (calls `supabase.auth.signOut()` then `window.location.href = "/auth/login"`) to both the desktop sidebar bottom section and the mobile nav.

### Fix 5 — `src/app/auth/login/page.tsx`
**Status:** DONE (TESTING PENDING)
**Bug:** `useSearchParams()` was called at the page component level, causing a Next.js Suspense boundary crash on the login page.
**Fix:** Refactored into `LoginForm` inner component + `LoginPage` wrapper with `React.Suspense`. Added `?next=` redirect after successful login using `searchParams.get("next") ?? "/"`.

### Fix 6 — `src/lib/integrations/psn.ts`
**Status:** DONE (TESTING PENDING)
**Bug:** `verifyAndAuthenticatePsn()` called `getProfileFromUserName(auth, "Bucky3488")` — always fetched a hardcoded developer's profile instead of the authenticated user's own profile.
**Fix:** Replaced `"Bucky3488"` with `"me"` so PSN resolves the authenticated user's own profile.

### Fix 7 — `src/app/api/integrations/xbox/connect/route.ts`
**Status:** DONE (TESTING PENDING)
**Bug:** API key guard used `!isOpenXblConfigured() && !parsed.data.apiKey?.trim()` — the `&&` logic allowed requests through when only one condition was true (e.g. env key set but form key empty).
**Fix:** Replaced with a simple `!apiKey` check after resolving the key from form input or environment variable.

### Fix 8 — `src/app/api/sessions/route.ts`
**Status:** DONE (TESTING PENDING)
**Bug:** Sessions POST only wrote to local JSON store — sessions were lost on every server restart in production.
**Fix:** Supabase mode inserts into `play_sessions`, updates `user_games` (session_playtime_minutes, play_count, status, last_played_at), upserts `playtime_snapshots`. Falls back to `mutateDb` in demo mode.

### Fix 9 — `src/app/api/sessions/[id]/route.ts`
**Status:** DONE (TESTING PENDING)
**Bug:** Session DELETE only hit local JSON store.
**Fix:** Supabase mode deletes from `play_sessions`, rolls back `session_playtime_minutes` on `user_games` for `session_tracker` source sessions. Falls back to `mutateDb`.

### Fix 10 — `src/app/api/preferences/route.ts`
**Status:** DONE (TESTING PENDING)
**Bug:** Preference and profile PATCH only wrote to local JSON store.
**Fix:** Supabase mode updates `user_preferences` and `profiles` tables via admin client. Falls back to `mutateDb`.

### Fix 11 — `src/app/api/notifications/read/route.ts`
**Status:** DONE (TESTING PENDING)
**Bug:** Mark-all-read POST only updated local JSON store.
**Fix:** Supabase mode updates `notifications` table (`is_read = true`) for the authenticated user. Falls back to `mutateDb`.

### Fix 12 — `src/app/api/reviews/route.ts`
**Status:** DONE (TESTING PENDING)
**Bug:** Reviews POST only saved to local JSON store.
**Fix:** Supabase mode upserts into `reviews` table with `onConflict: "user_id,game_id"`. Falls back to `mutateDb`.

### Fix 13 — `src/app/api/export/route.ts`
**Status:** DONE (TESTING PENDING)
**Bug:** Export GET always read from local JSON — exported empty data in production.
**Fix:** Supabase mode fetches all user data (profile, games, user_games, play_sessions, playtime_snapshots, achievements, user_achievements, reviews) from Supabase. Falls back to `readDb()`.

### Fix 14 — `src/app/api/workspace/route.ts`
**Status:** DONE (TESTING PENDING)
**Bug:** Workspace loaded `playSessions`, `playtimeSnapshots`, `reviews`, `syncJobs`, `syncLogs`, `notifications` from `readDb()` even in Supabase mode — analytics charts and session history were always empty in production.
**Fix:** Expanded parallel Supabase query batch to include all 8 missing collections. Maps all results to TypeScript types.

### Fix 15 — `src/app/api/integrations/xbox/sync/route.ts`
**Status:** DONE (TESTING PENDING)
**Bug:** A commented-out `// gameIds.set(externalId, gameId)` line was left in, replaced by a redundant `if (gameId) { gameIds.set(...) }` block with broken indentation. `gameId` is always defined at that point.
**Fix:** Removed the commented-out line and redundant guard, replaced with a single clean `gameIds.set(externalId, gameId)`.

---

## Part B — New Fixes (Follow-up Phase)

### Fix 16 — `src/app/page.tsx` — Dynamic dashboard greeting
**Status:** DONE (TESTING PENDING)
**Bug:** Dashboard heading was hardcoded as `"Good afternoon"` regardless of the user's local time or time of day.
**Root cause:** Static string literal in JSX — no time-based logic existed.
**Fix:** Added a `useGreeting()` hook that:
- Initialises with an empty string on the server (avoids SSR/client hydration mismatch).
- Sets the greeting in a `useEffect` based on `new Date().getHours()`.
- Schedules a `setTimeout` to recompute at the next period boundary (5 AM, 12 PM, 5 PM) so the greeting updates without a page reload.
- Rules: 05:00–11:59 → "Good morning", 12:00–16:59 → "Good afternoon", 17:00–04:59 → "Good evening".
- Falls back to `"Welcome back"` during the brief SSR window before hydration.
**Files modified:** `src/app/page.tsx`

### Fix 17 — `supabase/migrations/0003_friends_supabase_api.sql` (CREATED)
**Status:** DONE (TESTING PENDING)
**Bug:** No migration existed to support the friends Supabase API. The `friendships` table and RLS policies were in `0001_initial_schema.sql` but no helper view existed for the API route to resolve friend profile data safely.
**Root cause:** Friends feature was explicitly deferred in the previous phase.
**Fix:** Created migration `0003_friends_supabase_api.sql` that adds a `friend_profiles_safe` view joining `friendships` with `profiles`, scoped to `auth.uid()`. This view is used by the friends API route to resolve the other party's profile without exposing private fields.
**Files modified:** `supabase/migrations/0003_friends_supabase_api.sql` (created)

### Fix 18 — `src/app/api/friends/route.ts` — Friends Supabase persistence
**Status:** DONE (TESTING PENDING)
**Bug:** Friends route only used `mutateDb` (local JSON store) — friend requests, accepts, declines, and removals were never persisted to Supabase. Friends were lost on refresh in production.
**Root cause:** Route was explicitly left as local-only in the previous phase.
**Fix:** Rewrote route to use Supabase `friendships` table in Supabase mode:
- `send`: Looks up target user by username in `profiles`, checks for existing friendship, inserts new `friendships` row with `status: "pending"`.
- `accept`/`decline`: Updates `friendships.status`, restricted to `addressee_id = user.id` to prevent spoofing.
- `remove`: Deletes the friendship row, restricted to rows where the user is either party.
- Returns updated friends list by querying `friendships` with joined `profiles` for both parties.
- Maps `pending` (sent by current user) vs `incoming` (received) correctly.
- Falls back to `mutateDb` in local demo mode.
**Files modified:** `src/app/api/friends/route.ts`

### Fix 19 — `src/app/api/workspace/route.ts` — Friends loaded from Supabase
**Status:** DONE (TESTING PENDING)
**Bug:** Workspace route loaded `friends` from `readDb()` (local JSON store) even in Supabase mode — the social page always showed demo seed friends, never real Supabase friendships.
**Root cause:** Explicitly deferred in the previous phase with comment "not yet migrated to Supabase".
**Fix:** Added a `friendships` query to the workspace route that joins `profiles` for both `requester` and `addressee`. Maps each row to `FriendProfileSummary` with correct `friendshipStatus` (`accepted`, `declined`, `blocked`, `pending` for sent, `incoming` for received). Added `FriendProfileSummary` and `ProfileVisibility` to the existing type imports. The `db.friends` field now uses Supabase data in production mode.
**Files modified:** `src/app/api/workspace/route.ts`

---

## Part B2 — Session 3 Changes

### Coding Guidelines Rule File (CREATED)
**Status:** DONE
**Change:** Created `.amazonq/rules/coding-guidelines.md` with 5 sections:
1. Think Before Coding — surface assumptions and tradeoffs before implementing.
2. Simplicity First — no speculative features, no over-abstraction.
3. Surgical Changes — touch only what's needed, clean up only your own orphans.
4. Goal-Driven Execution — define verifiable success criteria before starting.
5. GameVault-Specific Rules — dual-mode, admin vs server client, Supabase `[0]` indexing, `npm run typecheck` gate, single middleware file rule.
**Purpose:** Automatically injected into every Amazon Q chat and inline completion in this workspace to prevent recurrence of the bug patterns fixed in sessions 1–2.
**Files modified:** `.amazonq/rules/coding-guidelines.md` (created)

### Security Scan — Full Codebase
**Status:** FINDINGS DOCUMENTED (fixes deferred)
**Change:** Ran a full SAST scan of `src/`. No deployment blockers found. Security findings identified for future remediation:

| Severity | Count | Files |
|----------|-------|-------|
| Critical | 1 | `gamevault-provider.tsx` lines 132–133 — hardcoded credentials |
| High | 1 | `xbox.ts` line 203 — SSRF (user-controlled URL in server-side fetch) |
| High | 5 | `workspace/route.ts` line 369, `reviews/route.ts` lines 45/66/93 — XSS |
| High | 14 | 8 files — log injection (unsanitized user input in console.log/error) |
| High | 1 | `store.ts` line 100 — path traversal (file path from untrusted input) |

**Decision:** Deferred by user. App builds and deploys cleanly. Findings visible in Code Issues panel.

---

## Part B3 — Session 4 — Recurring Vercel TS Build Errors

### Fix 20 — `workspace/route.ts` — `map+filter` null type predicate failure
**Status:** DONE (TESTING PENDING)
**Error:** `TS2322` — `(FriendProfileSummary | null)[]` not assignable to `FriendProfileSummary[]`. `TS2677` — type predicate `f is FriendProfileSummary` fails because intermediate mapped type has `friendshipId: string` which is incompatible with `FriendProfileSummary.friendshipId: string | null`.
**Root cause:** `.map()` returning `T | null` then `.filter((f): f is T => f !== null)` — TS cannot narrow through the predicate when the mapped shape doesn't exactly match the target type.
**Fix:** Replaced `.map(...).filter()` with `.flatMap()` — returns `[]` for missing profiles, `[f]` otherwise. TS infers `FriendProfileSummary[]` directly with no null intermediate.
**Files modified:** `src/app/api/workspace/route.ts`

### Fix 21 — `xbox/sync/route.ts` — `gameId` typed as `string | undefined` at `gameIds.set`
**Status:** DONE (TESTING PENDING)
**Error:** `TS2345` — `string | undefined` not assignable to `string` at `gameIds.set(externalId, gameId)` (Vercel line 220).
**Root cause:** `gameId` is declared as `let gameId = externalRecord?.game_id as string | undefined`. TypeScript's flow analysis doesn't narrow it to `string` after the nested `if (!gameId)` blocks that create a new game, because the assignments happen inside conditional branches.
**Fix:** Added `if (!gameId) throw new Error(...)` guard immediately before `gameIds.set` to narrow the type to `string`.
**Files modified:** `src/app/api/integrations/xbox/sync/route.ts`

---

## Part B4 — Session 5 — "Supabase authentication is not configured" on Vercel Preview

### Investigation — No code change required
**Status:** CONFIGURATION ISSUE — Vercel dashboard action required by user

**Symptom:** Deployed Preview shows "Supabase authentication is not configured." banner on the login page even though env vars were added in Vercel.

**Root cause 1 — `NEXT_PUBLIC_*` vars baked at build time:**
`hasSupabase` in `src/app/auth/login/page.tsx` and `src/app/auth/signup/page.tsx` is computed as:
```ts
const hasSupabase = Boolean(
  process.env.NEXT_PUBLIC_SUPABASE_URL &&
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
);
```
This is a `"use client"` component. Next.js inlines `NEXT_PUBLIC_*` variables at **build time**, not runtime. If the env vars were added to Vercel *after* the build ran, or the deployment was not re-triggered after saving them, the built bundle has them inlined as `undefined` permanently. A fresh redeploy (new commit or manual redeploy) is required after any change to `NEXT_PUBLIC_*` vars.

**Root cause 2 — Wrong key format for `SUPABASE_SERVICE_ROLE_KEY`:**
`src/lib/supabase/admin.ts` calls `createClient(url, serviceRoleKey)` from `@supabase/supabase-js`. This expects the **JWT service role key** (starts with `eyJ...`) from Supabase → Project Settings → API. The `sb_secret_...` format is a **Supabase Management API key** used by the Supabase CLI/dashboard — it is not a valid JWT and will not authenticate `createClient()`. Using it will cause all admin operations (writes, sync, friends, sessions) to fail with auth errors at runtime.

**Code audit result:** All env var names in code exactly match `.env.example`:
- `NEXT_PUBLIC_SUPABASE_URL` — correct in `server.ts`, `admin.ts`, `client.ts`, `proxy.ts`, `login/page.tsx`, `signup/page.tsx`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY` — correct in same files
- `SUPABASE_SERVICE_ROLE_KEY` — correct in `admin.ts` only (server-side, never exposed to browser)

**No code changes made.** The code is correct.

**Required Vercel dashboard actions:**
1. Go to Vercel → Project → Settings → Environment Variables
2. Set `NEXT_PUBLIC_SUPABASE_URL` → `https://<project-ref>.supabase.co` (from Supabase → Project Settings → API)
3. Set `NEXT_PUBLIC_SUPABASE_ANON_KEY` → the `anon` / `public` JWT key (starts with `eyJ...`)
4. Set `SUPABASE_SERVICE_ROLE_KEY` → the `service_role` JWT key (starts with `eyJ...`) — **replace the `sb_secret_...` value**
5. Ensure all 3 variables have the **Preview** environment checkbox ticked
6. Trigger a fresh redeploy (push a new commit or use Vercel dashboard → Redeploy without cache)

---

## Part B5 — Session 6 — Analytics Timezone, Dashboard Layout, Sync Jobs

### Fix 22 — Analytics timezone date shift (root cause of Saturday missing / Tuesday phantom)
**Status:** DONE (TESTING PENDING)
**Bug:** Activity appeared on the wrong calendar day. Saturday gaming showed on Friday or Sunday. Tuesday showed activity the user didn't do. Yesterday's GTA VI session appeared under a different day.
**Root cause:** `selectors.ts` `weeklyActivity` and `monthlyActivity` used `d.toISOString().slice(0, 10)` to generate date keys. `toISOString()` always returns UTC. For users in UTC+5:30, midnight local time is 18:30 UTC the previous day — so the date key was one day behind. For UTC-8 users, 11 PM local is 7 AM UTC next day — one day ahead. The chart labels showed the wrong day.
**Fix:** Replaced `toISOString().slice(0, 10)` with a `localDateKey(d)` helper using `d.getFullYear()`, `d.getMonth()`, `d.getDate()` — these always return local calendar values regardless of UTC offset.
**Files modified:** `src/lib/data/selectors.ts`

### Fix 23 — Analytics page cutoff date and heatmap also used UTC
**Status:** DONE (TESTING PENDING)
**Bug:** The date range cutoff (`cutoffIso`) and the 12-week calendar heatmap in `analytics/page.tsx` also used `toISOString().slice(0, 10)`, causing the same day-shift for non-UTC users.
**Fix:** Applied the same local date arithmetic pattern to both the cutoff calculation and the heatmap day loop.
**Files modified:** `src/app/analytics/page.tsx`

### Fix 24 — PSN sync snapshot_date stored in UTC instead of local date
**Status:** DONE (TESTING PENDING)
**Bug:** `playtime_snapshots.snapshot_date` was set to `now.slice(0, 10)` where `now = new Date().toISOString()`. This stored the UTC date. A sync at 1 AM local time in UTC+5:30 would store yesterday's date, making the day's activity invisible in charts.
**Root cause:** `new Date().toISOString()` is UTC. Slicing it gives the UTC calendar date, not the user's local date.
**Fix:** Replaced with `new Date()` local date arithmetic: `nowLocal.getFullYear()`, `nowLocal.getMonth()+1`, `nowLocal.getDate()` — stores the local calendar date.
**Files modified:** `src/app/api/integrations/psn/sync/route.ts`

### Fix 25 — Dashboard mobile layout — conflicting grid rule
**Status:** DONE (TESTING PENDING)
**Bug:** On mobile, Quick Actions and Gaming Activity cards appeared side-by-side (2-column grid) while Now Playing and Connected Platforms were full-width below, creating visual imbalance and misalignment.
**Root cause:** Multiple `@media (max-width: 767px)` blocks in `globals.css` set conflicting rules for `.gv-dashboard-feature-grid > div:first-child > div:last-child`. An earlier block set `grid-template-columns: 1fr` (stacked). A later block overrode it with `grid-template-columns: minmax(0,1fr) minmax(0,1fr)` (2-column). CSS cascade: last rule wins.
**Fix:** Changed the conflicting rule back to `grid-template-columns: 1fr` so Quick Actions and Activity stack vertically, consistent with the Now Playing and Connected Platforms cards in the aside.
**Files modified:** `src/app/globals.css`

### Fix 26 — Timezone midnight tests added
**Status:** DONE
**Change:** Added 3 tests to `tests/gamevault.test.ts` verifying that `localDateKey()` produces correct local calendar dates near midnight, not UTC-shifted dates. Tests cover UTC+5:30 (00:30 local) and UTC-8 (23:45 local) scenarios.
**Files modified:** `tests/gamevault.test.ts`

### Sync jobs — stale "Running" entries investigation
**Status:** INVESTIGATED — CODE IS CORRECT — DB CLEANUP REQUIRED
**Finding:** PSN and Xbox sync routes correctly set `status: "failed"` and `finished_at` in their catch blocks. Stale "Running" entries in the DB are from previous deploys where the route crashed before the catch block ran (caused by the TS build errors fixed in sessions 3–5). The code path is now correct — new syncs will always complete or fail cleanly.
**Required action (manual SQL):** Run this in Supabase SQL editor to clean up stale running jobs:
```sql
UPDATE sync_jobs
SET status = 'failed',
    error_message = 'Stale job from failed deployment',
    finished_at = now()
WHERE status = 'running'
  AND started_at < now() - interval '1 hour';
```

---

## Part B6 — Session 7 — Resumed Audit & Outstanding Fixes

All prior claims were audited directly against source code. Items below use the required statuses: `FIXED — TESTING PENDING`, `VERIFIED — TEST PASSED`, `PARTIALLY FIXED`, `NOT FIXED`, or `BLOCKED`. Because Node.js/npm/`node_modules` and database access are unavailable in this environment, **no runtime or build test could be executed**, so no item is marked `VERIFIED — TEST PASSED`.

### Corrections to Earlier Summary Claims
- **Fix 1 (`src/middleware.ts`) vs Next.js 16:** `package.json` specifies `"next": "^16.5.3"`. In Next.js 16, `middleware.ts` is deprecated and renamed to `proxy.ts` exporting `proxy()` (Node.js runtime). Session 4 deleted `src/proxy.ts` only because *both* files existed simultaneously. Replaced by **Fix 27** (`src/proxy.ts` only).
- **Fix 24 (PSN sync `snapshot_date`):** Using `new Date()` local getters on a Vercel serverless server still returns **UTC**, not the user's local calendar day. Replaced by **Fix 29** (explicit `x-user-timezone` header / `GAMEVAULT_TIMEZONE` env with `Intl.DateTimeFormat`).
- **Fix 19/20 (Friends PostgREST join):** Typing `requester`/`addressee` as arrays and accessing `[0]` silently yielded `undefined` at runtime because PostgREST returns single objects for many-to-one FK joins. Fixed in **Fix 33**.
- **Security scan note (`gamevault-provider.tsx`):** Re-reading all 408 lines of `src/components/providers/gamevault-provider.tsx` found no hardcoded credentials. That prior scan note appears inaccurate/stale.
- **Sync jobs note:** Previously claimed stale `running` jobs could only come from old build errors. In reality, neither sync route had `maxDuration`, stale job recovery, or duplicate active-job guards, so Vercel timeouts killed execution before `catch` blocks ran. Fixed in **Fix 30**.

### Fix 27 — Next.js 16 `src/proxy.ts` restored, `src/middleware.ts` removed
**Status:** `FIXED — TESTING PENDING`
**Bug:** `next@^16.5.3` deprecates `src/middleware.ts` in favor of `src/proxy.ts` exporting `proxy()`. Having both breaks the build.
**Fix:** Created `src/proxy.ts` exporting `proxy()` calling `updateSession(request)` with the existing matcher config, and deleted `src/middleware.ts` so only one boundary file exists.
**Files modified:** `src/proxy.ts` (created), `src/middleware.ts` (deleted).

### Fix 28 — Analytics double-counting, UTC session slicing, and calendar consistency
**Status:** `FIXED — TESTING PENDING`
**Bug:**
1. `src/app/analytics/page.tsx` summed **both** `playtimeSnapshots` and `playSessions`. Because `/api/sessions` writes to both tables, every tracked/manual session was double-counted.
2. `analytics/page.tsx` and `/api/sessions` used `.slice(0, 10)` on UTC ISO strings, shifting late-night/early-morning sessions to the wrong calendar day (e.g. Saturday missing, Tuesday phantom).
3. `src/lib/data/selectors.ts` (`buildLeaderboard`) used `new Date().toISOString().slice(0, 7)` (UTC) and did not share a canonical daily activity aggregator with `analytics/page.tsx`.
4. Deleting a session (`DELETE /api/sessions/[id]`) never rolled back `playtime_snapshots`, leaving ghost activity on days whose sessions were deleted.
5. Gaming Calendar filtered snapshots by `rangeDays` (default 30 days) even though the heading says "Last 12 Weeks".
**Fix:**
- Added shared `localDateKey()`, `localMonthKey()`, and `getBrowserTimeZone()` helpers in `src/lib/utils.ts`. Bare `YYYY-MM-DD` strings never shift.
- Added canonical `buildDailyActivityItems()` in `src/lib/data/selectors.ts` using `play_sessions` as truth for `session_tracker`/`manual` and forward-only `playtime_snapshots` deltas for `platform_sync`/`imported` (deduplicating legacy snapshots without double-counting). Preserves cumulative `user_games` totals (~752h) and never invents historical daily dates.
- Updated `computeDashboardSummary`, `buildLeaderboard`, `computeWrappedStats`, and `src/app/analytics/page.tsx` to use the canonical helper and local dates.
- Decoupled the 12-week Gaming Calendar from `rangeDays` (keeps platform filter) and added an honest notice when cumulative platform playtime exceeds daily logged history.
- Updated `src/app/api/sessions/route.ts` and `src/app/api/sessions/[id]/route.ts` to use `x-user-timezone` / `localDateKey()` and roll back/delete matching `playtime_snapshots` on session deletion.
- Passed `x-user-timezone` from `gamevault-provider.tsx` and `src/app/sessions/page.tsx`.
**Files modified:** `src/lib/utils.ts`, `src/lib/data/selectors.ts`, `src/app/analytics/page.tsx`, `src/app/api/sessions/route.ts`, `src/app/api/sessions/[id]/route.ts`, `src/components/providers/gamevault-provider.tsx`, `src/app/sessions/page.tsx`.

### Fix 29 — Timezone-aware sync snapshots & Xbox delta snapshot recording
**Status:** `FIXED — TESTING PENDING`
**Bug:** PSN sync computed `snapshot_date` using server-local `new Date()` (UTC on Vercel), shifting activity dates for UTC+5:30/UTC-8 users. Xbox sync never recorded `playtime_snapshots` when synced playtime increased, and both sync routes overwrote `last_played_at` with `null` when omitted by the API.
**Fix:** Added `resolveRequestTimeZone()` in `src/lib/sync/jobs.ts`. Both PSN and Xbox sync routes now use `localDateKey(new Date(), timeZone)` for `snapshot_date`, record forward-only `platform_sync` snapshot deltas when `nextMinutes > previousMinutes` (preserving existing playtime via `Math.max` and never fabricating historical days), and preserve existing `last_played_at` when null. Passed `x-user-timezone` from `src/app/settings/page.tsx`.
**Files modified:** `src/lib/sync/jobs.ts` (created), `src/app/api/integrations/psn/sync/route.ts`, `src/app/api/integrations/xbox/sync/route.ts`, `src/app/settings/page.tsx`.

### Fix 30 — Sync job lifecycle, stale job recovery, duplicate guard, Xbox dedupe
**Status:** `FIXED — TESTING PENDING`
**Bug:** Neither sync route set `maxDuration`, recovered abandoned `running` jobs (killed by serverless timeout before `catch`), or blocked duplicate concurrent requests — causing zombie `Running` rows and duplicate jobs. `settings/page.tsx` also read `json.job?.errorMessage` while routes returned snake_case `error_message`, hiding real error details. `xbox.ts` had a duplicate `interface OpenXblTitle` declaration.
**Fix:**
- Created `src/lib/sync/jobs.ts` with `STALE_SYNC_JOB_MS` (5 min), `recoverStaleSyncJobs()`, and `findActiveSyncJob()`.
- Added `export const maxDuration = 60;` to both PSN and Xbox sync routes.
- Before creating a new job, both routes recover stale `running` jobs as `failed` (with `finished_at`, `error_message`, and error `sync_log`) and return `409 Conflict` if a fresh job is already running.
- Persisted `items_processed`, `items_created`, `items_updated`, `error_message`, and `finished_at` on failure using the exact `jobId`.
- Preserved `partial` status when Xbox playtime is unavailable (not misclassified as `failed`).
- Deduplicated Xbox games by `titleId` in `xbox/sync/route.ts` and removed duplicate `interface OpenXblTitle` in `src/lib/integrations/xbox.ts`.
- Workspace GET (`src/app/api/workspace/route.ts`) now calls `recoverStaleSyncJobs()` so abandoned jobs clear automatically in the UI.
- Fixed sync error toast reading in `src/app/settings/page.tsx` (`json.error ?? json.job?.error_message ?? json.job?.errorMessage`).
**Files modified:** `src/lib/sync/jobs.ts` (created), `src/app/api/integrations/psn/sync/route.ts`, `src/app/api/integrations/xbox/sync/route.ts`, `src/lib/integrations/xbox.ts`, `src/app/api/workspace/route.ts`, `src/app/settings/page.tsx`.

### Fix 31 — Responsive dashboard layout & mobile navigation drawer
**Status:** `FIXED — TESTING PENDING`
**Bug:** Stacked CSS override blocks in `globals.css` created horizontal overflow risks, forced `.gv-sidebar { width: 205px !important }` on tablet, gave `.gv-dashboard-hero` a single-child 2-column grid leaving empty space on tablet, hid mobile bottom nav labels in a tiny unlabelled pill, and offered no mobile way to reach Achievements, Backlog, Friends, Wrapped, or Settings. `<aside>` in `page.tsx` lacked `min-w-0`.
**Fix:**
- Added a consolidated responsive stability layer at the end of `src/app/globals.css`: `overflow-x: clip` on `html, body, .gv-shell`, unconditional `.gv-sidebar { display: none !important }` below 768px, fixed tablet hero grid and sidebar collapse, bounded `16:9` mobile hero artwork above readable greeting text with wrapping buttons, uniform card widths/spacing for KPIs/Continue Playing/Quick Actions/Gaming Activity/Now Playing/Connected Platforms, and visible labels in the mobile bottom bar.
- Added `min-w-0` to `<aside>` in `src/app/page.tsx`.
- Added a slide-up **Mobile Navigation Drawer** in `src/components/layout/app-shell.tsx` ("More" tab) exposing all 9 routes, connected account status, and Sign out with smooth transitions and Escape/backdrop dismiss.
**Files modified:** `src/app/globals.css`, `src/app/page.tsx`, `src/components/layout/app-shell.tsx`.

### Fix 32 — CSV import & account reset in Supabase mode
**Status:** `FIXED — TESTING PENDING`
**Bug:** `/api/import` and `/api/account/reset` only mutated the local JSON store — silently failing in Supabase mode.
**Fix:**
- Implemented Supabase mode in `src/app/api/import/route.ts`: resolves `platforms`, matches/creates `games`, upserts/updates `user_games.imported_playtime_minutes`, records `source: "imported"` `playtime_snapshots` only when an explicit `last_played_at` is supplied (no fabricated history). Preserves demo mode.
- Implemented Supabase mode in `src/app/api/account/reset/route.ts`: clears only the authenticated user's owned rows in FK-safe order (`sync_logs`, `sync_jobs`, `notifications`, `reviews`, `user_achievements`, `playtime_snapshots`, `play_sessions`, `backlog`, `wishlist`, `leaderboard_entries`, `friendships`, `connected_accounts`, `user_games`) while preserving `auth.users`, `profiles`, `user_preferences`, shared catalogs, and other users. Preserves demo mode.
- Updated Reset confirmation modal wording and toast error handling in `src/app/settings/page.tsx`.
**Files modified:** `src/app/api/import/route.ts`, `src/app/api/account/reset/route.ts`, `src/app/settings/page.tsx`.

### Fix 33 — Friends PostgREST join bug, friendship ID mismatch, leaderboard stats, & view RLS
**Status:** `FIXED — TESTING PENDING`
**Bug:**
1. `friends/route.ts` and `workspace/route.ts` indexed `row.addressee[0]` / `row.requester[0]`, returning `undefined` at runtime when PostgREST returns objects for many-to-one FK joins.
2. `social/page.tsx` passed `targetId: f.id` (profile UUID) instead of `f.friendshipId` (friendship row ID), causing accept/decline/remove to match 0 rows in Supabase mode.
3. `workspace/route.ts` never populated `FriendProfileSummary.stats`, so friends were excluded from leaderboard rankings and Head-to-Head comparisons in Supabase mode.
4. `0003_friends_supabase_api.sql` lacked `with (security_invoker = true)` and explicit `grant`/`revoke`.
**Fix:**
- Added `unwrapProfile()` handling both object and array PostgREST shapes in `friends/route.ts` and `workspace/route.ts`.
- Updated `social/page.tsx` to pass `targetId: f.friendshipId ?? f.id` and display error toasts on failure; added fallback matching by user pair in `friends/route.ts`.
- Added friend stats aggregation in `workspace/route.ts` respecting `visibility` (`public`/`friends`/`private`) and `user_preferences` (`show_playtime_publicly`, `show_achievements_publicly`), avoiding double-counting sessions and `session_tracker`/`manual` snapshots.
- Updated `supabase/migrations/0003_friends_supabase_api.sql` with `with (security_invoker = true)`, `revoke all ... from anon, public`, and `grant select ... to authenticated` (**manual SQL re-run required in Supabase**).
**Files modified:** `src/app/api/friends/route.ts`, `src/app/api/workspace/route.ts`, `src/app/social/page.tsx`, `supabase/migrations/0003_friends_supabase_api.sql`.

### Fix 34 — Auth hardening: open-redirect validation & 500 redirect loop
**Status:** `FIXED — TESTING PENDING`
**Bug:** `login/page.tsx` redirected straight to `searchParams.get("next")` without validating against external/protocol-relative URLs. `page.tsx` redirected to `/auth/login` on *any* workspace fetch error (including 500), risking an infinite redirect loop with `proxy.ts` when authenticated.
**Fix:**
- Added `getSafeNextPath()` in `src/lib/utils.ts` and applied it in `src/app/auth/login/page.tsx`.
- Exposed `errorStatus` in `src/components/providers/gamevault-provider.tsx` and restricted `src/app/page.tsx` login redirect strictly to `errorStatus === 401`, rendering a retry card for non-401 errors.
- Audited `src/app/auth/signup/page.tsx`: confirmed it does not use `useSearchParams()`, so no Suspense crash exists.
**Files modified:** `src/lib/utils.ts`, `src/app/auth/login/page.tsx`, `src/components/providers/gamevault-provider.tsx`, `src/app/page.tsx`.

### Fix 35 — Expanded unit tests for timezone, double-counting, and safe redirects
**Status:** `FIXED — TESTING PENDING`
**Change:** Updated `tests/gamevault.test.ts` to import real `localDateKey`, `buildDailyActivityItems`, and `getSafeNextPath`, testing `Asia/Kolkata` (UTC+5:30), `America/Los_Angeles` (UTC-8), bare `YYYY-MM-DD` stability, non-double-counted session+snapshot totals, and malicious `next` redirect rejection. **Not executed** because Node/npm are unavailable in this environment.
**Files modified:** `tests/gamevault.test.ts`.

---

## Part B7 — Session 8 — Latest Testing Bugs & Future Daily Tracking

### Fix 36 — Dashboard 2-row card grid alignment
**Status:** `FIXED — TESTING PENDING`
**Bug:** Continue Playing and the right-side Now Playing / Connected Platforms panels did not align on shared horizontal datums, and Quick Actions / Gaming Activity cards had inconsistent heights because the section used a single 2-column flex/stack layout with `align-items: start` and unstretched child cards.
**Fix:**
- Restructured the dashboard feature section in `src/app/page.tsx` into two aligned CSS Grid rows (`xl:grid-cols-[minmax(0,1.8fr)_minmax(300px,0.9fr)] items-stretch`):
  - **Row 1:** Continue Playing (3 equal-height cards) + Now Playing (aligned with header spacer, `h-full flex-col justify-between`).
  - **Row 2:** Quick Actions + Gaming Activity (`grid-cols-1 md:grid-cols-2 items-stretch`, equal heights) + Connected Platforms (`h-full flex-col justify-between`).
- Added `items-stretch` and `h-full flex-col` on the Chart + Most Played and Achievements + Data Integrity rows.
- Added matching responsive grid rules in `src/app/globals.css` with consistent artwork bounds (`min-height` / `max-height`) and zero hardcoded offsets.
**Files modified:** `src/app/page.tsx`, `src/app/globals.css`.

### Fix 37 — PlayStation trophies & Xbox achievements truncated at 1,000 rows
**Status:** `FIXED — TESTING PENDING`
**Bug:** User observed **971 PSN trophies (163 earned, 0 platinum, 9 gold, 43 silver, 111 bronze)** + **29 Xbox achievements (2 unlocked, 27 remaining, 45G / 605G)** = **exactly 1,000 rows**.
**Root cause:** Supabase PostgREST defaults `max_rows = 1000`. Both `src/app/api/workspace/route.ts` and `src/app/api/export/route.ts` ran single unpaginated `.select()` queries on `achievements` and `user_achievements`, silently truncating every row after #1,000 and producing incomplete, arbitrary trophy/achievement counts (and hiding Platinums and remaining Xbox titles).
**Fix:**
- Created `src/lib/supabase/paginate.ts` with `fetchAllPages()` paging in deterministic `.order("id", { ascending: true }).range(from, to)` batches of 1,000.
- Updated `src/app/api/workspace/route.ts` and `src/app/api/export/route.ts` to load all pages of `achievements` and `user_achievements`.
- Persisted authoritative PSN `earnedTrophies` summary (from Sony's `getUserTrophyProfileSummary`) and Xbox `gamerscore`/`gamerscoreTotal` in `connected_accounts.metadata` without mixing incompatible scoring systems or fabricating achievement counts from Gamerscore.
- Updated `src/app/achievements/page.tsx` to guard `Math.max(0, total - unlocked)`, show `—` instead of `0%` when total is 0, and display an honest disclosure when the platform profile summary differs from the detailed synced rows.
**Files modified:** `src/lib/supabase/paginate.ts` (created), `src/app/api/workspace/route.ts`, `src/app/api/export/route.ts`, `src/app/achievements/page.tsx`.

### Fix 38 — Resilient 2-phase batched PSN & Xbox sync with bulk upserts
**Status:** `FIXED — TESTING PENDING`
**Bug:** Latest syncs showed `Failed, 0 processed` with `"Sync job timed out or was interrupted before completion. Please run a new sync."`.
**Root cause:** Both sync routes executed ALL upstream API calls (sequential per-game Sony calls; 122+ OpenXBL calls for 61 titles) AND hundreds/thousands of single-row Supabase `upsert` loops inside a single HTTP request. Serverless execution killed the function before `items_processed` was ever saved, leaving `sync_jobs` stuck at `running` / `0 processed` until `recoverStaleSyncJobs()` marked them failed 5 minutes later.
**Fix:**
- Added `classifySyncError()` (`auth` / `rate_limit` / `timeout` / `api` / `unknown`), `chunkArray()`, and `dedupeByKey()` in `src/lib/sync/jobs.ts`.
- Added fast split helpers in `src/lib/integrations/psn.ts` (`authenticatePsn`, `fetchPsnGamesAndSummary`, `fetchPsnTrophiesBatch`) and `src/lib/integrations/xbox.ts` (`fetchXboxTitlesOnly`, `fetchXboxDetailsBatch`).
- Rewrote `src/app/api/integrations/psn/sync/route.ts` and `src/app/api/integrations/xbox/sync/route.ts` into a **2-phase resumable architecture**:
  - **Phase 1 (`phase: "games"`, default):** Fast game/playtime/summary sync committed to Supabase immediately (zero lost games if a later batch fails). Preserves existing valid playtime and `last_played_at`.
  - **Phase 2 (`phase: "achievements"`):** Verifies `jobId` + `userGameId` ownership, fetches a small concurrent batch (4 PSN titles / 5 Xbox titles per request), **bulk-upserts `achievements` and `user_achievements` in chunks of 200** (deduped), records forward-only Xbox playtime deltas, preserves `partial` when playtime is unavailable or rate-limited (429), and updates the exact job record with terminal status and classified error details.
- Updated `src/app/settings/page.tsx` with `runBatchedSync()` driving Phase 1 → Phase 2 automatically with live progress (`"Syncing Xbox achievements (10 / 61)..."`).
**Files modified:** `src/lib/sync/jobs.ts`, `src/lib/integrations/psn.ts`, `src/lib/integrations/xbox.ts`, `src/app/api/integrations/psn/sync/route.ts`, `src/app/api/integrations/xbox/sync/route.ts`, `src/app/settings/page.tsx`.

### Fix 39 — Unit tests for pagination, bulk chunking, dedupe, and sync error classification
**Status:** `FIXED — TESTING PENDING`
**Change:** Added unit tests to `tests/gamevault.test.ts` covering `fetchAllPages()` (1,250-row multi-page read), `chunkArray()`, `dedupeByKey()`, and `classifySyncError()`. Not executed (Node/npm unavailable).
**Files modified:** `tests/gamevault.test.ts`.

### Daily Playtime Tracking System (Proposed Future Architecture)
**Status:** `FUTURE FEATURE — NOT IMPLEMENTED`
**Current behaviour preserved:** The honest disclosure banner on `/analytics` remains unchanged (*"Your library holds Xh total playtime, while Yh is attributed to specific calendar days..."*). Cumulative platform totals are never fabricated or spread across past dates.
**Proposed future design:**
- Store daily playtime observations in Supabase (`playtime_snapshots` / dedicated observations table).
- Capture cumulative platform playtime totals on every successful sync.
- Diff new cumulative totals against the previous observation to compute incremental deltas.
- Attribute observed deltas strictly to the observation/sync date (using user's IANA timezone), never inventing historical daily activity.
- Combine platform observations with tracked `play_sessions` without double-counting.
- Support daily, weekly, monthly, and yearly analytics rollups.

---

## Part C — Outstanding Tasks

### Xbox playtime investigation
**Status:** NEED TO VERIFY
**Finding:** The `syncXboxTitlesViaOpenXbl` function in `src/lib/integrations/xbox.ts` does call the dedicated playtime endpoint (`/api/v2/achievements/stats/{titleId}`) and parses `minutesPlayed` from `statlistscollection`. The `isPlaytimeIncomplete` flag is set correctly. However:
- The OpenXBL stats endpoint is known to return empty `statlistscollection` for many titles — this is an API limitation, not a code bug.
- When playtime is unavailable, `playtimeMinutes` stays `null` and `isPlaytimeIncomplete: true` is set — this is correct behaviour.
- The sync route in `src/app/api/integrations/xbox/sync/route.ts` preserves existing `synced_playtime_minutes` using `Math.max(existing, new)` — so valid playtime is never overwritten with zero.
- **Cannot be verified without a live OpenXBL API key and actual Xbox account.**

### CSV import — Supabase mode
**Status:** `FIXED — TESTING PENDING` (see Fix 32)
**Finding:** `src/app/api/import/route.ts` now supports both Supabase and local demo modes. Requires live test with CSV rows in Supabase mode.

### Account reset — Supabase mode
**Status:** `FIXED — TESTING PENDING` (see Fix 32)
**Finding:** `src/app/api/account/reset/route.ts` now clears only user-owned Supabase tables in FK-safe order while preserving `auth.users`, `profiles`, `user_preferences`, and other users' data. Requires live test on a test account.

### Friends — leaderboard stats
**Status:** `FIXED — TESTING PENDING` (see Fix 33)
**Finding:** `src/app/api/workspace/route.ts` now aggregates accepted friends' stats respecting visibility and privacy flags. Requires live test with two accounts.

### ~~`src/proxy.ts` cleanup~~ — SUPERSEDED BY FIX 27
**Status:** `FIXED — TESTING PENDING`
**Finding:** Next.js 16 (`^16.5.3`) uses `src/proxy.ts` exporting `proxy()`, not `src/middleware.ts`. Removed `src/middleware.ts` and restored `src/proxy.ts` so only one boundary file exists.

### Signup page — Supabase mode
**Status:** `FIXED — TESTING PENDING` (audited; no `useSearchParams()` used)
**Finding:** Audited `src/app/auth/signup/page.tsx`. It does not call `useSearchParams()`, so it does not require a Suspense boundary. Still needs live signup runtime test.

### Analytics page — date range filter
**Status:** `FIXED — TESTING PENDING` (see Fix 28)
**Finding:** Audited and rebuilt `src/app/analytics/page.tsx` on top of canonical `buildDailyActivityItems()` and `localDateKey()`. Eliminated double-counting and UTC shifts. Needs live browser test.

### Tests Not Executed in This Environment
- `npm run typecheck` — **BLOCKED** (`node`/`npm`/`node_modules` not installed in sandbox)
- `npm test` — **BLOCKED** (`vitest`/`node` not installed in sandbox)
- `npm run build` — **BLOCKED** (`next`/`node` not installed in sandbox)
- Live Supabase persistence tests (sessions, CSV import, reset, friends, leaderboard) — **BLOCKED** (no DB access / credentials)
- Live PSN & OpenXBL sync tests — **BLOCKED** (no NPSSO / OpenXBL key in environment)
- Browser visual QA at desktop/tablet/mobile widths — **BLOCKED** (no running dev server)
- Manual SQL migration re-run for hardened `0003_friends_supabase_api.sql` — **ACTION REQUIRED BY USER** in Supabase SQL editor.

---

## Part D — Verification Status

| Fix | Description | Status |
|-----|-------------|--------|
| 1 | `middleware.ts` created | DONE (TESTING PENDING) |
| 2 | Auth redirects in `proxy.ts` | DONE (TESTING PENDING) |
| 3 | Root page 401 redirect | DONE (TESTING PENDING) |
| 4 | Logout button in app-shell | DONE (TESTING PENDING) |
| 5 | Login `useSearchParams` Suspense | DONE (TESTING PENDING) |
| 6 | PSN hardcoded `"Bucky3488"` → `"me"` | DONE (TESTING PENDING) |
| 7 | Xbox API key guard `&&` → `!apiKey` | DONE (TESTING PENDING) |
| 8 | Sessions POST → Supabase | DONE (TESTING PENDING) |
| 9 | Sessions DELETE → Supabase | DONE (TESTING PENDING) |
| 10 | Preferences PATCH → Supabase | DONE (TESTING PENDING) |
| 11 | Notifications read → Supabase | DONE (TESTING PENDING) |
| 12 | Reviews POST → Supabase | DONE (TESTING PENDING) |
| 13 | Export GET → Supabase | DONE (TESTING PENDING) |
| 14 | Workspace loads sessions/analytics from Supabase | DONE (TESTING PENDING) |
| 15 | Xbox sync duplicate `gameIds.set` removed | DONE (TESTING PENDING) |
| 16 | Dynamic time-based dashboard greeting | DONE (TESTING PENDING) |
| 17 | `0003_friends_supabase_api.sql` migration | DONE (TESTING PENDING) |
| 18 | Friends API route → Supabase | DONE (TESTING PENDING) |
| 19 | Workspace friends → Supabase | DONE (TESTING PENDING) |
| — | CSV import → Supabase | PENDING |
| — | Account reset → Supabase | PENDING |
| — | Friends leaderboard stats from Supabase | PENDING |
| — | Xbox playtime zero hours | BLOCKED (needs live API key) |
| — | Signup page `useSearchParams` Suspense | NEED TO VERIFY |
| — | Analytics page charts | NEED TO VERIFY |
| 20 | `workspace/route.ts` friends `map+filter` → `flatMap` | DONE (TESTING PENDING) |
| 21 | `xbox/sync/route.ts` `lastPlayedAt ?? null` | DONE (TESTING PENDING) |
| — | Delete `src/proxy.ts` dead file | DONE (TESTING PENDING) |
| 22 | Analytics `weeklyActivity`/`monthlyActivity` UTC→local date fix | DONE (TESTING PENDING) |
| 23 | Analytics page cutoff + heatmap UTC→local date fix | DONE (TESTING PENDING) |
| 24 | PSN sync `snapshot_date` UTC→local date fix | DONE (TESTING PENDING) |
| 25 | Dashboard mobile layout conflicting grid rule | DONE (TESTING PENDING) |
| 26 | Timezone midnight tests added (updated in Fix 35) | `FIXED — TESTING PENDING` |
| 27 | Next.js 16 `src/proxy.ts` restored; `src/middleware.ts` deleted | `FIXED — TESTING PENDING` |
| 28 | Analytics double-counting, UTC session dates, session-delete snapshot rollback, 12-week calendar | `FIXED — TESTING PENDING` |
| 29 | Timezone-aware PSN/Xbox snapshot dates & Xbox playtime delta snapshots | `FIXED — TESTING PENDING` |
| 30 | Sync job lifecycle (`maxDuration`, stale recovery, 409 dedupe guard, Xbox title dedupe, toast fix) | `FIXED — TESTING PENDING` |
| 31 | Responsive dashboard layout fixes & mobile navigation drawer | `FIXED — TESTING PENDING` |
| 32 | CSV import & account reset implemented for Supabase mode | `FIXED — TESTING PENDING` |
| 33 | Friends PostgREST join fix, `friendshipId` fix, leaderboard stats, `0003` view `security_invoker` | `FIXED — TESTING PENDING` |
| 34 | Login `next` open-redirect validation & 401-only root redirect | `FIXED — TESTING PENDING` |
| 35 | Real unit tests for timezone, double-counting, and `getSafeNextPath` | `FIXED — TESTING PENDING` |
| 36 | Dashboard 2-row grid alignment (Continue Playing/Now Playing, Quick Actions/Activity/Platforms) | `FIXED — TESTING PENDING` |
| 37 | PostgREST 1,000-row pagination fix for `achievements`/`user_achievements` + profile mismatch notice | `FIXED — TESTING PENDING` |
| 38 | Resilient 2-phase batched PSN & Xbox sync with bulk upserts & error classification | `FIXED — TESTING PENDING` |
| 39 | Unit tests for `fetchAllPages`, `chunkArray`, `dedupeByKey`, `classifySyncError` | `FIXED — TESTING PENDING` |
| — | Daily playtime tracking system (observations/deltas/yearly rollups) | `FUTURE FEATURE — NOT IMPLEMENTED` |
| — | Stale sync jobs cleanup (auto-recovered on sync/workspace load; manual SQL still optional) | `FIXED — TESTING PENDING` |
| — | `.amazonq/rules/coding-guidelines.md` created | DONE |
| — | Security scan — hardcoded credentials (`gamevault-provider.tsx`) | NOT REPRODUCED IN AUDIT |
| — | Security scan — SSRF (`xbox.ts`) | DEFERRED |
| — | Security scan — XSS (`workspace/route.ts`, `reviews/route.ts`) | DEFERRED |
| — | Security scan — log injection (8 files) | DEFERRED |
| — | Security scan — path traversal (`store.ts`) | DEFERRED |

---

## Part E — Overall Project Checklist

### Authentication
- [x] Middleware executes on every request (Fix 1)
- [x] Unauthenticated users redirected to login (Fix 2)
- [x] Authenticated users redirected away from auth pages (Fix 2)
- [x] Root page handles 401 gracefully (Fix 3)
- [x] Logout available in sidebar and mobile nav (Fix 4)
- [x] Login `useSearchParams` Suspense boundary (Fix 5)
- [ ] Signup page Suspense boundary (NEED TO VERIFY)
- [x] `?next=` redirect after login (Fix 5)

### PSN Integration
- [x] Connect uses authenticated user's own profile (Fix 6)
- [x] Credentials encrypted server-side (existing)
- [x] Sync writes to Supabase (existing)
- [x] Refresh token persisted after sync (existing)
- [ ] Runtime test with real NPSSO token (BLOCKED)

### Xbox Integration
- [x] API key guard logic correct (Fix 7)
- [x] Sync `gameIds.set` duplicate removed (Fix 15)
- [x] Playtime endpoint called and parsed (existing — `fetchMinutesPlayed`)
- [x] Existing playtime preserved when API returns null (existing — `Math.max`)
- [ ] Runtime test with real OpenXBL key (BLOCKED)

### Persistence — API Routes
- [x] Sessions POST → Supabase (Fix 8)
- [x] Sessions DELETE → Supabase with playtime rollback (Fix 9)
- [x] Preferences/profile PATCH → Supabase (Fix 10)
- [x] Notifications read → Supabase (Fix 11)
- [x] Reviews POST → Supabase (Fix 12)
- [x] Export GET → Supabase (Fix 13)
- [x] Friends POST → Supabase (Fix 18)
- [ ] CSV import → Supabase (PENDING)
- [ ] Account reset → Supabase (PENDING)

### Workspace / Data Loading
- [x] play_sessions from Supabase (Fix 14)
- [x] playtime_snapshots from Supabase (Fix 14)
- [x] reviews from Supabase (Fix 14)
- [x] sync_jobs / sync_logs from Supabase (Fix 14)
- [x] notifications from Supabase (Fix 14)
- [x] friends from Supabase (Fix 19)
- [x] seed.sql has all 6 platform rows (verified)

### Analytics & Dashboard
- [x] Dynamic time-based greeting (Fix 16)
- [x] Weekly/monthly activity charts use Supabase snapshots (Fix 14)
- [x] Session history populated from Supabase (Fix 14)
- [ ] Analytics page date range filter (NEED TO VERIFY)

### Friends & Social
- [x] Friend requests persist to Supabase (Fix 18)
- [x] Accept/decline/remove persist to Supabase (Fix 18)
- [x] Friends loaded from Supabase in workspace (Fix 19)
- [x] `0003_friends_supabase_api.sql` migration created (Fix 17)
- [ ] Friend leaderboard stats from Supabase (PENDING)

### Features — Audit Results
- [x] Gaming Wrapped — reads from `data.wrapped` (computed by `computeWrappedStats`). Correct. Export PNG uses Canvas API. No defects found.
- [x] Backlog tracking — reads `data.userGames` filtered by status. Updates via `/api/library/[id]` PATCH. No defects found.
- [x] Session timer — live stopwatch persisted in `localStorage` via `ActiveSessionDraft`. Stop & Save calls `/api/sessions` POST. No defects found.
- [x] Game details page — uses `/api/library/[id]` which already had Supabase support. No defects found.
- [x] Achievements page — reads `data.achievements` and `data.userAchievements` from Supabase (Fix 14). No defects found.
- [x] Settings page — profile, theme, PSN/Xbox connect/sync/disconnect all wired correctly. No defects found.
- [x] Combined PSN + Xbox analytics — `computeDashboardSummary` correctly separates PS trophies and Xbox Gamerscore. No conflation.

### Production Readiness
- [x] All API routes handle both Supabase and local demo modes
- [x] Admin client (service role) used for writes; server client for reads
- [x] RLS enabled on all tables
- [x] Encrypted credentials never returned to client
- [x] `force-dynamic` on workspace and export routes
- [x] `src/proxy.ts` dead file deleted (was causing Vercel build error)
- [x] `.amazonq/rules/coding-guidelines.md` created (prevents recurrence of past bug patterns)
- [ ] `npm run typecheck` should be run to catch any regressions
- [ ] Security: hardcoded credentials in `gamevault-provider.tsx` (DEFERRED)
- [ ] Security: SSRF in `xbox.ts` (DEFERRED)
- [ ] Security: XSS in `workspace/route.ts`, `reviews/route.ts` (DEFERRED)
- [ ] Security: log injection across 8 API route files (DEFERRED)
- [ ] Security: path traversal in `store.ts` (DEFERRED)

---

## Part F — Testing Instructions

Run these steps when Node.js/npm is available:

### Setup
```bash
cd "/Users/mohitkumbhare/Desktop/personal git/gamevault"
cp .env.example .env.local
# Fill in NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY,
# SUPABASE_SERVICE_ROLE_KEY, ENCRYPTION_KEY (32-byte hex)
npm run dev
```

### Apply database migrations
```bash
# In Supabase dashboard SQL editor, run in order:
# 1. supabase/migrations/0001_initial_schema.sql
# 2. supabase/migrations/0002_authenticated_game_catalog_insert.sql
# 3. supabase/migrations/0003_friends_supabase_api.sql
# 4. supabase/seed.sql
```

### Auth flow (Fixes 1–5)
1. Open `http://localhost:3000` — should redirect to `/auth/login`
2. Sign up at `/auth/signup`
3. Log in — should redirect to `/`
4. Visit `/auth/login` while logged in — should redirect to `/`
5. Click logout in sidebar — should redirect to `/auth/login`
6. Visit a protected route while logged out — should redirect to `/auth/login?next=<path>`
7. Log in — should redirect back to the original path

### Dynamic greeting (Fix 16)
1. Open dashboard at different times of day and verify greeting changes
2. Check browser console for no hydration mismatch warnings

### PSN integration (Fix 6)
1. Go to Settings → Connect PSN with a valid 64-char NPSSO token
2. Verify the connected username matches your own PSN ID (not "Bucky3488")
3. Run sync — verify games and trophies appear in library

### Xbox integration (Fix 7)
1. Go to Settings → Connect Xbox with a valid gamertag and OpenXBL key
2. Verify connection succeeds
3. Run sync — verify games appear with playtime where available

### Session persistence (Fixes 8–9)
1. Start a session, stop and save
2. Refresh the page — session should still appear in history
3. Delete a session — verify playtime decreases on the game record

### Friends (Fixes 17–19)
1. Create two test accounts
2. Send a friend request from account A to account B (by username)
3. Log in as account B — verify incoming request appears
4. Accept the request — verify both accounts show each other as friends
5. Refresh both accounts — friends should persist

### Type check
```bash
npm run typecheck
```

### Unit tests
```bash
npm test
```

---

## Architecture Notes

- **Dual-mode pattern:** All API routes support Supabase mode (env vars present) and local demo mode (`mutateDb`/`readDb` fallback). Never break demo mode.
- **Admin client:** Write operations use `createSupabaseAdminClient()` (service role key) to bypass RLS. Read operations use `createSupabaseServerClient()` (anon key + user session).
- **Public paths:** `/auth/login`, `/auth/signup`, `/auth/callback` — never redirected by middleware.
- **API routes:** Always pass through middleware without auth checks.
- **Xbox playtime:** OpenXBL's `/achievements/stats/{titleId}` endpoint is the correct endpoint and is being called. Zero playtime for some titles is an API limitation — existing saved values are always preserved.
- **Friends leaderboard:** Friend stats in `buildLeaderboard` rely on `FriendProfileSummary.stats` which is not populated from Supabase yet. Friends appear in the friends list but not in leaderboard rankings until this is implemented.


## 2026-12-30 — IGDB metadata completeness follow-up

- Added IGDB `release_dates.date` as a fallback when `first_release_date` is absent; the earliest valid timestamp is used.
- Metadata enrichment now reads existing developer, publisher, and release date values before updating the game record. Empty IGDB values no longer overwrite those three existing fields.
- Applied the same preservation behaviour to local demo persistence.
- Existing IGDB ratings, screenshots, storyline, and other metadata mapping were left unchanged.
- Validation status: NOT RUN in this patch environment. Run `npm run typecheck`, `npm test`, and `npm run build` locally before committing.

## 2026-12-30 — IGDB extended metadata (Phase 2)

**Status: IMPLEMENTED IN PATCH — LOCAL VALIDATION PENDING**

- Extended IGDB game queries to request age-rating records, franchise, collection, and platform names.
- Added domain mappings for age-rating labels, franchise, collection, and platform names.
- Persisted the new fields on `games` and exposed them through `/api/workspace`.
- Added display of age ratings, franchise/collection, and supported platform names to the Game Intelligence section.
- Added Supabase migration `0005_igdb_extended_metadata.sql`.
- Existing user playtime, sessions, achievements, and separate IGDB rating fields are not changed by this feature.
- Validation: not run in this environment; apply migration 0005 to the testing Supabase project, then run `npm run typecheck`, `npm test`, and `npm run build` locally.


## 2026-12-30 — Global Continuous UI Refinement

- Added a global continuous-content styling layer in `src/app/globals.css`.
- Generic `gv-card` content surfaces now render without repeated backgrounds, borders, shadows, or rounded containers.
- Dashboard KPI blocks now read as a grouped metric row with subtle separators instead of four independent cards.
- Dashboard secondary content sections and supporting panels use the shared page canvas.
- Achievement rows use a continuous list treatment with subtle separators.
- Preserved the hero artwork treatment, game artwork tiles, navigation frame, and functional control styling.
- No application logic, database schema, API routes, PSN/Xbox integrations, or IGDB integration changed.
- Validation: pending local runtime and responsive visual testing. No test/build success is claimed.


## 2026-12-30 — Game Intelligence screenshot strip

- Changed the game screenshot gallery from a responsive two-column grid to a single horizontal row.
- Screenshots keep their 16:9 aspect ratio and can be browsed horizontally when the row overflows.
- No other page styling, application logic, API, or database behaviour changed.
- Validation: not run; verify the gallery in the local browser at desktop and mobile widths.

---

## Part E — Session 9 — DESIGN.md Foundation & Accessibility Pass

**Status:** `FIXED — TESTING PENDING`
**Scope:** Strictly limited to shared design tokens, contrast, keyboard/focus accessibility, reduced-motion, and hover-free interaction baseline per `DESIGN.md` (no global redesign, no navigation or data-layer changes).

### Changes Applied
1. **`src/app/globals.css`**
   - Consolidated three duplicate `:root` / `.dark` definitions into one canonical semantic token block covering `DESIGN.md` Section 2 roles: `--color-background`, `--color-surface`, `--color-surface-elevated`, `--color-border`, `--color-foreground`, `--color-muted`, `--color-accent`, `--color-success`, `--color-warning`, `--color-danger`, and `--color-focus`.
   - Fixed failing WCAG AA contrast ratios in light mode:
     - `--text-muted`: `#938a9f` (3.29:1) → `#6a6277` (5.79:1 on `#ffffff`, 5.35:1 on `#f7f5fb`).
     - `--accent`: `#7652df` (4.43:1 on `#f0eaff`) → `#6241c7` (5.78:1 on `#f0eaff`, 6.77:1 on `#ffffff`).
   - Added a global `:focus-visible` indicator using `--focus` and a global `@media (prefers-reduced-motion: reduce)` rule disabling non-essential animations and transitions app-wide.
2. **`src/components/ui/primitives.tsx`**
   - `Button`: added `loading?: boolean` prop (renders spinner via `lucide-react`, sets `disabled` and `aria-busy`), switched danger variant to `var(--danger)`, and added explicit `focus-visible` styling.
   - `Modal`: added `Tab` / `Shift+Tab` focus trapping, initial focus management on open, focus restoration to the triggering element on close, and elevated surface token (`--surface-elevated`).
   - `Select`: added `ArrowDown`, `ArrowUp`, `Home`, `End`, and `Escape` keyboard navigation, trigger focus restoration on close/select, and elevated surface token (`--surface-elevated`).
3. **`src/components/layout/app-shell.tsx`**
   - Replaced hover-only `onMouseLeave` dismissal on the notifications popover with outside-click + `Escape` key dismissal, `aria-expanded` / `aria-haspopup="dialog"`, `role="dialog"`, `max-w-[calc(100vw-2rem)]` overflow protection, and focus restoration to the trigger button.
   - Increased mobile header icon button touch targets (`h-10 w-10 sm:h-9 sm:w-9`) and mobile drawer close target (`h-11 w-11`).
   - Added focus placement on open and focus restoration on `Escape`/close for the mobile navigation drawer.

### Validation Limits
- `npm run typecheck`, `npm run lint`, `npm test`, and `npm run build` were **not executed** because `node_modules` is not present in the provided archive.
- Visual/screen-reader QA across desktop, tablet, and mobile viewports remains pending in a live Next.js environment.

---

## Part F — Session 10 — Master Roadmap Implementation (Phases 1–7)

**Status:** `FIXED — TESTING PENDING`
**Runtime verification:** `npm run typecheck`, `npm run lint`, `npm test`, and `npm run build` were **not executed** because `node_modules` is absent in this sandbox archive. Static brace/paren and file-integrity checks passed across all 20 created/modified files.

### Phase 1 — Stabilisation & Safety Hygiene
- Deleted unused backup file `src/lib/integrations/psn-backup.bak`.
- Added `assertOpenXblUrl()` (restricting requests strictly to `https://xbl.io/api/v2/...`) and `AbortSignal.timeout(15000)` to `src/lib/integrations/xbox.ts`.
- Added `src/lib/supabase/realtime.ts` (`useGameVaultRealtime`) and wired it into `src/components/providers/gamevault-provider.tsx` for live `notifications` and `sync_jobs` updates in Supabase mode (no-ops in Local Demo Mode).
- Kept `src/proxy.ts`, `src/app/error.tsx`, and `fetchAllPages()` intact.

### Phase 2 — Trophy Hunting (`/library/[id]`)
- Added `supabase/migrations/0006_trophy_hunting.sql` (`public.trophy_hunting_notes` with owner-only RLS, strictly decoupled from `public.user_achievements`).
- Added `src/app/api/trophies/hunting/route.ts` (`GET` + `PATCH`; never mutates `user_achievements`).
- Added `src/components/trophies/trophy-hunting-section.tsx` with collapsible header, completion progress bar, filter tabs (`All`, `Locked`, `Unlocked`, `Targets`, `Missable`, `Collectible`, `Difficulty`, `Multiplayer`, `Post-Game`), spoiler toggle, and hunting-stage controls.
- Replaced raw trophy/achievement card in `src/app/library/[id]/page.tsx` with `TrophyHuntingSection`.

### Phase 3 — AI Guide Engine (Provider-Independent)
- Added `supabase/migrations/0007_achievement_guides.sql` (`public.achievement_guides` cache with source attribution, confidence, spoiler flags, verified vs. inferred arrays, and 14-day TTL; authenticated read-only RLS, server writes via service role).
- Added `src/lib/ai/` (`types.ts`, `providers/gemini.ts`, `providers/groq.ts`, `research.ts`, `engine.ts`) with Zod output validation, safe domain-allowlisted search references (`psnprofiles.com`, `truetrophies.com`, `trueachievements.com`), server-side API keys, and graceful `unavailable` fallback when keys are unset or rate limits hit.
- Added `src/app/api/guides/[achievementId]/route.ts` (`GET` cache check, `POST` generate/refresh with per-user rate limit of 12 req/min).
- Documented `AI_GUIDE_PROVIDER`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `GROQ_API_KEY`, and `GROQ_MODEL` in `.env.example`.

### Phase 4 — Gaming Wrapped
- Updated `src/app/wrapped/page.tsx` with Yearly / Monthly toggle, verified consecutive-day streak computation from `playSessions` and `playtimeSnapshots`, and an explicit incomplete/estimated data warning on exported PNG cards.

### Phase 5 — Smart Backlog Manager
- Added `src/app/api/backlog/route.ts` wired to existing `public.backlog` (priority, `target_month`, `notes`, `sort_order`, `estimated_hours`) with Local Demo Mode fallback.
- Updated `src/app/backlog/page.tsx` to use `/api/backlog`, added a local Monthly Completion Goal tracker, and added a **Recommended next** panel derived from actual library genres, priority, and estimated length.

### Phase 6 — Gaming Activity Intelligence
- Added a **Platform Comparison** card to `src/app/analytics/page.tsx` alongside existing canonical `buildDailyActivityItems()` charts, heatmap, and Data Source Provenance breakdown.

### Phase 7 — Friends & Social Analytics
- Added a platform-specific Head-to-Head comparison table to `src/app/social/page.tsx` keeping PlayStation trophy tiers (`P / G / S / B`) separate from Xbox Gamerscore and aligning monthly playtime periods.

### Manual Actions Required After Deployment
1. Run `npm install && npm run typecheck && npm test && npm run build`.
2. Apply Supabase migrations in order: re-run hardened `0003_friends_supabase_api.sql` (if pending), then run `0006_trophy_hunting.sql` and `0007_achievement_guides.sql`.
3. Optionally set `GEMINI_API_KEY` or `GROQ_API_KEY` (and `AI_GUIDE_PROVIDER`) in Vercel env vars for AI guides.


---

## Session 11 — Per-User Encrypted AI Gaming Guide Configuration

**Date:** 2026-12-31
**Status:** `FIXED — TESTING PENDING`

### Problem
The previous Phase 3 AI Gaming Guide implementation required users to configure global server environment variables (`AI_GUIDE_PROVIDER`, `GEMINI_API_KEY`, `GROQ_API_KEY`) instead of configuring their own provider and API key in the GameVault Settings UI.

### Architecture Change
Moved AI provider configuration to per-user encrypted credentials persisted in Supabase:
- **Database (`supabase/migrations/0008_user_ai_providers.sql`):**
  - Added `public.user_ai_providers` keyed by unique `user_id` (`provider` in `('gemini', 'groq')`, `model_name`, `encrypted_api_key`, `key_hint`, `status`, `last_tested_at`, `last_error`).
  - Enabled Row Level Security (`user_ai_providers_select_own`, `user_ai_providers_delete_own`); writes go strictly through server API routes using the service role so plaintext keys cannot be inserted bypassing encryption.
  - Added `public.user_ai_providers_safe` view (`security_invoker = true`) omitting `encrypted_api_key`, revoked from `anon`/`public`, granted `SELECT` to `authenticated`.
- **Encryption:** Reused existing `src/lib/security/crypto.ts` (`encryptSecret`, `decryptSecret`, `hasEncryptionKey`, `maskToken` using AES-256-GCM and server-only `ENCRYPTION_KEY`).
- **Dynamic Providers:**
  - `src/lib/ai/types.ts`: Added `UserAiProviderSlug`, `UserAiProviderConfig`, `UserAiProviderSafe`, `ConnectionTestResult`; updated `AiGuideProvider` to receive per-user `{ apiKey, modelName? }` and implement `testConnection(apiKey)`.
  - `src/lib/ai/providers/gemini.ts`: Removed `process.env.GEMINI_API_KEY`; added live `testConnection()` against `GET https://generativelanguage.googleapis.com/v1beta/models` using `x-goog-api-key` header (10s timeout).
  - `src/lib/ai/providers/groq.ts`: Removed `process.env.GROQ_API_KEY`; added live `testConnection()` against `GET https://api.groq.com/openai/v1/models` using `Authorization: Bearer` header (10s timeout).
  - `src/lib/ai/engine.ts`: Removed `AI_GUIDE_PROVIDER`/`GEMINI_API_KEY`/`GROQ_API_KEY` env-var dependencies; added `testAiProviderConnection()` and required per-user `UserAiProviderConfig | null`.
- **API Routes:**
  - `src/app/api/integrations/ai/route.ts` (created):
    - `GET`: returns safe metadata from `user_ai_providers_safe` (never returns raw or encrypted keys).
    - `POST action="test"`: tests entered key or currently saved encrypted key against the selected provider.
    - `POST action="save"`: checks `hasEncryptionKey()`, runs live connection test first, encrypts with AES-256-GCM, stores masked `key_hint`, upserts `user_ai_providers`.
    - `DELETE`: disconnects provider and deletes the user's encrypted row.
  - `src/app/api/guides/[achievementId]/route.ts`: Loads the authenticated user's `user_ai_providers` row server-side, decrypts `encrypted_api_key` in memory, passes it to `generateAchievementGuide()`.
  - `src/app/api/account/reset/route.ts`: Deletes the user's `user_ai_providers` row during account reset.
- **Settings UI:**
  - `src/components/settings/ai-provider-card.tsx` (created): Provider selector (Google Gemini / Groq), password API key input with show/hide toggle, official API key links (`https://aistudio.google.com/apikey`, `https://console.groq.com/keys`), Test Connection, Save Configuration, Replace API Key, Disconnect, connection status indicator, clear warnings when migration or `ENCRYPTION_KEY` is pending.
  - `src/app/settings/page.tsx`: Mounted `<AiProviderCard onToast={toast} />` below Connected Accounts without redesigning unrelated sections.
- **Environment Example:**
  - `.env.example`: Removed `AI_GUIDE_PROVIDER`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `GROQ_API_KEY`, `GROQ_MODEL`.

### Verification Limitations
- `npm run typecheck`, `npm run lint`, `npm test`, and `npm run build` could **not** be executed because `node_modules` is not installed in this sandbox.
- Migration `supabase/migrations/0008_user_ai_providers.sql` has **not** been applied to Supabase.


---

## Session 12 — AI Gaming Guide Quality, Grounding & Mapping Race Fix

**Date:** 2026-12-31
**Status:** `FIXED — TESTING PENDING`

### Root Causes Identified
1. **Generic responses / parroted descriptions:** `src/lib/ai/engine.ts` passed `sourceNotes: []` with no live web search, and its prompt asked for a "concise" guide without game metadata (release date, genre, developer, unlock status) or anti-parroting rules. Static search URLs (`psnprofiles.com/search/...`) were displayed as "Sources" even though no page had been read.
2. **Achievement-to-guide mapping race conditions:**
   - `src/components/trophies/trophy-hunting-section.tsx` used a single scalar `guideLoadingId` instead of per-achievement loading state and had no request-sequence guard or game-switch reset. Concurrent requests could clear spinners prematurely or risk applying stale responses.
   - `src/app/api/guides/[achievementId]/route.ts` did not verify `gameId` against `achievement.game_id` or return `achievementId`/`gameId` in the response payload for client-side verification.
   - Without live web search grounding, Gemini could also confuse similarly themed achievements/missions within the same game (e.g., Supply & Demand vs. Randy's final mission).

### Changes Made
- `src/lib/ai/types.ts`: Added `achievementId`, `gameId`, `gameReleaseDate`, `gameGenres`, `gameDeveloper`, `isUnlocked` to `GuideGenerationInput`; added `sourceKind?: "grounded" | "search"` to `GuideSource`; added optional walkthrough fields (`missionOrLocation`, `proTips`, `commonMistakes`, `postGameAvailable`, `multiplePlaythroughsRequired`, `estimatedDifficulty`) and `groundedSources` on provider results.
- `src/lib/ai/research.ts`: Added prioritized domain ranking (official docs → PSNProfiles/TrueAchievements/TrueTrophies → PowerPyx/IGN/Polygon/Eurogamer/etc.), `rankAndFilterGroundedSources()`, and evidence-based `computeVerifiedConfidence()` (`high` requires ≥ 2 distinct grounded domains, `medium` requires ≥ 1 grounded domain, never claims `high` from parametric memory alone). Marked fallback search URLs explicitly as `sourceKind: "search"`.
- `src/lib/ai/providers/gemini.ts`: Enabled native Gemini Google Search grounding (`tools: [{ google_search: {} }]`) with automatic single retry without grounding if a custom model returns a tool/MIME 400 error. Extracts real `groundingMetadata.groundingChunks` URLs and titles as `groundedSources`.
- `src/lib/ai/providers/groq.ts`: Increased `max_tokens` to 1800 and strengthened the system prompt to forbid parroting descriptions or inventing details.
- `src/lib/ai/engine.ts`: Upgraded `buildGuidePrompt()` with exact game/achievement identity, unlock status, metadata, walkthrough requirements (mission/location, prerequisites, step-by-step instructions, pro tips, common mistakes, missable/post-game/playthrough flags), and strict anti-hallucination rules. Added robust `parseModelJson()` extraction, anti-parrot check (downgrades empty-step description echoes to `incomplete`/`low`), and structured note merging so everything persists in the existing `achievement_guides` table without requiring a new migration.
- `src/app/api/guides/[achievementId]/route.ts`: Validates optional `gameId` against `achievement.game_id` (`409` on mismatch), validates cached row identity on both `GET` and `POST`, loads richer game metadata (`release_date`, `genres`, `developer`) and `user_achievements.unlocked`, and returns `achievementId` & `gameId` on every response.
- `src/app/api/trophies/hunting/route.ts`: Added `game_id` to cached guides `SELECT`.
- `src/components/trophies/trophy-hunting-section.tsx`: Replaced scalar `guideLoadingId` with per-achievement `guideLoadingIds`, added `activeGameIdRef` + per-achievement `requestSeqRef`, reset state on `gameId` change, verified `achievementId`/`gameId` before caching in state, and added mobile-friendly collapsible guide sections (`Prerequisites`, `Step-by-step walkthrough`, `Pro tips & strategy`, `Common mistakes to avoid`, `Verified facts`) plus clear separation between `Sources used` (grounded) and `Search references`.

### Verification Limitations
- `npm run typecheck`, `npm run lint`, `npm test`, and `npm run build` could **not** be executed because `node_modules` is not installed in this sandbox.
- Live Gemini search-grounding tests with multiple achievements from the same game must be run in the deployed/local environment.


---

## Session 13 — Live Web Research & Webpage Content Retrieval Pipeline

**Date:** 2026-12-31
**Status:** `FIXED — TESTING PENDING`

### Root Cause
The UI displayed `"Search references (no live page read)"` because `src/lib/ai/research.ts` only generated static search URLs (`psnprofiles.com/search/guides?q=...`, `trueachievements.com/searchresults.aspx?search=...`) marked `sourceKind: "search"`. Neither `research.ts` nor `engine.ts` performed server-side HTTP fetching, HTML parsing, content extraction, or separate source caching — `engine.ts` passed `sourceNotes: []` into the prompt.

### Changes Made
- `src/lib/ai/types.ts`: Added `GuideSourceStatus` (`"discovered" | "retrieved" | "extracted" | "verified" | "inaccessible"`), `ExtractedSourceDocument`, and optional `researchNote`, `retrievalStatus`, `statusReason`, `retrievedAt`, `excerptLength` fields.
- `src/lib/ai/web-research.ts` (created — zero new dependencies):
  - **Discovery (`discoverGuideUrls`):** Searches DuckDuckGo public HTML endpoint for exact game + achievement title + trophy/achievement guide terms, decodes redirects, and ranks results by authoritative domain priority (official docs → PSNProfiles/TrueTrophies/TrueAchievements → PowerPyx/IGN/Polygon/Eurogamer/etc.).
  - **SSRF & security (`isSafePublicFetchUrl`):** Public `https:` only; blocks localhost, loopback, RFC1918, link-local, `.local`/`.internal`, raw IPv4 literals, and auth/paywall/admin paths.
  - **Safe fetch (`fetchPublicPageSafely`):** Honors per-host `robots.txt` (`Disallow`), validates redirects manually (max 3 hops, SSRF-checked per hop), enforces `8s` per-page timeout (`16s` total budget), checks `text/html` content type, and caps response body at `750KB` via streaming reader.
  - **HTML extraction (`extractReadableWalkthrough`):** Strips scripts, styles, nav, header, footer, aside, ads, cookie/consent banners, and boilerplate; prefers `<article>` / `<main>`; preserves headings and lists; detects JS-rendered shells (`<180` readable chars); windows excerpts around the exact achievement title (max `2,200` chars per source, up to 3 extracted sources).
  - **Separate research cache:** Bounded in-memory cache keyed by `gameId::achievementId::normalizedUrl` with 24-hour TTL (bypassed when `force=true`).
- `src/lib/ai/research.ts`: Updated `computeVerifiedConfidence()` so `HIGH` requires `>= 2` distinct **extracted/verified** domains, `MEDIUM` requires `1` extracted/verified domain, and `LOW` is always returned when zero webpages were successfully read.
- `src/lib/ai/engine.ts`: Runs `runLiveWalkthroughResearch()` **before** calling Gemini or Groq, injects extracted webpage content into `=== RETRIEVED WEBPAGE CONTENT ===`, promotes extracted sources to `"verified"`, disables redundant Gemini search grounding when live pages were already extracted (keeping it as backup when 0 pages were extracted), and sets exact `researchNote` when no webpage could be retrieved.
- `src/app/api/guides/[achievementId]/route.ts`: Passes `forceRefresh: force` to bypass the extracted-page cache on Refresh; raised `maxDuration` to `45`.
- `src/components/trophies/trophy-hunting-section.tsx`: Displays honest per-source status badges (`verified`, `extracted`, `retrieved`, `discovered`, `inaccessible` with `statusReason`), groups **Sources read** separately from **Other discovered / inaccessible links**, and displays `"No webpage content could be retrieved. Guide generated using available information only."` only when zero webpages were actually read.

### Verification Limitations
- `npm run typecheck`, `npm run lint`, `npm test`, and `npm run build` could **not** be executed because `node_modules` is not installed in this sandbox.
- Live outbound HTTP retrieval tests against third-party gaming sites must be run from the deployed/local environment.


---

## Session 14 — Simultaneous Multi-Provider Storage (Gemini + Groq) & Native Grounding

**Date:** 2026-12-31
**Status:** `FIXED — TESTING PENDING`

### Root Causes
1. **Groq overwrote Gemini:** `supabase/migrations/0008_user_ai_providers.sql` defined `unique (user_id)` (one row per user). `POST /api/integrations/ai` upserted with `onConflict: "user_id"`, so adding Groq deleted/replaced the user's Gemini key, and `DELETE` removed the user's only row.
2. **Gemini grounding not fully utilized:** `src/lib/ai/engine.ts` skipped Gemini's native Google Search grounding whenever any live page fetch succeeded, and `src/lib/ai/providers/gemini.ts` extracted `groundingChunks` without extracting `groundingSupports` (cited supporting text snippets).
3. **Connected Accounts untouched:** All PlayStation and Xbox connection logic and UI remain completely separate and unmodified.

### Changes Made
- `supabase/migrations/0009_multi_ai_providers.sql` (new — does not overwrite `0008`):
  - Replaces `unique (user_id)` with `unique (user_id, provider)` so Gemini and Groq coexist independently per user.
  - Adds `is_default boolean not null default false`, backfills existing single-row users, and adds partial unique index `user_ai_providers_one_default_idx` (`unique (user_id) where (is_default = true)`).
  - Updates `public.user_ai_providers_safe` view (`security_invoker = true`, omitting `encrypted_api_key`) to include `is_default`.
- `src/lib/ai/types.ts`: Added `isDefault`, `UserAiProvidersState`, `groundedSnippets`, and `groundedUsed`.
- `src/app/api/integrations/ai/route.ts`:
  - `GET` returns `{ providers: { gemini, groq, defaultProvider }, encryptionReady, migrationPending, mode }`.
  - `POST action="test"` tests the entered key or that specific provider's saved encrypted key.
  - `POST action="save"` upserts with `onConflict: "user_id,provider"` (never overwrites the other provider).
  - `POST action="set_default"` switches `is_default` atomically without re-entering keys.
  - `DELETE ?provider=gemini|groq` deletes only the target provider and promotes the remaining provider if needed.
- `src/app/api/guides/[achievementId]/route.ts`: Loads all active `user_ai_providers` rows for the user and selects `is_default = true` (or optional `provider` override, or first connected row).
- `src/lib/ai/providers/gemini.ts`: Extracts both `groundingMetadata.groundingChunks` (URLs & titles) AND `groundingMetadata.groundingSupports` (cited text snippets).
- `src/lib/ai/engine.ts`: Always enables native Google Search grounding for Gemini (combining it with live page extraction when accessible) and uses `runLiveWalkthroughResearch()` for Groq; merges grounded snippets into `verifiedFacts` and sets `groundedUsed`.
- `src/components/settings/ai-provider-card.tsx`: Rebuilt with two independent cards (**Google Gemini** and **Groq**) plus a default provider indicator and one-click `Use as default` switcher; preserves official links, show/hide toggle, test, update, and per-provider disconnect. Zero changes to PlayStation / Xbox Connected Accounts.

### Verification Limitations
- `npm run typecheck`, `npm run lint`, `npm test`, and `npm run build` could **not** be executed because `node_modules` is not installed in this sandbox.
- Migration `supabase/migrations/0009_multi_ai_providers.sql` has **not** been applied to Supabase yet.
