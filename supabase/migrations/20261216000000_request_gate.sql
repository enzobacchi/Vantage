-- One database round trip for the request gate in frontend/proxy.ts.
-- Additive only, read-only, and safe to run twice.
--
-- The gate asks, for the signed-in user on every page and data request: which
-- organisation are they in, and is its subscription in good standing? That
-- took three queries (the user's memberships, the member counts of those
-- organisations, the subscription). This function answers it in one.
--
-- The organisation is chosen by the SAME rule as pickBestMembership() in
-- frontend/lib/auth.ts, and the two must never diverge: of the user's
-- memberships, newest first, the first whose organisation has more than one
-- member; if every one is a solo organisation, the newest membership. Two
-- memberships created at the very same instant are ordered by membership id,
-- here and in both TypeScript copies, so the three can never pick differently.
-- supabase/rehearsals/20261216000000_request_gate.sql checks the rule, and
-- frontend/e2e/request-gate.e2e.ts compares it with pickBestMembership's
-- answer for every login on the local stack.
--
-- No row: the user has no membership. A row with a null status: the
-- organisation has no subscription row. proxy.ts lets both through, as before.
--
-- Called through the service-role client only; no access for signed-in users.

CREATE OR REPLACE FUNCTION "public"."gate_org_subscription"("p_user_id" "uuid")
RETURNS TABLE ("org_id" "uuid", "status" "text", "trial_ends_at" timestamp with time zone)
LANGUAGE "sql" STABLE
SET "search_path" TO ''
AS $$
    WITH mine AS (
        SELECT m.id,
               m.organization_id,
               m.created_at,
               (SELECT count(*)
                  FROM public.organization_members o
                 WHERE o.organization_id = m.organization_id) AS member_count
          FROM public.organization_members m
         WHERE m.user_id = p_user_id
    ),
    best AS (
        SELECT mine.organization_id
          FROM mine
         ORDER BY (mine.member_count > 1) DESC, mine.created_at DESC, mine.id
         LIMIT 1
    )
    SELECT best.organization_id, s.status, s.trial_ends_at
      FROM best
      LEFT JOIN public.subscriptions s ON s.org_id = best.organization_id;
$$;

REVOKE ALL ON FUNCTION "public"."gate_org_subscription"("uuid") FROM PUBLIC, "anon", "authenticated";
GRANT EXECUTE ON FUNCTION "public"."gate_org_subscription"("uuid") TO "service_role";
