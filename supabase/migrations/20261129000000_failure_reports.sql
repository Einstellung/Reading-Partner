-- Failure reports (docs/platform/723).
--
-- failure_reports: one row per failed background memory job (a dream, a
-- distillation pass) on a signed-in device whose account consent is on. The row
-- holds codes, names and numbers only: no error message, prompt, reply or
-- anything the user wrote. Clients may insert rows for themselves and nothing
-- else: no select, update or delete. user_id is filled from the caller and is
-- not a column clients may write.
--
-- Safe to run more than once.

create table if not exists public.failure_reports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  device_id text not null check (length(device_id) between 1 and 100),
  job text not null check (job in ('dream', 'distill')),
  stage text not null check (length(stage) <= 32),
  code text check (length(code) <= 32),
  error_name text check (length(error_name) <= 64),
  http_status smallint check (http_status between 100 and 599),
  provider text check (length(provider) <= 64),
  model text check (length(model) <= 128),
  input_chars integer check (input_chars >= 0),
  app_version text check (length(app_version) <= 32),
  platform text check (length(platform) <= 32),
  occurred_at timestamptz not null,
  received_at timestamptz not null default now()
);

create index if not exists failure_reports_received_at_idx on public.failure_reports (received_at);
create index if not exists failure_reports_user_id_idx on public.failure_reports (user_id);

alter table public.failure_reports enable row level security;

revoke all on public.failure_reports from anon, authenticated;
grant insert (
  device_id, job, stage, code, error_name, http_status, provider, model,
  input_chars, app_version, platform, occurred_at
) on public.failure_reports to authenticated;

drop policy if exists "failure_reports: insert own rows" on public.failure_reports;
create policy "failure_reports: insert own rows" on public.failure_reports
  for insert to authenticated
  with check ((select auth.uid()) = user_id);
