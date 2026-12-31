-- Migration: 0009_multi_ai_providers.sql
-- Enables simultaneous, independent Google Gemini and Groq configurations per user
-- with a single user-selected default provider. Preserves all existing rows from
-- 0008_user_ai_providers.sql and does NOT modify connected_accounts (PSN/Xbox).
--
-- Rollback (manual, if needed):
--   drop index if exists public.user_ai_providers_one_default_idx;
--   alter table public.user_ai_providers drop column if exists is_default;
--   alter table public.user_ai_providers drop constraint if exists user_ai_providers_user_provider_key;
--   -- Ensure at most one row per user before re-adding unique(user_id).
--   alter table public.user_ai_providers add constraint user_ai_providers_user_id_key unique (user_id);

-- 1. Replace single-row-per-user uniqueness with per-(user_id, provider) uniqueness
--    so Gemini and Groq credentials can coexist independently for the same user.
alter table public.user_ai_providers
  drop constraint if exists user_ai_providers_user_id_key;

alter table public.user_ai_providers
  drop constraint if exists user_ai_providers_user_provider_key;

alter table public.user_ai_providers
  add constraint user_ai_providers_user_provider_key unique (user_id, provider);

-- 2. Add is_default flag so users can choose their active AI provider independently
--    without overwriting or losing the other provider's encrypted key.
alter table public.user_ai_providers
  add column if not exists is_default boolean not null default false;

-- Backfill existing single-row users so their current configured provider remains default.
update public.user_ai_providers uap
set is_default = true
where not exists (
  select 1
  from public.user_ai_providers other
  where other.user_id = uap.user_id
    and other.is_default = true
)
and uap.id = (
  select first_row.id
  from public.user_ai_providers first_row
  where first_row.user_id = uap.user_id
  order by first_row.updated_at desc
  limit 1
);

-- Guarantee at most one default provider per user.
create unique index if not exists user_ai_providers_one_default_idx
  on public.user_ai_providers (user_id)
  where (is_default = true);

-- 3. Update safe view to expose is_default (appended at the end so PostgreSQL
--    CREATE OR REPLACE VIEW preserves existing column positions; still omits encrypted_api_key).
drop view if exists public.user_ai_providers_safe;

create view public.user_ai_providers_safe
with (security_invoker = true) as
select
  id,
  user_id,
  provider,
  model_name,
  key_hint,
  status,
  last_tested_at,
  last_error,
  created_at,
  updated_at,
  is_default
from public.user_ai_providers;

revoke all on public.user_ai_providers_safe from anon, public;
grant select on public.user_ai_providers_safe to authenticated;
