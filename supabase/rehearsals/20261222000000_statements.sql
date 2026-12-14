-- Rehearsal for 20261222000000_statements.sql (local database only).
--
-- Run after the migration:
--   psql "postgresql://postgres:postgres@127.0.0.1:55322/postgres" -v ON_ERROR_STOP=1 \
--     -f supabase/rehearsals/20261222000000_statements.sql
-- and run the two older mailing rehearsals again, unchanged (group email must
-- behave exactly as before):
--   supabase/rehearsals/20261209000000_mailings.sql
--   supabase/rehearsals/20261218000000_mailing_month_lock.sql
--
-- Everything happens inside one transaction that is rolled back, so nothing is
-- left behind. Any failed check stops the script with its message.
--
-- Fixed ids (easy to spot):
--   organisations  A = ee220000-0000-0000-0000-00000000000a, B = ...0b
--   people         ee22d000-0000-0000-0000-0000000000NN  (A: 01..08, B: 21)
--   funds          ee22f000-0000-0000-0000-0000000000NN

begin;

insert into public.organizations (id, name) values
    ('ee220000-0000-0000-0000-00000000000a', 'zz statements rehearsal A'),
    ('ee220000-0000-0000-0000-00000000000b', 'zz statements rehearsal B');

insert into public.org_donation_options (id, org_id, type, name) values
    ('ee22f000-0000-0000-0000-000000000001', 'ee220000-0000-0000-0000-00000000000a', 'fund', 'Building'),
    ('ee22f000-0000-0000-0000-000000000002', 'ee220000-0000-0000-0000-00000000000b', 'fund', 'B only fund');

-- People. 01 Ann and 02 Bob share an address; 03 Cara gave only through a
-- donor-advised fund; 04 Dee unsubscribed; 05 Eli bounced; 06 Fay gave nothing
-- in the year; 07 Gus has a mailing address; 08 Hal for the limits.
insert into public.donors (id, org_id, display_name, first_name, email,
                           billing_address, city, state, zip,
                           mailing_address, mailing_city, mailing_state, mailing_zip) values
    ('ee22d000-0000-0000-0000-000000000001', 'ee220000-0000-0000-0000-00000000000a', 'Zz Ann Able', 'Ann', 'home@zz22.test', '1 Elm St', 'Fargo', 'ND', '58102', null, null, null, null),
    ('ee22d000-0000-0000-0000-000000000002', 'ee220000-0000-0000-0000-00000000000a', 'Zz Bob Able', 'Bob', 'Home@zz22.test', '1 Elm St', 'Fargo', 'ND', '58102', null, null, null, null),
    ('ee22d000-0000-0000-0000-000000000003', 'ee220000-0000-0000-0000-00000000000a', 'Zz Cara Daf', 'Cara', 'cara@zz22.test', null, null, null, null, null, null, null, null),
    ('ee22d000-0000-0000-0000-000000000004', 'ee220000-0000-0000-0000-00000000000a', 'Zz Dee Unsub', 'Dee', 'dee@zz22.test', null, null, null, null, null, null, null, null),
    ('ee22d000-0000-0000-0000-000000000005', 'ee220000-0000-0000-0000-00000000000a', 'Zz Eli Bounce', 'Eli', 'eli@zz22.test', null, null, null, null, null, null, null, null),
    ('ee22d000-0000-0000-0000-000000000006', 'ee220000-0000-0000-0000-00000000000a', 'Zz Fay None', 'Fay', 'fay@zz22.test', null, null, null, null, null, null, null, null),
    ('ee22d000-0000-0000-0000-000000000007', 'ee220000-0000-0000-0000-00000000000a', 'Zz Gus Post', 'Gus', 'gus@zz22.test', '9 Old Rd', 'Minot', 'ND', '58701', 'PO Box 7', 'Bismarck', 'ND', '58501'),
    ('ee22d000-0000-0000-0000-000000000008', 'ee220000-0000-0000-0000-00000000000a', 'Zz Hal Limit', 'Hal', 'hal@zz22.test', null, null, null, null, null, null, null, null),
    ('ee22d000-0000-0000-0000-000000000021', 'ee220000-0000-0000-0000-00000000000b', 'Zz Other Org', 'Other', 'other@zz22.test', null, null, null, null, null, null, null, null);

-- Gifts. Year under test: 2031 (far from any real data).
insert into public.donations (org_id, donor_id, amount, date, payment_method, fund_id) values
    -- Ann: three direct gifts in the year (both ends count), one refund, one the year before, one with no amount, one with no date.
    ('ee220000-0000-0000-0000-00000000000a', 'ee22d000-0000-0000-0000-000000000001', 100.00, '2031-01-01', 'check', 'ee22f000-0000-0000-0000-000000000001'),
    ('ee220000-0000-0000-0000-00000000000a', 'ee22d000-0000-0000-0000-000000000001', 50.50, '2031-06-15', 'cash', null),
    ('ee220000-0000-0000-0000-00000000000a', 'ee22d000-0000-0000-0000-000000000001', 25.00, '2031-12-31', 'online', null),
    ('ee220000-0000-0000-0000-00000000000a', 'ee22d000-0000-0000-0000-000000000001', -10.00, '2031-07-01', 'check', null),
    ('ee220000-0000-0000-0000-00000000000a', 'ee22d000-0000-0000-0000-000000000001', 999.00, '2030-12-31', 'check', null),
    ('ee220000-0000-0000-0000-00000000000a', 'ee22d000-0000-0000-0000-000000000001', 999.00, '2032-01-01', 'check', null),
    ('ee220000-0000-0000-0000-00000000000a', 'ee22d000-0000-0000-0000-000000000001', null, '2031-03-03', 'check', null),
    ('ee220000-0000-0000-0000-00000000000a', 'ee22d000-0000-0000-0000-000000000001', 999.00, null, 'check', null),
    -- Ann also gave through a donor-advised fund, and a gift tagged with the other organisation's fund (its name must not show).
    ('ee220000-0000-0000-0000-00000000000a', 'ee22d000-0000-0000-0000-000000000001', 500.00, '2031-05-05', 'daf', null),
    ('ee220000-0000-0000-0000-00000000000a', 'ee22d000-0000-0000-0000-000000000001', 1.00, '2031-02-02', 'check', 'ee22f000-0000-0000-0000-000000000002'),
    -- Bob, Dee, Eli, Gus, Hal: one direct gift each.
    ('ee220000-0000-0000-0000-00000000000a', 'ee22d000-0000-0000-0000-000000000002', 20.00, '2031-04-04', 'check', null),
    ('ee220000-0000-0000-0000-00000000000a', 'ee22d000-0000-0000-0000-000000000004', 30.00, '2031-04-04', 'check', null),
    ('ee220000-0000-0000-0000-00000000000a', 'ee22d000-0000-0000-0000-000000000005', 40.00, '2031-04-04', 'check', null),
    ('ee220000-0000-0000-0000-00000000000a', 'ee22d000-0000-0000-0000-000000000007', 60.00, '2031-04-04', 'check', null),
    ('ee220000-0000-0000-0000-00000000000a', 'ee22d000-0000-0000-0000-000000000008', 70.00, '2031-04-04', 'check', null),
    -- Cara: donor-advised fund only.
    ('ee220000-0000-0000-0000-00000000000a', 'ee22d000-0000-0000-0000-000000000003', 2500.00, '2031-11-11', 'daf', 'ee22f000-0000-0000-0000-000000000001'),
    -- Fay: only the year before.
    ('ee220000-0000-0000-0000-00000000000a', 'ee22d000-0000-0000-0000-000000000006', 80.00, '2030-08-08', 'check', null),
    -- The other organisation's person.
    ('ee220000-0000-0000-0000-00000000000b', 'ee22d000-0000-0000-0000-000000000021', 77.00, '2031-04-04', 'check', 'ee22f000-0000-0000-0000-000000000002');

insert into public.mailing_opt_outs (org_id, email_key, reason) values
    ('ee220000-0000-0000-0000-00000000000a', 'dee@zz22.test', 'unsubscribed'),
    ('ee220000-0000-0000-0000-00000000000a', 'eli@zz22.test', 'bounced');

-- One recipient: an address and the people at it.
create function pg_temp.person(email text, name text, variadic ids uuid[]) returns jsonb language sql as $$
    select jsonb_build_object(
        'email', email, 'name', name, 'first_name', split_part(name, ' ', 2),
        'donor_ids', to_jsonb(ids),
        'token', rpad('zz22-' || regexp_replace(email, '[^A-Za-z0-9]', '-', 'g') || '-' || substr(gen_random_uuid()::text, 1, 8), 43, 'x'))
$$;

create function pg_temp.queue(org uuid, yr integer, people jsonb, second uuid[], per_email integer, per_month integer,
                              out mailing_id uuid, out code integer)
language sql as $$
    select q.mailing_id, q.code
    from public.queue_statements(
        org, null, yr,
        jsonb_build_object('subject', 'Your ' || yr || ' giving statement from zz', 'note', '  Thank you.  ',
                           'tax_id', '12-3456789', 'tax_wording', ''),
        '{"left_out": {}, "from_name": "zz", "from_email": "zz@mail.example.test"}'::jsonb,
        people, second, per_email, per_month) q
$$;

create function pg_temp.emails_of(org uuid) returns bigint language sql as $$
    select count(*) from public.mailings m where m.org_id = org
$$;

-- ── Access ─────────────────────────────────────────────────────────────────
do $$
declare
    sig text;
begin
    assert (select relrowsecurity from pg_class where oid = 'public.mailing_statements'::regclass), 'row-level security is off';
    assert (select count(*) from pg_policies where schemaname = 'public' and tablename = 'mailing_statements') = 0, 'the table has a policy';
    assert not has_table_privilege('anon', 'public.mailing_statements', 'select'), 'anon can read the table';
    assert not has_table_privilege('authenticated', 'public.mailing_statements', 'select'), 'authenticated can read the table';
    assert has_table_privilege('service_role', 'public.mailing_statements', 'select'), 'the service role cannot read the table';
    foreach sig in array array[
        'public.statement_totals(uuid, integer)',
        'public.statement_gifts(uuid, integer, uuid[])',
        'public.statement_sections(uuid, integer, uuid[])',
        'public.statement_sent(uuid, integer)',
        'public.queue_statements(uuid, uuid, integer, jsonb, jsonb, jsonb, uuid[], integer, integer)',
        'public.claim_mailing_batch(uuid, uuid, integer)'
    ] loop
        assert not has_function_privilege('anon', sig, 'execute'), format('anon can run %s', sig);
        assert not has_function_privilege('authenticated', sig, 'execute'), format('authenticated can run %s', sig);
        assert has_function_privilege('service_role', sig, 'execute'), format('the service role cannot run %s', sig);
    end loop;
end $$;

-- ── What each person gave ──────────────────────────────────────────────────
do $$
declare
    a constant uuid := 'ee220000-0000-0000-0000-00000000000a';
    b constant uuid := 'ee220000-0000-0000-0000-00000000000b';
    ann constant uuid := 'ee22d000-0000-0000-0000-000000000001';
    bob constant uuid := 'ee22d000-0000-0000-0000-000000000002';
    cara constant uuid := 'ee22d000-0000-0000-0000-000000000003';
    fay constant uuid := 'ee22d000-0000-0000-0000-000000000006';
    gus constant uuid := 'ee22d000-0000-0000-0000-000000000007';
    other constant uuid := 'ee22d000-0000-0000-0000-000000000021';
    t record;
    s jsonb;
begin
    -- Ann: 100 + 50.50 + 25 - 10 + 1 = 166.50 over five gifts; the fund gift is apart.
    select * into t from public.statement_totals(a, 2031) where donor_id = ann;
    assert t.direct_total = 166.50, format('Ann direct total: %s', t.direct_total);
    assert t.direct_count = 5, format('Ann direct count: %s', t.direct_count);
    assert t.daf_total = 500.00 and t.daf_count = 1, 'Ann donor-advised fund gift';

    -- Cara: donor-advised fund only, and still listed.
    select * into t from public.statement_totals(a, 2031) where donor_id = cara;
    assert t.direct_total = 0 and t.direct_count = 0, 'Cara has no direct gifts';
    assert t.daf_total = 2500.00 and t.daf_count = 1, 'Cara donor-advised fund total';

    assert not exists (select 1 from public.statement_totals(a, 2031) where donor_id = fay), 'Fay gave nothing in 2031';
    assert (select count(*) from public.statement_totals(a, 2031)) = 7, 'seven people of A gave in 2031';
    assert not exists (select 1 from public.statement_totals(a, 2031) where donor_id = other), 'B''s person in A''s totals';
    assert (select count(*) from public.statement_totals(b, 2031)) = 1, 'B has one giver';
    assert (select count(*) from public.statement_totals(a, 2029)) = 0, 'nobody gave in 2029';

    -- The gifts behind the totals, in date order; a fund of another organisation shows no name.
    assert (select count(*) from public.statement_gifts(a, 2031, array[ann])) = 6, 'Ann has six gifts in the year';
    assert (select array_agg(g.gift_date order by g.gift_date, g.gift_id)
            from public.statement_gifts(a, 2031, array[ann]) g)
           = array['2031-01-01', '2031-02-02', '2031-05-05', '2031-06-15', '2031-07-01', '2031-12-31']::date[], 'Ann''s gift dates';
    assert (select g.fund from public.statement_gifts(a, 2031, array[ann]) g where g.gift_date = '2031-01-01') = 'Building', 'fund name';
    assert (select g.fund from public.statement_gifts(a, 2031, array[ann]) g where g.gift_date = '2031-02-02') is null, 'another organisation''s fund name shown';
    assert (select count(*) from public.statement_gifts(a, 2031, array[other])) = 0, 'B''s gifts read as A';
    assert (select count(*) from public.statement_gifts(b, 2031, array[ann])) = 0, 'A''s gifts read as B';

    -- The statement itself.
    s := public.statement_sections(a, 2031, array[ann, bob, fay, other]);
    assert jsonb_array_length(s) = 2, format('two sections (Ann, Bob), got %s', jsonb_array_length(s));
    assert s->0->>'name' = 'Zz Ann Able' and s->1->>'name' = 'Zz Bob Able', 'sections are by name';
    assert (s->0->>'total')::numeric = 166.50, 'Ann section total';
    assert (s->0->>'dafTotal')::numeric = 500.00, 'Ann section fund total';
    assert jsonb_array_length(s->0->'gifts') = 5 and jsonb_array_length(s->0->'dafGifts') = 1, 'Ann section gift lists';
    assert s->0->'gifts'->0 = '{"date": "2031-01-01", "amount": 100.00, "fund": "Building"}'::jsonb, format('first gift: %s', s->0->'gifts'->0);
    assert s->0->'address' = '{"street": "1 Elm St", "city": "Fargo", "state": "ND", "zip": "58102"}'::jsonb, 'billing address';
    assert (select sum((g->>'amount')::numeric) from jsonb_array_elements(s->0->'gifts') g) = (s->0->>'total')::numeric, 'the total is the sum of the gifts listed';

    s := public.statement_sections(a, 2031, array[gus]);
    assert s->0->'address'->>'street' = 'PO Box 7' and s->0->'address'->>'city' = 'Bismarck', 'the mailing address comes first';

    s := public.statement_sections(a, 2031, array[cara]);
    assert jsonb_array_length(s->0->'gifts') = 0 and (s->0->>'total')::numeric = 0, 'Cara has no direct gifts listed';
    assert jsonb_array_length(s->0->'dafGifts') = 1 and (s->0->>'dafTotal')::numeric = 2500.00, 'Cara''s fund gift is listed apart';

    assert public.statement_sections(b, 2031, array[ann]) = '[]'::jsonb, 'A''s person stated for B';
    assert public.statement_sections(a, 2031, '{}'::uuid[]) = '[]'::jsonb, 'nobody asked for';

    raise notice 'statements rehearsal: totals, gifts and sections passed';
end $$;

-- ── Starting a send ────────────────────────────────────────────────────────
do $$
declare
    a constant uuid := 'ee220000-0000-0000-0000-00000000000a';
    b constant uuid := 'ee220000-0000-0000-0000-00000000000b';
    ann constant uuid := 'ee22d000-0000-0000-0000-000000000001';
    bob constant uuid := 'ee22d000-0000-0000-0000-000000000002';
    cara constant uuid := 'ee22d000-0000-0000-0000-000000000003';
    dee constant uuid := 'ee22d000-0000-0000-0000-000000000004';
    eli constant uuid := 'ee22d000-0000-0000-0000-000000000005';
    fay constant uuid := 'ee22d000-0000-0000-0000-000000000006';
    gus constant uuid := 'ee22d000-0000-0000-0000-000000000007';
    hal constant uuid := 'ee22d000-0000-0000-0000-000000000008';
    other constant uuid := 'ee22d000-0000-0000-0000-000000000021';
    q record;
    m uuid;
    m2 uuid;
    g uuid;
    r record;
    n integer;
    before bigint;
begin
    -- Refusals write nothing.
    before := pg_temp.emails_of(a);

    q := pg_temp.queue(a, 2031, '[]'::jsonb, null, 50, 100);
    assert q.mailing_id is null and q.code = 0, format('nobody to send to should be 0, got %s', q.code);

    q := pg_temp.queue(a, 2031, jsonb_build_array(pg_temp.person('gus@zz22.test', 'Zz Gus Post', gus), pg_temp.person('hal@zz22.test', 'Zz Hal Limit', hal)), null, 1, 100);
    assert q.mailing_id is null and q.code = -4, format('two with a limit of one should be -4, got %s', q.code);

    q := pg_temp.queue(a, 2031, jsonb_build_array(pg_temp.person('gus@zz22.test', 'Zz Gus Post', gus), pg_temp.person('hal@zz22.test', 'Zz Hal Limit', hal)), null, 50, 1);
    assert q.mailing_id is null and q.code = -3, format('over the month should be -3, got %s', q.code);

    -- Someone with no gift in the year: the whole send is refused, even with others who have one.
    q := pg_temp.queue(a, 2031, jsonb_build_array(pg_temp.person('gus@zz22.test', 'Zz Gus Post', gus), pg_temp.person('fay@zz22.test', 'Zz Fay None', fay)), null, 50, 100);
    assert q.mailing_id is null and q.code = -7, format('nothing to state should be -7, got %s', q.code);

    -- Another organisation's person has no gift here either.
    q := pg_temp.queue(a, 2031, jsonb_build_array(pg_temp.person('other@zz22.test', 'Zz Other Org', other)), null, 50, 100);
    assert q.mailing_id is null and q.code = -7, format('another organisation''s person should be -7, got %s', q.code);

    assert pg_temp.emails_of(a) = before, 'a refused send left an email behind';
    assert (select count(*) from public.mailing_statements where org_id = a) = 0, 'a refused send left its mark behind';
    assert (select count(*) from public.mailing_recipients where org_id = a) = 0, 'a refused send left recipients behind';

    -- A real send: the shared address (one email, two sections), Cara, Dee (unsubscribed) and Eli (bounced).
    q := pg_temp.queue(a, 2031, jsonb_build_array(
        pg_temp.person('home@zz22.test', 'Zz Ann Able', ann, bob),
        pg_temp.person('cara@zz22.test', 'Zz Cara Daf', cara),
        pg_temp.person('dee@zz22.test', 'Zz Dee Unsub', dee),
        pg_temp.person('eli@zz22.test', 'Zz Eli Bounce', eli)), null, 50, 100);
    assert q.code = 4 and q.mailing_id is not null, format('four should be queued, got %s', q.code);
    m := q.mailing_id;

    select * into r from public.mailings where id = m;
    assert r.org_id = a and r.status = 'sending' and r.recipient_count = 4, 'the email is sending to four';
    assert r.subject = 'Your 2031 giving statement from zz', 'subject';
    assert r.from_name = 'zz', 'the frozen sender';
    select * into r from public.mailing_statements where mailing_id = m;
    assert r.org_id = a and r.year = 2031, 'the mark';
    assert r.note = 'Thank you.' and r.tax_id = '12-3456789' and r.tax_wording is null, 'the mark keeps the note and tax ID, trimmed';

    select * into r from public.mailing_recipients where mailing_id = m and email_key = 'home@zz22.test';
    assert jsonb_array_length(r.statement->'sections') = 2, 'the shared address has two sections';
    assert r.statement->'sections'->0->>'name' = 'Zz Ann Able' and r.statement->'sections'->1->>'name' = 'Zz Bob Able', 'both people, by name';
    assert (r.statement->'sections'->0->>'total')::numeric = 166.50 and (r.statement->'sections'->1->>'total')::numeric = 20.00, 'each has their own total';
    assert not exists (select 1 from public.mailing_recipients x where x.mailing_id = m and x.statement is null), 'a recipient without a statement';

    -- Frozen: a gift added afterwards does not change what was queued.
    insert into public.donations (org_id, donor_id, amount, date, payment_method) values (a, bob, 5.00, '2031-09-09', 'check');
    assert (select (x.statement->'sections'->1->>'total')::numeric from public.mailing_recipients x where x.mailing_id = m and x.email_key = 'home@zz22.test') = 20.00, 'the frozen statement moved';

    -- While it is running, a second send for the same year is refused; another year is not this one's business.
    q := pg_temp.queue(a, 2031, jsonb_build_array(pg_temp.person('gus@zz22.test', 'Zz Gus Post', gus)), null, 50, 100);
    assert q.mailing_id is null and q.code = -5, format('a running send should be -5, got %s', q.code);

    -- Handing out: the unsubscribed person IS sent their statement; the bounced address is held back.
    select count(*) into n from public.claim_mailing_batch(m, a, 100);
    assert n = 3, format('three should be handed out (Ann and Bob, Cara, Dee), got %s', n);
    assert (select status from public.mailing_recipients where mailing_id = m and email_key = 'dee@zz22.test') = 'sending', 'the unsubscribed person was not handed out';
    assert (select status from public.mailing_recipients where mailing_id = m and email_key = 'eli@zz22.test') = 'failed', 'the bounced address was handed out';
    assert (select count(*) from public.claim_mailing_batch(m, b, 100)) = 0, 'A''s statements claimed as B';

    -- Handed out and not yet confirmed counts as "may have it".
    assert (select unconfirmed from public.statement_sent(a, 2031) where donor_id = dee), 'a handed-out statement should read as not confirmed';

    update public.mailing_recipients set status = 'sent', sent_at = now() where mailing_id = m and status = 'sending';
    assert public.settle_mailing(m, a) = 'flipped', 'the send should finish';

    -- Who has one: both people at the shared address, Cara and Dee. Not Eli (failed).
    assert (select count(*) from public.statement_sent(a, 2031)) = 4, 'four people have their statement';
    assert (select sent_at is not null and not unconfirmed from public.statement_sent(a, 2031) where donor_id = bob), 'Bob has his';
    assert not exists (select 1 from public.statement_sent(a, 2031) where donor_id = eli), 'Eli has none';
    assert (select count(*) from public.statement_sent(a, 2030)) = 0, 'nothing sent for 2030';
    assert (select count(*) from public.statement_sent(b, 2031)) = 0, 'A''s statements read as B';

    -- A second copy only when asked for, and only for the person asked for.
    q := pg_temp.queue(a, 2031, jsonb_build_array(pg_temp.person('cara@zz22.test', 'Zz Cara Daf', cara), pg_temp.person('gus@zz22.test', 'Zz Gus Post', gus)), null, 50, 100);
    assert q.mailing_id is null and q.code = -6, format('an unasked second copy should be -6, got %s', q.code);
    q := pg_temp.queue(a, 2031, jsonb_build_array(pg_temp.person('home@zz22.test', 'Zz Ann Able', ann, bob)), array[ann], 50, 100);
    assert q.mailing_id is null and q.code = -6, format('a second copy for only one of two should be -6, got %s', q.code);
    q := pg_temp.queue(a, 2031, jsonb_build_array(pg_temp.person('cara@zz22.test', 'Zz Cara Daf', cara), pg_temp.person('gus@zz22.test', 'Zz Gus Post', gus)), array[cara], 50, 100);
    assert q.code = 2, format('a chosen second copy should queue 2, got %s', q.code);
    m2 := q.mailing_id;
    -- Eli's failed row does not block a later try.
    update public.mailings set status = 'stopped' where id = m2;
    perform public.settle_mailing(m2, a);
    q := pg_temp.queue(a, 2031, jsonb_build_array(pg_temp.person('eli@zz22.test', 'Zz Eli Bounce', eli)), null, 50, 100);
    assert q.code = 1, format('a failed statement can be tried again, got %s', q.code);
    update public.mailings set status = 'stopped' where id = q.mailing_id;

    -- Another year is its own.
    assert (pg_temp.queue(a, 2030, jsonb_build_array(pg_temp.person('fay@zz22.test', 'Zz Fay None', fay)), null, 50, 100)).code = 1, 'Fay gave in 2030';

    -- The monthly count includes statements: 4 + 2 + 1 + 1 so far.
    assert public.mailing_org_volume(a, date_trunc('month', now())) >= 5, 'statements are counted in the month';

    -- Group email is as before: the unsubscribed address is still left out of a group email.
    insert into public.mailings (org_id, status, subject) values (a, 'draft', 'zz group') returning id into g;
    n := public.queue_mailing_within(g, a, null, '{"left_out": {}}'::jsonb,
        jsonb_build_array(pg_temp.person('dee@zz22.test', 'Zz Dee Unsub', dee), pg_temp.person('hal@zz22.test', 'Zz Hal Limit', hal)),
        (select updated_at from public.mailings where id = g), 50, 100);
    assert n = 2, 'the group email should queue two';
    select count(*) into n from public.claim_mailing_batch(g, a, 100);
    assert n = 1, format('a group email hands out only the one who has not unsubscribed, got %s', n);
    assert (select status || ':' || error from public.mailing_recipients where mailing_id = g and email_key = 'dee@zz22.test')
           = 'failed:Unsubscribed before this was sent.', 'the unsubscribed person in a group email';
    assert (select statement is null from public.mailing_recipients where mailing_id = g and email_key = 'hal@zz22.test'), 'a group email row carries no statement';

    -- The other organisation saw none of it.
    assert (select count(*) from public.mailings where org_id = b) = 0, 'B has an email';
    assert (select count(*) from public.mailing_statements where org_id = b) = 0, 'B has a mark';
    q := pg_temp.queue(b, 2031, jsonb_build_array(pg_temp.person('other@zz22.test', 'Zz Other Org', other)), null, 50, 100);
    assert q.code = 1, 'B can send its own, while A has sent the same year';

    -- Deleting the email takes its mark with it.
    delete from public.mailing_recipients where mailing_id = m2;
    delete from public.mailings where id = m2;
    assert not exists (select 1 from public.mailing_statements where mailing_id = m2), 'the mark outlived its email';

    -- Malformed input is an error, never a quiet success.
    begin
        perform public.queue_statements(a, null, 2031, '{"subject": ""}'::jsonb, '{}'::jsonb, '[]'::jsonb, null, 50, 100);
        raise exception 'an empty subject was accepted';
    exception when raise_exception then
        if sqlerrm not like 'queue_statements: malformed input%' then raise; end if;
    end;
    begin
        perform public.queue_statements(a, null, 1492, '{"subject": "x"}'::jsonb, '{}'::jsonb, '[]'::jsonb, null, 50, 100);
        raise exception 'a year out of range was accepted';
    exception when raise_exception then
        if sqlerrm not like 'queue_statements: year out of range%' then raise; end if;
    end;

    raise notice 'statements rehearsal: all checks passed';
end $$;

rollback;
