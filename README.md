# GameVault

**Track. Play. Complete. Compete.**

A unified, artwork-focused gaming intelligence platform built with **Next.js 16**, **React 19**, **TypeScript (strict)**, **Tailwind CSS v4**, **Recharts**, **Framer Motion**, and **Supabase PostgreSQL**.

Tracks your **PlayStation 5** and **Xbox Series X** libraries, playtime, achievements, trophies, live sessions, backlog, wishlist, reviews, friends, monthly leaderboards, and annual Gaming Wrapped — with honest data source provenance on every single number.

## Quick Start

```bash
npm install
cp .env.example .env.local
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

> **Local Demo Mode:** If `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` are left blank, GameVault runs out-of-the-box with persistent local JSON storage (`.data/gamevault-local.json`) so every screen, CRUD flow, session timer, review, CSV import, and Wrapped export works immediately.

## Scripts

- `npm run dev` — Start development server
- `npm run build` — Production build
- `npm run typecheck` — Strict TypeScript check
- `npm test` — Run Vitest unit & integration suite

## Screens Implemented

1. **Overview Dashboard** (`/`) — KPIs, Recently Played artwork shelf, Live Session card, Weekly/Monthly activity chart, Platform breakdown, Data Source Accuracy, Recent Achievements.
2. **My Library** (`/library`) — Unified master games across platforms, search/filter/sort, Grid/List toggle, IGDB/catalog search + manual Add Game modal.
3. **Game Details** (`/library/[id]`) — Hero cover, per-platform playtime buckets, editable status/manual playtime/notes, session history, separate trophies/achievements, personal review editor.
4. **Achievements & Trophies** (`/achievements`) — Strictly separated PlayStation Trophy tiers (P/G/S/B) and Xbox Gamerscore.
5. **Gaming Analytics** (`/analytics`) — Date range & platform filters, trend area chart, weekday bar chart, genre breakdown, 12-week activity calendar heatmap.
6. **Gaming Sessions** (`/sessions`) — Independent live stopwatch (persisted across browser refreshes), manual session logger, session history.
7. **Backlog & Wishlist** (`/backlog`) — Playing, Backlog, Wishlist, Paused, Completed, Dropped tabs with priorities and estimated hours.
8. **Friends & Leaderboards** (`/social`) — Friend requests, head-to-head stat comparison, monthly leaderboards across 4 metrics.
9. **Gaming Wrapped** (`/wrapped`) — Animated story deck with real **Export PNG Card** generator.
10. **Settings** (`/settings`) — Profile, Light/Dark/System theme, PSN (`psn-api` unofficial NPSSO) & Xbox (`OpenXBL` optional) encrypted connect/sync/disconnect, CSV importer, sync logs, JSON export, reset.

## Documentation

- [Architecture & Platform API Research](docs/ARCHITECTURE.md)
- [Deployment & Environment Setup](docs/DEPLOYMENT.md)
- [Development Progress Log](docs/PROGRESS.md)
- [Supabase Database Migration](supabase/migrations/0001_initial_schema.sql)
