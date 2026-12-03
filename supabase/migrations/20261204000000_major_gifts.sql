-- Major gifts screen (Experience v2, behind the `experience_v2` switch).
--
-- Additive only. Applied to production by hand (never `supabase db push`);
-- rehearse on the local stack first.
--
--   * org_major_gift_rules: one row per organisation saying who the Major
--     gifts page lists. With no row the app uses the defaults (the first two
--     rules on, the amount rule off).
--   * major_gift_amount_donors: the organisation's donors who meet the
--     "givers over an amount" rule, summed from the gifts themselves by gift
--     date, so a large organisation is never cut off at 1,000 rows.
--   * donor_last_touchpoints: each donor's last personal touchpoint (not a
--     task, bulk email or receipt, not dated in the future).
--   * opportunities.closed_at with a trigger that records when an ask was
--     closed, so "received this year" counts an ask in the year it closed.
--     Existing rows are not backfilled; the app falls back to the expected
--     date, then the day the ask was created.
--
-- The table and both readers are for the service role only; the app passes
-- the signed-in user's organisation.

-- ── Who is on the page ─────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS "public"."org_major_gift_rules" (
    "org_id" "uuid" PRIMARY KEY REFERENCES "public"."organizations"("id") ON DELETE CASCADE,
    "include_working" boolean DEFAULT true NOT NULL,
    "include_assigned" boolean DEFAULT true NOT NULL,
    "include_amount" boolean DEFAULT false NOT NULL,
    "amount" numeric,
    "amount_measure" "text" DEFAULT 'fiscal_year'::"text" NOT NULL,
    "updated_by" "uuid" REFERENCES "auth"."users"("id") ON DELETE SET NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "org_major_gift_rules_amount_check"
        CHECK ("amount" IS NULL OR ("amount" > 0 AND "amount" <= 1000000000)),
    CONSTRAINT "org_major_gift_rules_amount_measure_check"
        CHECK ("amount_measure" = ANY (ARRAY['fiscal_year'::"text", 'lifetime'::"text", 'single_gift'::"text"])),
    CONSTRAINT "org_major_gift_rules_amount_required_check"
        CHECK (NOT "include_amount" OR "amount" IS NOT NULL)
);

ALTER TABLE "public"."org_major_gift_rules" ENABLE ROW LEVEL SECURITY;

-- Deny by default: no policies, and no table privileges for client roles.
REVOKE ALL ON TABLE "public"."org_major_gift_rules" FROM "anon";
REVOKE ALL ON TABLE "public"."org_major_gift_rules" FROM "authenticated";
GRANT ALL ON TABLE "public"."org_major_gift_rules" TO "service_role";

-- ── Givers over an amount ──────────────────────────────────────────────────
-- p_measure:
--   'lifetime'    every gift ever, summed;
--   'fiscal_year' the best single fiscal-year total among the current fiscal
--                 year and the two before it;
--   'single_gift' the largest gift within those same three fiscal years.
-- A donor is returned when that figure is >= p_amount (an equal amount
-- counts). An unknown measure returns no rows. Gifts with no amount or no date
-- are ignored. Fiscal years follow organizations.fiscal_year_start_month with
-- the same maths as donor_meter_fills: a fiscal year is labelled by the year
-- it starts in, and the window is [start of FY-2, start of FY+1).

CREATE OR REPLACE FUNCTION "public"."major_gift_amount_donors"(
    "p_org_id" "uuid",
    "p_measure" "text",
    "p_amount" numeric
)
    RETURNS TABLE("donor_id" "uuid", "total" numeric)
    LANGUAGE "sql" STABLE
    SET "search_path" TO ''
    AS $$
    WITH fy AS (
        SELECT o."fiscal_year_start_month" AS m,
               make_date(
                   EXTRACT(YEAR FROM CURRENT_DATE)::int
                     - CASE WHEN EXTRACT(MONTH FROM CURRENT_DATE)::int >= o."fiscal_year_start_month" THEN 0 ELSE 1 END
                     - 2,
                   o."fiscal_year_start_month", 1) AS earliest
        FROM "public"."organizations" o
        WHERE o."id" = "p_org_id"
    ),
    gifts AS (
        SELECT dn."donor_id" AS donor_id, dn."amount" AS amount, dn."date" AS gift_date
        FROM "public"."donations" dn
        JOIN "public"."donors" d ON d."id" = dn."donor_id" AND d."org_id" = "p_org_id"
        WHERE dn."org_id" = "p_org_id"
          AND dn."amount" IS NOT NULL
          AND dn."date" IS NOT NULL
    ),
    recent AS (
        SELECT g.donor_id,
               g.amount,
               EXTRACT(YEAR FROM g.gift_date)::int
                 - CASE WHEN EXTRACT(MONTH FROM g.gift_date)::int >= fy.m THEN 0 ELSE 1 END AS fy_label
        FROM gifts g
        CROSS JOIN fy
        WHERE "p_measure" IN ('fiscal_year', 'single_gift')
          AND g.gift_date >= fy.earliest
          AND g.gift_date < (fy.earliest + INTERVAL '3 years')::date
    ),
    measured AS (
        SELECT g.donor_id, SUM(g.amount) AS total
        FROM gifts g
        WHERE "p_measure" = 'lifetime'
        GROUP BY g.donor_id
        UNION ALL
        SELECT y.donor_id, MAX(y.year_total) AS total
        FROM (
            SELECT r.donor_id, r.fy_label, SUM(r.amount) AS year_total
            FROM recent r
            WHERE "p_measure" = 'fiscal_year'
            GROUP BY r.donor_id, r.fy_label
        ) y
        GROUP BY y.donor_id
        UNION ALL
        SELECT r.donor_id, MAX(r.amount) AS total
        FROM recent r
        WHERE "p_measure" = 'single_gift'
        GROUP BY r.donor_id
    )
    SELECT ms.donor_id, ms.total
    FROM measured ms
    WHERE ms.total >= "p_amount"
$$;

-- ── Each donor's last personal touchpoint ──────────────────────────────────
-- For the given donors of the organisation: the latest interaction by `date`
-- that is not a task, not a bulk email or receipt, and not in the future.

CREATE OR REPLACE FUNCTION "public"."donor_last_touchpoints"(
    "p_org_id" "uuid",
    "p_donor_ids" "uuid"[]
)
    RETURNS TABLE("donor_id" "uuid", "type" "text", "touchpoint_type" "text", "date" timestamp with time zone)
    LANGUAGE "sql" STABLE
    SET "search_path" TO ''
    AS $$
    SELECT DISTINCT ON (i."donor_id") i."donor_id", i."type", i."touchpoint_type", i."date"
    FROM "public"."interactions" i
    JOIN "public"."donors" d ON d."id" = i."donor_id" AND d."org_id" = "p_org_id"
    WHERE i."org_id" = "p_org_id"
      AND i."donor_id" = ANY ("p_donor_ids")
      AND i."type" <> 'task'
      AND COALESCE(i."touchpoint_type", '') NOT IN ('bulk_email', 'receipt')
      AND i."date" IS NOT NULL
      AND i."date" <= "now"()
    ORDER BY i."donor_id", i."date" DESC, i."id"
$$;

-- ── When an ask was closed ─────────────────────────────────────────────────
-- Entering closed_won or closed_lost from an open status (or inserting a
-- closed ask) stamps the time; staying closed keeps it; reopening clears it.

ALTER TABLE "public"."opportunities" ADD COLUMN IF NOT EXISTS "closed_at" timestamp with time zone;

CREATE OR REPLACE FUNCTION "public"."set_opportunity_closed_at"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
BEGIN
    IF NEW."status" IN ('closed_won', 'closed_lost') THEN
        IF TG_OP = 'INSERT' OR OLD."status" NOT IN ('closed_won', 'closed_lost') THEN
            NEW."closed_at" := "now"();
        ELSE
            NEW."closed_at" := OLD."closed_at";
        END IF;
    ELSE
        NEW."closed_at" := NULL;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS "opportunities_set_closed_at" ON "public"."opportunities";
CREATE TRIGGER "opportunities_set_closed_at"
    BEFORE INSERT OR UPDATE OF "status" ON "public"."opportunities"
    FOR EACH ROW EXECUTE FUNCTION "public"."set_opportunity_closed_at"();

-- ── Access: server only ────────────────────────────────────────────────────

REVOKE ALL ON FUNCTION "public"."major_gift_amount_donors"("uuid", "text", numeric) FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."donor_last_touchpoints"("uuid", "uuid"[]) FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."set_opportunity_closed_at"() FROM PUBLIC, "anon", "authenticated";
GRANT EXECUTE ON FUNCTION "public"."major_gift_amount_donors"("uuid", "text", numeric) TO "service_role";
GRANT EXECUTE ON FUNCTION "public"."donor_last_touchpoints"("uuid", "uuid"[]) TO "service_role";
