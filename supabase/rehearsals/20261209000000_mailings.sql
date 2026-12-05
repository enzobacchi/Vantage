-- Rehearsal for 20261209000000_mailings.sql (local database only).
--
-- Run after the migration:
--   psql "postgresql://postgres:postgres@127.0.0.1:55322/postgres" -v ON_ERROR_STOP=1 \
--     -f supabase/rehearsals/20261209000000_mailings.sql
--
-- Kept outside supabase/tests on purpose: `supabase test db` runs every file
-- there as a pgTAP test, and this is a plain script.
--
-- Everything happens inside one transaction that is rolled back, so nothing is
-- left behind. Any failed check stops the script with its message.
--
-- Organisations: two existing rows of public.organizations are used read-only
-- when the database has them; otherwise two throwaway ones are inserted.
-- Note that now() is fixed for the whole transaction, so "stale" and "old"
-- rows are made by moving claimed_at back, not by waiting.
--
-- Fixed ids (easy to spot):
--   mailings                 3a110000-0000-0000-0000-0000000000NN
--   orgs (only if inserted)  3a11000a-0000-0000-0000-00000000000a / ...0b

begin;

-- ── Two organisations ───────────────────────────────────────────────────────
create temporary table rh_orgs (slot text primary key, id uuid not null) on commit drop;

do $$
begin
    if (select count(*) from public.organizations) >= 2 then
        insert into rh_orgs (slot, id)
        select s.slot, s.id
        from (
            select case row_number() over (order by o.id) when 1 then 'a' else 'b' end as slot, o.id
            from public.organizations o
            order by o.id
            limit 2
        ) s;
    else
        insert into public.organizations (id, name) values
            ('3a11000a-0000-0000-0000-00000000000a', 'zz mailings rehearsal A'),
            ('3a11000a-0000-0000-0000-00000000000b', 'zz mailings rehearsal B');
        insert into rh_orgs values
            ('a', '3a11000a-0000-0000-0000-00000000000a'),
            ('b', '3a11000a-0000-0000-0000-00000000000b');
    end if;
end $$;

-- ── Access: tables, functions, bucket ───────────────────────────────────────
do $$
declare
    t text;
    sig text;
begin
    foreach t in array array[
        'public.mailing_sender_settings',
        'public.mailings',
        'public.mailing_recipients',
        'public.mailing_opt_outs'
    ] loop
        assert to_regclass(t) is not null, format('%s should exist', t);
        assert (select c.relrowsecurity from pg_class c where c.oid = to_regclass(t)), format('%s should have RLS enabled', t);
        assert not exists (
            select 1 from pg_policies p where format('%I.%I', p.schemaname, p.tablename) = t
        ), format('%s should have no policies', t);
        assert not has_table_privilege('anon', t, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER'),
            format('anon must have no privilege on %s', t);
        assert not has_table_privilege('authenticated', t, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER'),
            format('authenticated must have no privilege on %s', t);
        assert has_table_privilege('service_role', t, 'SELECT, INSERT, UPDATE, DELETE'),
            format('service_role must read and write %s', t);
    end loop;

    foreach sig in array array[
        'public.claim_mailing_batch(uuid, uuid, integer)',
        'public.queue_mailing(uuid, uuid, uuid, jsonb, jsonb, timestamp with time zone)',
        'public.mark_mailing_batch(uuid, uuid, uuid, jsonb)',
        'public.mark_mailing_singles(uuid, uuid, uuid, integer)',
        'public.settle_mailing(uuid, uuid)',
        'public.requeue_failed_mailing(uuid, uuid)',
        'public.mailing_recipient_counts(uuid, uuid[])',
        'public.mailing_org_volume(uuid, timestamp with time zone)'
    ] loop
        assert not has_function_privilege('anon', sig, 'execute'), format('anon must not execute %s', sig);
        assert not has_function_privilege('authenticated', sig, 'execute'), format('authenticated must not execute %s', sig);
        assert not has_function_privilege('public', sig, 'execute'), format('PUBLIC must not execute %s', sig);
        assert has_function_privilege('service_role', sig, 'execute'), format('service_role must execute %s', sig);
    end loop;

    assert exists (
        select 1 from storage.buckets b
        where b.id = 'mailing-images' and b.public and b.file_size_limit = 2097152
          and b.allowed_mime_types @> array['image/png', 'image/jpeg', 'image/webp', 'image/gif']
          and cardinality(b.allowed_mime_types) = 4
    ), 'bucket mailing-images should exist, public, 2 MB, four image types';
    assert not exists (
        select 1 from pg_policies p
        where p.schemaname = 'storage' and p.tablename = 'objects'
          and (p.qual ilike '%mailing-images%' or p.with_check ilike '%mailing-images%')
    ), 'no storage.objects policy should mention mailing-images';
end $$;

-- ── Test emails ─────────────────────────────────────────────────────────────
--   01 A sending (5 queued recipients)
--   02 A draft   (1 queued recipient)
--   03 B sending (1 queued, 1 sent this month)
insert into public.mailings (id, org_id, status, subject)
select '3a110000-0000-0000-0000-000000000001'::uuid, id, 'sending', 'zz rehearsal sending' from rh_orgs where slot = 'a'
union all
select '3a110000-0000-0000-0000-000000000002'::uuid, id, 'draft', 'zz rehearsal draft' from rh_orgs where slot = 'a'
union all
select '3a110000-0000-0000-0000-000000000003'::uuid, id, 'sending', 'zz rehearsal B' from rh_orgs where slot = 'b';

create temporary table rh_tok (email text primary key, token text not null) on commit drop;
insert into rh_tok
select e, left(translate(encode(sha256(convert_to('zz-rehearsal:' || e, 'UTF8')), 'base64'), '+/=', '-_'), 43)
from unnest(array['A1@x.test', 'a2@x.test', 'a3@x.test', 'a4@x.test', 'a5@x.test',
                  'd1@x.test', 'b1@x.test', 'b2@x.test', 'dup@x.test', 'cross@x.test']) e;

insert into public.mailing_recipients (mailing_id, org_id, email, email_key, name, unsubscribe_token)
select '3a110000-0000-0000-0000-000000000001', o.id, t.email, lower(t.email), 'zz ' || t.email, t.token
from rh_orgs o, rh_tok t
where o.slot = 'a' and t.email in ('A1@x.test', 'a2@x.test', 'a3@x.test', 'a4@x.test', 'a5@x.test');

insert into public.mailing_recipients (mailing_id, org_id, email, email_key, unsubscribe_token)
select '3a110000-0000-0000-0000-000000000002', o.id, t.email, lower(t.email), t.token
from rh_orgs o, rh_tok t where o.slot = 'a' and t.email = 'd1@x.test';

insert into public.mailing_recipients (mailing_id, org_id, email, email_key, unsubscribe_token, status, sent_at)
select '3a110000-0000-0000-0000-000000000003', o.id, t.email, lower(t.email), t.token,
       case t.email when 'b1@x.test' then 'queued' else 'delivered' end,
       case t.email when 'b1@x.test' then null else now() - interval '1 day' end
from rh_orgs o, rh_tok t where o.slot = 'b' and t.email in ('b1@x.test', 'b2@x.test');

-- ── Integrity: other organisation's email, duplicate address, checks ────────
do $$
declare
    a uuid := (select id from rh_orgs where slot = 'a');
    b uuid := (select id from rh_orgs where slot = 'b');
    tok text := (select token from rh_tok where email = 'cross@x.test');
    failed boolean;
begin
    failed := false;
    begin
        -- A's email filed under B.
        insert into public.mailing_recipients (mailing_id, org_id, email, email_key, unsubscribe_token)
        values ('3a110000-0000-0000-0000-000000000001', b, 'cross@x.test', 'cross@x.test', tok);
    exception when foreign_key_violation then failed := true;
    end;
    assert failed, 'a recipient under another organisation''s email should fail with foreign_key_violation';

    failed := false;
    begin
        -- Same address, different case: same email_key.
        insert into public.mailing_recipients (mailing_id, org_id, email, email_key, unsubscribe_token)
        values ('3a110000-0000-0000-0000-000000000001', a, 'a1@x.test', 'a1@x.test', tok);
    exception when unique_violation then failed := true;
    end;
    assert failed, 'a second row for the same (mailing_id, email_key) should fail with unique_violation';

    failed := false;
    begin
        insert into public.mailing_recipients (mailing_id, org_id, email, email_key, unsubscribe_token)
        values ('3a110000-0000-0000-0000-000000000001', a, 'Cross@x.test', 'Cross@x.test', tok);
    exception when check_violation then failed := true;
    end;
    assert failed, 'email_key not equal to lower(email) should fail with check_violation';

    failed := false;
    begin
        insert into public.mailing_recipients (mailing_id, org_id, email, email_key, unsubscribe_token)
        values ('3a110000-0000-0000-0000-000000000001', a, 'cross@x.test', 'cross@x.test', 'too-short');
    exception when check_violation then failed := true;
    end;
    assert failed, 'a malformed unsubscribe_token should fail with check_violation';

    failed := false;
    begin
        insert into public.mailing_sender_settings (org_id, sender_name, postal_address, slug)
        values (a, 'zz', 'zz street', '-bad-');
    exception when check_violation then failed := true;
    end;
    assert failed, 'a slug starting with a hyphen should fail with check_violation';

    failed := false;
    begin
        insert into public.mailing_opt_outs (org_id, email_key, reason) values (a, 'Upper@x.test', 'manual');
    exception when check_violation then failed := true;
    end;
    assert failed, 'an opt-out email_key with capitals should fail with check_violation';

    failed := false;
    begin
        update public.mailings set status = 'queued' where id = '3a110000-0000-0000-0000-000000000002';
    exception when check_violation then failed := true;
    end;
    assert failed, 'an unknown mailing status should fail with check_violation';
end $$;

-- ── claim_mailing_batch ─────────────────────────────────────────────────────
do $$
declare
    a uuid := (select id from rh_orgs where slot = 'a');
    b uuid := (select id from rh_orgs where slot = 'b');
    m uuid := '3a110000-0000-0000-0000-000000000001';
    first_ids uuid[];
    second_ids uuid[];
    third_ids uuid[];
    batch1 uuid;
    batch2 uuid;
    again_batch uuid[];
    again_ids uuid[];
    n integer;
begin
    -- Draft email, wrong organisation, unknown email: nothing.
    assert (select count(*) from public.claim_mailing_batch('3a110000-0000-0000-0000-000000000002', a, 10)) = 0,
        'a draft email hands out nothing';
    assert (select status from public.mailing_recipients where mailing_id = '3a110000-0000-0000-0000-000000000002') = 'queued',
        'the draft''s recipient stays queued';
    assert (select count(*) from public.claim_mailing_batch(m, b, 10)) = 0, 'A''s email claimed as B hands out nothing';
    assert (select count(*) from public.claim_mailing_batch('3a110000-0000-0000-0000-000000000003', a, 10)) = 0,
        'B''s email claimed as A hands out nothing';
    assert (select count(*) from public.mailing_recipients where mailing_id = m and status <> 'queued') = 0,
        'wrong-organisation claim touched nothing';

    -- Two successive claims of 2 from 5: disjoint, ordered by email_key.
    select array_agg(r.id order by r.email_key), min(r.claim_batch::text)::uuid into first_ids, batch1
    from public.claim_mailing_batch(m, a, 2) r;
    assert cardinality(first_ids) = 2, format('first claim should return 2 rows, got %s', cardinality(first_ids));
    assert (select array_agg(email_key order by email_key) from public.mailing_recipients where id = any(first_ids))
         = array['a1@x.test', 'a2@x.test'], 'first claim takes the first two by email_key';
    assert (select count(distinct claim_batch) from public.mailing_recipients where id = any(first_ids)) = 1, 'one batch id';
    assert (select bool_and(status = 'sending' and attempts = 1 and claimed_at = now() and first_claimed_at = now() and not singles)
            from public.mailing_recipients where id = any(first_ids)),
        'claimed rows are sending, attempt 1, claimed now for the first time, not one by one';

    select array_agg(r.id), min(r.claim_batch::text)::uuid into second_ids, batch2
    from public.claim_mailing_batch(m, a, 2) r;
    assert cardinality(second_ids) = 2, 'second claim should return 2 rows';
    assert not (first_ids && second_ids), 'two claims must not share a recipient';
    assert batch1 <> batch2, 'each new claim gets its own batch id';

    -- Limit is clamped to at least 1.
    select array_agg(r.id) into third_ids from public.claim_mailing_batch(m, a, 0) r;
    assert cardinality(third_ids) = 1, 'p_limit 0 is clamped to 1';
    assert (select count(*) from public.claim_mailing_batch(m, a, 5)) = 0, 'nothing left to claim and nothing stale';

    -- Stale batch (claimed 4 minutes ago) is handed out again with the same batch id.
    update public.mailing_recipients
    set claimed_at = now() - interval '4 minutes', first_claimed_at = now() - interval '4 minutes'
    where claim_batch = batch1;
    -- One row of that batch was sent meanwhile: it must not come back.
    update public.mailing_recipients set status = 'sent', sent_at = now() where id = first_ids[1];

    select array_agg(distinct r.claim_batch), array_agg(r.id) into again_batch, again_ids
    from public.claim_mailing_batch(m, a, 50) r;
    assert again_batch = array[batch1], format('a stale batch comes back with the same claim_batch, got %s', again_batch);
    assert again_ids = array[first_ids[2]], 'only the still-sending row of the stale batch comes back';
    assert (select attempts from public.mailing_recipients where id = first_ids[2]) = 2, 'retry counts a second attempt';
    assert (select claimed_at from public.mailing_recipients where id = first_ids[2]) = now(), 'retry restamps claimed_at';
    assert (select first_claimed_at from public.mailing_recipients where id = first_ids[2]) = now() - interval '4 minutes',
        'retry keeps the time the batch was first handed out';

    -- Oldest stale batch first.
    update public.mailing_recipients set claimed_at = now() - interval '10 minutes' where claim_batch = batch2;
    update public.mailing_recipients set claimed_at = now() - interval '5 minutes' where claim_batch = batch1;
    select array_agg(distinct r.claim_batch) into again_batch from public.claim_mailing_batch(m, a, 50) r;
    assert again_batch = array[batch2], 'the oldest stale batch is retried first';

    -- A batch first handed out 22 hours ago and retried since is still retried.
    update public.mailing_recipients
    set claimed_at = now() - interval '10 minutes', first_claimed_at = now() - interval '22 hours'
    where claim_batch = batch2;
    update public.mailing_recipients set claimed_at = now() where claim_batch = batch1 and status = 'sending';
    select array_agg(distinct r.claim_batch) into again_batch from public.claim_mailing_batch(m, a, 50) r;
    assert again_batch = array[batch2], 'a batch first handed out 22 hours ago is still retried';

    -- A batch FIRST handed out 24 hours ago becomes unconfirmed and is not
    -- handed out, however recently it was last retried.
    update public.mailing_recipients
    set claimed_at = now() - interval '1 minute', first_claimed_at = now() - interval '24 hours'
    where claim_batch = batch2;
    select count(*) into n from public.claim_mailing_batch(m, a, 50) r where r.claim_batch = batch2;
    assert n = 0, 'a batch first handed out 24 hours ago is not handed out';
    assert (select bool_and(status = 'unconfirmed' and error = 'Could not confirm whether this was sent.')
            from public.mailing_recipients where claim_batch = batch2),
        'a batch first handed out 24 hours ago becomes unconfirmed with its message';

    -- A queued row of B is untouched by everything above.
    assert (select status from public.mailing_recipients where email_key = 'b1@x.test'
              and mailing_id = '3a110000-0000-0000-0000-000000000003') = 'queued', 'B''s recipient untouched';
end $$;

-- ── mailing_recipient_counts and mailing_org_volume ─────────────────────────
do $$
declare
    a uuid := (select id from rh_orgs where slot = 'a');
    b uuid := (select id from rh_orgs where slot = 'b');
    ids uuid[] := array['3a110000-0000-0000-0000-000000000001', '3a110000-0000-0000-0000-000000000002',
                        '3a110000-0000-0000-0000-000000000003']::uuid[];
    diff bigint;
    since timestamptz := now() - interval '30 days';
begin
    select count(*) into diff from (
        (select mailing_id, status, n from public.mailing_recipient_counts(a, ids)
         except
         select mailing_id, status, count(*) from public.mailing_recipients
         where org_id = a and mailing_id = any(ids) group by 1, 2)
        union all
        (select mailing_id, status, count(*) from public.mailing_recipients
         where org_id = a and mailing_id = any(ids) group by 1, 2
         except
         select mailing_id, status, n from public.mailing_recipient_counts(a, ids))
    ) x;
    assert diff = 0, 'mailing_recipient_counts(A) should equal a direct count';
    assert (select sum(n) from public.mailing_recipient_counts(a, ids)) = 6, 'A has 6 recipients across its two emails';
    assert not exists (select 1 from public.mailing_recipient_counts(a, ids) where mailing_id = ids[3]),
        'A''s counts never include B''s email';
    assert (select sum(n) from public.mailing_recipient_counts(b, ids)) = 2, 'B has 2 recipients';

    assert public.mailing_org_volume(a, since) = (
        select count(*) from public.mailing_recipients
        where org_id = a and (sent_at >= since or status = 'queued' or (status = 'sending' and claimed_at >= since))
    ), 'mailing_org_volume(A) should equal a direct count';
    assert public.mailing_org_volume(b, since) = 2, 'B: one delivered yesterday plus one queued';
    assert public.mailing_org_volume(b, now()) = 1, 'B since now: only the queued one';
end $$;

-- ── queue_mailing and mark_mailing_batch ────────────────────────────────────
do $$
declare
    a uuid := (select id from rh_orgs where slot = 'a');
    b uuid := (select id from rh_orgs where slot = 'b');
    m uuid := '3a110000-0000-0000-0000-0000000000f1';
    tok text := repeat('q', 41);
    frozen jsonb := '{"audience_label":"Everyone","left_out":{"noEmail":1},"from_name":"A","from_email":"a@x.test","reply_to":"r@x.test","org_snapshot":{"name":"A"}}';
    people jsonb;
    n integer;
    batch uuid;
    ids uuid[];
    failed boolean := false;
    seen timestamptz;
begin
    insert into public.mailings (id, org_id, subject) values (m, a, 'queue rehearsal');
    seen := (select updated_at from public.mailings where id = m);
    people := jsonb_build_array(
        jsonb_build_object('email', 'Q1@x.test', 'name', 'Q One', 'first_name', 'Q', 'donor_ids', jsonb_build_array(gen_random_uuid()), 'token', tok || '01'),
        jsonb_build_object('email', 'q2@x.test', 'name', 'Q Two', 'first_name', '', 'donor_ids', '[]'::jsonb, 'token', tok || '02'),
        jsonb_build_object('email', 'q3@x.test', 'name', 'q3@x.test', 'token', tok || '03'));

    assert public.queue_mailing(m, b, null, frozen, people, seen) = -1, 'another organisation cannot queue it';
    assert public.queue_mailing(m, a, null, frozen, people, seen - interval '1 second') = -2, 'a draft saved since it was read is not queued';
    assert public.queue_mailing(m, a, null, frozen, people, null) = -2, 'the time it was read is required';
    assert not exists (select 1 from public.mailing_recipients where mailing_id = m), 'nothing written for a changed draft';
    assert public.queue_mailing(m, a, null, frozen, '[]'::jsonb, seen) = 0, 'nobody to send to: stays a draft';
    assert (select status from public.mailings where id = m) = 'draft', 'still a draft';

    -- A repeated address rolls the whole call back.
    begin
        perform public.queue_mailing(m, a, null, frozen, people || jsonb_build_array(
            jsonb_build_object('email', 'q1@X.test', 'name', 'dup', 'token', tok || '04')), seen);
    exception when unique_violation then failed := true;
    end;
    assert failed, 'a repeated address must fail';
    assert (select status from public.mailings where id = m) = 'draft', 'draft after the failed call';
    assert not exists (select 1 from public.mailing_recipients where mailing_id = m), 'no rows after the failed call';

    n := public.queue_mailing(m, a, null, frozen, people, seen);
    assert n = 3, 'three queued';
    assert (select status = 'sending' and recipient_count = 3 and from_email = 'a@x.test' and queued_at is not null
              and left_out = '{"noEmail":1}'::jsonb and audience_label = 'Everyone'
            from public.mailings where id = m), 'email is sending with its frozen details';
    assert (select email_key = 'q1@x.test' and first_name = 'Q' and cardinality(donor_ids) = 1
            from public.mailing_recipients where mailing_id = m and email = 'Q1@x.test'), 'recipient row as given';
    assert (select first_name is null and donor_ids = '{}' from public.mailing_recipients
            where mailing_id = m and email_key = 'q2@x.test'), 'blank first name stored as null';
    assert public.queue_mailing(m, a, null, frozen, people, seen) = -1, 'a second start does nothing';
    assert (select count(*) from public.mailing_recipients where mailing_id = m) = 3, 'still three';

    select array_agg(id order by email_key), min(claim_batch::text)::uuid into ids, batch
    from public.claim_mailing_batch(m, a, 100);
    assert cardinality(ids) = 3, 'claimed all three';

    assert public.mark_mailing_batch(m, b, batch, jsonb_build_array(jsonb_build_object('id', ids[1], 'status', 'sent'))) = 0,
        'another organisation records nothing';
    assert public.mark_mailing_batch(m, a, gen_random_uuid(), jsonb_build_array(jsonb_build_object('id', ids[1], 'status', 'sent'))) = 0,
        'a different batch records nothing';
    assert public.mark_mailing_batch(m, a, batch, jsonb_build_array(jsonb_build_object('id', ids[1], 'status', 'delivered'))) = 0,
        'only sent, failed, unconfirmed or queued can be recorded';

    n := public.mark_mailing_batch(m, a, batch, jsonb_build_array(
        jsonb_build_object('id', ids[1], 'status', 'sent', 'provider_message_id', 'p-1'),
        jsonb_build_object('id', ids[2], 'status', 'failed', 'attempts', 1, 'error', repeat('e', 600)),
        jsonb_build_object('id', ids[3], 'status', 'queued', 'attempts', 1)));
    assert n = 3, 'three recorded';
    assert (select status = 'sent' and provider_message_id = 'p-1' and sent_at is not null and error is null
            from public.mailing_recipients where id = ids[1]), 'sent row';
    assert (select status = 'failed' and char_length(error) = 500 and sent_at is null
            from public.mailing_recipients where id = ids[2]), 'failed row, error capped';
    assert (select status = 'queued' and claim_batch is null and claimed_at is null and first_claimed_at is null
              and not singles and attempts = 0
            from public.mailing_recipients where id = ids[3]), 'handed back, tries start again';
    assert (select attempts from public.mailing_recipients where id = ids[1]) = 1, 'a recorded row keeps its tries';

    assert public.mark_mailing_batch(m, a, batch, jsonb_build_array(
        jsonb_build_object('id', ids[1], 'status', 'failed', 'attempts', 1, 'error', 'late'))) = 0, 'a recorded row is never overwritten';
    assert (select status from public.mailing_recipients where id = ids[1]) = 'sent', 'still sent';
end $$;

-- ── Unsubscribed since queued, one by one, the holder rule, settle, requeue ──
do $$
declare
    a uuid := (select id from rh_orgs where slot = 'a');
    b uuid := (select id from rh_orgs where slot = 'b');
    m uuid := '3a110000-0000-0000-0000-0000000000f2';
    tok text := repeat('s', 41);
    frozen jsonb := '{"audience_label":"Everyone","left_out":{},"from_name":"A","from_email":"a@x.test","reply_to":"r@x.test","org_snapshot":{"name":"A"}}';
    people jsonb;
    batch uuid;
    batch2 uuid;
    ids uuid[];
    again uuid[];
    s4 uuid;
    n integer;
begin
    insert into public.mailings (id, org_id, subject) values (m, a, 'settle rehearsal');
    people := jsonb_build_array(
        jsonb_build_object('email', 's1@x.test', 'name', 'S One', 'token', tok || '01'),
        jsonb_build_object('email', 's2@x.test', 'name', 'S Two', 'token', tok || '02'),
        jsonb_build_object('email', 's3@x.test', 'name', 'S Three', 'token', tok || '03'),
        jsonb_build_object('email', 'S4@x.test', 'name', 'S Four', 'token', tok || '04'));
    assert public.queue_mailing(m, a, null, frozen, people, (select updated_at from public.mailings where id = m)) = 4, 'four queued';
    s4 := (select id from public.mailing_recipients where mailing_id = m and email_key = 's4@x.test');

    -- S4 unsubscribes from A after the email was queued; S3 is on B's list only.
    insert into public.mailing_opt_outs (org_id, email_key, reason) values (a, 's4@x.test', 'unsubscribed');
    insert into public.mailing_opt_outs (org_id, email_key, reason) values (b, 's3@x.test', 'unsubscribed');

    assert public.settle_mailing(m, b) is null, 'another organisation settles nothing';
    assert public.settle_mailing(m, a) = 'sending', 'rows waiting: still sending';

    select array_agg(r.id order by r.email_key), min(r.claim_batch::text)::uuid into ids, batch
    from public.claim_mailing_batch(m, a, 100) r;
    assert cardinality(ids) = 3, format('the unsubscribed address is not handed out, got %s rows', cardinality(ids));
    assert (select status = 'failed' and error = 'Unsubscribed before this was sent.' and claim_batch is null
            from public.mailing_recipients where id = s4), 'the unsubscribed address is recorded as not sent';
    assert (select status from public.mailing_recipients where mailing_id = m and email_key = 's3@x.test') = 'sending',
        'another organisation''s do-not-email list does not count';
    assert public.settle_mailing(m, a) = 'sending', 'rows handed out: still sending';

    -- One by one: only the holder (attempt 1) of this organisation's batch can mark it.
    assert public.mark_mailing_singles(m, b, batch, 1) = 0, 'another organisation marks nothing';
    assert public.mark_mailing_singles(m, a, batch, 2) = 0, 'a caller that is not the holder marks nothing';
    assert public.mark_mailing_singles(m, a, gen_random_uuid(), 1) = 0, 'a different batch marks nothing';
    assert public.mark_mailing_singles(m, a, batch, 1) = 3, 'the holder marks every row';
    assert (select bool_and(singles) from public.mailing_recipients where id = any(ids)), 'rows are one by one';

    -- The batch goes stale and is handed to a second caller: same batch, attempt 2, still one by one.
    update public.mailing_recipients
    set claimed_at = now() - interval '4 minutes', first_claimed_at = now() - interval '4 minutes'
    where claim_batch = batch;
    select array_agg(r.id order by r.email_key) into again from public.claim_mailing_batch(m, a, 100) r;
    assert again = ids, 'the stale batch comes back whole';
    assert (select bool_and(singles and attempts = 2 and claim_batch = batch and first_claimed_at = now() - interval '4 minutes')
            from public.mailing_recipients where id = any(ids)), 'second holder: attempt 2, still one by one, first handed out when it was';

    -- The first caller wakes up late. It may not hand back or refuse; what it knows was sent is kept.
    assert public.mark_mailing_batch(m, a, batch, jsonb_build_array(
        jsonb_build_object('id', ids[2], 'status', 'queued', 'attempts', 1),
        jsonb_build_object('id', ids[3], 'status', 'failed', 'attempts', 1, 'error', 'late'),
        jsonb_build_object('id', ids[3], 'status', 'unconfirmed', 'attempts', 1, 'error', 'late'))) = 0,
        'a caller that no longer holds the batch cannot hand back, refuse or give up on a row';
    assert public.mark_mailing_batch(m, a, batch, jsonb_build_array(
        jsonb_build_object('id', ids[2], 'status', 'queued'))) = 0, 'a hand-back without its attempt is ignored';
    assert (select bool_and(status = 'sending') from public.mailing_recipients where id = any(ids)), 'all three still handed out';
    assert public.mark_mailing_batch(m, a, batch, jsonb_build_array(
        jsonb_build_object('id', ids[1], 'status', 'sent', 'attempts', 1, 'provider_message_id', 'p-late'))) = 1,
        'what the first caller knows was sent is recorded';

    -- The second caller records the rest.
    assert public.mark_mailing_batch(m, a, batch, jsonb_build_array(
        jsonb_build_object('id', ids[2], 'status', 'failed', 'attempts', 2, 'error', 'refused'),
        jsonb_build_object('id', ids[3], 'status', 'queued', 'attempts', 2))) = 2, 'the holder records the rest';
    assert (select status = 'queued' and not singles and first_claimed_at is null and attempts = 0 and claim_batch is null
            from public.mailing_recipients where id = ids[3]), 'a handed-back row starts clean';
    assert public.settle_mailing(m, a) = 'sending', 'one row waiting: still sending';

    -- The handed-back row gets a new batch, on its first attempt, as one batch again.
    select min(r.claim_batch::text)::uuid, count(*) into batch2, n from public.claim_mailing_batch(m, a, 100) r;
    assert n = 1 and batch2 <> batch, 'the handed-back row gets a new batch';
    assert (select attempts = 1 and not singles and first_claimed_at = now() from public.mailing_recipients where id = ids[3]),
        'new batch: first attempt, not one by one';
    assert public.mark_mailing_batch(m, a, batch2, jsonb_build_array(
        jsonb_build_object('id', ids[3], 'status', 'sent', 'attempts', 1, 'provider_message_id', 'p-3'))) = 1, 'sent';

    -- Nothing waiting or handed out: finished, told to exactly one caller.
    assert public.settle_mailing(m, a) = 'flipped', 'the email is finished by this call';
    assert (select status = 'sent' and finished_at is not null from public.mailings where id = m), 'email is sent';
    assert public.settle_mailing(m, a) = 'sent', 'a second call finishes nothing';

    -- Try the refused ones again.
    assert public.requeue_failed_mailing(m, b) = 0, 'another organisation puts nothing back';
    assert (select status from public.mailings where id = m) = 'sent', 'still sent';
    assert public.requeue_failed_mailing(m, a) = 2, 'both refused rows go back to the queue';
    assert (select bool_and(status = 'queued' and attempts = 0 and error is null and claim_batch is null
                            and first_claimed_at is null and not singles)
            from public.mailing_recipients where id in (ids[2], s4)), 'put back with a clean slate';
    assert (select status = 'sending' and finished_at is null from public.mailings where id = m), 'the email is sending again';
    assert (select status from public.mailing_recipients where id = ids[1]) = 'sent', 'a sent row is never put back';
    assert public.settle_mailing(m, a) = 'sending', 'rows waiting again: not finished';

    -- S4 subscribes again; S2 is handed out, S4 waits.
    delete from public.mailing_opt_outs where org_id = a and email_key = 's4@x.test';
    select count(*) into n from public.claim_mailing_batch(m, a, 1) r where r.id = ids[2];
    assert n = 1, 'S2 is handed out';
    assert (select status from public.mailing_recipients where id = s4) = 'queued', 'S4 waits, no longer unsubscribed';

    -- Stopped: the waiting row is cancelled at once; the handed-out one only once it is stale.
    update public.mailings set status = 'stopped', finished_at = now() where id = m;
    assert (select count(*) from public.claim_mailing_batch(m, a, 100)) = 0, 'a stopped email hands out nothing';
    assert public.settle_mailing(m, a) = 'stopped', 'stopped stays stopped';
    assert (select status = 'cancelled' and claim_batch is null from public.mailing_recipients where id = s4), 'waiting row cancelled';
    assert (select status from public.mailing_recipients where id = ids[2]) = 'sending', 'a row handed out a moment ago is left for its caller';
    update public.mailing_recipients set claimed_at = now() - interval '4 minutes' where id = ids[2];
    assert public.settle_mailing(m, a) = 'stopped', 'stopped stays stopped';
    assert (select status = 'unconfirmed' and error = 'Could not confirm whether this was sent.'
            from public.mailing_recipients where id = ids[2]), 'a stale handed-out row of a stopped email is not confirmed';
    assert public.requeue_failed_mailing(m, a) = 0, 'nothing refused: nothing put back';
    assert (select status from public.mailings where id = m) = 'stopped', 'and the email stays stopped';

    -- A draft is never put back or finished.
    assert public.requeue_failed_mailing('3a110000-0000-0000-0000-000000000002', a) = 0, 'a draft puts nothing back';
    assert public.settle_mailing('3a110000-0000-0000-0000-000000000002', a) = 'draft', 'a draft stays a draft';
end $$;

select 'mailings rehearsal: all checks passed' as result;

rollback;
