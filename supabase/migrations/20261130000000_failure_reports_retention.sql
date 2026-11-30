-- Failure reports are kept for 45 days (docs/platform/723, the privacy policy).
--
-- A daily pg_cron job deletes older rows. cron.schedule replaces a job of the
-- same name, so this is safe to run more than once.

create extension if not exists pg_cron;

select cron.schedule(
  'failure-reports-retention',
  '17 9 * * *',
  $$delete from public.failure_reports where received_at < now() - interval '45 days'$$
);
