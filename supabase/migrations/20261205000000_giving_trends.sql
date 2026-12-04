-- Giving -> Trends screen.
--
-- Additive: four read-only functions, no table, column or data changes. They
-- count and add gifts up in the database so a large organisation is never cut
-- off at 1,000 rows. Callable by the service role only; the app passes the
-- signed-in user's organisation.
--
-- Shared rules: dates are inclusive; a gift with no amount is not counted
-- anywhere; a negative amount is added like any other; a gift with no date
-- never falls inside a date range.

-- How many donors gave their first gift on record (across all time, in this
-- organisation) between two dates.
CREATE OR REPLACE FUNCTION "public"."giving_new_donor_count"(
    "p_org_id" "uuid",
    "p_start" "date",
    "p_end" "date"
)
    RETURNS integer
    LANGUAGE "sql" STABLE
    SET "search_path" TO ''
    AS $$
    SELECT COUNT(*)::integer
    FROM (
        SELECT d."donor_id"
        FROM "public"."donations" d
        WHERE d."org_id" = "p_org_id"
          AND d."donor_id" IS NOT NULL
          AND d."amount" IS NOT NULL
          AND d."date" IS NOT NULL
        GROUP BY d."donor_id"
        HAVING MIN(d."date") >= "p_start"
           AND MIN(d."date") <= "p_end"
    ) first_gifts
$$;

-- How many donors gave in each of three calendar months in a row: the month
-- containing p_first_month and the two after it. The app decides which months.
CREATE OR REPLACE FUNCTION "public"."giving_monthly_giver_count"(
    "p_org_id" "uuid",
    "p_first_month" "date"
)
    RETURNS integer
    LANGUAGE "sql" STABLE
    SET "search_path" TO ''
    AS $$
    WITH bounds AS (
        SELECT date_trunc('month', "p_first_month"::timestamp)::date AS first_day,
               (date_trunc('month', "p_first_month"::timestamp) + interval '3 months')::date AS after_last_day
    )
    SELECT COUNT(*)::integer
    FROM (
        SELECT d."donor_id"
        FROM "public"."donations" d, bounds b
        WHERE d."org_id" = "p_org_id"
          AND d."donor_id" IS NOT NULL
          AND d."amount" IS NOT NULL
          AND d."date" >= b.first_day
          AND d."date" < b.after_last_day
        GROUP BY d."donor_id"
        HAVING COUNT(DISTINCT date_trunc('month', d."date"::timestamp)) = 3
    ) monthly_givers
$$;

-- Total and number of gifts per fund between two dates, largest first. Gifts
-- with no fund come back as one row with no fund id and no name. A fund's name
-- is only ever read from this organisation's own options.
CREATE OR REPLACE FUNCTION "public"."giving_totals_by_fund"(
    "p_org_id" "uuid",
    "p_start" "date",
    "p_end" "date"
)
    RETURNS TABLE("fund_id" "uuid", "fund_name" "text", "total" numeric, "gifts" integer)
    LANGUAGE "sql" STABLE
    SET "search_path" TO ''
    AS $$
    SELECT d."fund_id" AS fund_id,
           o."name" AS fund_name,
           COALESCE(SUM(d."amount"), 0) AS total,
           COUNT(d."amount")::integer AS gifts
    FROM "public"."donations" d
    LEFT JOIN "public"."org_donation_options" o
      ON o."id" = d."fund_id"
     AND o."org_id" = "p_org_id"
    WHERE d."org_id" = "p_org_id"
      AND d."amount" IS NOT NULL
      AND d."date" >= "p_start"
      AND d."date" <= "p_end"
    GROUP BY d."fund_id", o."name"
    ORDER BY 3 DESC
$$;

-- Total and number of gifts per payment method between two dates, largest
-- first. Only methods that were used appear.
CREATE OR REPLACE FUNCTION "public"."giving_totals_by_method"(
    "p_org_id" "uuid",
    "p_start" "date",
    "p_end" "date"
)
    RETURNS TABLE("payment_method" "text", "total" numeric, "gifts" integer)
    LANGUAGE "sql" STABLE
    SET "search_path" TO ''
    AS $$
    SELECT d."payment_method" AS payment_method,
           COALESCE(SUM(d."amount"), 0) AS total,
           COUNT(d."amount")::integer AS gifts
    FROM "public"."donations" d
    WHERE d."org_id" = "p_org_id"
      AND d."amount" IS NOT NULL
      AND d."date" >= "p_start"
      AND d."date" <= "p_end"
    GROUP BY d."payment_method"
    ORDER BY 2 DESC
$$;

REVOKE ALL ON FUNCTION "public"."giving_new_donor_count"("uuid", "date", "date") FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."giving_monthly_giver_count"("uuid", "date") FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."giving_totals_by_fund"("uuid", "date", "date") FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."giving_totals_by_method"("uuid", "date", "date") FROM PUBLIC, "anon", "authenticated";
GRANT EXECUTE ON FUNCTION "public"."giving_new_donor_count"("uuid", "date", "date") TO "service_role";
GRANT EXECUTE ON FUNCTION "public"."giving_monthly_giver_count"("uuid", "date") TO "service_role";
GRANT EXECUTE ON FUNCTION "public"."giving_totals_by_fund"("uuid", "date", "date") TO "service_role";
GRANT EXECUTE ON FUNCTION "public"."giving_totals_by_method"("uuid", "date", "date") TO "service_role";
