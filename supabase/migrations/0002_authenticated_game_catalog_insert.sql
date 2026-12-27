-- Temporary single-owner testing policy: authenticated users may add missing
-- master-catalog entries. Keep catalog UPDATE/DELETE disabled. Before public
-- multi-user launch, replace this with a trusted server-side catalog writer.
create policy "games_insert_authenticated_for_testing"
  on public.games
  for insert
  to authenticated
  with check (auth.uid() is not null);
