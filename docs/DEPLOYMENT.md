# GameVault — Deployment Guide (Vercel + Supabase + GitHub)

## 1. Create Supabase Project
1. Create a free project at [supabase.com](https://supabase.com).
2. Open **SQL Editor** and execute `supabase/migrations/0001_initial_schema.sql`.
3. Execute `supabase/seed.sql` to populate canonical platforms (PS5, PS4, Xbox Series X|S, Xbox One, PC, Switch).
4. In **Authentication → URL Configuration**, add your production domain and `http://localhost:3000` to Redirect URLs.

## 2. Generate Encryption Key
```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```
Set this as `ENCRYPTION_KEY` in Vercel and `.env.local` (server-side only, never `NEXT_PUBLIC_`).

## 3. Optional External API Credentials
| Service | Env Variables | Notes |
| --- | --- | --- |
| **IGDB v4** | `TWITCH_CLIENT_ID`, `TWITCH_CLIENT_SECRET` | Register a Twitch Developer app (`dev.twitch.tv/console/apps`). Used server-side via Twitch OAuth `client_credentials` (4 req/s rate limit enforced). |
| **Xbox (OpenXBL)** | `OPENXBL_API_KEY` | Optional unofficial read-only gateway from [xbl.io](https://xbl.io) (free tier: 150 req/hr). |
| **PlayStation (psn-api)** | None globally | Users supply their own 64-character NPSSO cookie in **Settings → Connected Accounts**, encrypted with `ENCRYPTION_KEY`. |

## 4. Deploy to Vercel
1. Push repository to GitHub (confirm `.env.local` and `.data/` are ignored).
2. Import repository in Vercel (Framework Preset: **Next.js**).
3. Configure environment variables matching `.env.example`.
4. Ensure Node.js version is `20.9+` (required by Next.js 16).
5. Deploy and verify `/`, `/library`, `/analytics`, and `/settings`.
