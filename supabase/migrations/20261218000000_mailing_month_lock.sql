-- Group email: the monthly limit is checked again inside the database, one
-- send at a time per organisation.
--
-- Before this, the app read the month's count, compared it with the limit and
-- then called queue_mailing. Two sends started at the same instant could both
-- read the same count, both pass, and together go over the limit (the free
-- trial's 100 a month, or the 15,000 of a paid plan).
--
-- queue_mailing_within takes a per-organisation lock for the rest of its
-- transaction, refuses a send that is too big for one email (-4) or would take
-- the organisation over its month (-3), and otherwise hands over to
-- queue_mailing unchanged. The lock is held until the recipients are written
-- and committed, so the next send of the same organisation counts them.
--
-- Additive only: no table changes, queue_mailing stays as it is so the app
-- already running keeps working until the new code is deployed.
--
-- Returns, as queue_mailing: the number queued, 0 for nobody, -1 not a draft,
-- -2 changed since it was read; and new: -3 over the month, -4 too many for
-- one email. Service role only.
--
-- Applying by hand: run NOTIFY pgrst, 'reload schema'; afterwards, or the API
-- will not see the new function until it reloads on its own (the app then
-- falls back to queue_mailing and logs an error each time).

CREATE OR REPLACE FUNCTION "public"."queue_mailing_within"(
    "p_mailing_id" "uuid",
    "p_org_id" "uuid",
    "p_user_id" "uuid",
    "p_frozen" "jsonb",
    "p_recipients" "jsonb",
    "p_expected_updated_at" timestamp with time zone,
    "p_per_email" integer,
    "p_per_month" integer
)
    RETURNS integer
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
DECLARE
    v_updated_at timestamp with time zone;
    v_wanted integer;
    v_used bigint;
    v_since timestamp with time zone;
BEGIN
    IF "p_per_email" IS NULL OR "p_per_email" < 1 OR "p_per_month" IS NULL OR "p_per_month" < 1 THEN
        RAISE EXCEPTION 'queue_mailing_within: limits must be positive';
    END IF;
    IF pg_catalog.jsonb_typeof("p_recipients") IS DISTINCT FROM 'array' THEN
        RAISE EXCEPTION 'queue_mailing_within: malformed input';
    END IF;

    -- One send at a time per organisation, until this transaction ends.
    PERFORM pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtextextended('mailing-month:' || "p_org_id"::text, 0)
    );

    -- queue_mailing's own answers (-1 not a draft, -2 changed) come before any limit.
    SELECT m."updated_at" INTO v_updated_at
    FROM "public"."mailings" m
    WHERE m."id" = "p_mailing_id"
      AND m."org_id" = "p_org_id"
      AND m."status" = 'draft'
    FOR UPDATE;
    IF NOT FOUND THEN
        RETURN -1;
    END IF;
    IF "p_expected_updated_at" IS NULL OR v_updated_at IS DISTINCT FROM "p_expected_updated_at" THEN
        RETURN -2;
    END IF;

    v_wanted := pg_catalog.jsonb_array_length("p_recipients");
    IF v_wanted > "p_per_email" THEN
        RETURN -4;
    END IF;

    -- This calendar month in UTC, counted as mailing_org_volume counts it,
    -- leaving out any rows this draft still holds (queue_mailing clears them).
    v_since := pg_catalog.date_trunc('month', pg_catalog.now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC';
    SELECT count(*) INTO v_used
    FROM "public"."mailing_recipients" r
    WHERE r."org_id" = "p_org_id"
      AND r."mailing_id" <> "p_mailing_id"
      AND (
            r."sent_at" >= v_since
            OR r."status" = 'queued'
            OR (r."status" = 'sending' AND r."claimed_at" >= v_since)
          );
    IF v_used + v_wanted > "p_per_month" THEN
        RETURN -3;
    END IF;

    RETURN "public"."queue_mailing"(
        "p_mailing_id", "p_org_id", "p_user_id", "p_frozen", "p_recipients", "p_expected_updated_at"
    );
END;
$$;

REVOKE ALL ON FUNCTION "public"."queue_mailing_within"("uuid", "uuid", "uuid", "jsonb", "jsonb", timestamp with time zone, integer, integer) FROM PUBLIC, "anon", "authenticated";
GRANT EXECUTE ON FUNCTION "public"."queue_mailing_within"("uuid", "uuid", "uuid", "jsonb", "jsonb", timestamp with time zone, integer, integer) TO "service_role";
