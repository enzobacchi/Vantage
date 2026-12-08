-- Grants (Experience v2 slice 10, release 1: deadlines and money).
--
-- Additive and re-runnable. Applied to production by hand (never
-- `supabase db push`); rehearse on the local stack first
-- (supabase/rehearsals/20261208000000_grants.sql).
--
--   * grants: one row per grant. A funder is a name, optionally linked to a
--     donor record in the same organisation (the link is cleared if that donor
--     is deleted). Grant money is kept apart from gifts: nothing here touches
--     donations, totals or QuickBooks.
--   * grant_due_items: what is owed to the funder and when. Repeating ones
--     (from_repeat) are stored as real rows, one per period, made by the app
--     from the grant's rule; one-off ones carry their own date.
--   * grant_payments: money received on a grant, optionally for one sent item.
--   * save_grant: inserts or updates a grant and its unsent deadlines in one
--     step. grant_totals: per-grant sums, done in the database.
--
-- A deadline and a payment always belong to the same organisation as their
-- grant, and a payment's item to the same grant: composite foreign keys make
-- any other combination impossible, whatever the caller passes.
--
-- Row-level security on with no policies, and no privileges for client roles:
-- everything goes through the service role, which the app calls with the
-- signed-in user's organisation (frontend/lib/grants, app/actions/grants.ts).

-- ── Grants ─────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS "public"."grants" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL PRIMARY KEY,
    "org_id" "uuid" NOT NULL REFERENCES "public"."organizations"("id") ON DELETE CASCADE,
    "funder_name" "text" NOT NULL,
    "donor_id" "uuid" REFERENCES "public"."donors"("id") ON DELETE SET NULL,
    "purpose" "text",
    "kind" "text" NOT NULL,
    "awarded_amount" numeric(12,2) NOT NULL,
    "starts_on" "date" NOT NULL,
    "ends_on" "date",
    "repeat_cadence" "text",
    "repeat_day" smallint,
    "repeat_label" "text",
    "note" "text",
    "created_by" "uuid" REFERENCES "auth"."users"("id") ON DELETE SET NULL,
    "updated_by" "uuid" REFERENCES "auth"."users"("id") ON DELETE SET NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "grants_id_org_key" UNIQUE ("id", "org_id"),
    CONSTRAINT "grants_funder_name_check" CHECK (char_length(btrim("funder_name")) BETWEEN 1 AND 120),
    CONSTRAINT "grants_purpose_check" CHECK ("purpose" IS NULL OR char_length("purpose") <= 120),
    CONSTRAINT "grants_note_check" CHECK ("note" IS NULL OR char_length("note") <= 500),
    CONSTRAINT "grants_kind_check" CHECK ("kind" = ANY (ARRAY['reimbursement'::"text", 'award'::"text"])),
    CONSTRAINT "grants_awarded_amount_check" CHECK ("awarded_amount" >= 0),
    CONSTRAINT "grants_dates_check" CHECK ("ends_on" IS NULL OR "ends_on" >= "starts_on"),
    CONSTRAINT "grants_repeat_cadence_check" CHECK ("repeat_cadence" IS NULL OR "repeat_cadence" = ANY (ARRAY['monthly'::"text", 'quarterly'::"text"])),
    CONSTRAINT "grants_repeat_day_check" CHECK ("repeat_day" IS NULL OR "repeat_day" BETWEEN 1 AND 31),
    CONSTRAINT "grants_repeat_label_check" CHECK ("repeat_label" IS NULL OR char_length(btrim("repeat_label")) BETWEEN 1 AND 80),
    -- A repeating rule is all or nothing, and needs an end date.
    CONSTRAINT "grants_repeat_rule_check" CHECK (
        ("repeat_cadence" IS NULL AND "repeat_day" IS NULL AND "repeat_label" IS NULL)
        OR ("repeat_cadence" IS NOT NULL AND "repeat_day" IS NOT NULL AND "repeat_label" IS NOT NULL AND "ends_on" IS NOT NULL)
    )
);

CREATE INDEX IF NOT EXISTS "grants_org_idx" ON "public"."grants" ("org_id");
CREATE INDEX IF NOT EXISTS "grants_donor_idx" ON "public"."grants" ("donor_id") WHERE "donor_id" IS NOT NULL;

-- ── What is owed, and when ─────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS "public"."grant_due_items" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL PRIMARY KEY,
    "org_id" "uuid" NOT NULL,
    "grant_id" "uuid" NOT NULL,
    "title" "text" NOT NULL,
    "from_repeat" boolean DEFAULT false NOT NULL,
    "period_start" "date",
    "due_on" "date" NOT NULL,
    "sent_at" timestamp with time zone,
    "sent_by" "uuid" REFERENCES "auth"."users"("id") ON DELETE SET NULL,
    "amount_claimed" numeric(12,2),
    "payment_follows_amount" numeric(12,2),
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "grant_due_items_id_grant_key" UNIQUE ("id", "grant_id"),
    CONSTRAINT "grant_due_items_grant_fkey" FOREIGN KEY ("grant_id", "org_id")
        REFERENCES "public"."grants"("id", "org_id") ON DELETE CASCADE,
    CONSTRAINT "grant_due_items_title_check" CHECK (char_length(btrim("title")) BETWEEN 1 AND 200),
    CONSTRAINT "grant_due_items_period_check" CHECK (("from_repeat" AND "period_start" IS NOT NULL) OR (NOT "from_repeat" AND "period_start" IS NULL)),
    CONSTRAINT "grant_due_items_amount_claimed_check" CHECK ("amount_claimed" IS NULL OR "amount_claimed" >= 0),
    CONSTRAINT "grant_due_items_payment_follows_check" CHECK ("payment_follows_amount" IS NULL OR "payment_follows_amount" > 0)
);

-- Due soon across the organisation; everything for one grant.
CREATE INDEX IF NOT EXISTS "grant_due_items_org_open_idx"
    ON "public"."grant_due_items" ("org_id", "due_on") WHERE "sent_at" IS NULL;
CREATE INDEX IF NOT EXISTS "grant_due_items_grant_idx" ON "public"."grant_due_items" ("grant_id");
-- One unsent repeating deadline per period, so a repeated save cannot double the months.
CREATE UNIQUE INDEX IF NOT EXISTS "grant_due_items_open_period_key"
    ON "public"."grant_due_items" ("grant_id", "period_start") WHERE "from_repeat" AND "sent_at" IS NULL;

-- ── Money received ─────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS "public"."grant_payments" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL PRIMARY KEY,
    "org_id" "uuid" NOT NULL,
    "grant_id" "uuid" NOT NULL,
    "due_item_id" "uuid",
    "amount" numeric(12,2) NOT NULL,
    "received_on" "date" NOT NULL,
    "note" "text",
    "created_by" "uuid" REFERENCES "auth"."users"("id") ON DELETE SET NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "grant_payments_grant_fkey" FOREIGN KEY ("grant_id", "org_id")
        REFERENCES "public"."grants"("id", "org_id") ON DELETE CASCADE,
    -- The item must be on the same grant; removing the item keeps the payment.
    CONSTRAINT "grant_payments_due_item_fkey" FOREIGN KEY ("due_item_id", "grant_id")
        REFERENCES "public"."grant_due_items"("id", "grant_id") ON DELETE SET NULL ("due_item_id"),
    CONSTRAINT "grant_payments_amount_check" CHECK ("amount" > 0),
    CONSTRAINT "grant_payments_note_check" CHECK ("note" IS NULL OR char_length("note") <= 500)
);

CREATE INDEX IF NOT EXISTS "grant_payments_org_idx" ON "public"."grant_payments" ("org_id");
CREATE INDEX IF NOT EXISTS "grant_payments_grant_idx" ON "public"."grant_payments" ("grant_id");
CREATE INDEX IF NOT EXISTS "grant_payments_due_item_idx" ON "public"."grant_payments" ("due_item_id") WHERE "due_item_id" IS NOT NULL;

-- ── Deny by default ────────────────────────────────────────────────────────

ALTER TABLE "public"."grants" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."grant_due_items" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."grant_payments" ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE "public"."grants" FROM "anon", "authenticated";
REVOKE ALL ON TABLE "public"."grant_due_items" FROM "anon", "authenticated";
REVOKE ALL ON TABLE "public"."grant_payments" FROM "anon", "authenticated";
GRANT ALL ON TABLE "public"."grants" TO "service_role";
GRANT ALL ON TABLE "public"."grant_due_items" TO "service_role";
GRANT ALL ON TABLE "public"."grant_payments" TO "service_role";

-- ── Save a grant and its unsent deadlines ──────────────────────────────────
--
-- p_grant: { id (absent for a new grant), funder_name, donor_id, purpose, kind,
--   awarded_amount, starts_on, ends_on, repeat_cadence, repeat_day,
--   repeat_label, note }.
-- p_one_offs: the grant's unsent one-off deadlines as they should be, each
--   { id (absent when new), title, due_on, payment_follows_amount }. Unsent
--   one-offs not in the list are removed; sent ones are never touched.
-- p_repeats: NULL leaves the repeating deadlines alone (the rule did not
--   change). An array replaces every unsent repeating deadline with these,
--   each { title, period_start, due_on }; the app leaves out periods already
--   sent. Sent ones are never touched.
--
-- Every statement is filtered by p_org_id. Errors: grant_not_found,
-- donor_not_found, due_item_not_found (an id that is not an unsent one-off of
-- this grant). Returns the grant id.

CREATE OR REPLACE FUNCTION "public"."save_grant"(
    "p_org_id" "uuid",
    "p_user_id" "uuid",
    "p_grant" "jsonb",
    "p_one_offs" "jsonb",
    "p_repeats" "jsonb"
)
    RETURNS "uuid"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
DECLARE
    v_grant_id uuid := NULLIF("p_grant"->>'id', '')::uuid;
    v_donor_id uuid := NULLIF("p_grant"->>'donor_id', '')::uuid;
    v_item jsonb;
    v_item_id uuid;
    v_keep uuid[] := ARRAY[]::uuid[];
BEGIN
    IF "p_org_id" IS NULL THEN
        RAISE EXCEPTION 'grant_not_found';
    END IF;

    IF v_donor_id IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM "public"."donors" d WHERE d."id" = v_donor_id AND d."org_id" = "p_org_id"
    ) THEN
        RAISE EXCEPTION 'donor_not_found';
    END IF;

    IF v_grant_id IS NULL THEN
        INSERT INTO "public"."grants" (
            "org_id", "funder_name", "donor_id", "purpose", "kind", "awarded_amount",
            "starts_on", "ends_on", "repeat_cadence", "repeat_day", "repeat_label", "note",
            "created_by", "updated_by"
        ) VALUES (
            "p_org_id",
            btrim("p_grant"->>'funder_name'),
            v_donor_id,
            NULLIF(btrim("p_grant"->>'purpose'), ''),
            "p_grant"->>'kind',
            ("p_grant"->>'awarded_amount')::numeric,
            ("p_grant"->>'starts_on')::date,
            NULLIF("p_grant"->>'ends_on', '')::date,
            NULLIF("p_grant"->>'repeat_cadence', ''),
            NULLIF("p_grant"->>'repeat_day', '')::smallint,
            NULLIF(btrim("p_grant"->>'repeat_label'), ''),
            NULLIF(btrim("p_grant"->>'note'), ''),
            "p_user_id",
            "p_user_id"
        )
        RETURNING "id" INTO v_grant_id;
    ELSE
        -- Lock the grant so two saves of it run one after the other.
        PERFORM 1 FROM "public"."grants" g
        WHERE g."id" = v_grant_id AND g."org_id" = "p_org_id"
        FOR UPDATE;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'grant_not_found';
        END IF;

        UPDATE "public"."grants" g SET
            "funder_name" = btrim("p_grant"->>'funder_name'),
            "donor_id" = v_donor_id,
            "purpose" = NULLIF(btrim("p_grant"->>'purpose'), ''),
            "kind" = "p_grant"->>'kind',
            "awarded_amount" = ("p_grant"->>'awarded_amount')::numeric,
            "starts_on" = ("p_grant"->>'starts_on')::date,
            "ends_on" = NULLIF("p_grant"->>'ends_on', '')::date,
            "repeat_cadence" = NULLIF("p_grant"->>'repeat_cadence', ''),
            "repeat_day" = NULLIF("p_grant"->>'repeat_day', '')::smallint,
            "repeat_label" = NULLIF(btrim("p_grant"->>'repeat_label'), ''),
            "note" = NULLIF(btrim("p_grant"->>'note'), ''),
            "updated_by" = "p_user_id",
            "updated_at" = now()
        WHERE g."id" = v_grant_id AND g."org_id" = "p_org_id";
    END IF;

    -- One-off deadlines: update the ones named, add the new ones, remove the rest (unsent only).
    FOR v_item IN SELECT * FROM jsonb_array_elements(COALESCE("p_one_offs", '[]'::jsonb)) LOOP
        v_item_id := NULLIF(v_item->>'id', '')::uuid;
        IF v_item_id IS NULL THEN
            INSERT INTO "public"."grant_due_items" (
                "org_id", "grant_id", "title", "from_repeat", "due_on", "payment_follows_amount"
            ) VALUES (
                "p_org_id", v_grant_id, btrim(v_item->>'title'), false,
                (v_item->>'due_on')::date,
                NULLIF(v_item->>'payment_follows_amount', '')::numeric
            )
            RETURNING "id" INTO v_item_id;
        ELSE
            UPDATE "public"."grant_due_items" i SET
                "title" = btrim(v_item->>'title'),
                "due_on" = (v_item->>'due_on')::date,
                "payment_follows_amount" = NULLIF(v_item->>'payment_follows_amount', '')::numeric,
                "updated_at" = now()
            WHERE i."id" = v_item_id
              AND i."grant_id" = v_grant_id
              AND i."org_id" = "p_org_id"
              AND NOT i."from_repeat"
              AND i."sent_at" IS NULL;
            IF NOT FOUND THEN
                RAISE EXCEPTION 'due_item_not_found';
            END IF;
        END IF;
        v_keep := v_keep || v_item_id;
    END LOOP;

    DELETE FROM "public"."grant_due_items" i
    WHERE i."grant_id" = v_grant_id
      AND i."org_id" = "p_org_id"
      AND NOT i."from_repeat"
      AND i."sent_at" IS NULL
      AND NOT (i."id" = ANY (v_keep));

    -- Repeating deadlines: only when the rule changed.
    IF "p_repeats" IS NOT NULL THEN
        DELETE FROM "public"."grant_due_items" i
        WHERE i."grant_id" = v_grant_id
          AND i."org_id" = "p_org_id"
          AND i."from_repeat"
          AND i."sent_at" IS NULL;

        INSERT INTO "public"."grant_due_items" (
            "org_id", "grant_id", "title", "from_repeat", "period_start", "due_on"
        )
        SELECT "p_org_id", v_grant_id, btrim(r->>'title'), true,
               (r->>'period_start')::date, (r->>'due_on')::date
        FROM jsonb_array_elements("p_repeats") AS r;
    END IF;

    RETURN v_grant_id;
END;
$$;

-- ── Per-grant sums ─────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION "public"."grant_totals"("p_org_id" "uuid")
    RETURNS TABLE(
        "grant_id" "uuid",
        "received" numeric,
        "claimed" numeric,
        "payment_count" integer,
        "sent_count" integer,
        "unsent_count" integer,
        "next_due_on" "date",
        "last_due_on" "date"
    )
    LANGUAGE "sql" STABLE
    SET "search_path" TO ''
    AS $$
    SELECT g."id",
           COALESCE(p."received", 0),
           COALESCE(i."claimed", 0),
           COALESCE(p."payment_count", 0),
           COALESCE(i."sent_count", 0),
           COALESCE(i."unsent_count", 0),
           i."next_due_on",
           i."last_due_on"
    FROM "public"."grants" g
    LEFT JOIN (
        SELECT gp."grant_id",
               SUM(gp."amount") AS "received",
               COUNT(*)::integer AS "payment_count"
        FROM "public"."grant_payments" gp
        WHERE gp."org_id" = "p_org_id"
        GROUP BY gp."grant_id"
    ) p ON p."grant_id" = g."id"
    LEFT JOIN (
        SELECT di."grant_id",
               SUM(di."amount_claimed") FILTER (WHERE di."sent_at" IS NOT NULL) AS "claimed",
               (COUNT(*) FILTER (WHERE di."sent_at" IS NOT NULL))::integer AS "sent_count",
               (COUNT(*) FILTER (WHERE di."sent_at" IS NULL))::integer AS "unsent_count",
               MIN(di."due_on") FILTER (WHERE di."sent_at" IS NULL) AS "next_due_on",
               MAX(di."due_on") AS "last_due_on"
        FROM "public"."grant_due_items" di
        WHERE di."org_id" = "p_org_id"
        GROUP BY di."grant_id"
    ) i ON i."grant_id" = g."id"
    WHERE g."org_id" = "p_org_id";
$$;

REVOKE ALL ON FUNCTION "public"."save_grant"("uuid", "uuid", "jsonb", "jsonb", "jsonb") FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."grant_totals"("uuid") FROM PUBLIC, "anon", "authenticated";
GRANT EXECUTE ON FUNCTION "public"."save_grant"("uuid", "uuid", "jsonb", "jsonb", "jsonb") TO "service_role";
GRANT EXECUTE ON FUNCTION "public"."grant_totals"("uuid") TO "service_role";
