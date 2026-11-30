-- Giving pacing on Home (feature switch: giving_pacing).
--
-- Additive: two read-only functions, no table or data changes. They add gifts
-- up in the database so a large organisation is never cut off at 1,000 rows.
-- Callable by the service role only; the app passes the signed-in user's
-- organisation.

-- One row per calendar month that has gifts, between two dates (inclusive).
CREATE OR REPLACE FUNCTION "public"."giving_monthly_totals"(
    "p_org_id" "uuid",
    "p_start" "date",
    "p_end" "date"
)
    RETURNS TABLE("month" "date", "total" numeric, "gifts" integer)
    LANGUAGE "sql" STABLE
    SET "search_path" TO ''
    AS $$
    SELECT date_trunc('month', d."date")::date AS month,
           COALESCE(SUM(d."amount"), 0) AS total,
           COUNT(d."amount")::integer AS gifts
    FROM "public"."donations" d
    WHERE d."org_id" = "p_org_id"
      AND d."date" >= "p_start"
      AND d."date" <= "p_end"
    GROUP BY 1
    ORDER BY 1
$$;

-- Totals for one stretch of time: amount raised, number of gifts, number of
-- different donors who gave, how many gifts those donors made, and the median
-- gift. A gift with no amount is not counted; a gift with no donor counts
-- towards the total but not towards gifts per donor.
CREATE OR REPLACE FUNCTION "public"."giving_period_metrics"(
    "p_org_id" "uuid",
    "p_start" "date",
    "p_end" "date"
)
    RETURNS TABLE("total" numeric, "gifts" integer, "donors" integer, "donor_gifts" integer, "median" numeric)
    LANGUAGE "sql" STABLE
    SET "search_path" TO ''
    AS $$
    SELECT COALESCE(SUM(d."amount"), 0) AS total,
           COUNT(d."amount")::integer AS gifts,
           COUNT(DISTINCT d."donor_id") FILTER (WHERE d."amount" IS NOT NULL)::integer AS donors,
           COUNT(d."amount") FILTER (WHERE d."donor_id" IS NOT NULL)::integer AS donor_gifts,
           COALESCE((percentile_cont(0.5) WITHIN GROUP (ORDER BY d."amount"))::numeric, 0) AS median
    FROM "public"."donations" d
    WHERE d."org_id" = "p_org_id"
      AND d."date" >= "p_start"
      AND d."date" <= "p_end"
$$;

REVOKE ALL ON FUNCTION "public"."giving_monthly_totals"("uuid", "date", "date") FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."giving_period_metrics"("uuid", "date", "date") FROM PUBLIC, "anon", "authenticated";
GRANT EXECUTE ON FUNCTION "public"."giving_monthly_totals"("uuid", "date", "date") TO "service_role";
GRANT EXECUTE ON FUNCTION "public"."giving_period_metrics"("uuid", "date", "date") TO "service_role";
