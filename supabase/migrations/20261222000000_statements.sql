-- Year-end statements on Mailings (Settings release 3c, part B).
--
-- A statement send is an ordinary group email row (`mailings`) plus a mark in
-- a side table, with each person's gifts frozen on their recipient row when the
-- send is queued. Sending then goes through the group-email functions as they
-- are, which is what keeps "nobody is emailed twice" true for statements too.
--
-- Additive and safe to run twice. Applied to production by hand (never
-- `supabase db push`); rehearse on the local stack first
-- (supabase/rehearsals/20261222000000_statements.sql, and run the two older
-- mailing rehearsals again unchanged).
--
--   mailing_statements           the mark: which year a send is the statements
--                                for, with the note, tax ID and tax wording as
--                                they were when it was queued
--   mailing_recipients.statement each person's statement as it was sent: name,
--                                address, every gift, the totals (null for a
--                                group email)
--   statement_totals             per person, what they gave in a calendar year:
--                                direct gifts, and gifts through a donor-advised
--                                fund kept apart
--   statement_gifts              the gifts behind those totals, one row each
--   statement_sections           the same gifts as the statement itself, one
--                                section per person (what is frozen and what
--                                the preview shows, so the two cannot differ)
--   statement_sent               who already has a year's statement
--   queue_statements             starts a statement send, all or nothing
--   claim_mailing_batch          one added condition: a statement still goes to
--                                someone who unsubscribed from group email. An
--                                address that bounced or complained is held
--                                back as before. A group email is handed out
--                                exactly as it was.
--
-- Tables and functions are for the service role only; the app passes the
-- signed-in user's organisation, and every statement filters by it.
--
-- Applying by hand: the last line asks the API to reload its schema, so the
-- new functions are visible at once.

set lock_timeout = '5s';

-- ── The mark ───────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS "public"."mailing_statements" (
    "mailing_id" "uuid" PRIMARY KEY,
    "org_id" "uuid" NOT NULL REFERENCES "public"."organizations"("id") ON DELETE CASCADE,
    "year" integer NOT NULL,
    "note" "text",
    "tax_id" "text",
    "tax_wording" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "mailing_statements_mailing_org_fkey"
        FOREIGN KEY ("mailing_id", "org_id") REFERENCES "public"."mailings"("id", "org_id") ON DELETE CASCADE,
    CONSTRAINT "mailing_statements_year_check"
        CHECK ("year" BETWEEN 1900 AND 2200),
    CONSTRAINT "mailing_statements_note_check"
        CHECK ("note" IS NULL OR char_length("note") <= 600),
    CONSTRAINT "mailing_statements_tax_id_check"
        CHECK ("tax_id" IS NULL OR char_length("tax_id") <= 100),
    CONSTRAINT "mailing_statements_tax_wording_check"
        CHECK ("tax_wording" IS NULL OR char_length("tax_wording") <= 5000)
);

CREATE INDEX IF NOT EXISTS "mailing_statements_org_id_year_idx"
    ON "public"."mailing_statements" USING "btree" ("org_id", "year");

ALTER TABLE "public"."mailing_statements" ENABLE ROW LEVEL SECURITY;

-- Deny by default: no policies, and no table privileges for client roles.
REVOKE ALL ON TABLE "public"."mailing_statements" FROM "anon";
REVOKE ALL ON TABLE "public"."mailing_statements" FROM "authenticated";
GRANT ALL ON TABLE "public"."mailing_statements" TO "service_role";

-- ── Each person's statement, as sent ───────────────────────────────────────

ALTER TABLE "public"."mailing_recipients"
    ADD COLUMN IF NOT EXISTS "statement" "jsonb";

COMMENT ON COLUMN "public"."mailing_recipients"."statement" IS 'Year-end statements only: { sections: [{ donorId, name, address, gifts, total, dafGifts, dafTotal }] }, frozen by queue_statements. Null for a group email.';

-- ── What each person gave in a calendar year ───────────────────────────────
-- Shared rules, as Giving uses: both ends of the year count; a gift with no
-- amount or no date is not counted; a negative amount is added like any other.
-- A gift whose payment method is `daf` came through a donor-advised fund: the
-- fund's sponsor already gave the tax receipt, so it is counted apart.

CREATE OR REPLACE FUNCTION "public"."statement_totals"(
    "p_org_id" "uuid",
    "p_year" integer
)
    RETURNS TABLE("donor_id" "uuid", "direct_total" numeric, "direct_count" bigint, "daf_total" numeric, "daf_count" bigint)
    LANGUAGE "sql" STABLE
    SET "search_path" TO ''
    AS $$
    SELECT d."donor_id",
           COALESCE(sum(d."amount") FILTER (WHERE d."payment_method" <> 'daf'), 0),
           count(*) FILTER (WHERE d."payment_method" <> 'daf'),
           COALESCE(sum(d."amount") FILTER (WHERE d."payment_method" = 'daf'), 0),
           count(*) FILTER (WHERE d."payment_method" = 'daf')
    FROM "public"."donations" d
    JOIN "public"."donors" p ON p."id" = d."donor_id" AND p."org_id" = "p_org_id"
    WHERE d."org_id" = "p_org_id"
      AND d."amount" IS NOT NULL
      AND d."date" >= pg_catalog.make_date("p_year", 1, 1)
      AND d."date" <= pg_catalog.make_date("p_year", 12, 31)
    GROUP BY d."donor_id"
$$;

CREATE OR REPLACE FUNCTION "public"."statement_gifts"(
    "p_org_id" "uuid",
    "p_year" integer,
    "p_donor_ids" "uuid"[]
)
    RETURNS TABLE("donor_id" "uuid", "gift_id" "uuid", "gift_date" "date", "amount" numeric, "fund" "text", "is_daf" boolean)
    LANGUAGE "sql" STABLE
    SET "search_path" TO ''
    AS $$
    SELECT d."donor_id", d."id", d."date", d."amount", o."name", d."payment_method" = 'daf'
    FROM "public"."donations" d
    JOIN "public"."donors" p ON p."id" = d."donor_id" AND p."org_id" = "p_org_id"
    LEFT JOIN "public"."org_donation_options" o
           ON o."id" = d."fund_id" AND o."org_id" = "p_org_id" AND o."type" = 'fund'
    WHERE d."org_id" = "p_org_id"
      AND d."donor_id" = ANY ("p_donor_ids")
      AND d."amount" IS NOT NULL
      AND d."date" >= pg_catalog.make_date("p_year", 1, 1)
      AND d."date" <= pg_catalog.make_date("p_year", 12, 31)
    ORDER BY d."donor_id", d."date", d."id"
$$;

-- ── The statement itself, one section per person ───────────────────────────
-- A JSON array, by name. A person with no gift in the year has no section.
-- The address is the mailing address when one is on file, else the billing
-- address, as stored (the app lays it out). Used both to freeze a send and to
-- show the preview, so what is previewed is what is sent.

CREATE OR REPLACE FUNCTION "public"."statement_sections"(
    "p_org_id" "uuid",
    "p_year" integer,
    "p_donor_ids" "uuid"[]
)
    RETURNS "jsonb"
    LANGUAGE "sql" STABLE
    SET "search_path" TO ''
    AS $$
    SELECT COALESCE(pg_catalog.jsonb_agg(s."section" ORDER BY s."name", s."donor_id"), '[]'::"jsonb")
    FROM (
        SELECT p."id" AS "donor_id",
               pg_catalog.btrim(COALESCE(p."display_name", '')) AS "name",
               pg_catalog.jsonb_build_object(
                   'donorId', p."id",
                   'name', pg_catalog.btrim(COALESCE(p."display_name", '')),
                   'address', CASE
                       WHEN pg_catalog.btrim(COALESCE(p."mailing_address", '')) <> '' THEN
                           pg_catalog.jsonb_build_object(
                               'street', p."mailing_address", 'city', p."mailing_city",
                               'state', p."mailing_state", 'zip', p."mailing_zip")
                       ELSE
                           pg_catalog.jsonb_build_object(
                               'street', p."billing_address", 'city', p."city",
                               'state', p."state", 'zip', p."zip")
                   END,
                   'gifts', COALESCE(
                       pg_catalog.jsonb_agg(
                           pg_catalog.jsonb_build_object(
                               'date', pg_catalog.to_char(g."gift_date", 'YYYY-MM-DD'),
                               'amount', g."amount",
                               'fund', g."fund")
                           ORDER BY g."gift_date", g."gift_id")
                       FILTER (WHERE NOT g."is_daf"), '[]'::"jsonb"),
                   'total', COALESCE(sum(g."amount") FILTER (WHERE NOT g."is_daf"), 0),
                   'dafGifts', COALESCE(
                       pg_catalog.jsonb_agg(
                           pg_catalog.jsonb_build_object(
                               'date', pg_catalog.to_char(g."gift_date", 'YYYY-MM-DD'),
                               'amount', g."amount",
                               'fund', g."fund")
                           ORDER BY g."gift_date", g."gift_id")
                       FILTER (WHERE g."is_daf"), '[]'::"jsonb"),
                   'dafTotal', COALESCE(sum(g."amount") FILTER (WHERE g."is_daf"), 0)
               ) AS "section"
        FROM "public"."donors" p
        JOIN "public"."statement_gifts"("p_org_id", "p_year", "p_donor_ids") g ON g."donor_id" = p."id"
        WHERE p."org_id" = "p_org_id"
          AND p."id" = ANY ("p_donor_ids")
        GROUP BY p."id"
    ) s
$$;

-- ── Who already has a year's statement ─────────────────────────────────────
-- One row per person a statement email for that year went to, or may have gone
-- to. `sent_at` is the latest one the mail service accepted; `unconfirmed` is
-- true when one was handed out and never confirmed (it may have arrived).

CREATE OR REPLACE FUNCTION "public"."statement_sent"(
    "p_org_id" "uuid",
    "p_year" integer
)
    RETURNS TABLE("donor_id" "uuid", "sent_at" timestamp with time zone, "unconfirmed" boolean)
    LANGUAGE "sql" STABLE
    SET "search_path" TO ''
    AS $$
    SELECT u."donor_id",
           max(r."sent_at") FILTER (WHERE r."status" IN ('sent', 'delivered', 'complained')),
           COALESCE(bool_or(r."status" IN ('unconfirmed', 'sending')), false)
    FROM "public"."mailing_statements" s
    JOIN "public"."mailing_recipients" r ON r."mailing_id" = s."mailing_id" AND r."org_id" = s."org_id"
    CROSS JOIN LATERAL pg_catalog.unnest(r."donor_ids") AS u("donor_id")
    WHERE s."org_id" = "p_org_id"
      AND s."year" = "p_year"
      AND r."status" IN ('sent', 'delivered', 'complained', 'unconfirmed', 'sending')
    GROUP BY u."donor_id"
$$;

-- ── Start a statement send ─────────────────────────────────────────────────
-- One transaction: either the send exists, `sending`, with every recipient and
-- their frozen statement, or nothing was written. Under the same
-- per-organisation lock as queue_mailing_within (which it calls unchanged, so
-- the per-email and monthly limits apply and are counted the same way).
--   p_mark:        { subject, note, tax_id, tax_wording } as they are now
--   p_frozen:      as queue_mailing: { audience_label, left_out, from_name,
--                  from_email, reply_to, org_snapshot }
--   p_recipients:  as queue_mailing: [{ email, name, first_name, donor_ids, token }]
--   p_second_copy: people the sender chose to send a second copy to
-- Returns the new email's id and the number queued. Refusals return no id and
-- a code: 0 nobody to send to; -3 over the month; -4 too many for one email
-- (both from queue_mailing_within); -5 a statement send for this year is still
-- running; -6 someone on the list already has this year's statement (or may
-- have) and was not chosen for a second copy; -7 someone on the list no longer
-- has a gift in the year, so there is nothing to state.

CREATE OR REPLACE FUNCTION "public"."queue_statements"(
    "p_org_id" "uuid",
    "p_user_id" "uuid",
    "p_year" integer,
    "p_mark" "jsonb",
    "p_frozen" "jsonb",
    "p_recipients" "jsonb",
    "p_second_copy" "uuid"[],
    "p_per_email" integer,
    "p_per_month" integer
)
    RETURNS TABLE("mailing_id" "uuid", "code" integer)
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
DECLARE
    v_id uuid;
    v_updated_at timestamp with time zone;
    v_code integer;
    v_subject text := pg_catalog.btrim(COALESCE("p_mark"->>'subject', ''));
BEGIN
    IF "p_year" IS NULL OR "p_year" < 1900 OR "p_year" > 2200 THEN
        RAISE EXCEPTION 'queue_statements: year out of range';
    END IF;
    IF pg_catalog.jsonb_typeof("p_mark") IS DISTINCT FROM 'object'
       OR pg_catalog.jsonb_typeof("p_frozen") IS DISTINCT FROM 'object'
       OR pg_catalog.jsonb_typeof("p_recipients") IS DISTINCT FROM 'array'
       OR v_subject = '' THEN
        RAISE EXCEPTION 'queue_statements: malformed input';
    END IF;

    -- One send at a time per organisation, until this transaction ends. The
    -- same lock queue_mailing_within takes (taking it again there is free).
    PERFORM pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtextextended('mailing-month:' || "p_org_id"::text, 0)
    );

    IF EXISTS (
        SELECT 1
        FROM "public"."mailing_statements" s
        JOIN "public"."mailings" m ON m."id" = s."mailing_id" AND m."org_id" = s."org_id"
        WHERE s."org_id" = "p_org_id"
          AND s."year" = "p_year"
          AND m."status" = 'sending'
    ) THEN
        RETURN QUERY SELECT NULL::"uuid", -5;
        RETURN;
    END IF;

    IF EXISTS (
        SELECT 1
        FROM pg_catalog.jsonb_array_elements("p_recipients") AS e
        CROSS JOIN LATERAL pg_catalog.jsonb_array_elements_text(
            CASE WHEN pg_catalog.jsonb_typeof(e->'donor_ids') = 'array' THEN e->'donor_ids' ELSE '[]'::"jsonb" END
        ) AS d("id")
        JOIN "public"."statement_sent"("p_org_id", "p_year") s ON s."donor_id" = d."id"::"uuid"
        WHERE NOT (d."id"::"uuid" = ANY (COALESCE("p_second_copy", '{}'::"uuid"[])))
    ) THEN
        RETURN QUERY SELECT NULL::"uuid", -6;
        RETURN;
    END IF;

    -- The email row. A draft only inside this transaction: queue_mailing_within
    -- turns it into `sending`, or it is deleted again below.
    INSERT INTO "public"."mailings" ("org_id", "status", "subject", "look", "from_style", "created_by")
    VALUES ("p_org_id", 'draft', pg_catalog.left(v_subject, 300), 'branded', 'org', "p_user_id")
    RETURNING "id", "updated_at" INTO v_id, v_updated_at;

    INSERT INTO "public"."mailing_statements" ("mailing_id", "org_id", "year", "note", "tax_id", "tax_wording")
    VALUES (v_id, "p_org_id", "p_year",
            NULLIF(pg_catalog.btrim(COALESCE("p_mark"->>'note', '')), ''),
            NULLIF(pg_catalog.btrim(COALESCE("p_mark"->>'tax_id', '')), ''),
            NULLIF(pg_catalog.btrim(COALESCE("p_mark"->>'tax_wording', '')), ''));

    v_code := "public"."queue_mailing_within"(
        v_id, "p_org_id", "p_user_id", "p_frozen", "p_recipients", v_updated_at, "p_per_email", "p_per_month"
    );
    IF v_code <= 0 THEN
        -- Refused: the mark and any rows go with the email (foreign keys).
        DELETE FROM "public"."mailings" m WHERE m."id" = v_id AND m."org_id" = "p_org_id";
        RETURN QUERY SELECT NULL::"uuid", v_code;
        RETURN;
    END IF;

    -- Each person's statement, read from the database now and never again.
    UPDATE "public"."mailing_recipients" r
    SET "statement" = pg_catalog.jsonb_build_object(
            'sections', "public"."statement_sections"("p_org_id", "p_year", r."donor_ids"))
    WHERE r."mailing_id" = v_id
      AND r."org_id" = "p_org_id";

    IF EXISTS (
        SELECT 1 FROM "public"."mailing_recipients" r
        WHERE r."mailing_id" = v_id
          AND r."org_id" = "p_org_id"
          AND pg_catalog.jsonb_array_length(r."statement"->'sections') = 0
    ) THEN
        DELETE FROM "public"."mailings" m WHERE m."id" = v_id AND m."org_id" = "p_org_id";
        RETURN QUERY SELECT NULL::"uuid", -7;
        RETURN;
    END IF;

    RETURN QUERY SELECT v_id, v_code;
END;
$$;

-- ── Hand out the next recipients of one email ──────────────────────────────
-- As in 20261209000000_mailings.sql, with ONE added condition in step 4 (the
-- "AND (" block on the do-not-email list): for an email marked as a statement
-- send, only an address that bounced or complained is left out; someone who
-- unsubscribed from group email still gets their statement. For every other
-- email the condition is always true, so a group email is handed out exactly
-- as before.

CREATE OR REPLACE FUNCTION "public"."claim_mailing_batch"(
    "p_mailing_id" "uuid",
    "p_org_id" "uuid",
    "p_limit" integer
)
    RETURNS SETOF "public"."mailing_recipients"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
DECLARE
    v_limit integer := LEAST(GREATEST(COALESCE("p_limit", 1), 1), 100);
    v_stale uuid;
    v_batch uuid;
    v_ids uuid[];
BEGIN
    PERFORM pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtextextended('claim_mailing_batch:' || "p_mailing_id"::text, 0)
    );

    IF NOT EXISTS (
        SELECT 1 FROM "public"."mailings" m
        WHERE m."id" = "p_mailing_id"
          AND m."org_id" = "p_org_id"
          AND m."status" = 'sending'
    ) THEN
        RETURN;
    END IF;

    UPDATE "public"."mailing_recipients" r
    SET "status" = 'unconfirmed',
        "error" = 'Could not confirm whether this was sent.'
    WHERE r."mailing_id" = "p_mailing_id"
      AND r."org_id" = "p_org_id"
      AND r."status" = 'sending'
      AND COALESCE(r."first_claimed_at", r."claimed_at") < pg_catalog.now() - interval '23 hours';

    SELECT r."claim_batch" INTO v_stale
    FROM "public"."mailing_recipients" r
    WHERE r."mailing_id" = "p_mailing_id"
      AND r."org_id" = "p_org_id"
      AND r."status" = 'sending'
      AND r."claimed_at" < pg_catalog.now() - interval '3 minutes'
    ORDER BY r."claimed_at", r."claim_batch"
    LIMIT 1;

    IF FOUND THEN
        RETURN QUERY
        UPDATE "public"."mailing_recipients" r
        SET "claimed_at" = pg_catalog.now(),
            "attempts" = r."attempts" + 1
        WHERE r."mailing_id" = "p_mailing_id"
          AND r."org_id" = "p_org_id"
          AND r."status" = 'sending'
          AND r."claim_batch" IS NOT DISTINCT FROM v_stale
        RETURNING r.*;
        RETURN;
    END IF;

    -- Anyone who unsubscribed after the email was queued is not sent to.
    -- Done here, in the same transaction as the claim, so a batch never holds
    -- such a person and its emails never change between tries.
    UPDATE "public"."mailing_recipients" r
    SET "status" = 'failed',
        "error" = 'Unsubscribed before this was sent.'
    WHERE r."mailing_id" = "p_mailing_id"
      AND r."org_id" = "p_org_id"
      AND r."status" = 'queued'
      AND EXISTS (
          SELECT 1 FROM "public"."mailing_opt_outs" o
          WHERE o."org_id" = "p_org_id" AND o."email_key" = r."email_key"
            -- The one added condition (year-end statements).
            AND (
                o."reason" IN ('bounced', 'complained')
                OR NOT EXISTS (
                    SELECT 1 FROM "public"."mailing_statements" s
                    WHERE s."mailing_id" = "p_mailing_id" AND s."org_id" = "p_org_id"
                )
            )
      );

    -- Pick the ids first, in their own statement. Inside the UPDATE the
    -- planner may run the LIMIT subquery once per row; rows this same UPDATE
    -- has already changed are then skipped by its FOR UPDATE, and the limit
    -- stops limiting (seen on the local stack: 5 rows claimed for a limit of 2).
    SELECT COALESCE(pg_catalog.array_agg(q."id"), '{}') INTO v_ids
    FROM (
        SELECT q2."id"
        FROM "public"."mailing_recipients" q2
        WHERE q2."mailing_id" = "p_mailing_id"
          AND q2."org_id" = "p_org_id"
          AND q2."status" = 'queued'
        ORDER BY q2."email_key"
        LIMIT v_limit
        FOR UPDATE
    ) q;

    v_batch := pg_catalog.gen_random_uuid();

    RETURN QUERY
    UPDATE "public"."mailing_recipients" r
    SET "status" = 'sending',
        "claim_batch" = v_batch,
        "claimed_at" = pg_catalog.now(),
        "first_claimed_at" = pg_catalog.now(),
        "singles" = false,
        "attempts" = 1
    WHERE r."id" = ANY (v_ids)
      AND r."mailing_id" = "p_mailing_id"
      AND r."org_id" = "p_org_id"
      AND r."status" = 'queued'
    RETURNING r.*;
END;
$$;

-- ── Access: server only ────────────────────────────────────────────────────

REVOKE ALL ON FUNCTION "public"."statement_totals"("uuid", integer) FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."statement_gifts"("uuid", integer, "uuid"[]) FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."statement_sections"("uuid", integer, "uuid"[]) FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."statement_sent"("uuid", integer) FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."queue_statements"("uuid", "uuid", integer, "jsonb", "jsonb", "jsonb", "uuid"[], integer, integer) FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."claim_mailing_batch"("uuid", "uuid", integer) FROM PUBLIC, "anon", "authenticated";
GRANT EXECUTE ON FUNCTION "public"."statement_totals"("uuid", integer) TO "service_role";
GRANT EXECUTE ON FUNCTION "public"."statement_gifts"("uuid", integer, "uuid"[]) TO "service_role";
GRANT EXECUTE ON FUNCTION "public"."statement_sections"("uuid", integer, "uuid"[]) TO "service_role";
GRANT EXECUTE ON FUNCTION "public"."statement_sent"("uuid", integer) TO "service_role";
GRANT EXECUTE ON FUNCTION "public"."queue_statements"("uuid", "uuid", integer, "jsonb", "jsonb", "jsonb", "uuid"[], integer, integer) TO "service_role";
GRANT EXECUTE ON FUNCTION "public"."claim_mailing_batch"("uuid", "uuid", integer) TO "service_role";

NOTIFY pgrst, 'reload schema';
