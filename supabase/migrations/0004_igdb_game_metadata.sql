-- Rich, cached IGDB metadata for the shared game catalogue.
-- Ratings are kept distinct: IGDB user rating vs. aggregated external critic rating.
alter table public.games
  add column if not exists storyline text,
  add column if not exists screenshots text[] not null default '{}',
  add column if not exists themes text[] not null default '{}',
  add column if not exists game_modes text[] not null default '{}',
  add column if not exists player_perspectives text[] not null default '{}',
  add column if not exists igdb_rating numeric(5,2),
  add column if not exists igdb_rating_count integer,
  add column if not exists igdb_aggregated_rating numeric(5,2),
  add column if not exists igdb_aggregated_rating_count integer,
  add column if not exists metadata_fetched_at timestamptz;

alter table public.games
  add constraint games_igdb_rating_range check (igdb_rating is null or (igdb_rating >= 0 and igdb_rating <= 100)),
  add constraint games_igdb_aggregated_rating_range check (igdb_aggregated_rating is null or (igdb_aggregated_rating >= 0 and igdb_aggregated_rating <= 100)),
  add constraint games_igdb_rating_count_nonnegative check (igdb_rating_count is null or igdb_rating_count >= 0),
  add constraint games_igdb_aggregated_rating_count_nonnegative check (igdb_aggregated_rating_count is null or igdb_aggregated_rating_count >= 0);
