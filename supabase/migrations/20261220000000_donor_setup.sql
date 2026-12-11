-- Donor set-up where people look (Settings release 3b): "Funds and categories"
-- on Giving, "Fields and tags" on Donors.
--
-- Additive and safe to run twice: one optional column on fund labels, one check
-- on it, and four functions. No existing row is changed and no index is added.
-- The functions are callable by the service role only; the app passes the
-- signed-in user's organisation, and every statement filters by it.
--
--   org_donation_options.qb_name     the name QuickBooks knows a fund by, kept
--                                    when the fund is renamed in Vantage so the
--                                    sync keeps filling the renamed fund
--   donation_option_gift_counts      gifts per fund and per category (all time)
--   tag_usage                        people, saved reports and unsent draft
--                                    emails per tag
--   reorder_donation_options         saves the order of one list in one step
--   merge_tags                       moves one tag's people to another and
--                                    removes it, all at once or not at all

set lock_timeout = '5s';

-- ── The QuickBooks name of a fund ───────────────────────────────────────────

ALTER TABLE "public"."org_donation_options"
    ADD COLUMN IF NOT EXISTS "qb_name" "text";

COMMENT ON COLUMN "public"."org_donation_options"."qb_name" IS 'Funds only. The name this fund had before it was first renamed in Vantage, which is the name QuickBooks still sends. The sync matches a receipt''s fund against name first, then this.';

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'org_donation_options_qb_name_fund_only'
          AND conrelid = 'public.org_donation_options'::regclass
    ) THEN
        ALTER TABLE "public"."org_donation_options"
            ADD CONSTRAINT "org_donation_options_qb_name_fund_only"
            CHECK ("type" = 'fund' OR "qb_name" IS NULL);
    END IF;
END $$;

-- ── Gifts per fund and per category ─────────────────────────────────────────
-- One row per fund and category label of the organisation, including labels no
-- gift uses (0). Every gift counts, whatever its amount or date: this is the
-- number of gifts that lose the label when it is deleted.

CREATE OR REPLACE FUNCTION "public"."donation_option_gift_counts"("p_org_id" "uuid")
    RETURNS TABLE("option_id" "uuid", "gifts" integer)
    LANGUAGE "sql" STABLE
    SET "search_path" TO ''
    AS $$
    SELECT o."id" AS option_id,
           CASE o."type"
               WHEN 'fund' THEN (
                   SELECT COUNT(*) FROM "public"."donations" d
                   WHERE d."org_id" = "p_org_id" AND d."fund_id" = o."id"
               )
               ELSE (
                   SELECT COUNT(*) FROM "public"."donations" d
                   WHERE d."org_id" = "p_org_id" AND d."category_id" = o."id"
               )
           END::integer AS gifts
    FROM "public"."org_donation_options" o
    WHERE o."org_id" = "p_org_id"
      AND o."type" IN ('fund', 'category')
$$;

-- ── People, saved reports and draft emails per tag ──────────────────────────
-- One row per tag of the organisation. People are counted through the donor,
-- so only this organisation's donors count. A saved report "uses" a tag when
-- its stored criteria name the tag's id (all three shapes the app writes:
-- filter rows, the v2 copy, and the v1 list's JSON in "query"). A draft email
-- uses it when its chosen group is that tag; emails already sent are not
-- counted (their recipients were fixed when they were queued).

CREATE OR REPLACE FUNCTION "public"."tag_usage"("p_org_id" "uuid")
    RETURNS TABLE("tag_id" "uuid", "people" integer, "reports" integer, "drafts" integer)
    LANGUAGE "sql" STABLE
    SET "search_path" TO ''
    AS $$
    SELECT t."id" AS tag_id,
           (
               SELECT COUNT(*) FROM "public"."donor_tags" dt
               JOIN "public"."donors" d ON d."id" = dt."donor_id" AND d."org_id" = "p_org_id"
               WHERE dt."tag_id" = t."id"
           )::integer AS people,
           (
               SELECT COUNT(*) FROM "public"."saved_reports" r
               WHERE r."organization_id" = "p_org_id"
                 AND (
                     position(t."id"::"text" in r."filter_criteria"::"text") > 0
                     OR (r."type" = 'crm' AND position(t."id"::"text" in r."query") > 0)
                 )
           )::integer AS reports,
           (
               SELECT COUNT(*) FROM "public"."mailings" m
               WHERE m."org_id" = "p_org_id"
                 AND m."status" = 'draft'
                 AND m."audience" #>> '{group,kind}' = 'tag'
                 AND m."audience" #>> '{group,tagId}' = t."id"::"text"
           )::integer AS drafts
    FROM "public"."tags" t
    WHERE t."organization_id" = "p_org_id"
$$;

-- ── Save the order of one list ──────────────────────────────────────────────
-- p_ids is the whole list, in the order wanted. It must be exactly the
-- organisation's labels of that type (each once); anything else raises
-- 'invalid_order' and nothing is written, so a list that changed under the
-- person is reloaded instead of half-saved. Campaigns are never reordered here.

CREATE OR REPLACE FUNCTION "public"."reorder_donation_options"(
    "p_org_id" "uuid",
    "p_type" "text",
    "p_ids" "uuid"[]
) RETURNS integer
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
DECLARE
    v_have integer;
    v_given integer;
    v_matched integer;
    v_count integer;
BEGIN
    IF "p_type" IS NULL OR "p_type" NOT IN ('fund', 'category') THEN
        RAISE EXCEPTION 'invalid_type';
    END IF;
    IF "p_ids" IS NULL THEN
        RAISE EXCEPTION 'invalid_order';
    END IF;

    -- Lock the list so two people saving an order cannot interleave.
    PERFORM 1 FROM "public"."org_donation_options" o
    WHERE o."org_id" = "p_org_id" AND o."type" = "p_type"
    ORDER BY o."id"
    FOR UPDATE;

    SELECT COUNT(*)::integer INTO v_have
    FROM "public"."org_donation_options" o
    WHERE o."org_id" = "p_org_id" AND o."type" = "p_type";

    SELECT COUNT(*)::integer, COUNT(DISTINCT x)::integer INTO v_given, v_matched
    FROM unnest("p_ids") AS x;
    IF v_given <> v_matched OR v_given <> v_have THEN
        RAISE EXCEPTION 'invalid_order';
    END IF;

    SELECT COUNT(*)::integer INTO v_matched
    FROM "public"."org_donation_options" o
    WHERE o."org_id" = "p_org_id" AND o."type" = "p_type" AND o."id" = ANY ("p_ids");
    IF v_matched <> v_have THEN
        RAISE EXCEPTION 'invalid_order';
    END IF;

    UPDATE "public"."org_donation_options" o
    SET "sort_order" = (w.ord - 1)::integer,
        "updated_at" = "now"()
    FROM unnest("p_ids") WITH ORDINALITY AS w(id, ord)
    WHERE o."id" = w.id
      AND o."org_id" = "p_org_id"
      AND o."type" = "p_type";
    GET DIAGNOSTICS v_count = ROW_COUNT;

    RETURN v_count;
END;
$$;

-- ── Merge one tag into another ──────────────────────────────────────────────
-- Everyone tagged p_from gets p_into (a person with both keeps one), saved
-- reports and unsent draft emails that named p_from now name p_into, and p_from
-- is removed. One transaction: all of it or none of it. Returns how many people
-- had p_from. Both tags must belong to p_org_id ('tag_not_found' otherwise);
-- merging a tag into itself raises 'same_tag'.
--
-- The stored criteria are rewritten as text because a tag's id appears in three
-- shapes; a uuid can only ever match itself. An id that then appears twice in
-- one list is harmless: the list means "any of these".

CREATE OR REPLACE FUNCTION "public"."merge_tags"(
    "p_org_id" "uuid",
    "p_from" "uuid",
    "p_into" "uuid"
) RETURNS integer
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
DECLARE
    v_found integer;
    v_people integer;
BEGIN
    IF "p_from" IS NULL OR "p_into" IS NULL THEN
        RAISE EXCEPTION 'tag_not_found';
    END IF;
    IF "p_from" = "p_into" THEN
        RAISE EXCEPTION 'same_tag';
    END IF;

    -- Lock both, always in the same order, so two merges cannot deadlock.
    SELECT COUNT(*)::integer INTO v_found
    FROM (
        SELECT t."id" FROM "public"."tags" t
        WHERE t."organization_id" = "p_org_id" AND t."id" IN ("p_from", "p_into")
        ORDER BY t."id"
        FOR UPDATE
    ) locked;
    IF v_found <> 2 THEN
        RAISE EXCEPTION 'tag_not_found';
    END IF;

    SELECT COUNT(*)::integer INTO v_people
    FROM "public"."donor_tags" dt
    JOIN "public"."donors" d ON d."id" = dt."donor_id" AND d."org_id" = "p_org_id"
    WHERE dt."tag_id" = "p_from";

    INSERT INTO "public"."donor_tags" ("donor_id", "tag_id")
    SELECT dt."donor_id", "p_into"
    FROM "public"."donor_tags" dt
    JOIN "public"."donors" d ON d."id" = dt."donor_id" AND d."org_id" = "p_org_id"
    WHERE dt."tag_id" = "p_from"
    ON CONFLICT ("donor_id", "tag_id") DO NOTHING;

    UPDATE "public"."saved_reports" r
    SET "filter_criteria" = replace(r."filter_criteria"::"text", "p_from"::"text", "p_into"::"text")::"jsonb"
    WHERE r."organization_id" = "p_org_id"
      AND position("p_from"::"text" in r."filter_criteria"::"text") > 0;

    UPDATE "public"."saved_reports" r
    SET "query" = replace(r."query", "p_from"::"text", "p_into"::"text")
    WHERE r."organization_id" = "p_org_id"
      AND r."type" = 'crm'
      AND position("p_from"::"text" in r."query") > 0;

    UPDATE "public"."mailings" m
    SET "audience" = jsonb_set(m."audience", '{group,tagId}', to_jsonb("p_into"::"text"))
    WHERE m."org_id" = "p_org_id"
      AND m."status" = 'draft'
      AND m."audience" #>> '{group,kind}' = 'tag'
      AND m."audience" #>> '{group,tagId}' = "p_from"::"text";

    -- donor_tags rows of p_from go with it (ON DELETE CASCADE).
    DELETE FROM "public"."tags" t
    WHERE t."id" = "p_from" AND t."organization_id" = "p_org_id";

    RETURN v_people;
END;
$$;

-- ── Access: server only ─────────────────────────────────────────────────────

REVOKE ALL ON FUNCTION "public"."donation_option_gift_counts"("uuid") FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."tag_usage"("uuid") FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."reorder_donation_options"("uuid", "text", "uuid"[]) FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."merge_tags"("uuid", "uuid", "uuid") FROM PUBLIC, "anon", "authenticated";
GRANT EXECUTE ON FUNCTION "public"."donation_option_gift_counts"("uuid") TO "service_role";
GRANT EXECUTE ON FUNCTION "public"."tag_usage"("uuid") TO "service_role";
GRANT EXECUTE ON FUNCTION "public"."reorder_donation_options"("uuid", "text", "uuid"[]) TO "service_role";
GRANT EXECUTE ON FUNCTION "public"."merge_tags"("uuid", "uuid", "uuid") TO "service_role";
