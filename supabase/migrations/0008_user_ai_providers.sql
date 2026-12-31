-- Migration: 0008_user_ai_providers.sql
-- Stores per-user AI Gaming Guide provider configurations (Gemini or Groq)
-- with AES-256-GCM encrypted API keys. Keys are NEVER returned to clients.
--
-- Rollback (manual, if needed):
--   drop view if exists public.user_ai_providers_safe;
--   drop table if exists public.user_ai_providers;

create table if not exists public.user_ai_providers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  provider text not null check (provider in ('gemini', 'groq')),
  model_name text,
  -- AES-256-GCM encrypted payload (iv:authTag:ciphertext). NEVER selected by client.
  encrypted_api_key text not null,
  -- Safe masked hint (e.g. AIza••••9xyz) for UI display only.
  key_hint text not null,
  status text not null default 'connected' check (status in ('connected', 'error', 'disconnected')),
  last_tested_at timestamptz,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id)
);

create index if not exists user_ai_providers_user_idx
  on public.user_ai_providers(user_id);

drop trigger if exists user_ai_providers_updated_at on public.user_ai_providers;
create trigger user_ai_providers_updated_at
  before update on public.user_ai_providers
  for each row execute function public.set_updated_at();

alter table public.user_ai_providers enable row level security;

-- Owner may inspect non-secret metadata or delete their own configuration.
-- Writes happen exclusively through server API routes using the service role
-- so plaintext keys cannot be inserted bypassing AES-256-GCM encryption.
create policy "user_ai_providers_select_own"
  on public.user_ai_providers
  for select
  using (user_id = auth.uid());

create policy "user_ai_providers_delete_own"
  on public.user_ai_providers
  for delete
  using (user_id = auth.uid());

-- Safe view omitting encrypted_api_key; respects caller's RLS via security_invoker.
create or replace view public.user_ai_providers_safe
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
  updated_at
from public.user_ai_providers;

revoke all on public.user_ai_providers_safe from anon, public;
grant select on public.user_ai_providers_safe to authenticated;
