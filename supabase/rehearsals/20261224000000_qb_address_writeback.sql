-- Rehearsal for 20261224000000_qb_address_writeback.sql (local database only).
--
-- Run after the migration:
--   psql "postgresql://postgres:postgres@127.0.0.1:55322/postgres" -v ON_ERROR_STOP=1 \
--     -f supabase/rehearsals/20261224000000_qb_address_writeback.sql
--
-- Everything happens inside one transaction that is rolled back. Any failed check stops the
-- script with its message. Fixed ids: organisation ee27…0a, donor ee27…d1.

begin;

-- The migration can be run again without error.
\i supabase/migrations/20261224000000_qb_address_writeback.sql

insert into public.organizations (id, name) values
    ('ee270000-0000-0000-0000-00000000000a', 'zz address writeback rehearsal');

insert into public.donors (id, org_id, display_name) values
    ('ee270000-0000-0000-0000-0000000000d1', 'ee270000-0000-0000-0000-00000000000a', 'zz rehearsal donor');

do $$
declare
    org_on boolean;
    d record;
begin
    select qb_address_writeback_enabled into org_on
    from public.organizations where id = 'ee270000-0000-0000-0000-00000000000a';
    if org_on is distinct from false then
        raise exception 'FAILED: the switch should default to off, got %', org_on;
    end if;

    select * into d from public.donors where id = 'ee270000-0000-0000-0000-0000000000d1';
    if d.qb_address_status is not null or d.qb_address_attempts <> 0 then
        raise exception 'FAILED: a new donor should have no mark';
    end if;
end $$;

-- A whole mark is accepted.
update public.donors set
    qb_address_status = 'pending',
    qb_address_attempts = 1,
    qb_address_changed_at = now(),
    qb_address_parts = array['billing', 'mailing'],
    qb_address_realm_id = '9130000000000000',
    qb_address_before = '{"billing": {"city": "Fargo", "state": "ND", "zip": "58102"}}'
where id = 'ee270000-0000-0000-0000-0000000000d1';

-- A status outside pending/failed is refused.
do $$
begin
    begin
        update public.donors set qb_address_status = 'sent'
        where id = 'ee270000-0000-0000-0000-0000000000d1';
        raise exception 'FAILED: status "sent" was accepted';
    exception when check_violation then null;
    end;
end $$;

-- A part other than billing/mailing is refused.
do $$
begin
    begin
        update public.donors set qb_address_parts = array['billing', 'shipping']
        where id = 'ee270000-0000-0000-0000-0000000000d1';
        raise exception 'FAILED: part "shipping" was accepted';
    exception when check_violation then null;
    end;
end $$;

-- The waiting index exists and is partial.
do $$
begin
    if not exists (
        select 1 from pg_indexes
        where schemaname = 'public' and indexname = 'donors_qb_address_waiting_idx'
          and indexdef like '%WHERE (qb_address_status IS NOT NULL)%'
    ) then
        raise exception 'FAILED: donors_qb_address_waiting_idx missing or not partial';
    end if;
end $$;

\echo 'qb_address_writeback rehearsal: all checks passed'

rollback;
