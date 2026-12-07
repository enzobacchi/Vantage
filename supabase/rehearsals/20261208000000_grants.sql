-- Rehearsal for 20261208000000_grants.sql (local database only).
--
-- Run after the migration:
--   psql "postgresql://postgres:postgres@127.0.0.1:55322/postgres" -v ON_ERROR_STOP=1 \
--     -f supabase/rehearsals/20261208000000_grants.sql
--
-- Kept outside supabase/tests on purpose: `supabase test db` runs every file
-- there as a pgTAP test, and this is a plain script.
--
-- Everything happens inside one transaction that is rolled back, so nothing is
-- left behind. Any failed check stops the script with its message.
--
-- Fixed ids (easy to spot):
--   organisations  A = ee100000-0000-0000-0000-00000000000a, B = ...0b
--   donors         A: ee1000d0-0000-0000-0000-0000000000a1, B: ...b1

begin;

insert into public.organizations (id, name) values
    ('ee100000-0000-0000-0000-00000000000a', 'zz grants rehearsal A'),
    ('ee100000-0000-0000-0000-00000000000b', 'zz grants rehearsal B');

insert into public.donors (id, org_id, display_name) values
    ('ee1000d0-0000-0000-0000-0000000000a1', 'ee100000-0000-0000-0000-00000000000a', 'zz Lakeshore County'),
    ('ee1000d0-0000-0000-0000-0000000000b1', 'ee100000-0000-0000-0000-00000000000b', 'zz Other org funder');

do $$
declare
    a uuid := 'ee100000-0000-0000-0000-00000000000a';
    b uuid := 'ee100000-0000-0000-0000-00000000000b';
    g uuid;
    g2 uuid;
    n int;
    item uuid;
    other_item uuid;
    failed boolean;
    t record;
begin
    -- 1. Client roles have no access to the tables or functions.
    if has_table_privilege('authenticated', 'public.grants', 'select')
       or has_table_privilege('anon', 'public.grant_due_items', 'select')
       or has_table_privilege('authenticated', 'public.grant_payments', 'insert') then
        raise exception 'check 1: a client role can reach a grants table';
    end if;
    if has_function_privilege('authenticated', 'public.save_grant(uuid,uuid,jsonb,jsonb,jsonb)', 'execute')
       or has_function_privilege('anon', 'public.grant_totals(uuid)', 'execute') then
        raise exception 'check 1: a client role can run a grants function';
    end if;
    if not (select relrowsecurity from pg_class where oid = 'public.grants'::regclass) then
        raise exception 'check 1: row-level security is off on grants';
    end if;

    -- 2. A new reimbursement contract with three monthly rows and one one-off.
    g := public.save_grant(a, null,
        jsonb_build_object('funder_name', ' Lakeshore County ', 'donor_id', 'ee1000d0-0000-0000-0000-0000000000a1',
            'kind', 'reimbursement', 'awarded_amount', 120000, 'starts_on', '2027-01-01', 'ends_on', '2027-03-31',
            'repeat_cadence', 'monthly', 'repeat_day', 5, 'repeat_label', 'Reimbursement packet'),
        '[{"title":"Final report","due_on":"2027-04-30","payment_follows_amount":5000}]'::jsonb,
        '[{"title":"Reimbursement packet for January","period_start":"2027-01-01","due_on":"2027-02-05"},
          {"title":"Reimbursement packet for February","period_start":"2027-02-01","due_on":"2027-03-05"},
          {"title":"Reimbursement packet for March","period_start":"2027-03-01","due_on":"2027-04-05"}]'::jsonb);
    select count(*) into n from public.grant_due_items where grant_id = g and org_id = a;
    if n <> 4 then raise exception 'check 2: expected 4 deadlines, got %', n; end if;
    if (select funder_name from public.grants where id = g) <> 'Lakeshore County' then
        raise exception 'check 2: funder name not trimmed';
    end if;

    -- 3. Another organisation's donor is refused.
    failed := false;
    begin
        perform public.save_grant(a, null,
            jsonb_build_object('funder_name', 'X', 'donor_id', 'ee1000d0-0000-0000-0000-0000000000b1',
                'kind', 'award', 'awarded_amount', 10, 'starts_on', '2027-01-01'), '[]'::jsonb, null);
    exception when others then
        failed := sqlerrm = 'donor_not_found';
    end;
    if not failed then raise exception 'check 3: another organisation''s donor was accepted'; end if;

    -- 4. Saving organisation A's grant as organisation B is refused and changes nothing.
    failed := false;
    begin
        perform public.save_grant(b, null,
            jsonb_build_object('id', g, 'funder_name', 'Hijacked', 'kind', 'award', 'awarded_amount', 1,
                'starts_on', '2027-01-01'), '[]'::jsonb, '[]'::jsonb);
    exception when others then
        failed := sqlerrm = 'grant_not_found';
    end;
    if not failed then raise exception 'check 4: another organisation saved this grant'; end if;
    select count(*) into n from public.grant_due_items where grant_id = g;
    if n <> 4 or (select funder_name from public.grants where id = g) <> 'Lakeshore County' then
        raise exception 'check 4: the refused save changed something';
    end if;

    -- 5. A due item or payment cannot point at another organisation's grant.
    failed := false;
    begin
        insert into public.grant_due_items (org_id, grant_id, title, due_on) values (b, g, 'Sneaky', '2027-01-01');
    exception when foreign_key_violation then failed := true;
    end;
    if not failed then raise exception 'check 5: a deadline was filed under another organisation'; end if;
    failed := false;
    begin
        insert into public.grant_payments (org_id, grant_id, amount, received_on) values (b, g, 1, '2027-01-01');
    exception when foreign_key_violation then failed := true;
    end;
    if not failed then raise exception 'check 5: a payment was filed under another organisation'; end if;

    -- 6. A payment's item must be on the same grant.
    g2 := public.save_grant(a, null,
        jsonb_build_object('funder_name', 'Hope Family Foundation', 'kind', 'award', 'awarded_amount', 40000,
            'starts_on', '2027-01-01'),
        '[{"title":"Mid-year report","due_on":"2027-06-30"}]'::jsonb, null);
    select id into other_item from public.grant_due_items where grant_id = g2;
    failed := false;
    begin
        insert into public.grant_payments (org_id, grant_id, due_item_id, amount, received_on)
        values (a, g, other_item, 1, '2027-01-01');
    exception when foreign_key_violation then failed := true;
    end;
    if not failed then raise exception 'check 6: a payment was linked to another grant''s item'; end if;

    -- 7. Send January, pay it, then change the rule: January stays, the rest are replaced.
    select id into item from public.grant_due_items where grant_id = g and period_start = '2027-01-01';
    update public.grant_due_items set sent_at = now(), amount_claimed = 10600 where id = item;
    insert into public.grant_payments (org_id, grant_id, due_item_id, amount, received_on)
    values (a, g, item, 10600, '2027-02-20');
    perform public.save_grant(a, null,
        jsonb_build_object('id', g, 'funder_name', 'Lakeshore County', 'kind', 'reimbursement',
            'awarded_amount', 120000, 'starts_on', '2027-01-01', 'ends_on', '2027-03-31',
            'repeat_cadence', 'monthly', 'repeat_day', 10, 'repeat_label', 'Packet'),
        (select jsonb_agg(jsonb_build_object('id', id, 'title', title, 'due_on', due_on,
                 'payment_follows_amount', payment_follows_amount))
         from public.grant_due_items where grant_id = g and not from_repeat and sent_at is null),
        '[{"title":"Packet for February","period_start":"2027-02-01","due_on":"2027-03-10"},
          {"title":"Packet for March","period_start":"2027-03-01","due_on":"2027-04-10"}]'::jsonb);
    if not exists (select 1 from public.grant_due_items where id = item and sent_at is not null) then
        raise exception 'check 7: the sent deadline was touched';
    end if;
    select count(*) into n from public.grant_due_items where grant_id = g and from_repeat and sent_at is null and due_on in ('2027-03-10', '2027-04-10');
    if n <> 2 then raise exception 'check 7: expected the 2 new repeating deadlines, got %', n; end if;
    select count(*) into n from public.grant_due_items where grant_id = g;
    if n <> 4 then raise exception 'check 7: expected 4 deadlines after the change, got %', n; end if;

    -- 8. Removing the one-off by leaving it out of the list.
    perform public.save_grant(a, null,
        jsonb_build_object('id', g, 'funder_name', 'Lakeshore County', 'kind', 'reimbursement',
            'awarded_amount', 120000, 'starts_on', '2027-01-01', 'ends_on', '2027-03-31',
            'repeat_cadence', 'monthly', 'repeat_day', 10, 'repeat_label', 'Packet'),
        '[]'::jsonb, null);
    select count(*) into n from public.grant_due_items where grant_id = g;
    if n <> 3 then raise exception 'check 8: expected 3 deadlines after removing the one-off, got %', n; end if;

    -- 9. Another grant's one-off id is refused and the whole save rolls back.
    failed := false;
    begin
        perform public.save_grant(a, null,
            jsonb_build_object('id', g, 'funder_name', 'Renamed', 'kind', 'reimbursement',
                'awarded_amount', 120000, 'starts_on', '2027-01-01', 'ends_on', '2027-03-31',
                'repeat_cadence', 'monthly', 'repeat_day', 10, 'repeat_label', 'Packet'),
            jsonb_build_array(jsonb_build_object('id', other_item, 'title', 'Stolen', 'due_on', '2027-05-01')),
            null);
    exception when others then
        failed := sqlerrm = 'due_item_not_found';
    end;
    if not failed then raise exception 'check 9: another grant''s deadline was accepted'; end if;
    if (select funder_name from public.grants where id = g) <> 'Lakeshore County' then
        raise exception 'check 9: the failed save was not rolled back';
    end if;

    -- 10. A bad row rolls the whole save back (repeating rule without an end date).
    failed := false;
    begin
        perform public.save_grant(a, null,
            jsonb_build_object('funder_name', 'No end', 'kind', 'award', 'awarded_amount', 1,
                'starts_on', '2027-01-01', 'repeat_cadence', 'monthly', 'repeat_day', 1, 'repeat_label', 'Report'),
            '[]'::jsonb, '[]'::jsonb);
    exception when check_violation then failed := true;
    end;
    if not failed then raise exception 'check 10: a repeating rule without an end date was saved'; end if;
    if exists (select 1 from public.grants where funder_name = 'No end') then
        raise exception 'check 10: half a save was left behind';
    end if;

    -- 11. Totals equal a direct sum.
    insert into public.grant_payments (org_id, grant_id, amount, received_on) values (a, g2, 30000, '2027-03-01');
    select * into t from public.grant_totals(a) where grant_id = g;
    if t.received <> 10600 or t.claimed <> 10600 or t.sent_count <> 1 or t.unsent_count <> 2
       or t.next_due_on <> '2027-03-10' or t.payment_count <> 1 then
        raise exception 'check 11: totals for the contract are wrong: %', t;
    end if;
    select * into t from public.grant_totals(a) where grant_id = g2;
    if t.received <> 30000 or t.sent_count <> 0 or t.unsent_count <> 1 then
        raise exception 'check 11: totals for the award are wrong: %', t;
    end if;
    if exists (select 1 from public.grant_totals(b)) then
        raise exception 'check 11: organisation B sees organisation A''s totals';
    end if;

    -- 12. Removing a paid deadline keeps its payment, unlinked.
    delete from public.grant_due_items where id = item;
    if not exists (select 1 from public.grant_payments where grant_id = g and due_item_id is null and amount = 10600) then
        raise exception 'check 12: the payment did not survive its deadline';
    end if;

    -- 13. Deleting the linked donor clears the link and keeps the grant.
    delete from public.donors where id = 'ee1000d0-0000-0000-0000-0000000000a1';
    if not exists (select 1 from public.grants where id = g and donor_id is null) then
        raise exception 'check 13: deleting the donor did not clear the link';
    end if;

    -- 14. Deleting a grant takes its deadlines and payments with it.
    delete from public.grants where id = g2;
    if exists (select 1 from public.grant_due_items where grant_id = g2)
       or exists (select 1 from public.grant_payments where grant_id = g2) then
        raise exception 'check 14: deleting a grant left rows behind';
    end if;

    -- 15. Deleting the organisation removes everything.
    delete from public.organizations where id = a;
    if exists (select 1 from public.grants where org_id = a)
       or exists (select 1 from public.grant_due_items where org_id = a)
       or exists (select 1 from public.grant_payments where org_id = a) then
        raise exception 'check 15: deleting the organisation left grant rows behind';
    end if;

    raise notice 'grants rehearsal: all 15 checks passed';
end;
$$;

rollback;
