-- Rehearsal for 20261216000001_current_membership.sql (local database only).
-- Same logins and organisations as the request-gate rehearsal, so the two functions are
-- checked against the same cases; the subscription rows are kept but not asked about here.
--
-- Run after the migration:
--   psql "postgresql://postgres:postgres@127.0.0.1:55322/postgres" -v ON_ERROR_STOP=1 \
--     -f supabase/rehearsals/20261216000001_current_membership.sql
--
-- Kept outside supabase/tests on purpose: `supabase test db` runs every file
-- there as a pgTAP test, and this is a plain script.
--
-- Everything happens inside one transaction that is rolled back, so nothing is
-- left behind. Any failed check stops the script with its message.
--
-- Fixed ids (easy to spot):
--   logins         ee180000-0000-0000-0000-0000000000NN
--     01 no membership
--     02 one solo organisation (A), no subscription row
--     03 a shared organisation (B, joined first) and a newer solo one (C)
--     04 two shared organisations (B joined first, D joined later)
--     05 two solo organisations (E joined first, F joined later)
--     06 the second member of B and of D (what makes them shared)
--     07 two solo organisations (G, H) joined at the very same instant
--   organisations  ee1800a0-0000-0000-0000-00000000000a to ...0f, then ...10 (G), ...11 (H)
--   07's memberships ee1800b0-0000-0000-0000-000000000001 (H) and ...02 (G)

begin;

insert into auth.users (id, instance_id, aud, role, email) values
    ('ee180000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'zz-gate-1@rehearsal.local'),
    ('ee180000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'zz-gate-2@rehearsal.local'),
    ('ee180000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'zz-gate-3@rehearsal.local'),
    ('ee180000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'zz-gate-4@rehearsal.local'),
    ('ee180000-0000-0000-0000-000000000005', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'zz-gate-5@rehearsal.local'),
    ('ee180000-0000-0000-0000-000000000006', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'zz-gate-6@rehearsal.local'),
    ('ee180000-0000-0000-0000-000000000007', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'zz-gate-7@rehearsal.local');

insert into public.organizations (id, name) values
    ('ee1800a0-0000-0000-0000-00000000000a', 'zz gate rehearsal A'),
    ('ee1800a0-0000-0000-0000-00000000000b', 'zz gate rehearsal B'),
    ('ee1800a0-0000-0000-0000-00000000000c', 'zz gate rehearsal C'),
    ('ee1800a0-0000-0000-0000-00000000000d', 'zz gate rehearsal D'),
    ('ee1800a0-0000-0000-0000-00000000000e', 'zz gate rehearsal E'),
    ('ee1800a0-0000-0000-0000-00000000000f', 'zz gate rehearsal F'),
    ('ee1800a0-0000-0000-0000-000000000010', 'zz gate rehearsal G'),
    ('ee1800a0-0000-0000-0000-000000000011', 'zz gate rehearsal H');

insert into public.organization_members (user_id, organization_id, role, created_at) values
    ('ee180000-0000-0000-0000-000000000002', 'ee1800a0-0000-0000-0000-00000000000a', 'owner',  now() - interval '9 days'),
    ('ee180000-0000-0000-0000-000000000003', 'ee1800a0-0000-0000-0000-00000000000b', 'member', now() - interval '9 days'),
    ('ee180000-0000-0000-0000-000000000003', 'ee1800a0-0000-0000-0000-00000000000c', 'owner',  now() - interval '1 day'),
    ('ee180000-0000-0000-0000-000000000004', 'ee1800a0-0000-0000-0000-00000000000b', 'member', now() - interval '8 days'),
    ('ee180000-0000-0000-0000-000000000004', 'ee1800a0-0000-0000-0000-00000000000d', 'admin',  now() - interval '2 days'),
    ('ee180000-0000-0000-0000-000000000005', 'ee1800a0-0000-0000-0000-00000000000e', 'owner',  now() - interval '9 days'),
    ('ee180000-0000-0000-0000-000000000005', 'ee1800a0-0000-0000-0000-00000000000f', 'owner',  now() - interval '1 day'),
    ('ee180000-0000-0000-0000-000000000006', 'ee1800a0-0000-0000-0000-00000000000b', 'owner',  now() - interval '10 days'),
    ('ee180000-0000-0000-0000-000000000006', 'ee1800a0-0000-0000-0000-00000000000d', 'owner',  now() - interval '10 days');

-- 07: the same instant for both; the membership ids decide (H's is the lower).
insert into public.organization_members (id, user_id, organization_id, role, created_at) values
    ('ee1800b0-0000-0000-0000-000000000002', 'ee180000-0000-0000-0000-000000000007', 'ee1800a0-0000-0000-0000-000000000010', 'owner', timestamptz '2026-01-01 00:00:00+00'),
    ('ee1800b0-0000-0000-0000-000000000001', 'ee180000-0000-0000-0000-000000000007', 'ee1800a0-0000-0000-0000-000000000011', 'owner', timestamptz '2026-01-01 00:00:00+00');

update public.organizations set logo_url = 'https://example.test/a.png' where id = 'ee1800a0-0000-0000-0000-00000000000a';
insert into public.org_features (org_id, feature_key, enabled) values
    ('ee1800a0-0000-0000-0000-00000000000a', 'experience_v2', true),
    ('ee1800a0-0000-0000-0000-00000000000a', 'quick_log', false);

-- A trigger may have given the new organisations a subscription; start from none.
delete from public.subscriptions where org_id::text like 'ee1800a0-%';
insert into public.subscriptions (org_id, plan_id, status, trial_ends_at) values
    ('ee1800a0-0000-0000-0000-00000000000b', 'growth', 'active',   null),
    ('ee1800a0-0000-0000-0000-00000000000c', 'trial',  'trialing', now() + interval '5 days'),
    ('ee1800a0-0000-0000-0000-00000000000d', 'growth', 'canceled', null),
    ('ee1800a0-0000-0000-0000-00000000000f', 'trial',  'trialing', now() - interval '1 day');

do $$
declare
    n integer;
    r record;
begin
    -- 01: no membership, no row.
    select count(*) into n from public.current_membership('ee180000-0000-0000-0000-000000000001');
    if n <> 0 then raise exception '01: expected no row, got %', n; end if;

    -- 02: the solo organisation, with its role, name and switches.
    select * into r from public.current_membership('ee180000-0000-0000-0000-000000000002');
    if r.org_id is distinct from 'ee1800a0-0000-0000-0000-00000000000a' then raise exception '02: wrong organisation %', r.org_id; end if;
    if r.role is distinct from 'owner' then raise exception '02: wrong role %', r.role; end if;
    if r.org_name is distinct from 'zz gate rehearsal A' then raise exception '02: wrong name %', r.org_name; end if;
    if r.org_logo_url is distinct from 'https://example.test/a.png' then raise exception '02: wrong logo %', r.org_logo_url; end if;
    if jsonb_array_length(r.features) <> 2
       or not r.features @> '[{"feature_key": "experience_v2", "enabled": true}]'::jsonb
       or not r.features @> '[{"feature_key": "quick_log", "enabled": false}]'::jsonb then
        raise exception '02: wrong features %', r.features;
    end if;

    -- 03: the shared organisation wins over a newer solo one.
    select * into r from public.current_membership('ee180000-0000-0000-0000-000000000003');
    if r.org_id is distinct from 'ee1800a0-0000-0000-0000-00000000000b' then raise exception '03: wrong organisation %', r.org_id; end if;
    if r.role is distinct from 'member' then raise exception '03: wrong role %', r.role; end if;
    -- Another organisation's switches never come with it (A's are not B's).
    if r.features <> '[]'::jsonb then raise exception '03: expected no switches, got %', r.features; end if;

    -- 04: of two shared organisations, the one joined most recently.
    select * into r from public.current_membership('ee180000-0000-0000-0000-000000000004');
    if r.org_id is distinct from 'ee1800a0-0000-0000-0000-00000000000d' then raise exception '04: wrong organisation %', r.org_id; end if;
    if r.role is distinct from 'admin' then raise exception '04: wrong role %', r.role; end if;

    -- 05: of two solo organisations, the one joined most recently, with its trial end.
    select * into r from public.current_membership('ee180000-0000-0000-0000-000000000005');
    if r.org_id is distinct from 'ee1800a0-0000-0000-0000-00000000000f' then raise exception '05: wrong organisation %', r.org_id; end if;

    -- 07: a tie on the instant joined goes to the lower membership id, every time.
    for i in 1..5 loop
        select * into r from public.current_membership('ee180000-0000-0000-0000-000000000007');
        if r.org_id is distinct from 'ee1800a0-0000-0000-0000-000000000011' then raise exception '07: wrong organisation %', r.org_id; end if;
    end loop;

    -- One row at most, whoever asks.
    select count(*) into n from public.current_membership('ee180000-0000-0000-0000-000000000006');
    if n <> 1 then raise exception '06: expected one row, got %', n; end if;

    -- Chooses the same organisation as gate_org_subscription for every rehearsal login.
    for r in select u.id from auth.users u where u.email like 'zz-gate-%@rehearsal.local' loop
        if (select c.org_id from public.current_membership(r.id) c)
           is distinct from (select g.org_id from public.gate_org_subscription(r.id) g) then
            raise exception 'disagrees with gate_org_subscription for %', r.id;
        end if;
    end loop;

    -- Signed-in and signed-out roles may not call it.
    if has_function_privilege('authenticated', 'public.current_membership(uuid)', 'execute')
       or has_function_privilege('anon', 'public.current_membership(uuid)', 'execute') then
        raise exception 'current_membership is callable by a client role';
    end if;
    if not has_function_privilege('service_role', 'public.current_membership(uuid)', 'execute') then
        raise exception 'current_membership is not callable by the service role';
    end if;

    raise notice 'current_membership rehearsal: all checks passed';
end $$;

rollback;
