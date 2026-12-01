-- The per-account AI switch (docs/platform/713, "AI 开关").
--
-- ai_disabled: true stops that account's app from making any model call. The
-- owner flips it in the Table Editor or with
--   update public.accounts set ai_disabled = true where user_id = '...';
-- Clients read it with the rest of their own row ("accounts: read own row");
-- they hold no write grant on accounts, so they cannot clear it.
--
-- Safe to run more than once.

alter table public.accounts add column if not exists ai_disabled boolean not null default false;
