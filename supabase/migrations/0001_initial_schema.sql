-- ============================================================================
-- GameVault PostgreSQL Schema (Supabase)
-- Migration: 0001_initial_schema.sql
-- Covers: Multi-user profiles, platform connections (encrypted creds),
--         master games + external IDs, per-platform user records,
--         play sessions, historical playtime snapshots, achievements/trophies,
--         backlog, wishlist, reviews, friendships, notifications,
--         leaderboards, sync jobs/logs, user preferences, and RLS.
-- ============================================================================

create extension if not exists "pgcrypto";

-- ----------------------------------------------------------------------------
-- Enums
-- ----------------------------------------------------------------------------
create type public.data_source as enum (
  'platform_sync',
  'session_tracker',
  'manual',
  'imported'
);

create type public.game_status as enum (
  'playing',
  'completed',
  'backlog',
  'wishlist',
  'paused',
  'dropped'
);

create type public.trophy_tier as enum (
  'bronze',
  'silver',
  'gold',
  'platinum'
);

create type public.friendship_status as enum (
  'pending',
  'accepted',
  'declined',
  'blocked'
);

create type public.sync_status as enum (
  'queued',
  'running',
  'succeeded',
  'partial',
  'failed'
);

create type public.connection_status as enum (
  'connected',
  'expired',
  'error',
  'disconnected'
);

create type public.theme_preference as enum (
  'light',
  'dark',
  'system'
);

create type public.profile_visibility as enum (
  'public',
  'friends',
  'private'
);

-- ----------------------------------------------------------------------------
-- Helper: auto-update updated_at
-- ----------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ----------------------------------------------------------------------------
-- 1. Profiles (linked 1:1 with auth.users)
-- ----------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text not null unique check (char_length(username) between 3 and 32),
  display_name text not null check (char_length(display_name) between 1 and 64),
  avatar_url text,
  bio text check (char_length(bio) <= 300),
  visibility public.profile_visibility not null default 'public',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger profiles_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 2. User Preferences
-- ----------------------------------------------------------------------------
create table public.user_preferences (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  theme public.theme_preference not null default 'light',
  default_platform_slug text not null default 'ps5',
  show_playtime_publicly boolean not null default true,
  show_achievements_publicly boolean not null default true,
  show_activity_publicly boolean not null default true,
  notify_friend_requests boolean not null default true,
  notify_sync_errors boolean not null default true,
  notify_achievements boolean not null default false,
  notify_weekly_digest boolean not null default true,
  updated_at timestamptz not null default now()
);

create trigger user_preferences_updated_at before update on public.user_preferences
  for each row execute function public.set_updated_at();

-- Auto-create profile + preferences on signup
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
declare
  base_username text;
begin
  base_username := coalesce(
    new.raw_user_meta_data ->> 'username',
    regexp_replace(split_part(new.email, '@', 1), '[^a-zA-Z0-9_]', '', 'g')
  );
  if char_length(base_username) < 3 then
    base_username := 'player_' || substr(replace(new.id::text, '-', ''), 1, 8);
  end if;

  insert into public.profiles (id, username, display_name)
  values (
    new.id,
    lower(base_username),
    coalesce(new.raw_user_meta_data ->> 'display_name', base_username)
  )
  on conflict (id) do nothing;

  insert into public.user_preferences (user_id)
  values (new.id)
  on conflict (user_id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ----------------------------------------------------------------------------
-- 3. Platforms (PS5, Xbox Series X, PC, Switch, etc.)
-- ----------------------------------------------------------------------------
create table public.platforms (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  short_name text not null,
  manufacturer text not null,
  accent_color text not null,
  igdb_platform_id integer unique,
  created_at timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- 4. Connected Accounts (encrypted credentials server-side ONLY)
-- ----------------------------------------------------------------------------
create table public.connected_accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  platform_slug text not null check (platform_slug in ('psn', 'xbox')),
  external_account_id text not null,
  external_username text not null,
  avatar_url text,
  -- AES-256-GCM encrypted JSON payload (iv:authTag:ciphertext). NEVER selected by client.
  encrypted_credentials text,
  status public.connection_status not null default 'connected',
  is_official_api boolean not null default false,
  provider_label text not null,
  capabilities jsonb not null default '{}'::jsonb,
  last_synced_at timestamptz,
  last_error text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, platform_slug)
);

create trigger connected_accounts_updated_at before update on public.connected_accounts
  for each row execute function public.set_updated_at();

-- Safe public view omitting encrypted_credentials
create view public.connected_accounts_safe as
select
  id, user_id, platform_slug, external_account_id, external_username,
  avatar_url, status, is_official_api, provider_label, capabilities,
  last_synced_at, last_error, metadata, created_at, updated_at
from public.connected_accounts;

-- ----------------------------------------------------------------------------
-- 5. Master Games Catalog & External IDs (Deduplicated across platforms)
-- ----------------------------------------------------------------------------
create table public.games (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  title text not null,
  summary text,
  cover_url text,
  hero_url text,
  genres text[] not null default '{}',
  developer text,
  publisher text,
  release_date date,
  estimated_hours numeric(6,1) check (estimated_hours >= 0),
  platform_slugs text[] not null default '{}',
  metadata_source text not null default 'manual' check (metadata_source in ('igdb', 'psn', 'xbox', 'manual')),
  cached_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index games_title_idx on public.games using gin (to_tsvector('english', title));
create index games_genres_idx on public.games using gin (genres);

create trigger games_updated_at before update on public.games
  for each row execute function public.set_updated_at();

create table public.game_external_ids (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games(id) on delete cascade,
  provider text not null check (provider in ('igdb', 'psn', 'xbox', 'np_communication_id')),
  external_id text not null,
  platform_slug text references public.platforms(slug),
  created_at timestamptz not null default now(),
  unique (provider, external_id)
);

create index game_external_ids_game_idx on public.game_external_ids(game_id);

-- ----------------------------------------------------------------------------
-- 6. User Games (One record per user + master game + platform)
-- ----------------------------------------------------------------------------
create table public.user_games (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  game_id uuid not null references public.games(id) on delete cascade,
  platform_id uuid not null references public.platforms(id) on delete restrict,
  status public.game_status not null default 'backlog',
  -- Separated playtime by accuracy source to prevent silent double-counting
  synced_playtime_minutes integer not null default 0 check (synced_playtime_minutes >= 0),
  session_playtime_minutes integer not null default 0 check (session_playtime_minutes >= 0),
  manual_playtime_minutes integer not null default 0 check (manual_playtime_minutes >= 0),
  imported_playtime_minutes integer not null default 0 check (imported_playtime_minutes >= 0),
  primary_source public.data_source not null default 'manual',
  last_played_at timestamptz,
  completed_at timestamptz,
  personal_rating numeric(3,1) check (personal_rating >= 0 and personal_rating <= 10),
  priority smallint not null default 3 check (priority between 1 and 5),
  notes text,
  play_count integer check (play_count >= 0),
  external_title_id text,
  is_playtime_incomplete boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, game_id, platform_id)
);

create index user_games_user_idx on public.user_games(user_id);
create index user_games_game_idx on public.user_games(game_id);
create index user_games_status_idx on public.user_games(user_id, status);
create index user_games_last_played_idx on public.user_games(user_id, last_played_at desc nulls last);

create trigger user_games_updated_at before update on public.user_games
  for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 7. Play Sessions (Independent GameVault Session Tracker)
-- ----------------------------------------------------------------------------
create table public.play_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  user_game_id uuid not null references public.user_games(id) on delete cascade,
  game_id uuid not null references public.games(id) on delete cascade,
  platform_id uuid not null references public.platforms(id) on delete restrict,
  started_at timestamptz not null,
  ended_at timestamptz,
  duration_seconds integer not null default 0 check (duration_seconds >= 0),
  paused_seconds integer not null default 0 check (paused_seconds >= 0),
  state text not null default 'completed' check (state in ('active', 'paused', 'completed')),
  notes text,
  source public.data_source not null default 'session_tracker',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index play_sessions_user_started_idx on public.play_sessions(user_id, started_at desc);
create index play_sessions_game_idx on public.play_sessions(user_game_id, started_at desc);

create trigger play_sessions_updated_at before update on public.play_sessions
  for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 8. Historical Playtime Snapshots (Never invent missing history)
-- ----------------------------------------------------------------------------
create table public.playtime_snapshots (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  user_game_id uuid not null references public.user_games(id) on delete cascade,
  platform_id uuid not null references public.platforms(id) on delete restrict,
  snapshot_date date not null,
  total_minutes integer not null check (total_minutes >= 0),
  delta_minutes integer not null default 0 check (delta_minutes >= 0),
  source public.data_source not null,
  created_at timestamptz not null default now(),
  unique (user_game_id, snapshot_date, source)
);

create index playtime_snapshots_user_date_idx on public.playtime_snapshots(user_id, snapshot_date desc);

-- ----------------------------------------------------------------------------
-- 9. Achievements & Trophies (Unified catalog, strictly typed scoring)
-- ----------------------------------------------------------------------------
create table public.achievements (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games(id) on delete cascade,
  platform_slug text not null check (platform_slug in ('psn', 'xbox')),
  external_id text not null,
  trophy_group_id text not null default 'default',
  title text not null,
  description text,
  icon_url text,
  -- PlayStation-only field
  trophy_tier public.trophy_tier,
  -- Xbox-only field
  gamerscore integer check (gamerscore >= 0),
  rarity_percent numeric(5,2) check (rarity_percent >= 0 and rarity_percent <= 100),
  is_hidden boolean not null default false,
  created_at timestamptz not null default now(),
  unique (game_id, platform_slug, external_id),
  -- Ensure platform scoring systems are never conflated
  constraint scoring_matches_platform check (
    (platform_slug = 'psn' and trophy_tier is not null and gamerscore is null) or
    (platform_slug = 'xbox' and gamerscore is not null and trophy_tier is null)
  )
);

create index achievements_game_idx on public.achievements(game_id, platform_slug);

create table public.user_achievements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  achievement_id uuid not null references public.achievements(id) on delete cascade,
  user_game_id uuid not null references public.user_games(id) on delete cascade,
  unlocked boolean not null default false,
  unlocked_at timestamptz,
  progress_percent numeric(5,2) check (progress_percent >= 0 and progress_percent <= 100),
  source public.data_source not null default 'platform_sync',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, achievement_id)
);

create index user_achievements_user_unlocked_idx on public.user_achievements(user_id, unlocked, unlocked_at desc);

create trigger user_achievements_updated_at before update on public.user_achievements
  for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 10. Backlog & Wishlist (Dedicated metadata tables linked to user_games)
-- ----------------------------------------------------------------------------
create table public.backlog (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  user_game_id uuid not null references public.user_games(id) on delete cascade unique,
  priority smallint not null default 3 check (priority between 1 and 5),
  estimated_hours numeric(6,1) check (estimated_hours >= 0),
  target_month text,
  notes text,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger backlog_updated_at before update on public.backlog
  for each row execute function public.set_updated_at();

create table public.wishlist (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  game_id uuid not null references public.games(id) on delete cascade,
  platform_id uuid not null references public.platforms(id) on delete restrict,
  priority smallint not null default 3 check (priority between 1 and 5),
  target_price_cents integer check (target_price_cents >= 0),
  currency text not null default 'USD',
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, game_id, platform_id)
);

create trigger wishlist_updated_at before update on public.wishlist
  for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 11. Personal Reviews & Ratings
-- ----------------------------------------------------------------------------
create table public.reviews (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  game_id uuid not null references public.games(id) on delete cascade,
  rating numeric(3,1) not null check (rating >= 0 and rating <= 10),
  headline text check (char_length(headline) <= 140),
  body text check (char_length(body) <= 4000),
  contains_spoilers boolean not null default false,
  is_public boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, game_id)
);

create trigger reviews_updated_at before update on public.reviews
  for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 12. Friendships & Notifications
-- ----------------------------------------------------------------------------
create table public.friendships (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null references public.profiles(id) on delete cascade,
  addressee_id uuid not null references public.profiles(id) on delete cascade,
  status public.friendship_status not null default 'pending',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (requester_id, addressee_id),
  constraint no_self_friendship check (requester_id <> addressee_id)
);

create index friendships_requester_idx on public.friendships(requester_id, status);
create index friendships_addressee_idx on public.friendships(addressee_id, status);

create trigger friendships_updated_at before update on public.friendships
  for each row execute function public.set_updated_at();

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  type text not null,
  title text not null,
  message text not null,
  is_read boolean not null default false,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index notifications_user_unread_idx on public.notifications(user_id, is_read, created_at desc);

-- ----------------------------------------------------------------------------
-- 13. Leaderboard Entries (Monthly competitions)
-- ----------------------------------------------------------------------------
create table public.leaderboard_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  period_month text not null check (period_month ~ '^\d{4}-\d{2}$'),
  playtime_minutes integer not null default 0 check (playtime_minutes >= 0),
  games_completed integer not null default 0 check (games_completed >= 0),
  ps_trophies_unlocked integer not null default 0 check (ps_trophies_unlocked >= 0),
  xbox_gamerscore_gained integer not null default 0 check (xbox_gamerscore_gained >= 0),
  verified_only boolean not null default false,
  updated_at timestamptz not null default now(),
  unique (user_id, period_month)
);

create index leaderboard_period_idx on public.leaderboard_entries(period_month, playtime_minutes desc);

-- ----------------------------------------------------------------------------
-- 14. Sync Jobs & Logs
-- ----------------------------------------------------------------------------
create table public.sync_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  connected_account_id uuid references public.connected_accounts(id) on delete set null,
  platform_slug text not null check (platform_slug in ('psn', 'xbox', 'igdb')),
  mode text not null check (mode in ('initial', 'incremental', 'manual', 'scheduled')),
  status public.sync_status not null default 'queued',
  items_processed integer not null default 0,
  items_created integer not null default 0,
  items_updated integer not null default 0,
  error_message text,
  started_at timestamptz,
  finished_at timestamptz,
  created_at timestamptz not null default now()
);

create index sync_jobs_user_idx on public.sync_jobs(user_id, created_at desc);

create table public.sync_logs (
  id uuid primary key default gen_random_uuid(),
  sync_job_id uuid not null references public.sync_jobs(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  level text not null check (level in ('info', 'warn', 'error')),
  message text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index sync_logs_job_idx on public.sync_logs(sync_job_id, created_at);

-- ============================================================================
-- ROW LEVEL SECURITY (RLS)
-- ============================================================================
alter table public.profiles enable row level security;
alter table public.user_preferences enable row level security;
alter table public.platforms enable row level security;
alter table public.connected_accounts enable row level security;
alter table public.games enable row level security;
alter table public.game_external_ids enable row level security;
alter table public.user_games enable row level security;
alter table public.play_sessions enable row level security;
alter table public.playtime_snapshots enable row level security;
alter table public.achievements enable row level security;
alter table public.user_achievements enable row level security;
alter table public.backlog enable row level security;
alter table public.wishlist enable row level security;
alter table public.reviews enable row level security;
alter table public.friendships enable row level security;
alter table public.notifications enable row level security;
alter table public.leaderboard_entries enable row level security;
alter table public.sync_jobs enable row level security;
alter table public.sync_logs enable row level security;

-- Helper: check if two users are accepted friends
create or replace function public.are_friends(user_a uuid, user_b uuid)
returns boolean
language sql
stable
security definer set search_path = public
as $$
  select exists (
    select 1 from public.friendships
    where status = 'accepted'
      and ((requester_id = user_a and addressee_id = user_b)
        or (requester_id = user_b and addressee_id = user_a))
  );
$$;

-- Profiles
create policy "profiles_select_visible" on public.profiles
  for select using (
    id = auth.uid()
    or visibility = 'public'
    or (visibility = 'friends' and public.are_friends(auth.uid(), id))
  );
create policy "profiles_update_own" on public.profiles
  for update using (id = auth.uid()) with check (id = auth.uid());

-- Preferences (strictly private)
create policy "prefs_own_all" on public.user_preferences
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Reference catalogs (read for authenticated & anon)
create policy "platforms_read_all" on public.platforms for select using (true);
create policy "games_read_all" on public.games for select using (true);
create policy "game_ext_ids_read_all" on public.game_external_ids for select using (true);
create policy "achievements_read_all" on public.achievements for select using (true);

-- Connected accounts: owner only; server writes credentials via service role
create policy "connected_accounts_select_own" on public.connected_accounts
  for select using (user_id = auth.uid());
create policy "connected_accounts_delete_own" on public.connected_accounts
  for delete using (user_id = auth.uid());

-- User-owned tables
create policy "user_games_own" on public.user_games
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "user_games_friend_read" on public.user_games
  for select using (
    exists (
      select 1 from public.profiles p
      join public.user_preferences pref on pref.user_id = p.id
      where p.id = user_games.user_id
        and pref.show_playtime_publicly = true
        and (p.visibility = 'public' or (p.visibility = 'friends' and public.are_friends(auth.uid(), p.id)))
    )
  );

create policy "play_sessions_own" on public.play_sessions
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "playtime_snapshots_own" on public.playtime_snapshots
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "user_achievements_own" on public.user_achievements
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "backlog_own" on public.backlog
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "wishlist_own" on public.wishlist
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "reviews_own" on public.reviews
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "reviews_read_public" on public.reviews
  for select using (is_public = true);

create policy "friendships_select_involved" on public.friendships
  for select using (requester_id = auth.uid() or addressee_id = auth.uid());
create policy "friendships_insert_requester" on public.friendships
  for insert with check (requester_id = auth.uid());
create policy "friendships_update_involved" on public.friendships
  for update using (requester_id = auth.uid() or addressee_id = auth.uid());
create policy "friendships_delete_involved" on public.friendships
  for delete using (requester_id = auth.uid() or addressee_id = auth.uid());

create policy "notifications_own" on public.notifications
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "leaderboard_read_visible" on public.leaderboard_entries
  for select using (
    user_id = auth.uid()
    or exists (
      select 1 from public.profiles p
      join public.user_preferences pref on pref.user_id = p.id
      where p.id = leaderboard_entries.user_id
        and pref.show_playtime_publicly = true
        and (p.visibility = 'public' or (p.visibility = 'friends' and public.are_friends(auth.uid(), p.id)))
    )
  );
create policy "leaderboard_own_write" on public.leaderboard_entries
  for insert with check (user_id = auth.uid());
create policy "leaderboard_own_update" on public.leaderboard_entries
  for update using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "sync_jobs_own" on public.sync_jobs
  for select using (user_id = auth.uid());
create policy "sync_logs_own" on public.sync_logs
  for select using (user_id = auth.uid());
