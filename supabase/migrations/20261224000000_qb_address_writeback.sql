-- Address fixes go to QuickBooks (approved by Enzo, 2026-12-18;
-- docs/superpowers/specs/2026-12-18-quickbooks-address-writeback-design.md).
--
-- One switch per organisation, off by default, and a mark on the donor while an address fix
-- made in Vantage has not reached QuickBooks yet. The mark is written in the same update as
-- the address itself, so the sync can leave that address alone until it has been sent
-- (lib/quickbooks/address-writeback.ts, lib/sync/run-sync.ts).
--
-- Additive and re-runnable. No backfill: every existing donor starts with no mark.

set lock_timeout = '5s';

alter table public.organizations
  add column if not exists qb_address_writeback_enabled boolean not null default false;

comment on column public.organizations.qb_address_writeback_enabled is
  'Send address fixes made in Vantage to the QuickBooks customer (owners and admins switch it). Separate from qb_writeback_enabled (gifts).';

alter table public.donors
  add column if not exists qb_address_status text,
  add column if not exists qb_address_error text,
  add column if not exists qb_address_attempts integer not null default 0,
  add column if not exists qb_address_changed_at timestamptz,
  add column if not exists qb_address_changed_by uuid references auth.users (id) on delete set null,
  add column if not exists qb_address_parts text[],
  add column if not exists qb_address_realm_id text,
  add column if not exists qb_address_before jsonb;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'donors_qb_address_status_check' and conrelid = 'public.donors'::regclass
  ) then
    alter table public.donors
      add constraint donors_qb_address_status_check
      check (qb_address_status is null or qb_address_status in ('pending', 'failed'));
  end if;
  if not exists (
    select 1 from pg_constraint
    where conname = 'donors_qb_address_parts_check' and conrelid = 'public.donors'::regclass
  ) then
    alter table public.donors
      add constraint donors_qb_address_parts_check
      check (qb_address_parts is null or qb_address_parts <@ array['billing', 'mailing']::text[]);
  end if;
end $$;

create index if not exists donors_qb_address_waiting_idx
  on public.donors (org_id)
  where qb_address_status is not null;

comment on column public.donors.qb_address_status is
  'An address fix not yet in QuickBooks: pending (not tried or still trying) or failed (last try failed). Null: nothing waiting.';
comment on column public.donors.qb_address_error is 'Why the last send failed, in plain words.';
comment on column public.donors.qb_address_attempts is 'Sends tried for the waiting fix; the sync stops retrying at 5.';
comment on column public.donors.qb_address_changed_at is 'When the waiting fix was saved; a send clears the mark only if this is unchanged.';
comment on column public.donors.qb_address_changed_by is 'Who saved the waiting fix (for the audit log).';
comment on column public.donors.qb_address_parts is 'Which addresses are waiting: billing (BillAddr) and/or mailing (ShipAddr).';
comment on column public.donors.qb_address_realm_id is 'The QuickBooks company the fix was made for; a fix for another company is never sent.';
comment on column public.donors.qb_address_before is 'City, state and zip as they were before the edit, per waiting part, so a retry strips the same old tail from the street.';
