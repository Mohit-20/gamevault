-- Migration: 0006_trophy_hunting.sql
-- Adds personal trophy/achievement hunting notes and checklist state.
-- STRICTLY SEPARATE from public.user_achievements so hunting plans and AI
-- guide checklists NEVER mutate verified platform unlock status.

create table if not exists public.trophy_hunting_notes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  achievement_id uuid not null references public.achievements(id) on delete cascade,
  game_id uuid not null references public.games(id) on delete cascade,
  hunting_stage text not null default 'unassigned' check (
    hunting_stage in (
      'unassigned',
      'story',
      'missable',
      'collectible',
      'difficulty',
      'multiplayer',
      'post_game',
      'cleanup'
    )
  ),
  is_flagged_target boolean not null default false,
  checklist_completed boolean not null default false,
  user_note text check (char_length(user_note) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, achievement_id)
);

create index if not exists trophy_hunting_notes_user_game_idx
  on public.trophy_hunting_notes(user_id, game_id);

create trigger trophy_hunting_notes_updated_at
  before update on public.trophy_hunting_notes
  for each row execute function public.set_updated_at();

alter table public.trophy_hunting_notes enable row level security;

create policy "trophy_hunting_notes_own"
  on public.trophy_hunting_notes
  for all
  using (user_id = auth.uid())
  with check (user_id = auth.uid());
