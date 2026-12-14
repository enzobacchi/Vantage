-- Rehearsal for 20261221000000_template_limit.sql (local database only).
--
-- Run after the migration:
--   psql "postgresql://postgres:postgres@127.0.0.1:55322/postgres" -v ON_ERROR_STOP=1 \
--     -f supabase/rehearsals/20261221000000_template_limit.sql
--
-- Kept outside supabase/tests on purpose: `supabase test db` runs every file
-- there as a pgTAP test, and this is a plain script.
--
-- Everything happens inside one transaction that is rolled back, so nothing is
-- left behind. Any failed check stops the script with its message.
--
-- Fixed ids (easy to spot):
--   organisations  A = ee3c0000-0000-0000-0000-00000000000a, B = ...0b

begin;

insert into public.organizations (id, name) values
    ('ee3c0000-0000-0000-0000-00000000000a', 'zz template limit rehearsal A'),
    ('ee3c0000-0000-0000-0000-00000000000b', 'zz template limit rehearsal B');

-- ── The rule is gone ────────────────────────────────────────────────────────

do $$
begin
    if exists (
        select 1
        from pg_catalog.pg_constraint con
        where con.conrelid = 'public.receipt_templates'::regclass
          and con.contype = 'u'
    ) then
        raise exception 'FAILED: receipt_templates still has a unique rule';
    end if;
end $$;

-- ── An organisation can hold more than one template per category ────────────

insert into public.receipt_templates (org_id, category, name, subject, body) values
    ('ee3c0000-0000-0000-0000-00000000000a', 'standard', 'zz thank you', 'Thank you', 'Dear {{donor_name}}'),
    ('ee3c0000-0000-0000-0000-00000000000a', 'standard', 'zz welcome', 'Welcome', 'Hello {{donor_name}}'),
    ('ee3c0000-0000-0000-0000-00000000000a', 'standard', 'zz follow up', 'Following up', 'Hi {{donor_name}}'),
    ('ee3c0000-0000-0000-0000-00000000000a', 'standard', 'zz fourth', 'A fourth', 'From {{org_name}}'),
    ('ee3c0000-0000-0000-0000-00000000000b', 'standard', 'zz in B', 'In B', 'B');

do $$
declare
    n integer;
begin
    select count(*) into n from public.receipt_templates
    where org_id = 'ee3c0000-0000-0000-0000-00000000000a';
    if n <> 4 then
        raise exception 'FAILED: organisation A should hold 4 templates, holds %', n;
    end if;
    select count(*) into n from public.receipt_templates
    where org_id = 'ee3c0000-0000-0000-0000-00000000000b';
    if n <> 1 then
        raise exception 'FAILED: organisation B should hold 1 template, holds %', n;
    end if;
end $$;

-- ── What stays: the category check, and the primary key ─────────────────────

do $$
begin
    begin
        insert into public.receipt_templates (org_id, category, name)
        values ('ee3c0000-0000-0000-0000-00000000000a', 'not-a-category', 'zz bad');
        raise exception 'FAILED: a category outside the three was accepted';
    exception when check_violation then
        null;
    end;

    if not exists (
        select 1 from pg_catalog.pg_constraint con
        where con.conrelid = 'public.receipt_templates'::regclass and con.contype = 'p'
    ) then
        raise exception 'FAILED: receipt_templates lost its primary key';
    end if;
end $$;

select 'template limit rehearsal passed' as result;

rollback;
