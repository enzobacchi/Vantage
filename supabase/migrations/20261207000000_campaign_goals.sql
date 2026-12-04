-- Campaign goals (v2 Campaigns screen).
--
-- Additive and safe to run twice: three optional columns on campaign labels
-- (a goal and the dates the campaign runs), three checks on them, and three
-- read-only functions. No data is changed and no index is added.
-- The functions are callable by the service role only; the app passes the
-- signed-in user's organisation, and every function filters both the
-- campaign label and the gifts by it.
--
-- What a campaign has raised: the gifts tagged with it, in the same
-- organisation, dated on or after its start day and on or before its end day
-- (both days count). A date that is not set is no limit, so a gift with no date
-- only counts for a campaign with no dates. A gift with no amount adds nothing
-- but still counts as a gift; refunds (negative amounts) are subtracted.

set lock_timeout = '5s';

-- ── Goal and dates on campaign labels ───────────────────────────────────────

ALTER TABLE "public"."org_donation_options"
    ADD COLUMN IF NOT EXISTS "goal_amount" numeric(14,2),
    ADD COLUMN IF NOT EXISTS "starts_on" "date",
    ADD COLUMN IF NOT EXISTS "ends_on" "date";

COMMENT ON COLUMN "public"."org_donation_options"."goal_amount" IS 'Optional fundraising goal for a campaign label. Campaigns only; must be above zero.';
COMMENT ON COLUMN "public"."org_donation_options"."starts_on" IS 'Optional first day of a campaign (inclusive). Gifts dated earlier do not count towards it.';
COMMENT ON COLUMN "public"."org_donation_options"."ends_on" IS 'Optional last day of a campaign (inclusive). Gifts dated later do not count towards it.';

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'org_donation_options_goal_positive'
          AND conrelid = 'public.org_donation_options'::regclass
    ) THEN
        ALTER TABLE "public"."org_donation_options"
            ADD CONSTRAINT "org_donation_options_goal_positive"
            CHECK ("goal_amount" IS NULL OR "goal_amount" > 0);
    END IF;
END $$;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'org_donation_options_dates_ordered'
          AND conrelid = 'public.org_donation_options'::regclass
    ) THEN
        ALTER TABLE "public"."org_donation_options"
            ADD CONSTRAINT "org_donation_options_dates_ordered"
            CHECK ("starts_on" IS NULL OR "ends_on" IS NULL OR "starts_on" <= "ends_on");
    END IF;
END $$;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'org_donation_options_goal_campaign_only'
          AND conrelid = 'public.org_donation_options'::regclass
    ) THEN
        ALTER TABLE "public"."org_donation_options"
            ADD CONSTRAINT "org_donation_options_goal_campaign_only"
            CHECK ("type" = 'campaign' OR ("goal_amount" IS NULL AND "starts_on" IS NULL AND "ends_on" IS NULL));
    END IF;
END $$;

-- ── Totals for every campaign of an organisation ────────────────────────────
-- One row per campaign label, including labels with no gifts yet (raised 0,
-- counts 0). The largest gift is the biggest amount; on a tie the later date,
-- then the lowest id. Gifts with no amount are never the largest.

CREATE OR REPLACE FUNCTION "public"."campaign_totals"("p_org_id" "uuid")
    RETURNS TABLE(
        "campaign_id" "uuid",
        "raised" numeric,
        "gift_count" bigint,
        "donor_count" bigint,
        "largest_amount" numeric,
        "largest_donor_id" "uuid",
        "largest_date" "date",
        "largest_is_anonymous" boolean,
        "first_gift_on" "date",
        "last_gift_on" "date"
    )
    LANGUAGE "sql" STABLE
    SET "search_path" TO ''
    AS $$
    WITH c AS (
        SELECT o."id", o."starts_on", o."ends_on"
        FROM "public"."org_donation_options" o
        WHERE o."org_id" = "p_org_id"
          AND o."type" = 'campaign'
    ),
    g AS (
        SELECT c."id" AS cid, d."id", d."donor_id", d."amount", d."date", d."is_anonymous"
        FROM c
        JOIN "public"."donations" d
          ON d."campaign_id" = c."id"
         AND d."org_id" = "p_org_id"
         AND (c."starts_on" IS NULL OR d."date" >= c."starts_on")
         AND (c."ends_on" IS NULL OR d."date" <= c."ends_on")
    ),
    agg AS (
        SELECT g.cid,
               COALESCE(SUM(g."amount"), 0) AS raised,
               COUNT(g."id") AS gift_count,
               COUNT(DISTINCT g."donor_id") AS donor_count,
               MIN(g."date") AS first_gift_on,
               MAX(g."date") AS last_gift_on
        FROM g
        GROUP BY g.cid
    ),
    big AS (
        SELECT DISTINCT ON (g.cid)
               g.cid, g."amount", g."donor_id", g."date", g."is_anonymous"
        FROM g
        WHERE g."amount" IS NOT NULL
        ORDER BY g.cid, g."amount" DESC NULLS LAST, g."date" DESC NULLS LAST, g."id"
    )
    SELECT c."id",
           COALESCE(agg.raised, 0),
           COALESCE(agg.gift_count, 0),
           COALESCE(agg.donor_count, 0),
           big."amount",
           big."donor_id",
           big."date",
           big."is_anonymous",
           agg.first_gift_on,
           agg.last_gift_on
    FROM c
    LEFT JOIN agg ON agg.cid = c."id"
    LEFT JOIN big ON big.cid = c."id"
$$;

-- ── One campaign, day by day ────────────────────────────────────────────────
-- Gifts of one campaign inside its own dates, one row per day that has gifts.
-- Gifts with no date are left out. A campaign id from another organisation,
-- or a label that is not a campaign, returns nothing.

CREATE OR REPLACE FUNCTION "public"."campaign_daily_totals"("p_org_id" "uuid", "p_campaign_id" "uuid")
    RETURNS TABLE("day" "date", "amount" numeric, "gifts" bigint)
    LANGUAGE "sql" STABLE
    SET "search_path" TO ''
    AS $$
    SELECT d."date" AS day,
           COALESCE(SUM(d."amount"), 0) AS amount,
           COUNT(d."id") AS gifts
    FROM "public"."org_donation_options" o
    JOIN "public"."donations" d
      ON d."campaign_id" = o."id"
     AND d."org_id" = "p_org_id"
     AND d."date" IS NOT NULL
     AND (o."starts_on" IS NULL OR d."date" >= o."starts_on")
     AND (o."ends_on" IS NULL OR d."date" <= o."ends_on")
    WHERE o."id" = "p_campaign_id"
      AND o."org_id" = "p_org_id"
      AND o."type" = 'campaign'
    GROUP BY d."date"
$$;

-- ── Who gave this time last year and has not given since ────────────────────
-- Only for a campaign with both dates set that runs a year or less. Last
-- year's window is the same dates one year earlier (the end is moved by
-- "the day after, minus a year, minus a day" so a leap day is not lost).
-- A person is listed if they gave more than zero in last year's window (to any
-- campaign or none) and have given nothing above zero since this campaign
-- started (to any campaign or none). People deleted from the organisation are
-- never listed. people_count and people_total describe the whole list, before
-- paging. Page size is 1 to 200, 50 when not given.

CREATE OR REPLACE FUNCTION "public"."campaign_prior_year_people"(
    "p_org_id" "uuid",
    "p_campaign_id" "uuid",
    "p_limit" integer,
    "p_offset" integer
)
    RETURNS TABLE(
        "donor_id" "uuid",
        "prior_total" numeric,
        "prior_gifts" bigint,
        "largest_amount" numeric,
        "largest_date" "date",
        "people_count" bigint,
        "people_total" numeric,
        "prior_from" "date",
        "prior_to" "date"
    )
    LANGUAGE "sql" STABLE
    SET "search_path" TO ''
    AS $$
    WITH c AS (
        SELECT o."starts_on",
               (o."starts_on" - interval '1 year')::date AS prior_from,
               ((o."ends_on" + 1) - interval '1 year')::date - 1 AS prior_to
        FROM "public"."org_donation_options" o
        WHERE o."id" = "p_campaign_id"
          AND o."org_id" = "p_org_id"
          AND o."type" = 'campaign'
          AND o."starts_on" IS NOT NULL
          AND o."ends_on" IS NOT NULL
          AND o."ends_on" < (o."starts_on" + interval '1 year')::date
    ),
    g AS (
        SELECT d."id", d."donor_id", d."amount", d."date"
        FROM c
        JOIN "public"."donations" d
          ON d."org_id" = "p_org_id"
         AND d."donor_id" IS NOT NULL
         AND d."amount" > 0
         AND d."date" BETWEEN c.prior_from AND c.prior_to
        JOIN "public"."donors" p
          ON p."id" = d."donor_id"
         AND p."org_id" = "p_org_id"
        WHERE NOT EXISTS (
            SELECT 1
            FROM "public"."donations" x
            WHERE x."org_id" = "p_org_id"
              AND x."donor_id" = d."donor_id"
              AND x."amount" > 0
              AND x."date" >= c."starts_on"
        )
    ),
    per AS (
        SELECT g."donor_id", SUM(g."amount") AS prior_total, COUNT(*) AS prior_gifts
        FROM g
        GROUP BY g."donor_id"
    ),
    big AS (
        SELECT DISTINCT ON (g."donor_id") g."donor_id", g."amount", g."date"
        FROM g
        ORDER BY g."donor_id", g."amount" DESC, g."date" DESC, g."id"
    )
    SELECT per."donor_id",
           per.prior_total,
           per.prior_gifts,
           big."amount",
           big."date",
           COUNT(*) OVER () AS people_count,
           SUM(per.prior_total) OVER () AS people_total,
           c.prior_from,
           c.prior_to
    FROM per
    JOIN big ON big."donor_id" = per."donor_id"
    CROSS JOIN c
    ORDER BY per.prior_total DESC, per."donor_id"
    LIMIT LEAST(GREATEST(COALESCE("p_limit", 50), 1), 200)
    OFFSET GREATEST(COALESCE("p_offset", 0), 0)
$$;

REVOKE ALL ON FUNCTION "public"."campaign_totals"("uuid") FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."campaign_daily_totals"("uuid", "uuid") FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."campaign_prior_year_people"("uuid", "uuid", integer, integer) FROM PUBLIC, "anon", "authenticated";
GRANT EXECUTE ON FUNCTION "public"."campaign_totals"("uuid") TO "service_role";
GRANT EXECUTE ON FUNCTION "public"."campaign_daily_totals"("uuid", "uuid") TO "service_role";
GRANT EXECUTE ON FUNCTION "public"."campaign_prior_year_people"("uuid", "uuid", integer, integer) TO "service_role";

notify pgrst, 'reload schema';
