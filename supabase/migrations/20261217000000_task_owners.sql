-- Task owners: a task can be assigned to a teammate (Experience v2 slice 19).
--
-- Additive and re-runnable. Applied to production by hand (never
-- `supabase db push`); rehearse on the local stack first
-- (supabase/rehearsals/20261217000000_task_owners.sql).
--
--   * interactions.assigned_to: who a follow-up about a person is for. Only
--     meaningful on rows with type = 'task'; NULL means no one in particular.
--   * org_todos.assigned_to: the same for a to-do about no one.
--   * Both point at auth.users with ON DELETE SET NULL, so deleting a login
--     keeps the task and just leaves it unassigned.
--   * check_task_owner_is_member + its two triggers: an owner must be a
--     member of the task's organisation, or the write is refused with
--     'task_owner_not_member' (errcode 23514). Checked when a row is written
--     with an owner, when its owner is set, and when it moves to another donor
--     or organisation with its owner.
--   * clear_task_owners_on_member_removal + its trigger: when someone leaves an
--     organisation, their tasks there become unassigned (the same rule
--     clear_donor_assignments_on_member_removal already applies to donors).
--     Their tasks in other organisations are left alone.
--   Unassigning (by the app, the foreign key or the member-removal trigger)
--   always sets NULL, which the owner check never looks at.
--
-- Locks and cost (public.interactions and public.organization_members are busy:
-- the second is read on every signed-in request):
--   * Adding a nullable column with no default is a catalogue change only: no
--     table rewrite, and every existing row reads as NULL (unassigned).
--   * The foreign key is added in the same statement. Postgres checks existing
--     rows once (one pass over the table under the statement's brief exclusive
--     lock); with every value NULL nothing matches and nothing is looked up in
--     auth.users. NOT VALID + VALIDATE was considered and not used: it would
--     need a DO block to stay re-runnable, and saves only that one pass, which
--     is a fraction of a second at production's size.
--   * The two indexes are partial and start empty; building them reads the
--     table once and blocks writes (not reads) for that moment.
--   * Triggers are made with CREATE OR REPLACE TRIGGER, which swaps a trigger
--     in one step and blocks writes (not reads) for a moment. DROP TRIGGER IF
--     EXISTS is not used: it takes an exclusive lock that stops readers too
--     (even when there is nothing to drop) and leaves a moment with no trigger.
--   * lock_timeout covers every statement that locks a table, to the end of
--     the file: a statement gives up after 5 seconds rather than queue every
--     reader and writer behind it if a long query holds the table. If one
--     gives up, simply run the file again.
--   * The owner check runs only for a row that names an owner (its WHEN
--     clause), so every other write to interactions is untouched. It reads one
--     organization_members row by its unique (user_id, organization_id) index.
--   * Nothing else scans or rewrites the table: no CHECK constraint, no
--     backfill.
--
-- Everything is for the service role only; the app passes the signed-in
-- user's organisation and checks the assignee is a member of it.

SET lock_timeout = '5s';

-- ── Who a task is for ──────────────────────────────────────────────────────
-- On a re-run the column already exists and is skipped whole (with a notice),
-- foreign key included, so the end state is the same.

ALTER TABLE "public"."interactions"
    ADD COLUMN IF NOT EXISTS "assigned_to" "uuid" REFERENCES "auth"."users"("id") ON DELETE SET NULL;

ALTER TABLE "public"."org_todos"
    ADD COLUMN IF NOT EXISTS "assigned_to" "uuid" REFERENCES "auth"."users"("id") ON DELETE SET NULL;

COMMENT ON COLUMN "public"."interactions"."assigned_to" IS
    'Teammate a task (type = ''task'') is assigned to; NULL = unassigned. Ignored on other types. Must be a member of the organisation. Cleared when they leave the organisation or their login is deleted.';
COMMENT ON COLUMN "public"."org_todos"."assigned_to" IS
    'Teammate this to-do is assigned to; NULL = unassigned. Must be a member of the organisation. Cleared when they leave the organisation or their login is deleted.';

-- ── Finding a person's tasks ───────────────────────────────────────────────
-- Leading with assigned_to, so the foreign key's ON DELETE SET NULL (deleting
-- a login) and the trigger below (leaving an organisation) look the rows up
-- instead of reading the whole table. Only assigned rows are indexed.

CREATE INDEX IF NOT EXISTS "interactions_assigned_to_idx"
    ON "public"."interactions" ("assigned_to")
    WHERE "assigned_to" IS NOT NULL;

CREATE INDEX IF NOT EXISTS "org_todos_assigned_to_idx"
    ON "public"."org_todos" ("assigned_to")
    WHERE "assigned_to" IS NOT NULL;

-- ── Leaving an organisation unassigns your tasks there ─────────────────────
-- Runs as its owner (SECURITY DEFINER) with an empty search_path, so every
-- table is written in full (public.…): an unqualified name here would make
-- every member removal fail. Open and finished tasks alike, only in the
-- organisation the person left.

CREATE OR REPLACE FUNCTION "public"."clear_task_owners_on_member_removal"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
BEGIN
    UPDATE "public"."interactions"
        SET "assigned_to" = NULL
        WHERE "org_id" = OLD."organization_id"
          AND "assigned_to" = OLD."user_id";

    UPDATE "public"."org_todos"
        SET "assigned_to" = NULL
        WHERE "org_id" = OLD."organization_id"
          AND "assigned_to" = OLD."user_id";

    RETURN OLD;
END;
$$;

ALTER FUNCTION "public"."clear_task_owners_on_member_removal"() OWNER TO "postgres";

-- Beside on_org_member_delete_clear_assignments (donors), which is unchanged.
CREATE OR REPLACE TRIGGER "on_org_member_delete_clear_task_owners"
    AFTER DELETE ON "public"."organization_members"
    FOR EACH ROW EXECUTE FUNCTION "public"."clear_task_owners_on_member_removal"();

-- ── An owner must be a member of the task's organisation ───────────────────
-- The app checks this before it writes; this is the second line, for someone
-- removed in the moment between the check and the write, and for any writer
-- that is not the app.
--
-- The membership row is read FOR KEY SHARE (as a foreign key check does), so
-- a removal of that membership running at the same time waits for this write
-- to commit, and its trigger above then sees and clears the new owner; a
-- removal that got there first makes this check find no row and refuse. Two
-- such writes crossing on the same task can end in a deadlock that Postgres
-- breaks by failing one of them, which can simply be retried.
--
-- The triggers fire BEFORE the row is written, only when it names an owner
-- (WHEN below; NULL is never checked), on insert and on an update that sets
-- the owner or moves the row to another donor or organisation. Before-row
-- triggers fire in name order, so on interactions this one (…_task_owner_…)
-- runs after interactions_set_org_id (…_set_org_id), which fills org_id from
-- the donor first; the donor is only a fallback for an empty org_id.

CREATE OR REPLACE FUNCTION "public"."check_task_owner_is_member"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
DECLARE
    v_org "uuid" := NEW."org_id";
BEGIN
    IF v_org IS NULL AND TG_TABLE_NAME = 'interactions' THEN
        SELECT d."org_id" INTO v_org FROM "public"."donors" d WHERE d."id" = NEW."donor_id";
    END IF;

    PERFORM 1
        FROM "public"."organization_members" m
        WHERE m."organization_id" = v_org
          AND m."user_id" = NEW."assigned_to"
        FOR KEY SHARE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'task_owner_not_member: the owner is not a member of the task''s organisation'
            USING ERRCODE = '23514';
    END IF;

    RETURN NEW;
END;
$$;

ALTER FUNCTION "public"."check_task_owner_is_member"() OWNER TO "postgres";

CREATE OR REPLACE TRIGGER "interactions_task_owner_member"
    BEFORE INSERT OR UPDATE OF "assigned_to", "donor_id", "org_id" ON "public"."interactions"
    FOR EACH ROW WHEN (NEW."assigned_to" IS NOT NULL)
    EXECUTE FUNCTION "public"."check_task_owner_is_member"();

CREATE OR REPLACE TRIGGER "org_todos_task_owner_member"
    BEFORE INSERT OR UPDATE OF "assigned_to", "org_id" ON "public"."org_todos"
    FOR EACH ROW WHEN (NEW."assigned_to" IS NOT NULL)
    EXECUTE FUNCTION "public"."check_task_owner_is_member"();

-- ── Access: server only ────────────────────────────────────────────────────

REVOKE ALL ON FUNCTION "public"."check_task_owner_is_member"() FROM PUBLIC, "anon", "authenticated";
GRANT EXECUTE ON FUNCTION "public"."check_task_owner_is_member"() TO "service_role";

REVOKE ALL ON FUNCTION "public"."clear_task_owners_on_member_removal"() FROM PUBLIC, "anon", "authenticated";
GRANT EXECUTE ON FUNCTION "public"."clear_task_owners_on_member_removal"() TO "service_role";

RESET lock_timeout;
