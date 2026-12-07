-- Rehearsal for 20261217000000_task_owners.sql (local database only).
--
-- Run the migration TWICE first (the second run must also succeed, which
-- shows it is safe to re-run), then this script:
--   psql "postgresql://postgres:postgres@127.0.0.1:55322/postgres" -v ON_ERROR_STOP=1 \
--     -f supabase/migrations/20261217000000_task_owners.sql
--   psql "postgresql://postgres:postgres@127.0.0.1:55322/postgres" -v ON_ERROR_STOP=1 \
--     -f supabase/migrations/20261217000000_task_owners.sql
--   psql "postgresql://postgres:postgres@127.0.0.1:55322/postgres" -v ON_ERROR_STOP=1 \
--     -f supabase/rehearsals/20261217000000_task_owners.sql
--
-- Kept outside supabase/tests on purpose: `supabase test db` runs every file
-- there as a pgTAP test, and this is a plain script.
--
-- Everything happens inside one transaction that is rolled back, so nothing is
-- left behind (the two helper functions live in pg_temp and are rolled back
-- too). Any failed check stops the script with its message.
--
-- Fixed ids (easy to spot):
--   organisations  A = ee190000-0000-0000-0000-00000000000a, B = ...0b
--   logins         U = ee1900c0-0000-0000-0000-000000000001 (member of A and B)
--                  V = ee1900c0-0000-0000-0000-000000000002 (member of A only)
--                  W = ee1900c0-0000-0000-0000-000000000003 (member of B only)
--                  X = ee1900c0-0000-0000-0000-000000000004 (in no organisation)
--   donors         ee1900d0-0000-0000-0000-0000000000a1 (A), ...b1 (B)
--   tasks          ee1900e0-0000-0000-0000-0000000000NN
--     01 A pending  -> U       02 A completed -> U       03 A pending -> V
--     04 B pending  -> U       05 B pending   -> W
--     06 A pending  -> V (inserted with org_id B on purpose, see 2)
--   to-dos         ee1900f0-0000-0000-0000-0000000000NN
--     01 A -> U      02 B -> U      03 A -> V

begin;

-- ── Helpers (pg_temp, gone with the rollback) ──────────────────────────────

-- Runs stmt and fails unless the owner check refuses it: SQLSTATE 23514 with a
-- message starting 'task_owner_not_member'. Any other error is reported as is.
create function pg_temp.zz_refused(label text, stmt text) returns void
    language plpgsql as $$
begin
    begin
        execute stmt;
    exception when others then
        if sqlstate = '23514' and sqlerrm like 'task_owner_not_member%' then
            return;
        end if;
        raise exception '%: should be refused with task_owner_not_member, failed instead with % %', label, sqlstate, sqlerrm;
    end;
    raise exception '%: should be refused with task_owner_not_member, but went through', label;
end $$;

-- Runs stmt, checks verify (a query returning one boolean) is true, then undoes
-- both by raising inside a sub-block (a savepoint), so the fixtures stay as they
-- were for the later checks.
create function pg_temp.zz_ok_then_undo(label text, stmt text, verify text) returns void
    language plpgsql as $$
declare
    ok boolean;
    detail text;
begin
    begin
        execute stmt;
        execute verify into ok;
        raise exception using message = 'zz undo', detail = coalesce(ok::text, 'null');
    exception when others then
        get stacked diagnostics detail = pg_exception_detail;
        if sqlerrm <> 'zz undo' then
            raise exception '%: should succeed, failed with % %', label, sqlstate, sqlerrm;
        end if;
        if detail <> 'true' then
            raise exception '%: went through, but the row does not hold what was written', label;
        end if;
    end;
end $$;

-- ── 1. Structure ────────────────────────────────────────────────────────────
do $$
declare
    t text;
    n integer;
begin
    foreach t in array array['interactions', 'org_todos'] loop
        if not exists (
            select 1 from information_schema.columns
            where table_schema = 'public' and table_name = t and column_name = 'assigned_to'
              and data_type = 'uuid' and is_nullable = 'YES' and column_default is null
        ) then
            raise exception '1: public.%.assigned_to must exist as a nullable uuid with no default', t;
        end if;

        -- Exactly one foreign key on the column (a second run must not add another),
        -- to auth.users, ON DELETE SET NULL.
        select count(*) into n
        from pg_constraint c
        join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
        where c.contype = 'f'
          and c.conrelid = ('public.' || t)::regclass
          and a.attname = 'assigned_to';
        if n <> 1 then
            raise exception '1: public.%.assigned_to should have exactly 1 foreign key, found %', t, n;
        end if;
        if not exists (
            select 1
            from pg_constraint c
            join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
            where c.contype = 'f'
              and c.conrelid = ('public.' || t)::regclass
              and a.attname = 'assigned_to'
              and c.confrelid = 'auth.users'::regclass
              and c.confdeltype = 'n'
              and c.convalidated
        ) then
            raise exception '1: public.%.assigned_to must reference auth.users ON DELETE SET NULL (validated)', t;
        end if;

        -- The index the foreign key and the member-removal trigger use.
        if not exists (
            select 1 from pg_indexes
            where schemaname = 'public' and tablename = t
              and indexname = t || '_assigned_to_idx'
              and indexdef like '%USING btree (assigned_to) WHERE (assigned_to IS NOT NULL)'
        ) then
            raise exception '1: index %_assigned_to_idx missing or not (assigned_to) WHERE assigned_to IS NOT NULL', t;
        end if;
        select count(*) into n
        from pg_index i
        join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any (i.indkey)
        where i.indrelid = ('public.' || t)::regclass and a.attname = 'assigned_to';
        if n <> 1 then
            raise exception '1: public.% should have exactly 1 index on assigned_to, found %', t, n;
        end if;
    end loop;

    -- Member removal: AFTER DELETE FOR EACH ROW, enabled, on the new function.
    select count(*) into n
    from pg_trigger tg
    where tg.tgrelid = 'public.organization_members'::regclass
      and tg.tgname = 'on_org_member_delete_clear_task_owners'
      and not tg.tgisinternal
      and tg.tgenabled = 'O'
      and tg.tgfoid = 'public.clear_task_owners_on_member_removal()'::regprocedure
      and (tg.tgtype & 1) = 1      -- row level
      and (tg.tgtype & 2) = 0      -- after
      and (tg.tgtype & 8) = 8      -- delete
      and (tg.tgtype & (4 | 16 | 32)) = 0;  -- not insert, update or truncate
    if n <> 1 then
        raise exception '1: trigger on_org_member_delete_clear_task_owners must exist once, AFTER DELETE FOR EACH ROW, enabled';
    end if;

    -- The owner checks: BEFORE INSERT OR UPDATE OF the owner and the row's
    -- organisation, FOR EACH ROW, only for a row that names an owner, enabled.
    if not exists (
        select 1 from pg_trigger tg
        where tg.tgrelid = 'public.interactions'::regclass
          and tg.tgname = 'interactions_task_owner_member'
          and tg.tgenabled = 'O'
          and pg_get_triggerdef(tg.oid) =
              'CREATE TRIGGER interactions_task_owner_member BEFORE INSERT OR UPDATE OF assigned_to, donor_id, org_id '
              'ON public.interactions FOR EACH ROW WHEN ((new.assigned_to IS NOT NULL)) '
              'EXECUTE FUNCTION check_task_owner_is_member()'
    ) then
        raise exception '1: trigger interactions_task_owner_member missing, disabled or not as written in the migration';
    end if;
    if not exists (
        select 1 from pg_trigger tg
        where tg.tgrelid = 'public.org_todos'::regclass
          and tg.tgname = 'org_todos_task_owner_member'
          and tg.tgenabled = 'O'
          and pg_get_triggerdef(tg.oid) =
              'CREATE TRIGGER org_todos_task_owner_member BEFORE INSERT OR UPDATE OF assigned_to, org_id '
              'ON public.org_todos FOR EACH ROW WHEN ((new.assigned_to IS NOT NULL)) '
              'EXECUTE FUNCTION check_task_owner_is_member()'
    ) then
        raise exception '1: trigger org_todos_task_owner_member missing, disabled or not as written in the migration';
    end if;

    -- Before-row triggers fire in name order (byte order): org_id must be
    -- filled from the donor before the owner check reads it. Section 2 checks
    -- the same thing by behaviour.
    if not ('interactions_set_org_id' collate "C" < 'interactions_task_owner_member' collate "C")
       or not exists (select 1 from pg_trigger where tgrelid = 'public.interactions'::regclass and tgname = 'interactions_set_org_id' and tgenabled = 'O') then
        raise exception '1: interactions_set_org_id must exist and sort before interactions_task_owner_member';
    end if;

    -- The donors trigger is still there, unchanged in kind.
    if not exists (
        select 1 from pg_trigger tg
        where tg.tgrelid = 'public.organization_members'::regclass
          and tg.tgname = 'on_org_member_delete_clear_assignments'
          and tg.tgfoid = 'public.clear_donor_assignments_on_member_removal()'::regprocedure
    ) then
        raise exception '1: on_org_member_delete_clear_assignments (donors) must still exist';
    end if;

    -- Both functions run as postgres with an empty search_path.
    select count(*) into n
    from pg_proc p
    where p.oid in ('public.clear_task_owners_on_member_removal()'::regprocedure,
                    'public.check_task_owner_is_member()'::regprocedure)
      and p.prosecdef
      and p.proconfig @> array['search_path=""']
      and pg_get_userbyid(p.proowner) = 'postgres';
    if n <> 2 then
        raise exception '1: both functions must be SECURITY DEFINER, owned by postgres, with search_path '''' (% of 2)', n;
    end if;

    raise notice '1 passed: both columns nullable uuid with one SET NULL foreign key and one (assigned_to) index each, the three triggers as written and enabled, set_org_id sorts first, the donors trigger kept, both functions definer with empty search_path';
end $$;

-- ── Privileges ──────────────────────────────────────────────────────────────
do $$
declare
    sig text;
begin
    foreach sig in array array['public.clear_task_owners_on_member_removal()', 'public.check_task_owner_is_member()'] loop
        if has_function_privilege('anon', sig, 'execute') then
            raise exception 'privileges: anon must not execute %', sig;
        end if;
        if has_function_privilege('authenticated', sig, 'execute') then
            raise exception 'privileges: authenticated must not execute %', sig;
        end if;
        if not has_function_privilege('service_role', sig, 'execute') then
            raise exception 'privileges: service_role must execute %', sig;
        end if;
    end loop;
    raise notice 'privileges passed: both functions service role only';
end $$;

-- ── Throwaway organisations, logins, members, donors, tasks, to-dos ────────
-- Every row below names an owner who is a member, so each insert also passes
-- the owner check.
insert into public.organizations (id, name) values
    ('ee190000-0000-0000-0000-00000000000a', 'zz task owners rehearsal A'),
    ('ee190000-0000-0000-0000-00000000000b', 'zz task owners rehearsal B');

insert into auth.users (id, email) values
    ('ee1900c0-0000-0000-0000-000000000001', 'zz-task-owners-u@example.test'),
    ('ee1900c0-0000-0000-0000-000000000002', 'zz-task-owners-v@example.test'),
    ('ee1900c0-0000-0000-0000-000000000003', 'zz-task-owners-w@example.test'),
    ('ee1900c0-0000-0000-0000-000000000004', 'zz-task-owners-x@example.test');

insert into public.organization_members (user_id, organization_id, role) values
    ('ee1900c0-0000-0000-0000-000000000001', 'ee190000-0000-0000-0000-00000000000a', 'member'),
    ('ee1900c0-0000-0000-0000-000000000001', 'ee190000-0000-0000-0000-00000000000b', 'member'),
    ('ee1900c0-0000-0000-0000-000000000002', 'ee190000-0000-0000-0000-00000000000a', 'member'),
    ('ee1900c0-0000-0000-0000-000000000003', 'ee190000-0000-0000-0000-00000000000b', 'member');

-- A's donor is looked after by U, so the donors trigger can be seen still working.
insert into public.donors (id, org_id, display_name, assigned_to) values
    ('ee1900d0-0000-0000-0000-0000000000a1', 'ee190000-0000-0000-0000-00000000000a', 'zz t1 donor in A', 'ee1900c0-0000-0000-0000-000000000001'),
    ('ee1900d0-0000-0000-0000-0000000000b1', 'ee190000-0000-0000-0000-00000000000b', 'zz tb1 donor in B', null);

-- Tasks (org_id is left out on purpose: the trigger must fill it from the donor).
insert into public.interactions (id, donor_id, type, status, subject, date, assigned_to) values
    ('ee1900e0-0000-0000-0000-000000000001', 'ee1900d0-0000-0000-0000-0000000000a1', 'task', 'pending',   'zz A pending for U',   now(), 'ee1900c0-0000-0000-0000-000000000001'),
    ('ee1900e0-0000-0000-0000-000000000002', 'ee1900d0-0000-0000-0000-0000000000a1', 'task', 'completed', 'zz A completed for U', now(), 'ee1900c0-0000-0000-0000-000000000001'),
    ('ee1900e0-0000-0000-0000-000000000003', 'ee1900d0-0000-0000-0000-0000000000a1', 'task', 'pending',   'zz A pending for V',   now(), 'ee1900c0-0000-0000-0000-000000000002'),
    ('ee1900e0-0000-0000-0000-000000000004', 'ee1900d0-0000-0000-0000-0000000000b1', 'task', 'pending',   'zz B pending for U',   now(), 'ee1900c0-0000-0000-0000-000000000001'),
    ('ee1900e0-0000-0000-0000-000000000005', 'ee1900d0-0000-0000-0000-0000000000b1', 'task', 'pending',   'zz B pending for W',   now(), 'ee1900c0-0000-0000-0000-000000000003');

-- Task 06 is A's donor, owner V (A only), but written with org_id B. If the
-- owner check ran before interactions_set_org_id it would look V up in B and
-- refuse the row; it must go through and end up in A.
insert into public.interactions (id, donor_id, org_id, type, status, subject, date, assigned_to) values
    ('ee1900e0-0000-0000-0000-000000000006', 'ee1900d0-0000-0000-0000-0000000000a1', 'ee190000-0000-0000-0000-00000000000b',
     'task', 'pending', 'zz A pending for V, written as B', now(), 'ee1900c0-0000-0000-0000-000000000002');

insert into public.org_todos (id, org_id, title, due_on, assigned_to) values
    ('ee1900f0-0000-0000-0000-000000000001', 'ee190000-0000-0000-0000-00000000000a', 'zz A to-do for U', current_date, 'ee1900c0-0000-0000-0000-000000000001'),
    ('ee1900f0-0000-0000-0000-000000000002', 'ee190000-0000-0000-0000-00000000000b', 'zz B to-do for U', current_date, 'ee1900c0-0000-0000-0000-000000000001'),
    ('ee1900f0-0000-0000-0000-000000000003', 'ee190000-0000-0000-0000-00000000000a', 'zz A to-do for V', current_date, 'ee1900c0-0000-0000-0000-000000000002');

-- ── 2. interactions.org_id is still filled by its own trigger, first ───────
do $$
declare
    n bigint;
begin
    select count(*) into n from public.interactions
    where id in ('ee1900e0-0000-0000-0000-000000000001', 'ee1900e0-0000-0000-0000-000000000002', 'ee1900e0-0000-0000-0000-000000000003')
      and org_id = 'ee190000-0000-0000-0000-00000000000a';
    if n <> 3 then
        raise exception '2: tasks 01-03 should have org_id A from the trigger, got % of 3', n;
    end if;
    select count(*) into n from public.interactions
    where id in ('ee1900e0-0000-0000-0000-000000000004', 'ee1900e0-0000-0000-0000-000000000005')
      and org_id = 'ee190000-0000-0000-0000-00000000000b';
    if n <> 2 then
        raise exception '2: tasks 04-05 should have org_id B from the trigger, got % of 2', n;
    end if;
    if (select org_id from public.interactions where id = 'ee1900e0-0000-0000-0000-000000000006')
       is distinct from 'ee190000-0000-0000-0000-00000000000a'::uuid then
        raise exception '2: task 06 (written with org_id B) must be in A, its donor''s organisation';
    end if;
    raise notice '2 passed: org_id filled from the donor for all 6 new tasks, and before the owner check (task 06 written as B with an A-only owner went through, in A)';
end $$;

-- ── 3. An owner must be a member of the task's organisation ────────────────
-- W is a member of B only; every write below that names W for something in A
-- (or moves an owned row into an organisation the owner is not in) is refused.
do $$
declare
    a  text := '''ee190000-0000-0000-0000-00000000000a''';
    b  text := '''ee190000-0000-0000-0000-00000000000b''';
    u  text := '''ee1900c0-0000-0000-0000-000000000001''';
    v  text := '''ee1900c0-0000-0000-0000-000000000002''';
    w  text := '''ee1900c0-0000-0000-0000-000000000003''';
    x  text := '''ee1900c0-0000-0000-0000-000000000004''';
    da text := '''ee1900d0-0000-0000-0000-0000000000a1''';
    db text := '''ee1900d0-0000-0000-0000-0000000000b1''';
    t1 text := '''ee1900e0-0000-0000-0000-000000000001''';
    t3 text := '''ee1900e0-0000-0000-0000-000000000003''';
    d1 text := '''ee1900f0-0000-0000-0000-000000000001''';
    d3 text := '''ee1900f0-0000-0000-0000-000000000003''';
begin
    -- Refused: a non-member, on insert and on update, both tables.
    perform pg_temp.zz_refused('3a: new task in A for W (member of B only)',
        format('insert into public.interactions (id, donor_id, type, status, subject, date, assigned_to)
                values (''ee1900e0-0000-0000-0000-000000000091'', %s, ''task'', ''pending'', ''zz refused'', now(), %s)', da, w));
    perform pg_temp.zz_refused('3b: task in A reassigned to W',
        format('update public.interactions set assigned_to = %s where id = %s', w, t3));
    perform pg_temp.zz_refused('3c: new to-do in A for W',
        format('insert into public.org_todos (id, org_id, title, due_on, assigned_to)
                values (''ee1900f0-0000-0000-0000-000000000091'', %s, ''zz refused'', current_date, %s)', a, w));
    perform pg_temp.zz_refused('3d: to-do in A reassigned to W',
        format('update public.org_todos set assigned_to = %s where id = %s', w, d3));
    -- A login that exists but is in no organisation at all is refused too.
    perform pg_temp.zz_refused('3e: task in A assigned to X (in no organisation)',
        format('update public.interactions set assigned_to = %s where id = %s', x, t3));
    perform pg_temp.zz_refused('3e: to-do in A assigned to X (in no organisation)',
        format('update public.org_todos set assigned_to = %s where id = %s', x, d3));

    -- Refused: moving an owned row into an organisation its owner is not in.
    perform pg_temp.zz_refused('3f: V''s task in A moved to B''s donor (V not in B)',
        format('update public.interactions set donor_id = %s where id = %s', db, t3));
    perform pg_temp.zz_refused('3g: V''s to-do in A moved to B (V not in B)',
        format('update public.org_todos set org_id = %s where id = %s', b, d3));

    -- Allowed: a member, on insert and on update, both tables.
    perform pg_temp.zz_ok_then_undo('3h: new task in A for V',
        format('insert into public.interactions (id, donor_id, type, status, subject, date, assigned_to)
                values (''ee1900e0-0000-0000-0000-000000000092'', %s, ''task'', ''pending'', ''zz ok'', now(), %s)', da, v),
        format('select assigned_to = %s from public.interactions where id = ''ee1900e0-0000-0000-0000-000000000092''', v));
    perform pg_temp.zz_ok_then_undo('3i: task in A reassigned from V to U',
        format('update public.interactions set assigned_to = %s where id = %s', u, t3),
        format('select assigned_to = %s from public.interactions where id = %s', u, t3));
    perform pg_temp.zz_ok_then_undo('3j: new to-do in A for V',
        format('insert into public.org_todos (id, org_id, title, due_on, assigned_to)
                values (''ee1900f0-0000-0000-0000-000000000092'', %s, ''zz ok'', current_date, %s)', a, v),
        format('select assigned_to = %s from public.org_todos where id = ''ee1900f0-0000-0000-0000-000000000092''', v));
    perform pg_temp.zz_ok_then_undo('3k: to-do in A reassigned from V to U',
        format('update public.org_todos set assigned_to = %s where id = %s', u, d3),
        format('select assigned_to = %s from public.org_todos where id = %s', u, d3));
    -- Allowed: moving a row whose owner is a member of both organisations.
    perform pg_temp.zz_ok_then_undo('3l: U''s task in A moved to B''s donor (U in both)',
        format('update public.interactions set donor_id = %s where id = %s', db, t1),
        format('select org_id = %s and assigned_to = %s from public.interactions where id = %s', b, u, t1));
    -- Allowed: an update that does not touch the owner or the organisation.
    perform pg_temp.zz_ok_then_undo('3m: subject of V''s task changed',
        format('update public.interactions set subject = ''zz renamed'' where id = %s', t3),
        format('select subject = ''zz renamed'' and assigned_to = %s from public.interactions where id = %s', v, t3));

    -- Allowed always: no owner, on insert and on update, both tables.
    perform pg_temp.zz_ok_then_undo('3n: new task in A with no owner',
        format('insert into public.interactions (id, donor_id, type, status, subject, date, assigned_to)
                values (''ee1900e0-0000-0000-0000-000000000093'', %s, ''task'', ''pending'', ''zz ok'', now(), null)', da),
        'select assigned_to is null from public.interactions where id = ''ee1900e0-0000-0000-0000-000000000093''');
    perform pg_temp.zz_ok_then_undo('3o: task in A unassigned',
        format('update public.interactions set assigned_to = null where id = %s', t3),
        format('select assigned_to is null from public.interactions where id = %s', t3));
    perform pg_temp.zz_ok_then_undo('3p: new to-do in A with no owner',
        format('insert into public.org_todos (id, org_id, title, due_on, assigned_to)
                values (''ee1900f0-0000-0000-0000-000000000093'', %s, ''zz ok'', current_date, null)', a),
        'select assigned_to is null from public.org_todos where id = ''ee1900f0-0000-0000-0000-000000000093''');
    perform pg_temp.zz_ok_then_undo('3q: to-do in A unassigned',
        format('update public.org_todos set assigned_to = null where id = %s', d1),
        format('select assigned_to is null from public.org_todos where id = %s', d1));
    perform pg_temp.zz_ok_then_undo('3r: unassigned task moved to B''s donor',
        format('update public.interactions set assigned_to = null, donor_id = %s where id = %s', db, t3),
        format('select assigned_to is null and org_id = %s from public.interactions where id = %s', b, t3));

    -- Nothing above was kept.
    if exists (select 1 from public.interactions where id::text like 'ee1900e0-0000-0000-0000-00000000009%')
       or exists (select 1 from public.org_todos where id::text like 'ee1900f0-0000-0000-0000-00000000009%')
       or (select assigned_to from public.interactions where id = 'ee1900e0-0000-0000-0000-000000000003') is distinct from 'ee1900c0-0000-0000-0000-000000000002'::uuid
       or (select org_id from public.interactions where id = 'ee1900e0-0000-0000-0000-000000000001') is distinct from 'ee190000-0000-0000-0000-00000000000a'::uuid
       or (select assigned_to from public.org_todos where id = 'ee1900f0-0000-0000-0000-000000000003') is distinct from 'ee1900c0-0000-0000-0000-000000000002'::uuid
       or (select assigned_to from public.org_todos where id = 'ee1900f0-0000-0000-0000-000000000001') is distinct from 'ee1900c0-0000-0000-0000-000000000001'::uuid then
        raise exception '3: the checks above must leave the fixtures as they were';
    end if;

    raise notice '3 passed: a non-member owner refused on insert and update (tasks and to-dos), and when an owned row moves to an organisation its owner is not in; members, unrelated updates and NULL always go through';
end $$;

-- Everything in B, before anything is removed from A.
create temp table zz_b_before on commit drop as
    select 'i' as kind, id, assigned_to from public.interactions where org_id = 'ee190000-0000-0000-0000-00000000000b'
    union all
    select 't', id, assigned_to from public.org_todos where org_id = 'ee190000-0000-0000-0000-00000000000b';

-- ── 4. U leaves A: U's tasks in A unassigned, nothing else moves ───────────
do $$
declare
    u uuid := 'ee1900c0-0000-0000-0000-000000000001';
    v uuid := 'ee1900c0-0000-0000-0000-000000000002';
    n bigint;
begin
    delete from public.organization_members
    where user_id = u and organization_id = 'ee190000-0000-0000-0000-00000000000a';

    if (select assigned_to from public.interactions where id = 'ee1900e0-0000-0000-0000-000000000001') is not null then
        raise exception '4: A pending task for U must be unassigned after U leaves A';
    end if;
    if (select assigned_to from public.interactions where id = 'ee1900e0-0000-0000-0000-000000000002') is not null then
        raise exception '4: A completed task for U must be unassigned after U leaves A';
    end if;
    if (select assigned_to from public.org_todos where id = 'ee1900f0-0000-0000-0000-000000000001') is not null then
        raise exception '4: A to-do for U must be unassigned after U leaves A';
    end if;

    select count(*) into n from public.interactions
    where id in ('ee1900e0-0000-0000-0000-000000000001', 'ee1900e0-0000-0000-0000-000000000002');
    if n <> 2 then
        raise exception '4: U''s A tasks must still exist (unassigned, not deleted), found % of 2', n;
    end if;
    if (select status from public.interactions where id = 'ee1900e0-0000-0000-0000-000000000002') is distinct from 'completed'
       or (select status from public.interactions where id = 'ee1900e0-0000-0000-0000-000000000001') is distinct from 'pending' then
        raise exception '4: unassigning must not change a task''s status';
    end if;

    if (select assigned_to from public.interactions where id = 'ee1900e0-0000-0000-0000-000000000003') is distinct from v
       or (select assigned_to from public.interactions where id = 'ee1900e0-0000-0000-0000-000000000006') is distinct from v then
        raise exception '4: V''s tasks in A must stay assigned to V';
    end if;
    if (select assigned_to from public.org_todos where id = 'ee1900f0-0000-0000-0000-000000000003') is distinct from v then
        raise exception '4: V''s to-do in A must stay assigned to V';
    end if;

    if exists (
        select 'i', id, assigned_to from public.interactions where org_id = 'ee190000-0000-0000-0000-00000000000b'
        union all
        select 't', id, assigned_to from public.org_todos where org_id = 'ee190000-0000-0000-0000-00000000000b'
        except
        select kind, id, assigned_to from zz_b_before
    ) or (select count(*) from zz_b_before) <> 3 then
        raise exception '4: nothing in B may change when U leaves A';
    end if;
    if (select assigned_to from public.interactions where id = 'ee1900e0-0000-0000-0000-000000000004') is distinct from u
       or (select assigned_to from public.org_todos where id = 'ee1900f0-0000-0000-0000-000000000002') is distinct from u then
        raise exception '4: U''s task and to-do in B must stay assigned to U';
    end if;

    -- The donors trigger still ran beside the new one.
    if (select assigned_to from public.donors where id = 'ee1900d0-0000-0000-0000-0000000000a1') is not null then
        raise exception '4: the donors trigger must still unassign A''s donor from U';
    end if;
    raise notice '4 passed: U leaving A unassigns U''s pending and completed tasks and to-do in A; V in A and all of B untouched; donors trigger still works';
end $$;

-- ── 5. V's login is deleted: the foreign key alone keeps V's tasks, unassigned
-- Deleting a login also removes its memberships, which fires the
-- member-removal trigger, and that trigger would clear V's tasks on its own.
-- The owner check no longer lets a task be owned by someone outside its
-- organisation, so the old trick (a task in B owned by V, who was never in B)
-- cannot be set up. Instead the member-removal trigger is switched off for
-- this one deletion, so whatever clears V's tasks must be the foreign key's
-- ON DELETE SET NULL.
--
-- ALTER TABLE … DISABLE TRIGGER is a catalogue change inside this
-- transaction: it is undone by the ROLLBACK at the end (or by any failure),
-- and is switched back on just below anyway. It does not touch the foreign
-- key, whose actions are internal triggers that DISABLE TRIGGER <name> leaves
-- alone. SET LOCAL session_replication_role = replica would NOT do: it turns
-- off foreign-key actions too, so nothing would clear the tasks and the check
-- would prove nothing.
alter table public.organization_members disable trigger on_org_member_delete_clear_task_owners;

do $$
declare
    v uuid := 'ee1900c0-0000-0000-0000-000000000002';
    n bigint;
begin
    if (select tgenabled from pg_trigger
        where tgrelid = 'public.organization_members'::regclass
          and tgname = 'on_org_member_delete_clear_task_owners') <> 'D' then
        raise exception '5: the member-removal trigger should be off for this check';
    end if;
    select count(*) into n from public.interactions
    where id in ('ee1900e0-0000-0000-0000-000000000003', 'ee1900e0-0000-0000-0000-000000000006') and assigned_to = v;
    if n <> 2 or not exists (select 1 from public.org_todos where id = 'ee1900f0-0000-0000-0000-000000000003' and assigned_to = v) then
        raise exception '5: before the deletion V must own tasks 03 and 06 and to-do 03';
    end if;

    delete from auth.users where id = v;

    select count(*) into n from public.interactions
    where id in ('ee1900e0-0000-0000-0000-000000000003', 'ee1900e0-0000-0000-0000-000000000006');
    if n <> 2 then
        raise exception '5: V''s tasks must not be deleted with V''s login, found % of 2', n;
    end if;
    select count(*) into n from public.interactions
    where id in ('ee1900e0-0000-0000-0000-000000000003', 'ee1900e0-0000-0000-0000-000000000006') and assigned_to is null;
    if n <> 2 then
        raise exception '5: the foreign key must unassign V''s tasks when V''s login is deleted, % of 2 unassigned', n;
    end if;
    if not exists (select 1 from public.org_todos where id = 'ee1900f0-0000-0000-0000-000000000003' and assigned_to is null) then
        raise exception '5: the foreign key must keep V''s to-do and unassign it when V''s login is deleted';
    end if;
    if exists (select 1 from public.organization_members where user_id = v) then
        raise exception '5: V''s membership should be gone with the login';
    end if;
    if (select assigned_to from public.interactions where id = 'ee1900e0-0000-0000-0000-000000000004') is distinct from 'ee1900c0-0000-0000-0000-000000000001'::uuid then
        raise exception '5: U''s task in B must be untouched by V''s deletion';
    end if;
    raise notice '5 passed: with the member-removal trigger off, deleting V''s login keeps V''s tasks and to-do, unassigned by the foreign key alone';
end $$;

alter table public.organization_members enable trigger on_org_member_delete_clear_task_owners;

do $$
begin
    if exists (
        select 1 from pg_trigger
        where tgrelid in ('public.organization_members'::regclass, 'public.interactions'::regclass, 'public.org_todos'::regclass)
          and not tgisinternal and tgenabled <> 'O'
    ) then
        raise exception '5: every trigger on organization_members, interactions and org_todos must be on again';
    end if;
end $$;

-- ── 6. Removing a whole organisation still works ───────────────────────────
-- The way lib/org-teardown.ts does it: donors first (their tasks go with
-- them), then the organisation, which removes its members (firing the
-- member-removal trigger, which sets NULL and so never meets the owner check)
-- and its to-dos in the same statement. B still has U and W as members, U's
-- to-do and W's task.
do $$
declare
    b uuid := 'ee190000-0000-0000-0000-00000000000b';
begin
    if (select count(*) from public.organization_members where organization_id = b) <> 2
       or not exists (select 1 from public.org_todos where org_id = b and assigned_to is not null) then
        raise exception '6: B should still have 2 members and an assigned to-do before it is removed';
    end if;
    delete from public.donors where org_id = b;
    delete from public.organizations where id = b;
    if exists (select 1 from public.organization_members where organization_id = b)
       or exists (select 1 from public.org_todos where org_id = b)
       or exists (select 1 from public.interactions where org_id = b) then
        raise exception '6: removing B should leave no members, to-dos or tasks of B';
    end if;
    raise notice '6 passed: an organisation with members, assigned tasks and assigned to-dos is removed without error';
end $$;

select 'task owners rehearsal: all checks passed' as result;

rollback;
