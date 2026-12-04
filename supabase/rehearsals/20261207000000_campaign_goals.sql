-- Rehearsal for 20261207000000_campaign_goals.sql (local database only).
--
-- Run after the migration:
--   psql "postgresql://postgres:postgres@127.0.0.1:55322/postgres" -v ON_ERROR_STOP=1 \
--     -f supabase/rehearsals/20261207000000_campaign_goals.sql
--
-- Kept outside supabase/tests on purpose: `supabase test db` runs every file
-- there as a pgTAP test, and this is a plain script.
--
-- Everything happens inside one transaction that is rolled back, so nothing is
-- left behind. Any failed check stops the script with its message.
--
-- Fixed ids (easy to spot):
--   organisations  A = ca000000-0000-0000-0000-00000000000a, B = ...0b
--   donors in A    ca0000d0-0000-0000-0000-0000000000NN
--   donor in B     ca0000d0-0000-0000-0000-0000000000b1
--   labels         ca00000c-0000-0000-0000-0000000000NN
--   gifts          ca0000e0-0000-0000-0000-000000000NNN

begin;

-- ── Two throwaway organisations ─────────────────────────────────────────────
insert into public.organizations (id, name) values
    ('ca000000-0000-0000-0000-00000000000a', 'zz campaign rehearsal A'),
    ('ca000000-0000-0000-0000-00000000000b', 'zz campaign rehearsal B');

-- ── People ──────────────────────────────────────────────────────────────────
insert into public.donors (id, org_id, display_name) values
    -- campaign totals
    ('ca0000d0-0000-0000-0000-000000000001', 'ca000000-0000-0000-0000-00000000000a', 'zz d1'),
    ('ca0000d0-0000-0000-0000-000000000002', 'ca000000-0000-0000-0000-00000000000a', 'zz d2'),
    ('ca0000d0-0000-0000-0000-000000000003', 'ca000000-0000-0000-0000-00000000000a', 'zz d3'),
    ('ca0000d0-0000-0000-0000-000000000004', 'ca000000-0000-0000-0000-00000000000a', 'zz d4'),
    ('ca0000d0-0000-0000-0000-000000000005', 'ca000000-0000-0000-0000-00000000000a', 'zz d5'),
    -- prior-year list
    ('ca0000d0-0000-0000-0000-000000000011', 'ca000000-0000-0000-0000-00000000000a', 'zz p1 gave on prior_from'),
    ('ca0000d0-0000-0000-0000-000000000012', 'ca000000-0000-0000-0000-00000000000a', 'zz p2 gave on prior_to'),
    ('ca0000d0-0000-0000-0000-000000000013', 'ca000000-0000-0000-0000-00000000000a', 'zz p3 day before prior_from'),
    ('ca0000d0-0000-0000-0000-000000000014', 'ca000000-0000-0000-0000-00000000000a', 'zz p4 day after prior_to'),
    ('ca0000d0-0000-0000-0000-000000000015', 'ca000000-0000-0000-0000-00000000000a', 'zz p5 gave $1 on starts_on'),
    ('ca0000d0-0000-0000-0000-000000000016', 'ca000000-0000-0000-0000-00000000000a', 'zz p6 only $0 / null since'),
    ('ca0000d0-0000-0000-0000-000000000017', 'ca000000-0000-0000-0000-00000000000a', 'zz p7 leap day'),
    -- organisation B
    ('ca0000d0-0000-0000-0000-0000000000b1', 'ca000000-0000-0000-0000-00000000000b', 'zz b1');

-- ── Labels ──────────────────────────────────────────────────────────────────
insert into public.org_donation_options (id, org_id, type, name, goal_amount, starts_on, ends_on) values
    ('ca00000c-0000-0000-0000-000000000001', 'ca000000-0000-0000-0000-00000000000a', 'campaign', 'zz C1 March',         1000, '2026-03-01', '2026-03-31'),
    ('ca00000c-0000-0000-0000-000000000002', 'ca000000-0000-0000-0000-00000000000a', 'campaign', 'zz C2 undated',       null, null,         null),
    ('ca00000c-0000-0000-0000-000000000003', 'ca000000-0000-0000-0000-00000000000a', 'campaign', 'zz C3 start only',    null, '2026-06-01', null),
    ('ca00000c-0000-0000-0000-000000000004', 'ca000000-0000-0000-0000-00000000000a', 'campaign', 'zz C4 end only',      null, null,         '2026-06-30'),
    ('ca00000c-0000-0000-0000-000000000005', 'ca000000-0000-0000-0000-00000000000a', 'campaign', 'zz C5 empty',         500,  null,         null),
    ('ca00000c-0000-0000-0000-000000000006', 'ca000000-0000-0000-0000-00000000000a', 'campaign', 'zz C6 year minus day',null, '2027-01-01', '2027-12-31'),
    ('ca00000c-0000-0000-0000-000000000007', 'ca000000-0000-0000-0000-00000000000a', 'campaign', 'zz C7 year plus day', null, '2027-01-01', '2028-01-02'),
    ('ca00000c-0000-0000-0000-000000000008', 'ca000000-0000-0000-0000-00000000000a', 'campaign', 'zz C8 year end',      null, '2026-11-01', '2026-12-31'),
    ('ca00000c-0000-0000-0000-000000000009', 'ca000000-0000-0000-0000-00000000000a', 'campaign', 'zz C9 leap',          null, '2028-03-01', '2029-02-28'),
    ('ca00000c-0000-0000-0000-0000000000f1', 'ca000000-0000-0000-0000-00000000000a', 'fund',     'zz F1 fund',          null, null,         null),
    ('ca00000c-0000-0000-0000-0000000000b1', 'ca000000-0000-0000-0000-00000000000b', 'campaign', 'zz CB year end',      null, '2026-11-01', '2026-12-31');

-- ── Gifts ───────────────────────────────────────────────────────────────────
insert into public.donations (id, org_id, donor_id, campaign_id, amount, date, is_anonymous) values
    -- C1 (2026-03-01 .. 2026-03-31)
    ('ca0000e0-0000-0000-0000-000000000101', 'ca000000-0000-0000-0000-00000000000a', 'ca0000d0-0000-0000-0000-000000000001', 'ca00000c-0000-0000-0000-000000000001',  100, '2026-03-01', false), -- start day: in
    ('ca0000e0-0000-0000-0000-000000000102', 'ca000000-0000-0000-0000-00000000000a', 'ca0000d0-0000-0000-0000-000000000002', 'ca00000c-0000-0000-0000-000000000001',  200, '2026-03-31', true),  -- end day: in; largest (tie, lower id)
    ('ca0000e0-0000-0000-0000-000000000103', 'ca000000-0000-0000-0000-00000000000a', 'ca0000d0-0000-0000-0000-000000000001', 'ca00000c-0000-0000-0000-000000000001', 1000, '2026-02-28', false), -- day before: out
    ('ca0000e0-0000-0000-0000-000000000104', 'ca000000-0000-0000-0000-00000000000a', 'ca0000d0-0000-0000-0000-000000000003', 'ca00000c-0000-0000-0000-000000000001', 1000, '2026-04-01', false), -- day after: out
    ('ca0000e0-0000-0000-0000-000000000105', 'ca000000-0000-0000-0000-00000000000a', 'ca0000d0-0000-0000-0000-000000000003', 'ca00000c-0000-0000-0000-000000000001', null, '2026-03-10', false), -- null amount: +0, +1 gift
    ('ca0000e0-0000-0000-0000-000000000106', 'ca000000-0000-0000-0000-00000000000a', 'ca0000d0-0000-0000-0000-000000000004', 'ca00000c-0000-0000-0000-000000000001',  -50, '2026-03-15', false), -- refund: subtracts
    ('ca0000e0-0000-0000-0000-000000000107', 'ca000000-0000-0000-0000-00000000000a', 'ca0000d0-0000-0000-0000-000000000001', 'ca00000c-0000-0000-0000-000000000001',  500, null,         false), -- null date: out
    ('ca0000e0-0000-0000-0000-000000000108', 'ca000000-0000-0000-0000-00000000000a', null,                                   'ca00000c-0000-0000-0000-000000000001',  200, '2026-03-20', false), -- no donor: gift yes, donor no
    ('ca0000e0-0000-0000-0000-000000000109', 'ca000000-0000-0000-0000-00000000000a', 'ca0000d0-0000-0000-0000-000000000005', 'ca00000c-0000-0000-0000-000000000001',  200, '2026-03-31', false), -- same amount and day as 102, higher id
    -- B's gift tagged with A's campaign id: must never count for A
    ('ca0000e0-0000-0000-0000-000000000199', 'ca000000-0000-0000-0000-00000000000b', 'ca0000d0-0000-0000-0000-0000000000b1', 'ca00000c-0000-0000-0000-000000000001', 9999, '2026-03-05', false),
    -- C2 (undated)
    ('ca0000e0-0000-0000-0000-000000000201', 'ca000000-0000-0000-0000-00000000000a', 'ca0000d0-0000-0000-0000-000000000001', 'ca00000c-0000-0000-0000-000000000002',   70, null,         false), -- null date: in
    ('ca0000e0-0000-0000-0000-000000000202', 'ca000000-0000-0000-0000-00000000000a', 'ca0000d0-0000-0000-0000-000000000002', 'ca00000c-0000-0000-0000-000000000002',   30, '2020-01-01', false),
    -- C3 (from 2026-06-01)
    ('ca0000e0-0000-0000-0000-000000000301', 'ca000000-0000-0000-0000-00000000000a', 'ca0000d0-0000-0000-0000-000000000001', 'ca00000c-0000-0000-0000-000000000003',   10, '2026-05-31', false), -- out
    ('ca0000e0-0000-0000-0000-000000000302', 'ca000000-0000-0000-0000-00000000000a', 'ca0000d0-0000-0000-0000-000000000001', 'ca00000c-0000-0000-0000-000000000003',   20, '2026-06-01', false), -- in
    ('ca0000e0-0000-0000-0000-000000000303', 'ca000000-0000-0000-0000-00000000000a', 'ca0000d0-0000-0000-0000-000000000001', 'ca00000c-0000-0000-0000-000000000003',   40, '2030-01-01', false), -- in
    ('ca0000e0-0000-0000-0000-000000000304', 'ca000000-0000-0000-0000-00000000000a', 'ca0000d0-0000-0000-0000-000000000001', 'ca00000c-0000-0000-0000-000000000003',   80, null,         false), -- out
    -- C4 (until 2026-06-30)
    ('ca0000e0-0000-0000-0000-000000000401', 'ca000000-0000-0000-0000-00000000000a', 'ca0000d0-0000-0000-0000-000000000002', 'ca00000c-0000-0000-0000-000000000004',   25, '2026-06-30', false), -- in
    ('ca0000e0-0000-0000-0000-000000000402', 'ca000000-0000-0000-0000-00000000000a', 'ca0000d0-0000-0000-0000-000000000002', 'ca00000c-0000-0000-0000-000000000004',   50, '2026-07-01', false), -- out
    ('ca0000e0-0000-0000-0000-000000000403', 'ca000000-0000-0000-0000-00000000000a', 'ca0000d0-0000-0000-0000-000000000002', 'ca00000c-0000-0000-0000-000000000004',    5, '1990-01-01', false), -- in
    ('ca0000e0-0000-0000-0000-000000000404', 'ca000000-0000-0000-0000-00000000000a', 'ca0000d0-0000-0000-0000-000000000002', 'ca00000c-0000-0000-0000-000000000004',   15, null,         false), -- out
    -- Prior-year list for C8 (2026-11-01 .. 2026-12-31 -> last year 2025-11-01 .. 2025-12-31). Any campaign or none.
    ('ca0000e0-0000-0000-0000-000000000801', 'ca000000-0000-0000-0000-00000000000a', 'ca0000d0-0000-0000-0000-000000000011', null,                                   100, '2025-11-01', false), -- p1 on prior_from
    ('ca0000e0-0000-0000-0000-000000000802', 'ca000000-0000-0000-0000-00000000000a', 'ca0000d0-0000-0000-0000-000000000011', 'ca00000c-0000-0000-0000-000000000002',  100, '2025-12-01', false), -- p1 tie, later date wins
    ('ca0000e0-0000-0000-0000-000000000803', 'ca000000-0000-0000-0000-00000000000a', 'ca0000d0-0000-0000-0000-000000000012', null,                                    50, '2025-12-31', false), -- p2 on prior_to
    ('ca0000e0-0000-0000-0000-000000000804', 'ca000000-0000-0000-0000-00000000000a', 'ca0000d0-0000-0000-0000-000000000013', null,                                   400, '2025-10-31', false), -- p3 out
    ('ca0000e0-0000-0000-0000-000000000805', 'ca000000-0000-0000-0000-00000000000a', 'ca0000d0-0000-0000-0000-000000000014', null,                                   400, '2026-01-01', false), -- p4 out
    ('ca0000e0-0000-0000-0000-000000000806', 'ca000000-0000-0000-0000-00000000000a', 'ca0000d0-0000-0000-0000-000000000015', null,                                   500, '2025-11-15', false), -- p5 in window...
    ('ca0000e0-0000-0000-0000-000000000807', 'ca000000-0000-0000-0000-00000000000a', 'ca0000d0-0000-0000-0000-000000000015', null,                                     1, '2026-11-01', false), -- ...but $1 on starts_on: out
    ('ca0000e0-0000-0000-0000-000000000808', 'ca000000-0000-0000-0000-00000000000a', 'ca0000d0-0000-0000-0000-000000000016', null,                                   300, '2025-11-20', false), -- p6 in window
    ('ca0000e0-0000-0000-0000-000000000809', 'ca000000-0000-0000-0000-00000000000a', 'ca0000d0-0000-0000-0000-000000000016', null,                                     0, '2026-11-05', false), -- p6 $0 since: stays
    ('ca0000e0-0000-0000-0000-000000000810', 'ca000000-0000-0000-0000-00000000000a', 'ca0000d0-0000-0000-0000-000000000016', null,                                  null, '2026-11-06', false), -- p6 null since: stays
    ('ca0000e0-0000-0000-0000-000000000811', 'ca000000-0000-0000-0000-00000000000a', 'ca0000d0-0000-0000-0000-0000000000b1', null,                                   999, '2025-11-10', false), -- A's gift pointing at B's person: out
    ('ca0000e0-0000-0000-0000-000000000812', 'ca000000-0000-0000-0000-00000000000b', 'ca0000d0-0000-0000-0000-0000000000b1', null,                                   777, '2025-11-10', false), -- B's person in B: out of A's list
    -- Leap: C9 2028-03-01 .. 2029-02-28 -> last year 2027-03-01 .. 2028-02-29
    ('ca0000e0-0000-0000-0000-000000000901', 'ca000000-0000-0000-0000-00000000000a', 'ca0000d0-0000-0000-0000-000000000017', null,                                    60, '2028-02-29', false);

-- ── campaign_totals ─────────────────────────────────────────────────────────
do $$
declare
    a uuid := 'ca000000-0000-0000-0000-00000000000a';
    r record;
    direct numeric;
begin
    select * into r from public.campaign_totals(a) where campaign_id = 'ca00000c-0000-0000-0000-000000000001';
    select coalesce(sum(d.amount), 0) into direct
    from public.donations d
    where d.campaign_id = 'ca00000c-0000-0000-0000-000000000001' and d.org_id = a
      and d.date >= '2026-03-01' and d.date <= '2026-03-31';
    assert r.raised = direct, format('C1 raised %s should equal direct sum %s', r.raised, direct);
    assert r.raised = 650, format('C1 raised should be 650 (start and end day in, day before/after out, null date out, refund subtracted, B gift ignored), got %s', r.raised);
    assert r.gift_count = 6, format('C1 gift_count should be 6 (null amount and no-donor gift count), got %s', r.gift_count);
    assert r.donor_count = 5, format('C1 donor_count should be 5 (no-donor gift not counted), got %s', r.donor_count);
    assert r.largest_amount = 200, format('C1 largest_amount should be 200, got %s', r.largest_amount);
    assert r.largest_date = '2026-03-31', format('C1 largest tie-break by later date failed, got %s', r.largest_date);
    assert r.largest_donor_id = 'ca0000d0-0000-0000-0000-000000000002', format('C1 largest tie-break by id failed, got %s', r.largest_donor_id);
    assert r.largest_is_anonymous, 'C1 largest_is_anonymous should be true';
    assert r.first_gift_on = '2026-03-01' and r.last_gift_on = '2026-03-31', format('C1 first/last should be 2026-03-01/2026-03-31, got %s/%s', r.first_gift_on, r.last_gift_on);

    select * into r from public.campaign_totals(a) where campaign_id = 'ca00000c-0000-0000-0000-000000000002';
    -- 70 (no date) + 30 + p1's 100 (gift 802, tagged C2 to prove the prior-year list ignores campaign).
    assert r.raised = 200 and r.gift_count = 3, format('C2 (undated) should include the null-date gift: raised %s gifts %s', r.raised, r.gift_count);

    select * into r from public.campaign_totals(a) where campaign_id = 'ca00000c-0000-0000-0000-000000000003';
    assert r.raised = 60 and r.gift_count = 2, format('C3 (start only) should be 60 over 2 gifts, got %s over %s', r.raised, r.gift_count);

    select * into r from public.campaign_totals(a) where campaign_id = 'ca00000c-0000-0000-0000-000000000004';
    assert r.raised = 30 and r.gift_count = 2, format('C4 (end only) should be 30 over 2 gifts, got %s over %s', r.raised, r.gift_count);

    select * into r from public.campaign_totals(a) where campaign_id = 'ca00000c-0000-0000-0000-000000000005';
    assert found, 'C5 (no gifts) should still return a row';
    assert r.raised = 0 and r.gift_count = 0 and r.donor_count = 0, format('C5 should be 0/0/0, got %s/%s/%s', r.raised, r.gift_count, r.donor_count);
    assert r.largest_amount is null and r.largest_donor_id is null and r.largest_date is null and r.largest_is_anonymous is null
       and r.first_gift_on is null and r.last_gift_on is null, 'C5 largest and first/last should be null';

    assert (select count(*) from public.campaign_totals(a)) = 9, 'campaign_totals(A) should return one row per A campaign label (9)';
    assert not exists (select 1 from public.campaign_totals(a) where campaign_id = 'ca00000c-0000-0000-0000-0000000000b1'), 'campaign_totals(A) must not include B''s label';
    assert not exists (select 1 from public.campaign_totals(a) where campaign_id = 'ca00000c-0000-0000-0000-0000000000f1'), 'campaign_totals(A) must not include a fund label';
    assert (select count(*) from public.campaign_totals(a) where campaign_id = 'ca00000c-0000-0000-0000-000000000001') = 1, 'C1 appears once';
end $$;

-- ── campaign_daily_totals ───────────────────────────────────────────────────
do $$
declare
    a uuid := 'ca000000-0000-0000-0000-00000000000a';
    c1 uuid := 'ca00000c-0000-0000-0000-000000000001';
    total numeric;
    gifts bigint;
    raised numeric;
    gc bigint;
begin
    select sum(t.amount), sum(t.gifts) into total, gifts from public.campaign_daily_totals(a, c1) t;
    select t.raised, t.gift_count into raised, gc from public.campaign_totals(a) t where t.campaign_id = c1;
    assert total = raised, format('daily totals %s should add up to raised %s', total, raised);
    assert gifts = gc, format('daily gift counts %s should add up to gift_count %s', gifts, gc);
    assert not exists (select 1 from public.campaign_daily_totals(a, c1) t where t.day is null), 'no null day';
    assert (select count(*) from public.campaign_daily_totals(a, c1)) = 5, 'C1 has gifts on 5 distinct days';
    assert (select t.amount from public.campaign_daily_totals(a, c1) t where t.day = '2026-03-31') = 400, '2026-03-31 should total 400';
    assert (select t.gifts from public.campaign_daily_totals(a, c1) t where t.day = '2026-03-10') = 1
       and (select t.amount from public.campaign_daily_totals(a, c1) t where t.day = '2026-03-10') = 0, 'null-amount day counts 1 gift and 0';
    -- Undated campaign: the null-date gift is left out of the daily rows.
    assert (select coalesce(sum(t.amount), 0) from public.campaign_daily_totals(a, 'ca00000c-0000-0000-0000-000000000002') t) = 130,
        'C2 daily rows leave out the null-date gift';
end $$;

-- ── Organisation safety and wrong label type ────────────────────────────────
do $$
declare
    a uuid := 'ca000000-0000-0000-0000-00000000000a';
    b uuid := 'ca000000-0000-0000-0000-00000000000b';
    cb uuid := 'ca00000c-0000-0000-0000-0000000000b1';
    f1 uuid := 'ca00000c-0000-0000-0000-0000000000f1';
begin
    -- Sanity: B's campaign does produce rows when asked by B.
    assert (select count(*) from public.campaign_prior_year_people(b, cb, 50, 0)) = 1, 'B''s own prior-year list should have its one person';
    assert (select count(*) from public.campaign_totals(b)) = 1, 'campaign_totals(B) has one label';

    assert (select count(*) from public.campaign_totals(a) where campaign_id = cb) = 0, 'campaign_totals(A) excludes B''s campaign';
    assert (select count(*) from public.campaign_daily_totals(a, cb)) = 0, 'campaign_daily_totals(A, B campaign) returns nothing';
    assert (select count(*) from public.campaign_prior_year_people(a, cb, 50, 0)) = 0, 'campaign_prior_year_people(A, B campaign) returns nothing';
    assert (select count(*) from public.campaign_daily_totals(b, 'ca00000c-0000-0000-0000-000000000001')) = 0,
        'campaign_daily_totals(B, A campaign) returns nothing even though B has a gift tagged with it';

    assert (select count(*) from public.campaign_daily_totals(a, f1)) = 0, 'fund label as campaign: daily returns nothing';
    assert (select count(*) from public.campaign_prior_year_people(a, f1, 50, 0)) = 0, 'fund label as campaign: prior-year returns nothing';
end $$;

-- ── Prior-year list ─────────────────────────────────────────────────────────
do $$
declare
    a uuid := 'ca000000-0000-0000-0000-00000000000a';
    c8 uuid := 'ca00000c-0000-0000-0000-000000000008';
    r record;
    ids uuid[];
    direct_count bigint;
    direct_total numeric;
begin
    select array_agg(p.donor_id order by p.donor_id) into ids from public.campaign_prior_year_people(a, c8, 200, 0) p;
    assert ids = array[
        'ca0000d0-0000-0000-0000-000000000011',
        'ca0000d0-0000-0000-0000-000000000012',
        'ca0000d0-0000-0000-0000-000000000016'
    ]::uuid[], format('C8 prior-year people should be p1, p2, p6; got %s', ids);

    select * into r from public.campaign_prior_year_people(a, c8, 200, 0) p limit 1;
    assert r.prior_from = '2025-11-01' and r.prior_to = '2025-12-31', format('C8 prior window should be 2025-11-01..2025-12-31, got %s..%s', r.prior_from, r.prior_to);

    select * into r from public.campaign_prior_year_people(a, c8, 200, 0) p where p.donor_id = 'ca0000d0-0000-0000-0000-000000000011';
    assert r.prior_total = 200 and r.prior_gifts = 2, format('p1 should have 200 over 2 gifts, got %s over %s', r.prior_total, r.prior_gifts);
    assert r.largest_amount = 100 and r.largest_date = '2025-12-01', format('p1 largest tie-break should pick the later date, got %s on %s', r.largest_amount, r.largest_date);

    -- Direct query of the same rule.
    with w as (
        select d.donor_id, d.amount from public.donations d
        join public.donors p on p.id = d.donor_id and p.org_id = a
        where d.org_id = a and d.amount > 0 and d.date between '2025-11-01' and '2025-12-31'
          and not exists (select 1 from public.donations x where x.org_id = a and x.donor_id = d.donor_id and x.amount > 0 and x.date >= '2026-11-01')
    )
    select count(distinct donor_id), sum(amount) into direct_count, direct_total from w;

    select * into r from public.campaign_prior_year_people(a, c8, 200, 0) p limit 1;
    assert r.people_count = direct_count and r.people_total = direct_total,
        format('full list people_count/total %s/%s should equal direct %s/%s', r.people_count, r.people_total, direct_count, direct_total);
    assert direct_count = 3 and direct_total = 550, format('direct should be 3 people, 550; got %s, %s', direct_count, direct_total);

    assert (select count(*) from public.campaign_prior_year_people(a, c8, 2, 0)) = 2, 'page 1 with limit 2 has 2 rows';
    assert not exists (
        select 1 from public.campaign_prior_year_people(a, c8, 2, 0) p
        where p.people_count <> direct_count or p.people_total <> direct_total
    ), 'page 1 carries the whole-list people_count and people_total';
    assert (select array_agg(p.donor_id order by p.prior_total desc, p.donor_id) from public.campaign_prior_year_people(a, c8, 2, 0) p)
         = array['ca0000d0-0000-0000-0000-000000000016', 'ca0000d0-0000-0000-0000-000000000011']::uuid[],
        'page 1 is ordered by prior_total desc';
    assert (select count(*) from public.campaign_prior_year_people(a, c8, 2, 2)) = 1, 'page 2 has the remaining row';
    assert (select count(*) from public.campaign_prior_year_people(a, c8, null, null)) = 3, 'null limit/offset default to 50/0';
    assert (select count(*) from public.campaign_prior_year_people(a, c8, 0, -5)) = 1, 'limit is at least 1, offset at least 0';

    -- Length rule.
    assert (select count(*) from public.campaign_prior_year_people(a, 'ca00000c-0000-0000-0000-000000000006', 200, 0)) > 0,
        'a campaign of a year minus a day is allowed';
    assert (select count(*) from public.campaign_prior_year_people(a, 'ca00000c-0000-0000-0000-000000000007', 200, 0)) = 0,
        'a campaign of a year plus a day returns nothing';
    assert (select count(*) from public.campaign_prior_year_people(a, 'ca00000c-0000-0000-0000-000000000003', 200, 0)) = 0,
        'a campaign with only a start date returns nothing';
    assert (select count(*) from public.campaign_prior_year_people(a, 'ca00000c-0000-0000-0000-000000000002', 200, 0)) = 0,
        'an undated campaign returns nothing';

    -- Leap year.
    select * into r from public.campaign_prior_year_people(a, 'ca00000c-0000-0000-0000-000000000009', 200, 0) p
    where p.donor_id = 'ca0000d0-0000-0000-0000-000000000017';
    assert found, 'p7 who gave on 2028-02-29 is in the leap campaign''s list';
    assert r.prior_from = '2027-03-01' and r.prior_to = '2028-02-29', format('leap prior window should be 2027-03-01..2028-02-29, got %s..%s', r.prior_from, r.prior_to);
end $$;

-- ── Checks on the label ─────────────────────────────────────────────────────
do $$
declare
    failed boolean;
begin
    failed := false;
    begin
        update public.org_donation_options set goal_amount = 0 where id = 'ca00000c-0000-0000-0000-000000000001';
    exception when check_violation then failed := true;
    end;
    assert failed, 'goal_amount = 0 should fail with check_violation';

    failed := false;
    begin
        update public.org_donation_options set ends_on = '2026-02-01' where id = 'ca00000c-0000-0000-0000-000000000001';
    exception when check_violation then failed := true;
    end;
    assert failed, 'ends_on before starts_on should fail with check_violation';

    failed := false;
    begin
        update public.org_donation_options set goal_amount = 100 where id = 'ca00000c-0000-0000-0000-0000000000f1';
    exception when check_violation then failed := true;
    end;
    assert failed, 'a goal on a fund label should fail with check_violation';

    failed := false;
    begin
        update public.org_donation_options set starts_on = '2026-01-01' where id = 'ca00000c-0000-0000-0000-0000000000f1';
    exception when check_violation then failed := true;
    end;
    assert failed, 'dates on a fund label should fail with check_violation';

    -- Same day start and end is allowed.
    update public.org_donation_options set starts_on = '2026-03-31' where id = 'ca00000c-0000-0000-0000-000000000001';
    update public.org_donation_options set starts_on = '2026-03-01' where id = 'ca00000c-0000-0000-0000-000000000001';
end $$;

-- ── Privileges ──────────────────────────────────────────────────────────────
do $$
declare
    sig text;
begin
    foreach sig in array array[
        'public.campaign_totals(uuid)',
        'public.campaign_daily_totals(uuid, uuid)',
        'public.campaign_prior_year_people(uuid, uuid, integer, integer)'
    ] loop
        assert not has_function_privilege('anon', sig, 'execute'), format('anon must not execute %s', sig);
        assert not has_function_privilege('authenticated', sig, 'execute'), format('authenticated must not execute %s', sig);
        assert has_function_privilege('service_role', sig, 'execute'), format('service_role must execute %s', sig);
    end loop;
end $$;

select 'campaign goals rehearsal: all checks passed' as result;

rollback;
