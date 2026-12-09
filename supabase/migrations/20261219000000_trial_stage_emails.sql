-- Trial stage emails (approved by Enzo, 2026-12-08): when each of the later trial emails, and
-- the thank-you after paying, went to an organisation. A stamp is set just before the email is
-- sent (so two runs can never both send it) and cleared again if the send fails (so the next
-- run tries again). The day-7 reminder keeps its existing trial_reminder_sent_at.
--
-- Three nullable columns. Existing trial rows read as "not sent"; existing paid rows are marked
-- as thanked at the end, so only new customers get the thank-you.

alter table public.subscriptions
  add column if not exists trial_ending_soon_sent_at timestamptz,
  add column if not exists trial_ended_sent_at timestamptz,
  add column if not exists paid_thanks_sent_at timestamptz;

comment on column public.subscriptions.trial_ending_soon_sent_at is
  'When the "trial ends in 2 days" email was sent (lib/trial-emails). Null: not sent.';
comment on column public.subscriptions.trial_ended_sent_at is
  'When the "trial has ended" email was sent (lib/trial-emails). Null: not sent.';
comment on column public.subscriptions.paid_thanks_sent_at is
  'When the thank-you after the first payment was sent (lib/trial-emails). Null: not sent.';

-- Organisations that already pay were thanked long ago, or never will be: mark them done so a
-- later checkout or plan change does not send them a "thank you for choosing Vantage".
update public.subscriptions
  set paid_thanks_sent_at = now()
  where plan_id <> 'trial' and paid_thanks_sent_at is null;
