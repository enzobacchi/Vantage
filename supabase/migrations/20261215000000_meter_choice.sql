-- Choose who has a touchpoint meter (Experience v2 slice 17).
--
-- Additive and re-runnable. Applied to production by hand (never
-- `supabase db push`); rehearse on the local stack first
-- (supabase/rehearsals/20261215000000_meter_choice.sql).
--
--   * org_meter_settings: one row per organisation. mode 'everyone' (every
--     donor has a meter, as before; also what no row means) or 'chosen'
--     (only donors switched on have one).
--   * donor_meters.tracked: the per-donor switch. NULL = never chosen, which
--     counts as off in 'chosen' mode and is ignored in 'everyone' mode.
--     Switching off keeps the row, its capacity, carried points and asks, so
--     switching back on resumes: nothing about the fill changes.
--   * donor_meter_fills_all: the previous body of donor_meter_fills, verbatim.
--   * donor_meter_fills: same signature and columns as before, now leaving out
--     donors without a meter when the organisation is in 'chosen' mode. Every
--     reader of the meter across many donors follows with no code change.
--   * set_meter_mode / set_donor_meters_tracked: the two writes, each one step.
--
-- Everything is for the service role only; the app passes the signed-in
-- user's organisation.

-- ── The organisation's choice ──────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS "public"."org_meter_settings" (
    "org_id" "uuid" PRIMARY KEY REFERENCES "public"."organizations"("id") ON DELETE CASCADE,
    "mode" "text" DEFAULT 'everyone'::"text" NOT NULL,
    "updated_by" "uuid" REFERENCES "auth"."users"("id") ON DELETE SET NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "org_meter_settings_mode_check"
        CHECK ("mode" = ANY (ARRAY['everyone'::"text", 'chosen'::"text"]))
);

ALTER TABLE "public"."org_meter_settings" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "public"."org_meter_settings" FROM "anon", "authenticated";
GRANT ALL ON TABLE "public"."org_meter_settings" TO "service_role";

-- ── The per-donor switch ───────────────────────────────────────────────────

ALTER TABLE "public"."donor_meters"
    ADD COLUMN IF NOT EXISTS "tracked" boolean,
    ADD COLUMN IF NOT EXISTS "tracked_changed_at" timestamp with time zone,
    ADD COLUMN IF NOT EXISTS "tracked_by" "uuid" REFERENCES "auth"."users"("id") ON DELETE SET NULL;

-- ── Every donor's meter, ignoring the choice ───────────────────────────────
-- Identical to donor_meter_fills as created in 20261127000000_touchpoint_meter
-- (see the comments there). The suggestion must stay in step with
-- suggestCapacity()/bestYearlyGiving() in frontend/lib/meter/rules.ts.

CREATE OR REPLACE FUNCTION "public"."donor_meter_fills_all"(
    "p_org_id" "uuid",
    "p_donor_ids" "uuid"[] DEFAULT NULL,
    "p_min_fill" integer DEFAULT 0
)
    RETURNS TABLE("donor_id" "uuid", "capacity" integer, "fill" integer, "capacity_source" "text", "cycle_started_at" timestamp with time zone)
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
    pts AS (
        SELECT d."id" AS donor_id,
               m."capacity",
               m."capacity_source",
               m."cycle_started_at",
               (COALESCE(m."carried_points", 0) + COALESCE((
                   SELECT SUM(i."points")
                   FROM "public"."interactions" i
                   WHERE i."donor_id" = d."id"
                     AND i."points" > 0
                     AND i."created_at" >= COALESCE(m."cycle_started_at", '-infinity'::timestamptz)
               ), 0))::integer AS fill
        FROM "public"."donors" d
        LEFT JOIN "public"."donor_meters" m ON m."donor_id" = d."id"
        WHERE d."org_id" = "p_org_id"
          AND ("p_donor_ids" IS NULL OR d."id" = ANY ("p_donor_ids"))
    ),
    kept AS (
        SELECT * FROM pts WHERE pts.fill >= "p_min_fill"
    ),
    best AS (
        SELECT k.donor_id, COALESCE(MAX(y.total), 0) AS best
        FROM kept k
        CROSS JOIN fy
        LEFT JOIN LATERAL (
            SELECT SUM(dn."amount") AS total
            FROM "public"."donations" dn
            WHERE dn."donor_id" = k.donor_id
              AND dn."date" >= fy.earliest
              AND dn."date" < (fy.earliest + INTERVAL '3 years')::date
            GROUP BY EXTRACT(YEAR FROM dn."date")::int
                       - CASE WHEN EXTRACT(MONTH FROM dn."date")::int >= fy.m THEN 0 ELSE 1 END
        ) y ON TRUE
        WHERE k."capacity" IS NULL
        GROUP BY k.donor_id
    )
    SELECT k.donor_id,
           COALESCE(
               k."capacity",
               CASE WHEN b.best > 0
                    THEN GREATEST(20, (ROUND(40 * POWER(b.best::double precision / 10000, 0.44) / 5) * 5)::integer)
                    ELSE 20 END
           ) AS capacity,
           k.fill,
           COALESCE(k."capacity_source", 'suggested') AS capacity_source,
           k."cycle_started_at"
    FROM kept k
    LEFT JOIN best b ON b.donor_id = k.donor_id
$$;

-- ── Donors who have a meter ────────────────────────────────────────────────
-- Same signature and columns as before. In 'chosen' mode only donors whose
-- meter row says tracked = true are returned.

CREATE OR REPLACE FUNCTION "public"."donor_meter_fills"(
    "p_org_id" "uuid",
    "p_donor_ids" "uuid"[] DEFAULT NULL,
    "p_min_fill" integer DEFAULT 0
)
    RETURNS TABLE("donor_id" "uuid", "capacity" integer, "fill" integer, "capacity_source" "text", "cycle_started_at" timestamp with time zone)
    LANGUAGE "sql" STABLE
    SET "search_path" TO ''
    AS $$
    SELECT f.donor_id, f.capacity, f.fill, f.capacity_source, f.cycle_started_at
    FROM "public"."donor_meter_fills_all"("p_org_id", "p_donor_ids", "p_min_fill") f
    WHERE NOT EXISTS (
            SELECT 1 FROM "public"."org_meter_settings" s
            WHERE s."org_id" = "p_org_id" AND s."mode" = 'chosen'
          )
       OR EXISTS (
            SELECT 1 FROM "public"."donor_meters" m
            WHERE m."donor_id" = f.donor_id AND m."org_id" = "p_org_id" AND m."tracked" IS TRUE
          )
$$;

-- ── Donors already being worked whose switch was never set ─────────────────
-- Points on the meter, a capacity set by hand, an ask recorded, or an open
-- opportunity; and tracked IS NULL (an explicit choice is never overridden).

CREATE OR REPLACE FUNCTION "public"."meter_worked_donors"("p_org_id" "uuid")
    RETURNS TABLE("donor_id" "uuid", "capacity" integer)
    LANGUAGE "sql" STABLE
    SET "search_path" TO ''
    AS $$
    SELECT f.donor_id, f.capacity
    FROM "public"."donor_meter_fills_all"("p_org_id") f
    LEFT JOIN "public"."donor_meters" m ON m."donor_id" = f.donor_id
    WHERE m."tracked" IS NULL
      AND (
            f.fill > 0
         OR f.capacity_source = 'manual'
         OR EXISTS (SELECT 1 FROM "public"."meter_asks" a
                    WHERE a."donor_id" = f.donor_id AND a."org_id" = "p_org_id")
         OR EXISTS (SELECT 1 FROM "public"."opportunities" op
                    WHERE op."donor_id" = f.donor_id
                      AND op."organization_id" = "p_org_id"
                      AND op."status" NOT IN ('closed_won', 'closed_lost'))
      )
$$;

-- ── Change the organisation's choice ───────────────────────────────────────
-- Returns how many donors have a meter under p_mode. With p_dry_run nothing
-- is written (the window's "38 people will keep a meter").
--
-- Moving to 'chosen' first switches on the donors already being worked whose
-- switch was never set (tracked IS NULL): points on the meter, a capacity set
-- by hand, an ask recorded, or an open opportunity. An explicit off is never
-- overwritten, so 'chosen' -> 'everyone' -> 'chosen' keeps earlier choices.
-- New rows start exactly like ensureMeterRow() in frontend/lib/meter/service.ts:
-- the suggested capacity and a cycle starting at the epoch.

CREATE OR REPLACE FUNCTION "public"."set_meter_mode"(
    "p_org_id" "uuid",
    "p_mode" "text",
    "p_user_id" "uuid",
    "p_dry_run" boolean DEFAULT false
) RETURNS integer
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
DECLARE
    v_count integer;
BEGIN
    IF "p_mode" IS NULL OR "p_mode" NOT IN ('everyone', 'chosen') THEN
        RAISE EXCEPTION 'invalid_mode';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM "public"."organizations" o WHERE o."id" = "p_org_id") THEN
        RAISE EXCEPTION 'org_not_found';
    END IF;

    IF "p_mode" = 'everyone' THEN
        SELECT COUNT(*)::integer INTO v_count FROM "public"."donors" d WHERE d."org_id" = "p_org_id";
    ELSE
        SELECT (
            (SELECT COUNT(*) FROM "public"."meter_worked_donors"("p_org_id"))
          + (SELECT COUNT(*) FROM "public"."donor_meters" m
             JOIN "public"."donors" d ON d."id" = m."donor_id" AND d."org_id" = "p_org_id"
             WHERE m."org_id" = "p_org_id" AND m."tracked" IS TRUE)
        )::integer INTO v_count;

        IF NOT "p_dry_run" THEN
            INSERT INTO "public"."donor_meters" (
                "donor_id", "org_id", "capacity", "capacity_source", "cycle_started_at",
                "tracked", "tracked_changed_at", "tracked_by", "updated_by"
            )
            SELECT w."donor_id", "p_org_id", w."capacity", 'suggested', '1970-01-01 00:00:00+00'::timestamptz,
                   true, "now"(), "p_user_id", "p_user_id"
            FROM "public"."meter_worked_donors"("p_org_id") w
            ON CONFLICT ("donor_id") DO UPDATE
                SET "tracked" = true,
                    "tracked_changed_at" = "now"(),
                    "tracked_by" = "p_user_id",
                    "updated_by" = "p_user_id",
                    "updated_at" = "now"()
                WHERE "public"."donor_meters"."org_id" = "p_org_id"
                  AND "public"."donor_meters"."tracked" IS NULL;
        END IF;
    END IF;

    IF NOT "p_dry_run" THEN
        INSERT INTO "public"."org_meter_settings" ("org_id", "mode", "updated_by", "updated_at")
        VALUES ("p_org_id", "p_mode", "p_user_id", "now"())
        ON CONFLICT ("org_id") DO UPDATE
            SET "mode" = EXCLUDED."mode", "updated_by" = EXCLUDED."updated_by", "updated_at" = EXCLUDED."updated_at";
    END IF;

    RETURN v_count;
END;
$$;

-- ── Switch donors on or off ────────────────────────────────────────────────
-- Only donors of p_org_id are touched (donor_meter_fills_all filters by the
-- donor's organisation). A donor with no meter row gets one, started like
-- ensureMeterRow(). Returns the donors whose switch changed.

CREATE OR REPLACE FUNCTION "public"."set_donor_meters_tracked"(
    "p_org_id" "uuid",
    "p_donor_ids" "uuid"[],
    "p_tracked" boolean,
    "p_user_id" "uuid"
) RETURNS TABLE("donor_id" "uuid")
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
#variable_conflict use_column
BEGIN
    IF "p_donor_ids" IS NULL OR cardinality("p_donor_ids") = 0 OR "p_tracked" IS NULL THEN
        RETURN;
    END IF;

    RETURN QUERY
    INSERT INTO "public"."donor_meters" AS m (
        "donor_id", "org_id", "capacity", "capacity_source", "cycle_started_at",
        "tracked", "tracked_changed_at", "tracked_by", "updated_by"
    )
    SELECT f.donor_id, "p_org_id", f.capacity, 'suggested', '1970-01-01 00:00:00+00'::timestamptz,
           "p_tracked", "now"(), "p_user_id", "p_user_id"
    FROM "public"."donor_meter_fills_all"("p_org_id", "p_donor_ids") f
    ON CONFLICT ("donor_id") DO UPDATE
        SET "tracked" = "p_tracked",
            "tracked_changed_at" = "now"(),
            "tracked_by" = "p_user_id",
            "updated_by" = "p_user_id",
            "updated_at" = "now"()
        WHERE m."org_id" = "p_org_id"
          AND m."tracked" IS DISTINCT FROM "p_tracked"
    RETURNING m."donor_id";
END;
$$;

-- ── Access: server only ────────────────────────────────────────────────────

REVOKE ALL ON FUNCTION "public"."donor_meter_fills_all"("uuid", "uuid"[], integer) FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."donor_meter_fills"("uuid", "uuid"[], integer) FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."meter_worked_donors"("uuid") FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."set_meter_mode"("uuid", "text", "uuid", boolean) FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."set_donor_meters_tracked"("uuid", "uuid"[], boolean, "uuid") FROM PUBLIC, "anon", "authenticated";
GRANT EXECUTE ON FUNCTION "public"."donor_meter_fills_all"("uuid", "uuid"[], integer) TO "service_role";
GRANT EXECUTE ON FUNCTION "public"."donor_meter_fills"("uuid", "uuid"[], integer) TO "service_role";
GRANT EXECUTE ON FUNCTION "public"."meter_worked_donors"("uuid") TO "service_role";
GRANT EXECUTE ON FUNCTION "public"."set_meter_mode"("uuid", "text", "uuid", boolean) TO "service_role";
GRANT EXECUTE ON FUNCTION "public"."set_donor_meters_tracked"("uuid", "uuid"[], boolean, "uuid") TO "service_role";
