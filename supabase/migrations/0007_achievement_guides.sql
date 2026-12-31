-- Migration: 0007_achievement_guides.sql
-- Caches AI-generated trophy/achievement unlock guides server-side with
-- source attribution, confidence metadata, spoiler flags, and freshness TTL.
-- Guides NEVER mutate public.user_achievements.

create table if not exists public.achievement_guides (
  id uuid primary key default gen_random_uuid(),
  achievement_id uuid not null unique references public.achievements(id) on delete cascade,
  game_id uuid not null references public.games(id) on delete cascade,
  platform_slug text not null check (platform_slug in ('psn', 'xbox')),
  provider text not null check (provider in ('gemini', 'groq', 'openai', 'unavailable')),
  model_name text,
  status text not null check (status in ('available', 'incomplete', 'unavailable')),
  summary text,
  steps jsonb not null default '[]'::jsonb,
  prerequisites text[] not null default '{}',
  stage text not null default 'unknown' check (
    stage in (
      'story',
      'missable',
      'collectible',
      'difficulty',
      'multiplayer',
      'post_game',
      'cleanup',
      'unknown'
    )
  ),
  is_missable boolean,
  difficulty_requirement text,
  contains_spoilers boolean not null default false,
  confidence text not null default 'low' check (confidence in ('high', 'medium', 'low')),
  verified_facts text[] not null default '{}',
  ai_inferences text[] not null default '{}',
  sources jsonb not null default '[]'::jsonb,
  retrieved_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '14 days'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists achievement_guides_game_idx
  on public.achievement_guides(game_id, platform_slug);

create index if not exists achievement_guides_expires_idx
  on public.achievement_guides(expires_at);

create trigger achievement_guides_updated_at
  before update on public.achievement_guides
  for each row execute function public.set_updated_at();

alter table public.achievement_guides enable row level security;

-- Authenticated users can read cached guides; writes are performed server-side
-- using the Supabase service role client only.
create policy "achievement_guides_read_authenticated"
  on public.achievement_guides
  for select
  to authenticated
  using (true);
