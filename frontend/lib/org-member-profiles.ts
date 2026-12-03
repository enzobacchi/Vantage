/**
 * Turns `organization_members` rows into display profiles (email + name) by
 * looking each user up in Supabase Auth. Lookups run in parallel; the result
 * keeps the rows' order. Org scoping is the caller's job: pass only rows
 * already filtered by the signed-in user's org.
 */

export type MemberRow = {
  id: string
  user_id: string
  role: string
  created_at: string
}

export type MemberAuthUser = {
  email?: string | null
  user_metadata?: Record<string, unknown> | null
}

export type MemberProfile = {
  id: string
  user_id: string
  email: string
  name: string
  role: string
  created_at: string
}

function toProfile(row: MemberRow, user: MemberAuthUser | null | undefined): MemberProfile {
  const email = user?.email ?? ""
  const name =
    (user?.user_metadata?.full_name as string) ??
    (user?.user_metadata?.name as string) ??
    email?.split("@")[0] ??
    "—"
  return {
    id: row.id,
    user_id: row.user_id,
    email,
    name: String(name).trim() || "—",
    role: row.role,
    created_at: row.created_at,
  }
}

/**
 * A lookup that throws is treated like one that finds no user: the member
 * still appears, with the fallbacks, and the rest of the list is unaffected.
 */
export async function resolveMemberProfiles(
  rows: MemberRow[],
  lookup: (userId: string) => Promise<MemberAuthUser | null | undefined>
): Promise<MemberProfile[]> {
  return Promise.all(
    rows.map(async (row) => {
      let user: MemberAuthUser | null | undefined = null
      try {
        user = await lookup(row.user_id)
      } catch (err) {
        console.error("[org-members] auth lookup failed for a member", err)
      }
      return toProfile(row, user)
    })
  )
}
