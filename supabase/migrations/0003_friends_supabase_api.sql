-- Migration: 0003_friends_supabase_api.sql
-- Adds a safe view for friend profiles used by the friends API route.
-- The friendships table and its RLS policies already exist in 0001_initial_schema.sql.
-- Uses security_invoker = true so underlying RLS policies apply to the caller.

create or replace view public.friend_profiles_safe
with (security_invoker = true) as
select
  p.id,
  p.username,
  p.display_name,
  p.avatar_url,
  p.visibility,
  f.id            as friendship_id,
  f.requester_id,
  f.addressee_id,
  f.status        as friendship_status
from public.friendships f
join public.profiles p
  on p.id = case
    when f.requester_id = auth.uid() then f.addressee_id
    else f.requester_id
  end
where f.requester_id = auth.uid()
   or f.addressee_id = auth.uid();

revoke all on public.friend_profiles_safe from anon, public;
grant select on public.friend_profiles_safe to authenticated;
