-- Rehearsal for 20261220000000_donor_setup.sql (local database only).
--
-- Run after the migration:
--   psql "postgresql://postgres:postgres@127.0.0.1:55322/postgres" -v ON_ERROR_STOP=1 \
--     -f supabase/rehearsals/20261220000000_donor_setup.sql
--
-- Kept outside supabase/tests on purpose: `supabase test db` runs every file
-- there as a pgTAP test, and this is a plain script.
--
-- Everything happens inside one transaction that is rolled back, so nothing is
-- left behind. Any failed check stops the script with its message.
--
-- Fixed ids (easy to spot):
--   organisations  A = ee3b0000-0000-0000-0000-00000000000a, B = ...0b
--   people in A    ee3b00d0-...-01 (Board only), 02 (Board and Board members), 03 (Board members only)
--   person in B    ee3b00d0-...-b1
--   tags in A      ee3b0070-...-01 Board, 02 Board members, 03 Unused
--   tag in B       ee3b0070-...-b1 Board
--   options in A   ee3b00f0-...-01 General (fund), 02 Building (fund), 03 Missions (fund),
--                  11 Tithe (category), 21 Spring appeal (campaign)
--   option in B    ee3b00f0-...-b1 General (fund)

begin;

insert into public.organizations (id, name) values
    ('ee3b0000-0000-0000-0000-00000000000a', 'zz donor setup rehearsal A'),
    ('ee3b0000-0000-0000-0000-00000000000b', 'zz donor setup rehearsal B');

insert into public.donors (id, org_id, display_name) values
    ('ee3b00d0-0000-0000-0000-000000000001', 'ee3b0000-0000-0000-0000-00000000000a', 'zz s1 board only'),
    ('ee3b00d0-0000-0000-0000-000000000002', 'ee3b0000-0000-0000-0000-00000000000a', 'zz s2 both tags'),
    ('ee3b00d0-0000-0000-0000-000000000003', 'ee3b0000-0000-0000-0000-00000000000a', 'zz s3 board members only'),
    ('ee3b00d0-0000-0000-0000-0000000000b1', 'ee3b0000-0000-0000-0000-00000000000b', 'zz sb1 in B');

insert into public.tags (id, organization_id, name) values
    ('ee3b0070-0000-0000-0000-000000000001', 'ee3b0000-0000-0000-0000-00000000000a', 'Board'),
    ('ee3b0070-0000-0000-0000-000000000002', 'ee3b0000-0000-0000-0000-00000000000a', 'Board members'),
    ('ee3b0070-0000-0000-0000-000000000003', 'ee3b0000-0000-0000-0000-00000000000a', 'Unused'),
    ('ee3b0070-0000-0000-0000-0000000000b1', 'ee3b0000-0000-0000-0000-00000000000b', 'Board');

insert into public.donor_tags (donor_id, tag_id) values
    ('ee3b00d0-0000-0000-0000-000000000001', 'ee3b0070-0000-0000-0000-000000000001'),
    ('ee3b00d0-0000-0000-0000-000000000002', 'ee3b0070-0000-0000-0000-000000000001'),
    ('ee3b00d0-0000-0000-0000-000000000002', 'ee3b0070-0000-0000-0000-000000000002'),
    ('ee3b00d0-0000-0000-0000-000000000003', 'ee3b0070-0000-0000-0000-000000000002'),
    ('ee3b00d0-0000-0000-0000-0000000000b1', 'ee3b0070-0000-0000-0000-0000000000b1');

insert into public.org_donation_options (id, org_id, type, name, sort_order) values
    ('ee3b00f0-0000-0000-0000-000000000001', 'ee3b0000-0000-0000-0000-00000000000a', 'fund', 'General', 0),
    ('ee3b00f0-0000-0000-0000-000000000002', 'ee3b0000-0000-0000-0000-00000000000a', 'fund', 'Building', 0),
    ('ee3b00f0-0000-0000-0000-000000000003', 'ee3b0000-0000-0000-0000-00000000000a', 'fund', 'Missions', 0),
    ('ee3b00f0-0000-0000-0000-000000000011', 'ee3b0000-0000-0000-0000-00000000000a', 'category', 'Tithe', 0),
    ('ee3b00f0-0000-0000-0000-000000000021', 'ee3b0000-0000-0000-0000-00000000000a', 'campaign', 'Spring appeal', 0),
    ('ee3b00f0-0000-0000-0000-0000000000b1', 'ee3b0000-0000-0000-0000-00000000000b', 'fund', 'General', 7);

-- Gifts: two to General (one with no amount), one to Building with the Tithe
-- category, one with no fund; one in B to B's General.
insert into public.donations (org_id, donor_id, amount, date, fund_id, category_id) values
    ('ee3b0000-0000-0000-0000-00000000000a', 'ee3b00d0-0000-0000-0000-000000000001', 100, '2026-03-01', 'ee3b00f0-0000-0000-0000-000000000001', null),
    ('ee3b0000-0000-0000-0000-00000000000a', 'ee3b00d0-0000-0000-0000-000000000001', null, '2026-03-02', 'ee3b00f0-0000-0000-0000-000000000001', null),
    ('ee3b0000-0000-0000-0000-00000000000a', 'ee3b00d0-0000-0000-0000-000000000002', 50, '2026-03-03', 'ee3b00f0-0000-0000-0000-000000000002', 'ee3b00f0-0000-0000-0000-000000000011'),
    ('ee3b0000-0000-0000-0000-00000000000a', 'ee3b00d0-0000-0000-0000-000000000003', 25, '2026-03-04', null, null),
    ('ee3b0000-0000-0000-0000-00000000000b', 'ee3b00d0-0000-0000-0000-0000000000b1', 10, '2026-03-05', 'ee3b00f0-0000-0000-0000-0000000000b1', null);

-- Saved reports in A, one per stored shape, each naming Board; one in B naming B's Board.
insert into public.saved_reports (id, organization_id, title, query, type, filter_criteria) values
    ('ee3b00e0-0000-0000-0000-000000000001', 'ee3b0000-0000-0000-0000-00000000000a', 'zz filter rows', '', 'CSV',
     '{"filters":[{"field":"tags","operator":"in","value":["ee3b0070-0000-0000-0000-000000000001"]}]}'),
    ('ee3b00e0-0000-0000-0000-000000000002', 'ee3b0000-0000-0000-0000-00000000000a', 'zz v2 copy', '', 'CSV',
     '{"reportSource":"v2","filters":[{"field":"tags","operator":"in","value":["ee3b0070-0000-0000-0000-000000000001","ee3b0070-0000-0000-0000-000000000002"]}],"v2":{"conditions":[{"kind":"tagged","tagIds":["ee3b0070-0000-0000-0000-000000000001","ee3b0070-0000-0000-0000-000000000002"]}]}}'),
    ('ee3b00e0-0000-0000-0000-000000000003', 'ee3b0000-0000-0000-0000-00000000000a', 'zz v1 list',
     '{"source":"crm","tagIds":["ee3b0070-0000-0000-0000-000000000001"]}', 'crm', '{}'),
    ('ee3b00e0-0000-0000-0000-0000000000b1', 'ee3b0000-0000-0000-0000-00000000000b', 'zz in B', '', 'CSV',
     '{"filters":[{"field":"tags","operator":"in","value":["ee3b0070-0000-0000-0000-0000000000b1"]}]}');

-- Emails in A: a draft to Board, a sent one to Board (must not change).
insert into public.mailings (id, org_id, status, audience) values
    ('ee3b00a0-0000-0000-0000-000000000001', 'ee3b0000-0000-0000-0000-00000000000a', 'draft',
     '{"group":{"kind":"tag","tagId":"ee3b0070-0000-0000-0000-000000000001"},"excludedDonorIds":[],"extraEmails":[]}'),
    ('ee3b00a0-0000-0000-0000-000000000002', 'ee3b0000-0000-0000-0000-00000000000a', 'sent',
     '{"group":{"kind":"tag","tagId":"ee3b0070-0000-0000-0000-000000000001"},"excludedDonorIds":[],"extraEmails":[]}');

-- ── qb_name is for funds only ───────────────────────────────────────────────
do $$
begin
    update public.org_donation_options set qb_name = 'Old general'
    where id = 'ee3b00f0-0000-0000-0000-000000000001';
    begin
        update public.org_donation_options set qb_name = 'x'
        where id = 'ee3b00f0-0000-0000-0000-000000000011';
        raise exception 'FAILED: a category accepted a qb_name';
    exception when check_violation then null;
    end;
end $$;

-- ── Gift counts ─────────────────────────────────────────────────────────────
do $$
declare
    r record;
    n integer;
begin
    select count(*) into n from public.donation_option_gift_counts('ee3b0000-0000-0000-0000-00000000000a');
    if n <> 4 then raise exception 'FAILED: expected 4 fund and category rows in A, got %', n; end if;

    for r in select * from public.donation_option_gift_counts('ee3b0000-0000-0000-0000-00000000000a') loop
        if r.option_id = 'ee3b00f0-0000-0000-0000-000000000001' and r.gifts <> 2 then raise exception 'FAILED: General should have 2 gifts, got %', r.gifts; end if;
        if r.option_id = 'ee3b00f0-0000-0000-0000-000000000002' and r.gifts <> 1 then raise exception 'FAILED: Building should have 1 gift, got %', r.gifts; end if;
        if r.option_id = 'ee3b00f0-0000-0000-0000-000000000003' and r.gifts <> 0 then raise exception 'FAILED: Missions should have 0 gifts, got %', r.gifts; end if;
        if r.option_id = 'ee3b00f0-0000-0000-0000-000000000011' and r.gifts <> 1 then raise exception 'FAILED: Tithe should have 1 gift, got %', r.gifts; end if;
        if r.option_id = 'ee3b00f0-0000-0000-0000-000000000021' then raise exception 'FAILED: a campaign was counted'; end if;
        if r.option_id = 'ee3b00f0-0000-0000-0000-0000000000b1' then raise exception 'FAILED: B''s fund came back for A'; end if;
    end loop;
end $$;

-- ── Reorder ─────────────────────────────────────────────────────────────────
do $$
declare
    n integer;
    names text;
begin
    n := public.reorder_donation_options('ee3b0000-0000-0000-0000-00000000000a', 'fund', array[
        'ee3b00f0-0000-0000-0000-000000000003',
        'ee3b00f0-0000-0000-0000-000000000001',
        'ee3b00f0-0000-0000-0000-000000000002']::uuid[]);
    if n <> 3 then raise exception 'FAILED: reorder should write 3 rows, wrote %', n; end if;

    select string_agg(name, ',' order by sort_order) into names
    from public.org_donation_options
    where org_id = 'ee3b0000-0000-0000-0000-00000000000a' and type = 'fund';
    if names <> 'Missions,General,Building' then raise exception 'FAILED: order is %', names; end if;

    -- A list with one missing, one repeated, one from B, a campaign type: each refused.
    begin
        perform public.reorder_donation_options('ee3b0000-0000-0000-0000-00000000000a', 'fund', array[
            'ee3b00f0-0000-0000-0000-000000000003', 'ee3b00f0-0000-0000-0000-000000000001']::uuid[]);
        raise exception 'FAILED: a short list was accepted';
    exception when others then
        if sqlerrm <> 'invalid_order' then raise; end if;
    end;
    begin
        perform public.reorder_donation_options('ee3b0000-0000-0000-0000-00000000000a', 'fund', array[
            'ee3b00f0-0000-0000-0000-000000000003', 'ee3b00f0-0000-0000-0000-000000000003',
            'ee3b00f0-0000-0000-0000-000000000001']::uuid[]);
        raise exception 'FAILED: a repeated id was accepted';
    exception when others then
        if sqlerrm <> 'invalid_order' then raise; end if;
    end;
    begin
        perform public.reorder_donation_options('ee3b0000-0000-0000-0000-00000000000a', 'fund', array[
            'ee3b00f0-0000-0000-0000-000000000003', 'ee3b00f0-0000-0000-0000-000000000001',
            'ee3b00f0-0000-0000-0000-0000000000b1']::uuid[]);
        raise exception 'FAILED: another organisation''s fund was accepted';
    exception when others then
        if sqlerrm <> 'invalid_order' then raise; end if;
    end;
    begin
        perform public.reorder_donation_options('ee3b0000-0000-0000-0000-00000000000a', 'campaign', array[
            'ee3b00f0-0000-0000-0000-000000000021']::uuid[]);
        raise exception 'FAILED: campaigns were reordered';
    exception when others then
        if sqlerrm <> 'invalid_type' then raise; end if;
    end;

    if (select sort_order from public.org_donation_options where id = 'ee3b00f0-0000-0000-0000-0000000000b1') <> 7 then
        raise exception 'FAILED: B''s fund order moved';
    end if;
end $$;

-- ── Tag usage ───────────────────────────────────────────────────────────────
do $$
declare
    r record;
begin
    for r in select * from public.tag_usage('ee3b0000-0000-0000-0000-00000000000a') loop
        if r.tag_id = 'ee3b0070-0000-0000-0000-000000000001' and (r.people, r.reports, r.drafts) <> (2, 3, 1) then
            raise exception 'FAILED: Board usage is (%, %, %), expected (2, 3, 1)', r.people, r.reports, r.drafts;
        end if;
        if r.tag_id = 'ee3b0070-0000-0000-0000-000000000002' and (r.people, r.reports, r.drafts) <> (2, 1, 0) then
            raise exception 'FAILED: Board members usage is (%, %, %), expected (2, 1, 0)', r.people, r.reports, r.drafts;
        end if;
        if r.tag_id = 'ee3b0070-0000-0000-0000-000000000003' and (r.people, r.reports, r.drafts) <> (0, 0, 0) then
            raise exception 'FAILED: Unused usage is (%, %, %)', r.people, r.reports, r.drafts;
        end if;
        if r.tag_id = 'ee3b0070-0000-0000-0000-0000000000b1' then raise exception 'FAILED: B''s tag came back for A'; end if;
    end loop;
    if (select count(*) from public.tag_usage('ee3b0000-0000-0000-0000-00000000000a')) <> 3 then
        raise exception 'FAILED: expected 3 tags in A';
    end if;
end $$;

-- ── Merge refusals ──────────────────────────────────────────────────────────
do $$
begin
    begin
        perform public.merge_tags('ee3b0000-0000-0000-0000-00000000000a',
            'ee3b0070-0000-0000-0000-000000000001', 'ee3b0070-0000-0000-0000-000000000001');
        raise exception 'FAILED: a tag was merged into itself';
    exception when others then
        if sqlerrm <> 'same_tag' then raise; end if;
    end;
    -- A's Board into B's Board, and B's Board into A's: both refused.
    begin
        perform public.merge_tags('ee3b0000-0000-0000-0000-00000000000a',
            'ee3b0070-0000-0000-0000-000000000001', 'ee3b0070-0000-0000-0000-0000000000b1');
        raise exception 'FAILED: merged into another organisation''s tag';
    exception when others then
        if sqlerrm <> 'tag_not_found' then raise; end if;
    end;
    begin
        perform public.merge_tags('ee3b0000-0000-0000-0000-00000000000a',
            'ee3b0070-0000-0000-0000-0000000000b1', 'ee3b0070-0000-0000-0000-000000000002');
        raise exception 'FAILED: merged another organisation''s tag';
    exception when others then
        if sqlerrm <> 'tag_not_found' then raise; end if;
    end;
    if (select count(*) from public.tags where id = 'ee3b0070-0000-0000-0000-0000000000b1') <> 1 then
        raise exception 'FAILED: B''s tag is gone';
    end if;
end $$;

-- ── Merge Board into Board members ──────────────────────────────────────────
do $$
declare
    n integer;
    t text;
begin
    n := public.merge_tags('ee3b0000-0000-0000-0000-00000000000a',
        'ee3b0070-0000-0000-0000-000000000001', 'ee3b0070-0000-0000-0000-000000000002');
    if n <> 2 then raise exception 'FAILED: merge should report 2 people, reported %', n; end if;

    if exists (select 1 from public.tags where id = 'ee3b0070-0000-0000-0000-000000000001') then
        raise exception 'FAILED: Board still exists';
    end if;
    if exists (select 1 from public.donor_tags where tag_id = 'ee3b0070-0000-0000-0000-000000000001') then
        raise exception 'FAILED: Board still has people';
    end if;
    select count(*) into n from public.donor_tags where tag_id = 'ee3b0070-0000-0000-0000-000000000002';
    if n <> 3 then raise exception 'FAILED: Board members should have 3 people (the one with both once), has %', n; end if;

    -- Every stored shape now names Board members and no longer names Board.
    select count(*) into n from public.saved_reports
    where organization_id = 'ee3b0000-0000-0000-0000-00000000000a'
      and (position('ee3b0070-0000-0000-0000-000000000001' in filter_criteria::text) > 0
           or position('ee3b0070-0000-0000-0000-000000000001' in query) > 0);
    if n <> 0 then raise exception 'FAILED: % report(s) still name Board', n; end if;

    select filter_criteria #>> '{filters,0,value,0}' into t from public.saved_reports where id = 'ee3b00e0-0000-0000-0000-000000000001';
    if t <> 'ee3b0070-0000-0000-0000-000000000002' then raise exception 'FAILED: filter rows not repointed (%)', t; end if;
    select filter_criteria #>> '{v2,conditions,0,tagIds,0}' into t from public.saved_reports where id = 'ee3b00e0-0000-0000-0000-000000000002';
    if t <> 'ee3b0070-0000-0000-0000-000000000002' then raise exception 'FAILED: v2 copy not repointed (%)', t; end if;
    select (query::jsonb) #>> '{tagIds,0}' into t from public.saved_reports where id = 'ee3b00e0-0000-0000-0000-000000000003';
    if t <> 'ee3b0070-0000-0000-0000-000000000002' then raise exception 'FAILED: v1 list not repointed (%)', t; end if;

    -- The draft follows; the sent email keeps what it was sent with.
    select audience #>> '{group,tagId}' into t from public.mailings where id = 'ee3b00a0-0000-0000-0000-000000000001';
    if t <> 'ee3b0070-0000-0000-0000-000000000002' then raise exception 'FAILED: draft not repointed (%)', t; end if;
    select audience #>> '{group,tagId}' into t from public.mailings where id = 'ee3b00a0-0000-0000-0000-000000000002';
    if t <> 'ee3b0070-0000-0000-0000-000000000001' then raise exception 'FAILED: a sent email was changed (%)', t; end if;

    -- B is untouched.
    select filter_criteria #>> '{filters,0,value,0}' into t from public.saved_reports where id = 'ee3b00e0-0000-0000-0000-0000000000b1';
    if t <> 'ee3b0070-0000-0000-0000-0000000000b1' then raise exception 'FAILED: B''s report changed'; end if;
    if (select count(*) from public.donor_tags where tag_id = 'ee3b0070-0000-0000-0000-0000000000b1') <> 1 then
        raise exception 'FAILED: B''s tagged person changed';
    end if;
end $$;

-- ── Server only ─────────────────────────────────────────────────────────────
do $$
declare
    f text;
begin
    foreach f in array array[
        'public.donation_option_gift_counts(uuid)',
        'public.tag_usage(uuid)',
        'public.reorder_donation_options(uuid, text, uuid[])',
        'public.merge_tags(uuid, uuid, uuid)'
    ] loop
        if has_function_privilege('anon', f, 'execute') or has_function_privilege('authenticated', f, 'execute') then
            raise exception 'FAILED: % can be called from the browser', f;
        end if;
        if not has_function_privilege('service_role', f, 'execute') then
            raise exception 'FAILED: the server cannot call %', f;
        end if;
    end loop;
end $$;

select 'donor setup rehearsal passed' as result;

rollback;
