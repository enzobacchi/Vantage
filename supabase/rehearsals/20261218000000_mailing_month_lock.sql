-- Rehearsal for 20261218000000_mailing_month_lock.sql (local database only).
--
-- Run after the migration:
--   psql "postgresql://postgres:postgres@127.0.0.1:55322/postgres" -v ON_ERROR_STOP=1 \
--     -f supabase/rehearsals/20261218000000_mailing_month_lock.sql
--
-- Everything happens inside one transaction that is rolled back, so nothing is
-- left behind. Any failed check stops the script with its message.
-- Two sends at the same instant cannot be shown from one connection; the
-- browser suite (e2e/mailings-v2.e2e.ts) starts several at once for that.
--
-- Fixed ids (easy to spot):
--   organisations  A = ee180000-0000-0000-0000-00000000000a, B = ...0b
--   emails         ee18aa00-0000-0000-0000-0000000000NN

begin;

insert into public.organizations (id, name) values
    ('ee180000-0000-0000-0000-00000000000a', 'zz month lock rehearsal A'),
    ('ee180000-0000-0000-0000-00000000000b', 'zz month lock rehearsal B');

-- n made-up recipients, each with its own token (43 characters, as the table requires).
create function pg_temp.people(n integer, tag text) returns jsonb language sql as $$
    select coalesce(jsonb_agg(jsonb_build_object(
        'email', tag || '.' || g || '@example.test',
        'name', '',
        'token', rpad('zz-month-lock-' || tag || '-' || g, 43, 'x'))), '[]'::jsonb)
    from generate_series(1, n) g
$$;

create function pg_temp.draft(id uuid, org uuid) returns timestamptz language sql as $$
    insert into public.mailings (id, org_id, status, subject)
    values (id, org, 'draft', 'zz month lock')
    returning updated_at
$$;

create function pg_temp.queue(id uuid, org uuid, n integer, tag text, per_email integer, per_month integer)
returns integer language sql as $$
    select public.queue_mailing_within(
        id, org, null, '{"left_out": {}}'::jsonb, pg_temp.people(n, tag),
        (select updated_at from public.mailings where mailings.id = queue.id), per_email, per_month)
$$;

create function pg_temp.rows_of(id uuid) returns bigint language sql as $$
    select count(*) from public.mailing_recipients r where r.mailing_id = rows_of.id
$$;

-- ── A has sent 98 this month ───────────────────────────────────────────────
insert into public.mailings (id, org_id, status, subject, recipient_count)
values ('ee18aa00-0000-0000-0000-000000000000', 'ee180000-0000-0000-0000-00000000000a', 'sent', 'zz sent', 98);
insert into public.mailing_recipients (mailing_id, org_id, email, email_key, status, sent_at, unsubscribe_token)
select 'ee18aa00-0000-0000-0000-000000000000', 'ee180000-0000-0000-0000-00000000000a',
       'sent.' || g || '@example.test', 'sent.' || g || '@example.test', 'sent', now(), rpad('zz-month-lock-sent-' || g, 43, 'x')
from generate_series(1, 98) g;

do $$
declare
    a constant uuid := 'ee180000-0000-0000-0000-00000000000a';
    b constant uuid := 'ee180000-0000-0000-0000-00000000000b';
    r integer;
begin
    -- 98 + 3 > 100: refused, nothing written, still a draft.
    perform pg_temp.draft('ee18aa00-0000-0000-0000-000000000001', a);
    r := pg_temp.queue('ee18aa00-0000-0000-0000-000000000001', a, 3, 'd1', 50, 100);
    assert r = -3, format('over the month should be -3, got %s', r);
    assert pg_temp.rows_of('ee18aa00-0000-0000-0000-000000000001') = 0, 'a refused send wrote recipients';
    assert (select status from public.mailings where id = 'ee18aa00-0000-0000-0000-000000000001') = 'draft', 'a refused send left its draft';

    -- 98 + 2 = 100: exactly at the limit is allowed.
    perform pg_temp.draft('ee18aa00-0000-0000-0000-000000000002', a);
    r := pg_temp.queue('ee18aa00-0000-0000-0000-000000000002', a, 2, 'd2', 50, 100);
    assert r = 2, format('exactly at the limit should queue 2, got %s', r);
    assert (select status from public.mailings where id = 'ee18aa00-0000-0000-0000-000000000002') = 'sending', 'not marked sending';

    -- Queued rows count too: now 100, one more is refused.
    perform pg_temp.draft('ee18aa00-0000-0000-0000-000000000003', a);
    r := pg_temp.queue('ee18aa00-0000-0000-0000-000000000003', a, 1, 'd3', 50, 100);
    assert r = -3, format('queued rows should count, got %s', r);

    -- Too many for one email.
    perform pg_temp.draft('ee18aa00-0000-0000-0000-000000000004', a);
    r := pg_temp.queue('ee18aa00-0000-0000-0000-000000000004', a, 51, 'd4', 50, 100000);
    assert r = -4, format('51 with a limit of 50 should be -4, got %s', r);
    assert pg_temp.rows_of('ee18aa00-0000-0000-0000-000000000004') = 0, 'a refused send wrote recipients';

    -- The answers queue_mailing gave stay first: not a draft, and changed since read.
    r := pg_temp.queue('ee18aa00-0000-0000-0000-000000000002', a, 1, 'd2b', 50, 100000);
    assert r = -1, format('not a draft should be -1, got %s', r);
    perform pg_temp.draft('ee18aa00-0000-0000-0000-000000000005', a);
    r := public.queue_mailing_within('ee18aa00-0000-0000-0000-000000000005', a, null, '{"left_out": {}}'::jsonb,
        pg_temp.people(1, 'd5'), now() - interval '1 day', 50, 100000);
    assert r = -2, format('a stale draft should be -2, got %s', r);

    -- Another organisation's mail never counts; rows a draft still holds do not count either.
    perform pg_temp.draft('ee18aa00-0000-0000-0000-000000000006', b);
    insert into public.mailing_recipients (mailing_id, org_id, email, email_key, status, unsubscribe_token)
    select 'ee18aa00-0000-0000-0000-000000000006', b, 'left.' || g || '@example.test', 'left.' || g || '@example.test',
           'queued', rpad('zz-month-lock-left-' || g, 43, 'x')
    from generate_series(1, 99) g;
    r := pg_temp.queue('ee18aa00-0000-0000-0000-000000000006', b, 5, 'd6', 50, 100);
    assert r = 5, format('B should queue 5, got %s', r);
    assert pg_temp.rows_of('ee18aa00-0000-0000-0000-000000000006') = 5, 'leftover rows were not cleared';

    -- Limits must be real numbers.
    begin
        perform public.queue_mailing_within('ee18aa00-0000-0000-0000-000000000005', a, null, '{}'::jsonb, '[]'::jsonb, now(), 0, 100);
        raise exception 'a zero limit was accepted';
    exception when raise_exception then
        if sqlerrm not like 'queue_mailing_within: limits must be positive%' then raise; end if;
    end;

    raise notice 'mailing month lock rehearsal: all checks passed';
end;
$$;

rollback;
