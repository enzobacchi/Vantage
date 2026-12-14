-- Stalled-trial alert (approved by Enzo, 2026-12-13): when Enzo was told that a free trial had
-- not got going (3 or more days in, still running, no donors). Set just before the note to Enzo
-- is sent, so an organisation is reported once, and cleared if the send fails, so the next daily
-- run tries again (lib/trial-emails/run.ts).
--
-- One nullable column, no backfill: on the first run, every free trial still running that is
-- 3 or more days old with no donors is reported once.

alter table public.subscriptions
  add column if not exists stalled_alert_sent_at timestamptz;

comment on column public.subscriptions.stalled_alert_sent_at is
  'When Enzo was told this free trial had no donors a few days in (lib/trial-emails). Null: not told.';
