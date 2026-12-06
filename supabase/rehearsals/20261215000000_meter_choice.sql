-- Rehearsal for 20261215000000_meter_choice.sql (local database only).
--
-- Run after the migration:
--   psql "postgresql://postgres:postgres@127.0.0.1:55322/postgres" -v ON_ERROR_STOP=1 \
--     -f supabase/rehearsals/20261215000000_meter_choice.sql
--
-- Kept outside supabase/tests on purpose: `supabase test db` runs every file
-- there as a pgTAP test, and this is a plain script.
--
-- Everything happens inside one transaction that is rolled back, so nothing is
-- left behind. Any failed check stops the script with its message.
--
-- Fixed ids (easy to spot):
--   organisations  A = ee170000-0000-0000-0000-00000000000a, B = ...0b
--   donors in A    ee1700d0-0000-0000-0000-0000000000NN
--     01 points on the meter (and a gift, so the suggested capacity is not 20)
--     02 a capacity set by hand (meter row, tracked never set)
--     03 an ask recorded, fill 0
--     04 an open opportunity
--     05 nothing (only a 0-point touchpoint)
--     06 only a closed_won opportunity
--   donor in B     ee1700d0-0000-0000-0000-0000000000b1 (points on the meter)

begin;

-- ── Two throwaway organisations ─────────────────────────────────────────────
insert into public.organizations (id, name) values
    ('ee170000-0000-0000-0000-00000000000a', 'zz meter choice rehearsal A'),
    ('ee170000-0000-0000-0000-00000000000b', 'zz meter choice rehearsal B');

-- ── People ──────────────────────────────────────────────────────────────────
insert into public.donors (id, org_id, display_name) values
    ('ee1700d0-0000-0000-0000-000000000001', 'ee170000-0000-0000-0000-00000000000a', 'zz m1 points'),
    ('ee1700d0-0000-0000-0000-000000000002', 'ee170000-0000-0000-0000-00000000000a', 'zz m2 manual capacity'),
    ('ee1700d0-0000-0000-0000-000000000003', 'ee170000-0000-0000-0000-00000000000a', 'zz m3 ask recorded'),
    ('ee1700d0-0000-0000-0000-000000000004', 'ee170000-0000-0000-0000-00000000000a', 'zz m4 open opportunity'),
    ('ee1700d0-0000-0000-0000-000000000005', 'ee170000-0000-0000-0000-00000000000a', 'zz m5 nothing'),
    ('ee1700d0-0000-0000-0000-000000000006', 'ee170000-0000-0000-0000-00000000000a', 'zz m6 closed won only'),
    ('ee1700d0-0000-0000-0000-0000000000b1', 'ee170000-0000-0000-0000-00000000000b', 'zz mb1 points in B');

-- A gift for m1 so its suggested capacity is above the floor of 20.
insert into public.donations (org_id, donor_id, amount, date) values
    ('ee170000-0000-0000-0000-00000000000a', 'ee1700d0-0000-0000-0000-000000000001', 10000, current_date - 30);

-- Touchpoints (org_id is set by the trigger from the donor).
insert into public.interactions (donor_id, type, date, points, created_at) values
    ('ee1700d0-0000-0000-0000-000000000001', 'call',  now(), 5, now()),
    ('ee1700d0-0000-0000-0000-000000000005', 'email', now(), 0, now()),  -- 0 points: not worked
    ('ee1700d0-0000-0000-0000-0000000000b1', 'call',  now(), 4, now());

-- m2: capacity set by hand, switch never set.
insert into public.donor_meters (donor_id, org_id, capacity, capacity_source) values
    ('ee1700d0-0000-0000-0000-000000000002', 'ee170000-0000-0000-0000-00000000000a', 50, 'manual');

-- m3: an ask recorded, nothing on the meter.
insert into public.meter_asks (org_id, donor_id, outcome, fill_before, capacity_before, fill_after, capacity_after) values
    ('ee170000-0000-0000-0000-00000000000a', 'ee1700d0-0000-0000-0000-000000000003', 'gave_full', 20, 20, 0, 20);

-- m4 open, m6 closed_won only.
insert into public.opportunities (organization_id, donor_id, status) values
    ('ee170000-0000-0000-0000-00000000000a', 'ee1700d0-0000-0000-0000-000000000004', 'qualified'),
    ('ee170000-0000-0000-0000-00000000000a', 'ee1700d0-0000-0000-0000-000000000006', 'closed_won');

-- Snapshot of every A donor's meter before any choice is made.
create temp table zz_before on commit drop as
    select * from public.donor_meter_fills_all('ee170000-0000-0000-0000-00000000000a');

-- B must look the same through both functions at every step.
create or replace function pg_temp.zz_b_unchanged(step text) returns void language plpgsql as $$
declare
    b uuid := 'ee170000-0000-0000-0000-00000000000b';
begin
    if exists (select 1 from public.org_meter_settings where org_id = b) then
        raise exception '[%] org B must have no org_meter_settings row', step;
    end if;
    if exists (select * from public.donor_meter_fills(b) except select * from public.donor_meter_fills_all(b))
       or exists (select * from public.donor_meter_fills_all(b) except select * from public.donor_meter_fills(b))
       or (select count(*) from public.donor_meter_fills(b)) <> 1 then
        raise exception '[%] donor_meter_fills(B) must equal donor_meter_fills_all(B) (1 row)', step;
    end if;
end $$;

-- ── 1. No settings row: everyone mode, same as before ───────────────────────
do $$
declare
    a uuid := 'ee170000-0000-0000-0000-00000000000a';
    n bigint;
begin
    if exists (select * from public.donor_meter_fills(a) except select * from public.donor_meter_fills_all(a))
       or exists (select * from public.donor_meter_fills_all(a) except select * from public.donor_meter_fills(a)) then
        raise exception '1: with no settings row donor_meter_fills(A) must equal donor_meter_fills_all(A)';
    end if;
    select count(*) into n from public.donor_meter_fills(a);
    if n <> 6 then
        raise exception '1: donor_meter_fills(A) should return all 6 A donors, got %', n;
    end if;
    if (select fill from zz_before where donor_id = 'ee1700d0-0000-0000-0000-000000000001') <> 5 then
        raise exception '1: m1 should start with fill 5';
    end if;
    if (select capacity from zz_before where donor_id = 'ee1700d0-0000-0000-0000-000000000001') <= 20 then
        raise exception '1: m1 suggested capacity should be above 20 (it has a 10000 gift)';
    end if;
    perform pg_temp.zz_b_unchanged('1');
    raise notice '1 passed: no settings row = everyone, fills = fills_all (6 rows)';
end $$;

-- ── 2. Dry run of chosen: counts the worked donors, writes nothing ──────────
do $$
declare
    a uuid := 'ee170000-0000-0000-0000-00000000000a';
    n integer;
    ids uuid[];
begin
    select array_agg(w.donor_id order by w.donor_id) into ids from public.meter_worked_donors(a) w;
    if ids is distinct from array[
        'ee1700d0-0000-0000-0000-000000000001',
        'ee1700d0-0000-0000-0000-000000000002',
        'ee1700d0-0000-0000-0000-000000000003',
        'ee1700d0-0000-0000-0000-000000000004'
    ]::uuid[] then
        raise exception '2: meter_worked_donors(A) should be m1..m4, got %', ids;
    end if;

    n := public.set_meter_mode(a, 'chosen', null, true);
    if n <> 4 then
        raise exception '2: dry run should return 4 worked donors, got %', n;
    end if;
    if exists (select 1 from public.org_meter_settings where org_id = a) then
        raise exception '2: dry run must not write an org_meter_settings row';
    end if;
    if exists (select 1 from public.donor_meters where org_id = a and tracked is not null) then
        raise exception '2: dry run must not set any tracked switch';
    end if;
    if (select count(*) from public.donor_meters where org_id = a) <> 1 then
        raise exception '2: dry run must not create meter rows (only m2''s manual row should exist)';
    end if;
    perform pg_temp.zz_b_unchanged('2');
    raise notice '2 passed: dry run returns 4 (points, manual, ask, open opportunity) and writes nothing';
end $$;

-- ── 3. Chosen for real ──────────────────────────────────────────────────────
do $$
declare
    a uuid := 'ee170000-0000-0000-0000-00000000000a';
    n integer;
    ids uuid[];
    r record;
begin
    n := public.set_meter_mode(a, 'chosen', null, false);
    if n <> 4 then
        raise exception '3: set_meter_mode(chosen) should return 4, got %', n;
    end if;
    if (select mode from public.org_meter_settings where org_id = a) is distinct from 'chosen' then
        raise exception '3: org_meter_settings(A) should say chosen';
    end if;

    select array_agg(donor_id order by donor_id) into ids from public.donor_meters where org_id = a and tracked is true;
    if ids is distinct from array[
        'ee1700d0-0000-0000-0000-000000000001',
        'ee1700d0-0000-0000-0000-000000000002',
        'ee1700d0-0000-0000-0000-000000000003',
        'ee1700d0-0000-0000-0000-000000000004'
    ]::uuid[] then
        raise exception '3: tracked=true should be exactly m1..m4, got %', ids;
    end if;
    if exists (select 1 from public.donor_meters where org_id = a and donor_id in (
        'ee1700d0-0000-0000-0000-000000000005', 'ee1700d0-0000-0000-0000-000000000006')) then
        raise exception '3: m5 and m6 must get no meter row';
    end if;

    select array_agg(f.donor_id order by f.donor_id) into ids from public.donor_meter_fills(a) f;
    if ids is distinct from array[
        'ee1700d0-0000-0000-0000-000000000001',
        'ee1700d0-0000-0000-0000-000000000002',
        'ee1700d0-0000-0000-0000-000000000003',
        'ee1700d0-0000-0000-0000-000000000004'
    ]::uuid[] then
        raise exception '3: donor_meter_fills(A) should return only m1..m4, got %', ids;
    end if;
    if (select count(*) from public.donor_meter_fills_all(a)) <> 6 then
        raise exception '3: donor_meter_fills_all(A) should still return all 6';
    end if;

    -- New rows start like ensureMeterRow(): the suggested capacity, epoch cycle.
    for r in
        select m.donor_id, m.capacity, m.capacity_source, m.cycle_started_at, m.carried_points, b.capacity as before_capacity
        from public.donor_meters m join zz_before b on b.donor_id = m.donor_id
        where m.donor_id in ('ee1700d0-0000-0000-0000-000000000001',
                             'ee1700d0-0000-0000-0000-000000000003',
                             'ee1700d0-0000-0000-0000-000000000004')
    loop
        if r.capacity <> r.before_capacity then
            raise exception '3: % new row capacity % should equal fills_all capacity %', r.donor_id, r.capacity, r.before_capacity;
        end if;
        if r.capacity_source <> 'suggested' or r.carried_points <> 0
           or r.cycle_started_at <> '1970-01-01 00:00:00+00'::timestamptz then
            raise exception '3: % new row should be suggested, 0 carried, epoch cycle; got %, %, %',
                r.donor_id, r.capacity_source, r.carried_points, r.cycle_started_at;
        end if;
    end loop;
    if (select count(*) from public.donor_meters where org_id = a) <> 4 then
        raise exception '3: A should now have exactly 4 meter rows';
    end if;

    -- m2's manual row kept its capacity; fills unchanged for the tracked four.
    select * into r from public.donor_meters where donor_id = 'ee1700d0-0000-0000-0000-000000000002';
    if r.capacity <> 50 or r.capacity_source <> 'manual' then
        raise exception '3: m2 manual capacity must be kept (50, manual), got %, %', r.capacity, r.capacity_source;
    end if;
    if exists (select f.donor_id, f.capacity, f.fill from public.donor_meter_fills(a) f
               except select b.donor_id, b.capacity, b.fill from zz_before b) then
        raise exception '3: switching on must not change any capacity or fill';
    end if;
    perform pg_temp.zz_b_unchanged('3');
    raise notice '3 passed: chosen returns 4, m1..m4 tracked, fills(A) = those 4, fills_all(A) = 6, new rows epoch + suggested capacity';
end $$;

-- ── 4. Off keeps the row; back on resumes and counts what came in meanwhile ─
do $$
declare
    a uuid := 'ee170000-0000-0000-0000-00000000000a';
    d1 uuid := 'ee1700d0-0000-0000-0000-000000000001';
    ids uuid[];
    before_row record;
    after_row record;
    old_fill integer;
    new_fill integer;
begin
    select * into before_row from public.donor_meters where donor_id = d1;
    select fill into old_fill from public.donor_meter_fills_all(a, array[d1]);

    select array_agg(t.donor_id) into ids from public.set_donor_meters_tracked(a, array[d1], false, null) t;
    if ids is distinct from array[d1] then
        raise exception '4: switching m1 off should return m1, got %', ids;
    end if;
    if exists (select 1 from public.donor_meter_fills(a) f where f.donor_id = d1) then
        raise exception '4: m1 must disappear from donor_meter_fills(A) once off';
    end if;
    select * into after_row from public.donor_meters where donor_id = d1;
    if not found then
        raise exception '4: m1''s meter row must still exist after switching off';
    end if;
    if after_row.tracked is distinct from false
       or after_row.capacity <> before_row.capacity
       or after_row.carried_points <> before_row.carried_points
       or after_row.cycle_started_at <> before_row.cycle_started_at then
        raise exception '4: m1''s row must keep capacity/carried/cycle and be tracked=false';
    end if;

    -- A touchpoint logged while off.
    insert into public.interactions (donor_id, type, date, points, created_at)
    values (d1, 'meeting', now(), 3, now());

    select array_agg(t.donor_id) into ids from public.set_donor_meters_tracked(a, array[d1], true, null) t;
    if ids is distinct from array[d1] then
        raise exception '4: switching m1 back on should return m1, got %', ids;
    end if;
    select f.fill into new_fill from public.donor_meter_fills(a, array[d1]) f;
    if new_fill is distinct from old_fill + 3 then
        raise exception '4: m1 fill after resuming should be % (old % + 3 logged while off), got %', old_fill + 3, old_fill, new_fill;
    end if;
    perform pg_temp.zz_b_unchanged('4');
    raise notice '4 passed: off keeps the row (fill %), on again resumes at % with the points logged while off', old_fill, new_fill;
end $$;

-- ── 5. An explicit off survives chosen -> everyone -> chosen ───────────────
do $$
declare
    a uuid := 'ee170000-0000-0000-0000-00000000000a';
    d4 uuid := 'ee1700d0-0000-0000-0000-000000000004';
    n integer;
    ids uuid[];
begin
    perform public.set_donor_meters_tracked(a, array[d4], false, null);

    n := public.set_meter_mode(a, 'everyone', null, false);
    if n <> 6 then
        raise exception '5: set_meter_mode(everyone) should return 6 (A donors), got %', n;
    end if;
    if (select count(*) from public.donor_meter_fills(a)) <> 6 then
        raise exception '5: in everyone mode donor_meter_fills(A) should return all 6';
    end if;
    if exists (select * from public.donor_meter_fills(a) except select * from public.donor_meter_fills_all(a)) then
        raise exception '5: in everyone mode fills(A) must equal fills_all(A)';
    end if;

    n := public.set_meter_mode(a, 'chosen', null, false);
    if n <> 3 then
        raise exception '5: back to chosen should return 3 (m1, m2, m3; m4 stays off), got %', n;
    end if;
    if (select tracked from public.donor_meters where donor_id = d4) is distinct from false then
        raise exception '5: m4''s explicit off must survive everyone -> chosen';
    end if;
    select array_agg(donor_id order by donor_id) into ids from public.donor_meters where org_id = a and tracked is true;
    if ids is distinct from array[
        'ee1700d0-0000-0000-0000-000000000001',
        'ee1700d0-0000-0000-0000-000000000002',
        'ee1700d0-0000-0000-0000-000000000003'
    ]::uuid[] then
        raise exception '5: tracked=true should be m1, m2, m3, got %', ids;
    end if;
    select array_agg(f.donor_id order by f.donor_id) into ids from public.donor_meter_fills(a) f;
    if ids is distinct from array[
        'ee1700d0-0000-0000-0000-000000000001',
        'ee1700d0-0000-0000-0000-000000000002',
        'ee1700d0-0000-0000-0000-000000000003'
    ]::uuid[] then
        raise exception '5: donor_meter_fills(A) should be m1, m2, m3, got %', ids;
    end if;
    perform pg_temp.zz_b_unchanged('5');
    raise notice '5 passed: everyone returns 6, chosen again returns 3 and m4 stays off';
end $$;

-- ── 6. Same value again: no change, no rows ─────────────────────────────────
do $$
declare
    a uuid := 'ee170000-0000-0000-0000-00000000000a';
    n bigint;
begin
    select count(*) into n from public.set_donor_meters_tracked(a, array['ee1700d0-0000-0000-0000-000000000004'::uuid], false, null);
    if n <> 0 then
        raise exception '6: switching m4 off again should return no rows, got %', n;
    end if;
    select count(*) into n from public.set_donor_meters_tracked(a, array['ee1700d0-0000-0000-0000-000000000001'::uuid], true, null);
    if n <> 0 then
        raise exception '6: switching m1 on again should return no rows, got %', n;
    end if;
    raise notice '6 passed: repeating the same value returns no rows';
end $$;

-- ── 7. Scoping and errors ───────────────────────────────────────────────────
do $$
declare
    a uuid := 'ee170000-0000-0000-0000-00000000000a';
    b1 uuid := 'ee1700d0-0000-0000-0000-0000000000b1';
    n bigint;
    msg text;
begin
    select count(*) into n from public.set_donor_meters_tracked(a, array[b1], true, null);
    if n <> 0 then
        raise exception '7: set_donor_meters_tracked(A, [B donor]) should return nothing, got % rows', n;
    end if;
    select count(*) into n from public.set_donor_meters_tracked(a, array[b1], false, null);
    if n <> 0 then
        raise exception '7: set_donor_meters_tracked(A, [B donor], false) should return nothing, got % rows', n;
    end if;
    if exists (select 1 from public.donor_meters where donor_id = b1) then
        raise exception '7: no meter row may be created for B''s donor';
    end if;
    if exists (select 1 from public.meter_worked_donors(a) w where w.donor_id = b1) then
        raise exception '7: meter_worked_donors(A) must not include B''s donor';
    end if;
    perform pg_temp.zz_b_unchanged('7');

    msg := null;
    begin
        perform public.set_meter_mode('ee170000-0000-0000-0000-0000000000ff', 'chosen', null, false);
    exception when others then msg := sqlerrm;
    end;
    if msg is distinct from 'org_not_found' then
        raise exception '7: unknown org should raise org_not_found, got %', coalesce(msg, '(no error)');
    end if;
    if exists (select 1 from public.org_meter_settings where org_id = 'ee170000-0000-0000-0000-0000000000ff') then
        raise exception '7: unknown org must leave no settings row';
    end if;

    msg := null;
    begin
        perform public.set_meter_mode(a, 'some', null, false);
    exception when others then msg := sqlerrm;
    end;
    if msg is distinct from 'invalid_mode' then
        raise exception '7: invalid mode should raise invalid_mode, got %', coalesce(msg, '(no error)');
    end if;

    msg := null;
    begin
        perform public.set_meter_mode(a, null, null, false);
    exception when others then msg := sqlerrm;
    end;
    if msg is distinct from 'invalid_mode' then
        raise exception '7: null mode should raise invalid_mode, got %', coalesce(msg, '(no error)');
    end if;
    if (select mode from public.org_meter_settings where org_id = a) is distinct from 'chosen' then
        raise exception '7: a refused call must leave A''s mode as chosen';
    end if;
    raise notice '7 passed: B''s donor untouched by A, B unchanged throughout, org_not_found and invalid_mode raised';
end $$;

-- ── 8. Null or empty list: nothing ──────────────────────────────────────────
do $$
declare
    a uuid := 'ee170000-0000-0000-0000-00000000000a';
    n bigint;
    rows_before bigint;
begin
    select count(*) into rows_before from public.donor_meters where org_id = a;
    select count(*) into n from public.set_donor_meters_tracked(a, null, true, null);
    if n <> 0 then
        raise exception '8: null list should return nothing, got %', n;
    end if;
    select count(*) into n from public.set_donor_meters_tracked(a, array[]::uuid[], true, null);
    if n <> 0 then
        raise exception '8: empty list should return nothing, got %', n;
    end if;
    select count(*) into n from public.set_donor_meters_tracked(a, array['ee1700d0-0000-0000-0000-000000000005'::uuid], null, null);
    if n <> 0 then
        raise exception '8: null tracked value should return nothing, got %', n;
    end if;
    if (select count(*) from public.donor_meters where org_id = a) <> rows_before then
        raise exception '8: null/empty calls must not create meter rows';
    end if;
    raise notice '8 passed: null or empty list (and null value) returns nothing';
end $$;

-- ── Privileges ──────────────────────────────────────────────────────────────
do $$
declare
    sig text;
begin
    foreach sig in array array[
        'public.donor_meter_fills_all(uuid, uuid[], integer)',
        'public.donor_meter_fills(uuid, uuid[], integer)',
        'public.meter_worked_donors(uuid)',
        'public.set_meter_mode(uuid, text, uuid, boolean)',
        'public.set_donor_meters_tracked(uuid, uuid[], boolean, uuid)'
    ] loop
        if has_function_privilege('anon', sig, 'execute') then
            raise exception 'anon must not execute %', sig;
        end if;
        if has_function_privilege('authenticated', sig, 'execute') then
            raise exception 'authenticated must not execute %', sig;
        end if;
        if not has_function_privilege('service_role', sig, 'execute') then
            raise exception 'service_role must execute %', sig;
        end if;
    end loop;
    if has_table_privilege('anon', 'public.org_meter_settings', 'select')
       or has_table_privilege('authenticated', 'public.org_meter_settings', 'select') then
        raise exception 'anon/authenticated must not read org_meter_settings';
    end if;
    raise notice 'privileges passed: service role only';
end $$;

select 'meter choice rehearsal: all checks passed' as result;

rollback;
