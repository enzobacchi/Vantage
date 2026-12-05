-- Email a group (Mailings, Experience v2, behind the `experience_v2` switch).
--
-- An organisation writes one email and sends it to a group of donors through
-- the mail service; each address gets its own copy with its own unsubscribe
-- link.
--
-- Additive only. Applied to production by hand (never `supabase db push`);
-- rehearse on the local stack first (supabase/rehearsals/20261209000000_mailings.sql).
-- Safe to run twice.
--
--   * mailing_sender_settings: one row per organisation: the name and postal
--     address shown on every email, the giving link, the organisation's own
--     mail address (slug) and an optional own domain.
--   * mailings: each email: its words and look, who it goes to, and, once
--     sending starts, the sender and organisation details frozen as they were.
--   * mailing_recipients: one row per address per email, with its sending
--     state; one email never has two rows for one address.
--   * mailing_opt_outs: the organisation's do-not-email list.
--   * claim_mailing_batch: hands the next recipients of one email to exactly
--     one caller, leaves out anyone who has unsubscribed since, retries a
--     stale batch with the same key, and gives up on a batch the mail service
--     can no longer de-duplicate.
--   * queue_mailing: turns a draft into a `sending` email and writes its
--     recipients, all or nothing.
--   * mark_mailing_batch: records what happened to one handed-out batch, all
--     or nothing, and only for the caller that holds it now.
--   * mark_mailing_singles: marks a handed-out batch as "one by one from now
--     on", before the first email of it goes on its own.
--   * settle_mailing: finishes an email with nothing left to send, and tidies
--     a stopped one.
--   * requeue_failed_mailing: puts refused recipients back in the queue.
--   * mailing_recipient_counts: recipients per email and state.
--   * mailing_org_volume: group emails used since a moment (monthly cap).
--   * storage bucket mailing-images: pictures inside emails, public by link,
--     no listing; written by the server only.
--
-- Tables and functions are for the service role only; the app passes the
-- signed-in user's organisation.

-- ── Sender settings ────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS "public"."mailing_sender_settings" (
    "org_id" "uuid" PRIMARY KEY REFERENCES "public"."organizations"("id") ON DELETE CASCADE,
    "sender_name" "text" NOT NULL,
    "postal_address" "text" NOT NULL,
    "giving_url" "text",
    "slug" "text" NOT NULL UNIQUE,
    "own_domain" "text",
    "own_domain_verified_at" timestamp with time zone,
    "updated_by" "uuid" REFERENCES "auth"."users"("id") ON DELETE SET NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "mailing_sender_settings_sender_name_check"
        CHECK (char_length("sender_name") BETWEEN 1 AND 120),
    CONSTRAINT "mailing_sender_settings_postal_address_check"
        CHECK (char_length("postal_address") BETWEEN 1 AND 500),
    CONSTRAINT "mailing_sender_settings_giving_url_check"
        CHECK ("giving_url" IS NULL OR char_length("giving_url") <= 2000),
    CONSTRAINT "mailing_sender_settings_slug_check"
        CHECK ("slug" ~ '^[a-z0-9]([a-z0-9-]{1,38}[a-z0-9])$'),
    CONSTRAINT "mailing_sender_settings_own_domain_check"
        CHECK ("own_domain" IS NULL OR ("own_domain" = lower("own_domain") AND char_length("own_domain") BETWEEN 1 AND 253))
);

ALTER TABLE "public"."mailing_sender_settings" ENABLE ROW LEVEL SECURITY;

-- Deny by default: no policies, and no table privileges for client roles.
REVOKE ALL ON TABLE "public"."mailing_sender_settings" FROM "anon";
REVOKE ALL ON TABLE "public"."mailing_sender_settings" FROM "authenticated";
GRANT ALL ON TABLE "public"."mailing_sender_settings" TO "service_role";

-- ── Each email ─────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS "public"."mailings" (
    "id" "uuid" DEFAULT "gen_random_uuid"() PRIMARY KEY,
    "org_id" "uuid" NOT NULL REFERENCES "public"."organizations"("id") ON DELETE CASCADE,
    "status" "text" DEFAULT 'draft'::"text" NOT NULL,
    "subject" "text" DEFAULT ''::"text" NOT NULL,
    "look" "text" DEFAULT 'branded'::"text" NOT NULL,
    "from_style" "text" DEFAULT 'person'::"text" NOT NULL,
    "blocks" "jsonb" DEFAULT '[]'::"jsonb" NOT NULL,
    "audience" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "audience_label" "text" DEFAULT ''::"text" NOT NULL,
    -- Frozen when sending starts.
    "left_out" "jsonb",
    "from_name" "text",
    "from_email" "text",
    "reply_to" "text",
    "org_snapshot" "jsonb",
    "recipient_count" integer DEFAULT 0 NOT NULL,
    "created_by" "uuid" REFERENCES "auth"."users"("id") ON DELETE SET NULL,
    "sent_by" "uuid" REFERENCES "auth"."users"("id") ON DELETE SET NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "queued_at" timestamp with time zone,
    "finished_at" timestamp with time zone,
    CONSTRAINT "mailings_id_org_id_key" UNIQUE ("id", "org_id"),
    CONSTRAINT "mailings_status_check"
        CHECK ("status" = ANY (ARRAY['draft'::"text", 'sending'::"text", 'stopped'::"text", 'sent'::"text"])),
    CONSTRAINT "mailings_subject_check"
        CHECK (char_length("subject") <= 300),
    CONSTRAINT "mailings_look_check"
        CHECK ("look" = ANY (ARRAY['branded'::"text", 'plain'::"text"])),
    CONSTRAINT "mailings_from_style_check"
        CHECK ("from_style" = ANY (ARRAY['person'::"text", 'org'::"text"])),
    CONSTRAINT "mailings_blocks_check"
        CHECK ("jsonb_typeof"("blocks") = 'array'),
    CONSTRAINT "mailings_audience_check"
        CHECK ("jsonb_typeof"("audience") = 'object'),
    CONSTRAINT "mailings_audience_label_check"
        CHECK (char_length("audience_label") <= 300),
    CONSTRAINT "mailings_recipient_count_check"
        CHECK ("recipient_count" >= 0)
);

CREATE INDEX IF NOT EXISTS "mailings_org_id_updated_at_idx"
    ON "public"."mailings" USING "btree" ("org_id", "updated_at" DESC);

ALTER TABLE "public"."mailings" ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE "public"."mailings" FROM "anon";
REVOKE ALL ON TABLE "public"."mailings" FROM "authenticated";
GRANT ALL ON TABLE "public"."mailings" TO "service_role";

-- ── One row per address per email ──────────────────────────────────────────
-- donor_ids is a snapshot of the donor records sharing the address when the
-- email was sent; deliberately no foreign key.

CREATE TABLE IF NOT EXISTS "public"."mailing_recipients" (
    "id" "uuid" DEFAULT "gen_random_uuid"() PRIMARY KEY,
    "mailing_id" "uuid" NOT NULL,
    "org_id" "uuid" NOT NULL REFERENCES "public"."organizations"("id") ON DELETE CASCADE,
    "email" "text" NOT NULL,
    "email_key" "text" NOT NULL,
    "name" "text" DEFAULT ''::"text" NOT NULL,
    "first_name" "text",
    "donor_ids" "uuid"[] DEFAULT '{}'::"uuid"[] NOT NULL,
    "status" "text" DEFAULT 'queued'::"text" NOT NULL,
    "claim_batch" "uuid",
    "claimed_at" timestamp with time zone,
    -- When this claim_batch was first handed out. A retry restamps claimed_at
    -- but never this: the mail service forgets a retry key 24 hours after its
    -- FIRST use.
    "first_claimed_at" timestamp with time zone,
    -- Once true, the rows of this claim_batch go one by one, each under its
    -- own retry key, on this try and every later one.
    "singles" boolean DEFAULT false NOT NULL,
    "attempts" integer DEFAULT 0 NOT NULL,
    "sent_at" timestamp with time zone,
    "provider_message_id" "text",
    "error" "text",
    "unsubscribe_token" "text" NOT NULL UNIQUE,
    "touchpoint_logged" boolean DEFAULT false NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "mailing_recipients_mailing_org_fkey"
        FOREIGN KEY ("mailing_id", "org_id") REFERENCES "public"."mailings"("id", "org_id") ON DELETE CASCADE,
    CONSTRAINT "mailing_recipients_mailing_id_email_key_key" UNIQUE ("mailing_id", "email_key"),
    CONSTRAINT "mailing_recipients_email_check"
        CHECK (char_length("email") <= 254),
    CONSTRAINT "mailing_recipients_email_key_check"
        CHECK ("email_key" = lower("email")),
    CONSTRAINT "mailing_recipients_name_check"
        CHECK (char_length("name") <= 300),
    CONSTRAINT "mailing_recipients_first_name_check"
        CHECK ("first_name" IS NULL OR char_length("first_name") <= 120),
    CONSTRAINT "mailing_recipients_status_check"
        CHECK ("status" = ANY (ARRAY['queued'::"text", 'sending'::"text", 'sent'::"text", 'failed'::"text",
                                     'unconfirmed'::"text", 'cancelled'::"text", 'delivered'::"text",
                                     'bounced'::"text", 'complained'::"text"])),
    CONSTRAINT "mailing_recipients_error_check"
        CHECK ("error" IS NULL OR char_length("error") <= 500),
    CONSTRAINT "mailing_recipients_unsubscribe_token_check"
        CHECK ("unsubscribe_token" ~ '^[A-Za-z0-9_-]{43}$')
);

CREATE INDEX IF NOT EXISTS "mailing_recipients_mailing_id_status_idx"
    ON "public"."mailing_recipients" USING "btree" ("mailing_id", "status");
CREATE INDEX IF NOT EXISTS "mailing_recipients_org_id_sent_at_idx"
    ON "public"."mailing_recipients" USING "btree" ("org_id", "sent_at");
CREATE INDEX IF NOT EXISTS "mailing_recipients_provider_message_id_idx"
    ON "public"."mailing_recipients" USING "btree" ("provider_message_id")
    WHERE "provider_message_id" IS NOT NULL;
CREATE INDEX IF NOT EXISTS "mailing_recipients_sending_claimed_at_idx"
    ON "public"."mailing_recipients" USING "btree" ("mailing_id", "claimed_at")
    WHERE "status" = 'sending'::"text";

ALTER TABLE "public"."mailing_recipients" ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE "public"."mailing_recipients" FROM "anon";
REVOKE ALL ON TABLE "public"."mailing_recipients" FROM "authenticated";
GRANT ALL ON TABLE "public"."mailing_recipients" TO "service_role";

-- ── Do-not-email list ──────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS "public"."mailing_opt_outs" (
    "org_id" "uuid" NOT NULL REFERENCES "public"."organizations"("id") ON DELETE CASCADE,
    "email_key" "text" NOT NULL,
    "reason" "text" NOT NULL,
    "mailing_id" "uuid" REFERENCES "public"."mailings"("id") ON DELETE SET NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    PRIMARY KEY ("org_id", "email_key"),
    CONSTRAINT "mailing_opt_outs_email_key_check"
        CHECK ("email_key" = lower("email_key") AND char_length("email_key") <= 254),
    CONSTRAINT "mailing_opt_outs_reason_check"
        CHECK ("reason" = ANY (ARRAY['unsubscribed'::"text", 'bounced'::"text", 'complained'::"text", 'manual'::"text"]))
);

ALTER TABLE "public"."mailing_opt_outs" ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE "public"."mailing_opt_outs" FROM "anon";
REVOKE ALL ON TABLE "public"."mailing_opt_outs" FROM "authenticated";
GRANT ALL ON TABLE "public"."mailing_opt_outs" TO "service_role";

-- ── Hand out the next recipients of one email ──────────────────────────────
-- Claims for one email are serialised by an advisory lock held until the
-- caller's transaction ends. In order:
--   1. an email that is not `sending` in this organisation returns nothing;
--   2. rows whose batch was FIRST handed out more than 23 hours ago become
--      `unconfirmed` (the mail service forgets a retry key 24 hours after its
--      first use, so they are never sent again automatically);
--   3. if a batch was claimed more than 3 minutes ago and is still `sending`,
--      the oldest such batch is handed out again with the same claim_batch
--      and one more attempt, so the caller retries with the same key. Who is
--      in it is not looked at again: a retried batch must be exactly the
--      batch of the first try;
--   4. otherwise waiting rows whose address is on the organisation's
--      do-not-email list by now become `failed` ("Unsubscribed before this
--      was sent."), and then up to p_limit (1..100) queued rows, by
--      email_key, become a new batch on its first attempt.
-- `attempts` is the same for every row of a batch still `sending`; it names
-- the caller that holds the batch now (see mark_mailing_batch).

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

-- ── Start sending: draft to `sending`, with its recipients ─────────────────
-- One transaction: either the email is `sending` with every recipient row
-- written, or nothing changed. Returns the number of recipients; -1 when the
-- email is not a draft of this organisation (someone else already started
-- it); -2 when the draft changed since the caller read it; 0 when there is
-- nobody to send to (the email stays a draft).
--   p_frozen:     { audience_label, left_out, from_name, from_email, reply_to,
--                   org_snapshot } as they are at this moment
--   p_recipients: [{ email, name, first_name, donor_ids: [uuid, ...], token }]
-- A repeated address or a malformed token fails a constraint and rolls the
-- whole call back.
--   p_expected_updated_at: the draft's `updated_at` as the caller read it
--                 before checking the content and working out who it goes to.
--                 If the draft was saved again since (another tab, another
--                 person), nothing is queued and -2 is returned, so the people
--                 confirmed and the words sent always belong together.

CREATE OR REPLACE FUNCTION "public"."queue_mailing"(
    "p_mailing_id" "uuid",
    "p_org_id" "uuid",
    "p_user_id" "uuid",
    "p_frozen" "jsonb",
    "p_recipients" "jsonb",
    "p_expected_updated_at" timestamp with time zone
)
    RETURNS integer
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
DECLARE
    v_count integer;
    v_updated_at timestamp with time zone;
BEGIN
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

    IF pg_catalog.jsonb_typeof("p_recipients") IS DISTINCT FROM 'array'
       OR pg_catalog.jsonb_typeof("p_frozen") IS DISTINCT FROM 'object' THEN
        RAISE EXCEPTION 'queue_mailing: malformed input';
    END IF;

    -- A draft has no recipients; clear anything a failed earlier version left.
    DELETE FROM "public"."mailing_recipients" r
    WHERE r."mailing_id" = "p_mailing_id" AND r."org_id" = "p_org_id";

    INSERT INTO "public"."mailing_recipients"
        ("mailing_id", "org_id", "email", "email_key", "name", "first_name", "donor_ids", "unsubscribe_token")
    SELECT "p_mailing_id",
           "p_org_id",
           e->>'email',
           pg_catalog.lower(e->>'email'),
           COALESCE(e->>'name', ''),
           NULLIF(e->>'first_name', ''),
           COALESCE(
               ARRAY(SELECT d::"uuid"
                     FROM pg_catalog.jsonb_array_elements_text(
                         CASE WHEN pg_catalog.jsonb_typeof(e->'donor_ids') = 'array' THEN e->'donor_ids' ELSE '[]'::"jsonb" END
                     ) AS d),
               '{}'::"uuid"[]),
           e->>'token'
    FROM pg_catalog.jsonb_array_elements("p_recipients") AS e;

    GET DIAGNOSTICS v_count = ROW_COUNT;
    IF v_count = 0 THEN
        RETURN 0;
    END IF;

    UPDATE "public"."mailings" m
    SET "status" = 'sending',
        "audience_label" = COALESCE("p_frozen"->>'audience_label', m."audience_label"),
        "left_out" = "p_frozen"->'left_out',
        "from_name" = "p_frozen"->>'from_name',
        "from_email" = "p_frozen"->>'from_email',
        "reply_to" = "p_frozen"->>'reply_to',
        "org_snapshot" = "p_frozen"->'org_snapshot',
        "recipient_count" = v_count,
        "sent_by" = "p_user_id",
        "queued_at" = pg_catalog.now(),
        "updated_at" = pg_catalog.now()
    WHERE m."id" = "p_mailing_id" AND m."org_id" = "p_org_id";

    RETURN v_count;
END;
$$;

-- ── Record what happened to one handed-out batch ───────────────────────────
-- One transaction, so a batch is never half recorded: a retry of a stale batch
-- then always sees either every row still `sending` or none.
--   p_results: [{ id, status, attempts, provider_message_id, error }]
--   status:    'sent' | 'failed' | 'unconfirmed', or 'queued' to hand a row
--              back when it is certain nothing was sent: the claim is cleared
--              and its tries start again from zero, because its next batch
--              goes out under a new retry key.
--   attempts:  the row's `attempts` as the caller was handed it. A caller that
--              stalled until the batch went stale and was handed to someone
--              else no longer holds it: its 'failed', 'unconfirmed' and
--              'queued' are ignored, so it can never hand back (or mark as
--              refused) a row the new holder may be sending. Its 'sent' is
--              still recorded: the mail service said so.
-- Only rows of this email, organisation and batch that are still `sending`
-- are touched; a row already recorded is never overwritten. Returns the number
-- of rows recorded.

CREATE OR REPLACE FUNCTION "public"."mark_mailing_batch"(
    "p_mailing_id" "uuid",
    "p_org_id" "uuid",
    "p_claim_batch" "uuid",
    "p_results" "jsonb"
)
    RETURNS integer
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
DECLARE
    v_count integer;
BEGIN
    IF pg_catalog.jsonb_typeof("p_results") IS DISTINCT FROM 'array' THEN
        RAISE EXCEPTION 'mark_mailing_batch: malformed input';
    END IF;

    UPDATE "public"."mailing_recipients" r
    SET "status" = x."status",
        "provider_message_id" = CASE WHEN x."status" = 'sent' THEN x."provider_message_id" ELSE r."provider_message_id" END,
        "error" = CASE WHEN x."status" IN ('failed', 'unconfirmed') THEN pg_catalog.left(COALESCE(x."error", ''), 500) ELSE NULL END,
        "sent_at" = CASE WHEN x."status" = 'sent' THEN pg_catalog.now() ELSE r."sent_at" END,
        "claim_batch" = CASE WHEN x."status" = 'queued' THEN NULL ELSE r."claim_batch" END,
        "claimed_at" = CASE WHEN x."status" = 'queued' THEN NULL ELSE r."claimed_at" END,
        "first_claimed_at" = CASE WHEN x."status" = 'queued' THEN NULL ELSE r."first_claimed_at" END,
        "singles" = CASE WHEN x."status" = 'queued' THEN false ELSE r."singles" END,
        "attempts" = CASE WHEN x."status" = 'queued' THEN 0 ELSE r."attempts" END
    FROM pg_catalog.jsonb_to_recordset("p_results")
         AS x("id" "uuid", "status" "text", "attempts" integer, "provider_message_id" "text", "error" "text")
    WHERE r."id" = x."id"
      AND r."mailing_id" = "p_mailing_id"
      AND r."org_id" = "p_org_id"
      AND r."claim_batch" = "p_claim_batch"
      AND r."status" = 'sending'
      AND x."status" IN ('sent', 'failed', 'unconfirmed', 'queued')
      AND (x."status" = 'sent' OR r."attempts" = x."attempts");

    GET DIAGNOSTICS v_count = ROW_COUNT;
    RETURN v_count;
END;
$$;

-- ── From now on, this batch goes one by one ────────────────────────────────
-- Called after the mail service refused a batch outright, before the first
-- email of it is sent on its own. The mark stays for the life of the batch, so
-- no later try can go back to the batch's own retry key. Returns the number of
-- rows marked; the caller sends one by one only if that is every row it holds
-- (fewer means the batch has been handed to someone else meanwhile).

CREATE OR REPLACE FUNCTION "public"."mark_mailing_singles"(
    "p_mailing_id" "uuid",
    "p_org_id" "uuid",
    "p_claim_batch" "uuid",
    "p_attempts" integer
)
    RETURNS integer
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
DECLARE
    v_count integer;
BEGIN
    UPDATE "public"."mailing_recipients" r
    SET "singles" = true
    WHERE r."mailing_id" = "p_mailing_id"
      AND r."org_id" = "p_org_id"
      AND r."claim_batch" = "p_claim_batch"
      AND r."status" = 'sending'
      AND r."attempts" = "p_attempts";

    GET DIAGNOSTICS v_count = ROW_COUNT;
    RETURN v_count;
END;
$$;

-- ── Finish or tidy one email ───────────────────────────────────────────────
-- Under the same lock as a claim, so it never runs between the steps of one.
--   stopped: rows still waiting become `cancelled`; rows handed out more than
--            3 minutes ago and never recorded become `unconfirmed`. Returns
--            'stopped'.
--   sending: when no row is waiting or handed out (one check, so a row moving
--            between the two is never missed) the email becomes `sent` and
--            'flipped' is returned, to exactly one caller. Otherwise 'sending'.
--   anything else: the status, unchanged. NULL when the email is not this
--            organisation's.

CREATE OR REPLACE FUNCTION "public"."settle_mailing"(
    "p_mailing_id" "uuid",
    "p_org_id" "uuid"
)
    RETURNS "text"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
DECLARE
    v_status text;
BEGIN
    PERFORM pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtextextended('claim_mailing_batch:' || "p_mailing_id"::text, 0)
    );

    SELECT m."status" INTO v_status
    FROM "public"."mailings" m
    WHERE m."id" = "p_mailing_id" AND m."org_id" = "p_org_id"
    FOR UPDATE;
    IF NOT FOUND THEN
        RETURN NULL;
    END IF;

    IF v_status = 'stopped' THEN
        UPDATE "public"."mailing_recipients" r
        SET "status" = 'cancelled',
            "claim_batch" = NULL,
            "claimed_at" = NULL,
            "first_claimed_at" = NULL,
            "singles" = false
        WHERE r."mailing_id" = "p_mailing_id"
          AND r."org_id" = "p_org_id"
          AND r."status" = 'queued';

        UPDATE "public"."mailing_recipients" r
        SET "status" = 'unconfirmed',
            "error" = 'Could not confirm whether this was sent.'
        WHERE r."mailing_id" = "p_mailing_id"
          AND r."org_id" = "p_org_id"
          AND r."status" = 'sending'
          AND r."claimed_at" < pg_catalog.now() - interval '3 minutes';

        RETURN 'stopped';
    END IF;

    IF v_status <> 'sending' THEN
        RETURN v_status;
    END IF;

    IF EXISTS (
        SELECT 1 FROM "public"."mailing_recipients" r
        WHERE r."mailing_id" = "p_mailing_id"
          AND r."org_id" = "p_org_id"
          AND r."status" IN ('queued', 'sending')
    ) THEN
        RETURN 'sending';
    END IF;

    UPDATE "public"."mailings" m
    SET "status" = 'sent',
        "finished_at" = pg_catalog.now(),
        "updated_at" = pg_catalog.now()
    WHERE m."id" = "p_mailing_id" AND m."org_id" = "p_org_id";

    RETURN 'flipped';
END;
$$;

-- ── Try the refused ones again ─────────────────────────────────────────────
-- `failed` rows go back to the queue with a clean slate (their next batch gets
-- a new retry key; a refused email was never sent). An email that had finished
-- or was stopped goes back to `sending`. Under the same lock as a claim and as
-- settle_mailing, so an email is never left `sent` with rows waiting.
-- `unconfirmed` rows are never touched: they may already have arrived.
-- Returns the number of rows put back.

CREATE OR REPLACE FUNCTION "public"."requeue_failed_mailing"(
    "p_mailing_id" "uuid",
    "p_org_id" "uuid"
)
    RETURNS integer
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
DECLARE
    v_status text;
    v_count integer;
BEGIN
    PERFORM pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtextextended('claim_mailing_batch:' || "p_mailing_id"::text, 0)
    );

    SELECT m."status" INTO v_status
    FROM "public"."mailings" m
    WHERE m."id" = "p_mailing_id" AND m."org_id" = "p_org_id"
    FOR UPDATE;
    IF NOT FOUND OR v_status NOT IN ('sending', 'sent', 'stopped') THEN
        RETURN 0;
    END IF;

    UPDATE "public"."mailing_recipients" r
    SET "status" = 'queued',
        "claim_batch" = NULL,
        "claimed_at" = NULL,
        "first_claimed_at" = NULL,
        "singles" = false,
        "attempts" = 0,
        "error" = NULL
    WHERE r."mailing_id" = "p_mailing_id"
      AND r."org_id" = "p_org_id"
      AND r."status" = 'failed';

    GET DIAGNOSTICS v_count = ROW_COUNT;

    IF v_count > 0 AND v_status <> 'sending' THEN
        UPDATE "public"."mailings" m
        SET "status" = 'sending',
            "finished_at" = NULL,
            "updated_at" = pg_catalog.now()
        WHERE m."id" = "p_mailing_id" AND m."org_id" = "p_org_id";
    END IF;

    RETURN v_count;
END;
$$;

-- ── Recipients per email and state ─────────────────────────────────────────

CREATE OR REPLACE FUNCTION "public"."mailing_recipient_counts"(
    "p_org_id" "uuid",
    "p_mailing_ids" "uuid"[]
)
    RETURNS TABLE("mailing_id" "uuid", "status" "text", "n" bigint)
    LANGUAGE "sql" STABLE
    SET "search_path" TO ''
    AS $$
    SELECT r."mailing_id", r."status", count(*) AS n
    FROM "public"."mailing_recipients" r
    WHERE r."org_id" = "p_org_id"
      AND r."mailing_id" = ANY ("p_mailing_ids")
    GROUP BY r."mailing_id", r."status"
$$;

-- ── Group emails used since a moment (monthly cap) ─────────────────────────
-- Counts copies sent since p_since, every copy still waiting, and copies
-- handed out since p_since that are not confirmed yet. A copy left `sending`
-- on an email nobody finished stops counting once its month has passed.

CREATE OR REPLACE FUNCTION "public"."mailing_org_volume"(
    "p_org_id" "uuid",
    "p_since" timestamp with time zone
)
    RETURNS bigint
    LANGUAGE "sql" STABLE
    SET "search_path" TO ''
    AS $$
    SELECT count(*)
    FROM "public"."mailing_recipients" r
    WHERE r."org_id" = "p_org_id"
      AND (
            r."sent_at" >= "p_since"
            OR r."status" = 'queued'
            OR (r."status" = 'sending' AND r."claimed_at" >= "p_since")
          )
$$;

-- ── Access: server only ────────────────────────────────────────────────────

REVOKE ALL ON FUNCTION "public"."claim_mailing_batch"("uuid", "uuid", integer) FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."queue_mailing"("uuid", "uuid", "uuid", "jsonb", "jsonb", timestamp with time zone) FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."mark_mailing_batch"("uuid", "uuid", "uuid", "jsonb") FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."mark_mailing_singles"("uuid", "uuid", "uuid", integer) FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."settle_mailing"("uuid", "uuid") FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."requeue_failed_mailing"("uuid", "uuid") FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."mailing_recipient_counts"("uuid", "uuid"[]) FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."mailing_org_volume"("uuid", timestamp with time zone) FROM PUBLIC, "anon", "authenticated";
GRANT EXECUTE ON FUNCTION "public"."claim_mailing_batch"("uuid", "uuid", integer) TO "service_role";
GRANT EXECUTE ON FUNCTION "public"."queue_mailing"("uuid", "uuid", "uuid", "jsonb", "jsonb", timestamp with time zone) TO "service_role";
GRANT EXECUTE ON FUNCTION "public"."mark_mailing_batch"("uuid", "uuid", "uuid", "jsonb") TO "service_role";
GRANT EXECUTE ON FUNCTION "public"."mark_mailing_singles"("uuid", "uuid", "uuid", integer) TO "service_role";
GRANT EXECUTE ON FUNCTION "public"."settle_mailing"("uuid", "uuid") TO "service_role";
GRANT EXECUTE ON FUNCTION "public"."requeue_failed_mailing"("uuid", "uuid") TO "service_role";
GRANT EXECUTE ON FUNCTION "public"."mailing_recipient_counts"("uuid", "uuid"[]) TO "service_role";
GRANT EXECUTE ON FUNCTION "public"."mailing_org_volume"("uuid", timestamp with time zone) TO "service_role";

-- ── Pictures inside emails ─────────────────────────────────────────────────
-- Public by link (an email has to show its pictures). No policies on
-- storage.objects: the server writes with the service role, and nobody can
-- list the bucket.

INSERT INTO "storage"."buckets" ("id", "name", "public", "file_size_limit", "allowed_mime_types")
VALUES ('mailing-images', 'mailing-images', true, 2097152,
        ARRAY['image/png', 'image/jpeg', 'image/webp', 'image/gif'])
ON CONFLICT ("id") DO NOTHING;
