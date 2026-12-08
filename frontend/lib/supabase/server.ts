import { createServerClient } from "@supabase/ssr";
import { cookies, headers } from "next/headers";
import { createAdminClient } from "./admin";

/**
 * Creates a Supabase client for server-side code (Route Handlers, Server Components, Server Actions)
 * that uses the current request's cookies for auth. Use this to get the logged-in user.
 */
export async function createServerSupabaseClient() {
  const cookieStore = await cookies();

  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options)
            );
          } catch {
            // Ignore in Server Components / when response is already sent
          }
        },
      },
    }
  );
}

/** The raw Bearer token from the Authorization header, or null. */
async function bearerToken(): Promise<string | null> {
  const authHeader = (await headers()).get("authorization");
  return authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : null;
}

/**
 * The signed-in user's id from a Bearer token (mobile clients), checked locally with
 * `getClaims`: the token's signature and expiry against the project's published keys, which
 * supabase-js caches across requests, so no trip to Supabase Auth. Accepted trade-off (Enzo,
 * 2026-12-07): a session revoked elsewhere stays usable until its token expires, up to 1 hour.
 */
export async function getUserIdFromBearerToken(): Promise<string | null> {
  const token = await bearerToken();
  if (!token) return null;
  const { data, error } = await createAdminClient().auth.getClaims(token);
  const sub = error ? null : data?.claims?.sub;
  return typeof sub === "string" && sub.length > 0 ? sub : null;
}

/**
 * Extracts and validates a user from a Bearer token in the Authorization header.
 * Used by mobile clients that cannot use cookie-based auth.
 * Returns the Supabase user object or null if no valid token.
 */
export async function getUserFromBearerToken() {
  const token = await bearerToken();
  if (!token) {
    return null;
  }

  const admin = createAdminClient();
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data.user) {
    return null;
  }

  return data.user;
}
