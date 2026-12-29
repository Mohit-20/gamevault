# GameVault — Bug Fix Summary

**Date:** 2026-12-29  
**Phases completed:** Auth · Integrations · Persistence · Cross-check  
**Total bugs fixed:** 15  
**Runtime tested:** No (static code edits only — requires `npm run dev` to validate)

---

## Phase 1 — Audit

Full static analysis of the codebase. Identified 13+ root-cause bugs across auth, integrations, persistence, and analytics layers.

---

## Phase 2 — Auth Fixes (5 fixes)

### Fix 1 — `src/middleware.ts` (CREATED)
**Bug:** The middleware file was named `src/proxy.ts` — Next.js App Router only executes `middleware.ts`. Auth session refresh and route protection never ran in production.  
**Fix:** Created `src/middleware.ts` that calls `updateSession()` with the correct Next.js matcher config.

### Fix 2 — `src/lib/supabase/proxy.ts`
**Bug:** `updateSession()` refreshed the Supabase session cookie but never enforced any route protection.  
**Fix:** Added auth-aware redirects — unauthenticated users on protected routes → `/auth/login?next=<path>`, authenticated users on `/auth/*` → `/`.

### Fix 3 — `src/app/page.tsx`
**Bug:** In Supabase mode, a 401 workspace response left the root page blank with no feedback or redirect.  
**Fix:** Added `useEffect` that redirects to `/auth/login` when `!loading && !data && error`.

### Fix 4 — `src/components/layout/app-shell.tsx`
**Bug:** No logout button existed anywhere in the UI — users had no way to sign out.  
**Fix:** Added `handleLogout` (calls `supabase.auth.signOut()` then redirects to `/auth/login`) to both the desktop sidebar and mobile nav.

### Fix 5 — `src/app/auth/login/page.tsx`
**Bug:** `useSearchParams()` was called at the page component level, causing a Next.js Suspense boundary crash.  
**Fix:** Refactored into `LoginForm` inner component + `LoginPage` wrapper with `React.Suspense`. Added `?next=` redirect after successful login.

---

## Phase 3 — Integration Fixes (2 fixes)

### Fix 6 — `src/lib/integrations/psn.ts`
**Bug:** `verifyAndAuthenticatePsn()` called `getProfileFromUserName(auth, "Bucky3488")` — always fetched a hardcoded user's profile instead of the authenticated user's.  
**Fix:** Replaced `"Bucky3488"` with `"me"` so PSN resolves the authenticated user's own profile.

### Fix 7 — `src/app/api/integrations/xbox/connect/route.ts`
**Bug:** API key guard used `!isOpenXblConfigured() && !parsed.data.apiKey?.trim()` — the `&&` logic allowed requests through when only one condition was true.  
**Fix:** Replaced with a simple `!apiKey` check after resolving the key from the form input or environment variable.

---

## Phase 4 — Persistence Fixes (7 fixes)

All routes below previously only wrote to / read from the local JSON store (`mutateDb`/`readDb`) even in Supabase production mode. Each was rewritten to use Supabase as the primary store with local demo mode as fallback.

### Fix 8 — `src/app/api/sessions/route.ts`
**Bug:** Sessions were only saved to local JSON — lost on every server restart in production.  
**Fix:** Supabase mode inserts into `play_sessions`, updates `user_games` (session_playtime_minutes, play_count, status, last_played_at), upserts `playtime_snapshots`.

### Fix 9 — `src/app/api/sessions/[id]/route.ts`
**Bug:** Session deletes only hit local JSON.  
**Fix:** Supabase mode deletes from `play_sessions`, rolls back `session_playtime_minutes` on `user_games` for `session_tracker` source sessions.

### Fix 10 — `src/app/api/preferences/route.ts`
**Bug:** Preference and profile updates only wrote to local JSON.  
**Fix:** Supabase mode updates `user_preferences` and `profiles` tables via admin client.

### Fix 11 — `src/app/api/notifications/read/route.ts`
**Bug:** Mark-all-read only updated local JSON.  
**Fix:** Supabase mode updates `notifications` table (`is_read = true`) for the authenticated user.

### Fix 12 — `src/app/api/reviews/route.ts`
**Bug:** Reviews only saved to local JSON.  
**Fix:** Supabase mode upserts into `reviews` table with `onConflict: "user_id,game_id"`.

### Fix 13 — `src/app/api/export/route.ts`
**Bug:** Export always read from local JSON — exported empty data in production.  
**Fix:** Supabase mode fetches all user data (profile, games, user_games, play_sessions, playtime_snapshots, achievements, user_achievements, reviews) from Supabase.

### Fix 14 — `src/app/api/workspace/route.ts`
**Bug:** Workspace loaded `playSessions`, `playtimeSnapshots`, `reviews`, `syncJobs`, `syncLogs`, `notifications` from `readDb()` even in Supabase mode — analytics charts and session history were always empty in production.  
**Fix:** Expanded parallel Supabase query batch to include all 8 missing collections. Maps all results to TypeScript types. Only `friends` still falls back to local store (not yet migrated).

---

## Phase 5 — Cross-check Fix (1 fix)

### Fix 15 — `src/app/api/integrations/xbox/sync/route.ts`
**Bug:** A commented-out `// gameIds.set(externalId, gameId)` line was left in, replaced by a redundant `if (gameId) { gameIds.set(...) }` block with broken indentation. `gameId` is always defined at that point (code throws before reaching it otherwise).  
**Fix:** Removed the commented-out line and redundant guard, replaced with a single clean `gameIds.set(externalId, gameId)`.

---

## Files Verified Correct (No Changes Needed)

| File | Reason |
|------|--------|
| `src/proxy.ts` | Dead file — doesn't conflict since Next.js only reads `middleware.ts` |
| `supabase/seed.sql` | Has all 6 required platform rows (`ps5`, `ps4`, `xbox-series-x`, `xbox-one`, `pc`, `switch`) |
| `src/app/api/integrations/psn/sync/route.ts` | `admin` is function-scoped (outside `try`) — no scope bug |
| `src/app/api/integrations/xbox/sync/route.ts` | Same — `admin` scoped correctly |
| `src/app/api/integrations/psn/connect/route.ts` | Correct Supabase upsert logic |
| `src/app/api/integrations/xbox/connect/route.ts` | Correct after Fix 7 |
| `src/app/api/igdb/search/route.ts` | Stateless — no Supabase needed |
| `src/app/api/friends/route.ts` | Local-only by design, consistent with workspace route |
| `src/app/api/library/route.ts` | Already had Supabase support |
| `src/app/api/library/[id]/route.ts` | Already had Supabase support |
| `supabase/migrations/0001_initial_schema.sql` | Schema reviewed — all referenced columns exist |
| `supabase/migrations/0002_authenticated_game_catalog_insert.sql` | Adds insert policy on `games` for authenticated users |

---

## Architecture Notes

- **Dual-mode pattern:** All API routes support Supabase mode (env vars present) and local demo mode (`mutateDb`/`readDb` fallback). Never break demo mode.
- **Admin client:** Write operations use `createSupabaseAdminClient()` (service role key) to bypass RLS. Read operations use `createSupabaseServerClient()` (anon key + user session).
- **Public paths:** `/auth/login`, `/auth/signup`, `/auth/callback` — never redirected by middleware.
- **API routes:** Always pass through middleware without auth checks.

---

## Next Steps

1. Run `npm run dev` and test the full auth flow (signup → login → protected route → logout)
2. Connect a PSN account — verify `"me"` resolves the correct profile
3. Log a session — verify it persists across browser refresh in Supabase mode
4. Check analytics charts are populated after workspace loads
5. Run `npm run typecheck` to catch any type regressions
