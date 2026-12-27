# GameVault — Development Progress Log

## Verified Milestones

- **Milestone 1 (Foundation, Architecture & Database):** Completed Next.js 16 + React 19 + TypeScript strict + Tailwind CSS v4 scaffold, Next.js 16 `proxy.ts` Supabase SSR boundary, complete normalized PostgreSQL migration with 19 tables, RLS policies, scoring constraints, and `ARCHITECTURE.md`.
- **Milestone 2 (Design System, Navigation & Dashboard):** Warm ivory light-first theme with dark/system modes, collapsible desktop sidebar, mobile bottom nav, persistent active session pill/bar, and full Overview Dashboard with Recharts & Framer Motion.
- **Milestone 3 (IGDB & Unified Library):** Server-side IGDB v4 Twitch OAuth client with 4 req/sec rate limiter, deduplication, offline catalog fallback, Grid/List library with filters/sorting, and Add Game modal.
- **Milestone 4 (Game Details & Session Tracker):** Full hero game details page, per-platform playtime bucket separation, personal reviews, independent stopwatch persisted across browser reloads, manual past session logging, and session deletion.
- **Milestone 5 (Analytics & History):** Date range & platform filters, Recharts trend area chart, weekday bar chart, genre distribution, 12-week calendar heatmap, and source provenance cards.
- **Milestone 6 (PlayStation Integration):** Modular unofficial `psn-api` connector with AES-256-GCM encrypted NPSSO storage, ISO-8601 duration parsing, v1/v2 trophy title fetching, capability reporting, retry/backoff, and isolated sync job logging.
- **Milestone 7 (Xbox Integration):** Honest Microsoft GDK/XSAPI limitation documentation, optional OpenXBL read-only adapter, and first-class CSV playtime importer + manual entry + session tracker.
- **Milestone 8 (Achievements & Trophies):** Dedicated unified screen keeping PlayStation trophy tiers and Xbox Gamerscore strictly separated.
- **Milestone 9 (Backlog, Wishlist, Ratings & Reviews):** Tabbed queue across all 6 statuses with priority labels, estimated completion hours, inline status/priority updates, and personal review editor.
- **Milestone 10 (Friends, Leaderboards & Wrapped):** Friend request workflow, head-to-head comparison, monthly leaderboards across 4 metrics, animated Gaming Wrapped story deck, and PNG card export via HTML5 Canvas.
- **Milestone 11 (Testing & Deployment Docs):** Vitest unit & integration test suite, `.env.example`, `README.md`, and `docs/DEPLOYMENT.md`.

## External Credentials Still Needed For Live Cloud/API Sync
1. Supabase (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`)
2. Encryption secret (`ENCRYPTION_KEY`)
3. Twitch OAuth for live IGDB (`TWITCH_CLIENT_ID`, `TWITCH_CLIENT_SECRET`)
4. Optional OpenXBL API key (`OPENXBL_API_KEY`) for Xbox reads
5. User's own 64-char PSN NPSSO token entered securely inside Settings → Connected Accounts
