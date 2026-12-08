-- One round trip for "who is calling, and in which organisation" (lib/auth.ts getSessionContext).
-- Additive only, read-only, and safe to run twice.
--
-- Every server action and signed-in page asked this in four queries: the sign-in check, the
-- user's memberships, the member counts of those organisations, and the organisation's feature
-- switches. With the sign-in now checked locally (getClaims), this function answers the rest in
-- one: the chosen organisation, the user's role in it, its name and logo (the frame shows them),
-- and its feature switches as a JSON array of {feature_key, enabled}.
--
-- The organisation is chosen by the SAME rule as gate_org_subscription (migration
-- 20261216000000_request_gate), pickBestMembership() in frontend/lib/auth.ts and pickGatingOrgId
-- in frontend/proxy.ts. The four must never diverge: of the user's memberships, newest first, the
-- first whose organisation has more than one member; if every one is a solo organisation, the
-- newest membership; two memberships created at the same instant are ordered by membership id.
-- supabase/rehearsals/20261216000001_current_membership.sql checks the rule, and
-- frontend/e2e/request-gate.e2e.ts compares it with the other copies for every login on the
-- local stack.
--
-- No row: the user has no membership (lib/auth.ts then creates their organisation, as before).
--
-- Called through the service-role client only; no access for signed-in users.

CREATE OR REPLACE FUNCTION "public"."current_membership"("p_user_id" "uuid")
RETURNS TABLE (
    "org_id" "uuid",
    "role" "text",
    "org_name" "text",
    "org_logo_url" "text",
    "features" "jsonb"
)
LANGUAGE "sql" STABLE
SET "search_path" TO ''
AS $$
    WITH mine AS (
        SELECT m.id,
               m.organization_id,
               m.role,
               m.created_at,
               (SELECT count(*)
                  FROM public.organization_members o
                 WHERE o.organization_id = m.organization_id) AS member_count
          FROM public.organization_members m
         WHERE m.user_id = p_user_id
    ),
    best AS (
        SELECT mine.organization_id, mine.role
          FROM mine
         ORDER BY (mine.member_count > 1) DESC, mine.created_at DESC, mine.id
         LIMIT 1
    )
    SELECT best.organization_id,
           coalesce(best.role, 'member'),
           org.name,
           org.logo_url,
           coalesce(
               (SELECT jsonb_agg(jsonb_build_object('feature_key', f.feature_key, 'enabled', f.enabled))
                  FROM public.org_features f
                 WHERE f.org_id = best.organization_id),
               '[]'::jsonb
           )
      FROM best
      LEFT JOIN public.organizations org ON org.id = best.organization_id;
$$;

REVOKE ALL ON FUNCTION "public"."current_membership"("uuid") FROM PUBLIC, "anon", "authenticated";
GRANT EXECUTE ON FUNCTION "public"."current_membership"("uuid") TO "service_role";
