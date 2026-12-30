-- Additional IGDB catalogue metadata: age ratings, franchise, collection and platform labels.
alter table public.games
  add column if not exists age_ratings text[] not null default '{}',
  add column if not exists franchise text,
  add column if not exists collection text,
  add column if not exists platform_names text[] not null default '{}';
