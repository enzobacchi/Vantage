import { beforeEach, describe, expect, it, vi } from "vitest"

/**
 * Only the signed-in callback for a login with no organisation yet: it must get its first
 * organisation the way every first organisation is made (getCurrentUserOrg → claimFirstOrganization),
 * then have the tokens written to it, never a second organisation made here.
 */
const state = vi.hoisted(() => ({
  memberships: [] as Array<{ organization_id: string; role: string } | null>,
  membershipReadFails: false,
  getCurrentUserOrg: vi.fn(async () => ({ userId: "user-1", orgId: "org-first" })),
  inserts: [] as Array<{ table: string; row: unknown }>,
  updates: [] as Array<{ table: string; row: Record<string, unknown>; id: unknown }>,
}))

vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (name === "qb_oauth_state" ? { value: "st" } : undefined) }),
}))
vi.mock("@/lib/quickbooks/client", () => ({
  getQBRedirectUriFromRequest: () => "https://app.test/api/quickbooks/callback",
  createQBOAuthClient: () => ({
    createToken: async () => ({ getJson: () => ({ access_token: "at", refresh_token: "rt" }) }),
  }),
}))
vi.mock("@/lib/quickbooks/token-crypto", () => ({ encryptQbToken: (t: string) => `enc:${t}` }))
vi.mock("@/lib/encryption", () => ({ encrypt: (t: string) => `sealed-${t}` }))
vi.mock("@/lib/audit", () => ({ logAuditEvent: vi.fn(async () => {}) }))
vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: "user-1" } } }) },
  }),
}))
vi.mock("@/lib/auth", () => ({
  getCurrentUserOrg: state.getCurrentUserOrg,
  pickBestMembership: async () => state.memberships.shift() ?? null,
  readBestMembership: async () =>
    state.membershipReadFails ? { ok: false } : { ok: true, membership: state.memberships.shift() ?? null },
}))
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from(table: string) {
      let patch: Record<string, unknown> | null = null
      const chain = {
        select: () => chain,
        neq: () => chain,
        eq: (column: string, value: unknown) => {
          if (patch) {
            state.updates.push({ table, row: patch, id: column === "id" ? value : undefined })
            return Promise.resolve({ error: null })
          }
          return chain
        },
        maybeSingle: async () => ({ data: null, error: null }),
        update: (row: Record<string, unknown>) => {
          patch = row
          return chain
        },
        insert: (row: unknown) => {
          state.inserts.push({ table, row })
          return { select: () => ({ single: async () => ({ data: { id: "org-made-here" }, error: null }) }) }
        },
      }
      return chain
    },
  }),
}))

import { GET } from "./route"

const callback = () => GET(new Request("https://app.test/api/quickbooks/callback?realmId=realm-1&state=st&code=c"))

beforeEach(() => {
  state.memberships = []
  state.getCurrentUserOrg.mockClear()
  state.membershipReadFails = false
  state.inserts = []
  state.updates = []
})

describe("GET /api/quickbooks/callback, signed in with no organisation yet", () => {
  it("makes the first organisation through getCurrentUserOrg and connects it, making none of its own", async () => {
    state.memberships = [null, { organization_id: "org-first", role: "owner" }]
    const res = await callback()

    expect(state.getCurrentUserOrg).toHaveBeenCalledTimes(1)
    expect(state.inserts).toEqual([])
    expect(state.updates).toEqual([
      {
        table: "organizations",
        id: "org-first",
        row: expect.objectContaining({ qb_realm_id: "realm-1", qb_access_token: "enc:at", qb_refresh_token: "enc:rt" }),
      },
    ])
    expect(res.headers.get("location")).toContain("/settings?tab=integrations&qb=connected")
    // A cookie from an earlier signed-out attempt must not later add that organisation as a second.
    expect(res.headers.get("set-cookie") ?? "").toMatch(/qb_pending_org_id=;.*Expires=Thu, 01 Jan 1970/i)
  })

  it("connects nothing when no first organisation could be made", async () => {
    state.memberships = [null, null]
    const errors = vi.spyOn(console, "error").mockImplementation(() => {})
    const res = await callback()
    errors.mockRestore()
    expect(res.status).toBe(500)
    expect(state.inserts).toEqual([])
    expect(state.updates).toEqual([])
  })

  it("makes and connects nothing when the login's membership cannot be read", async () => {
    state.membershipReadFails = true
    const errors = vi.spyOn(console, "error").mockImplementation(() => {})
    const res = await callback()
    errors.mockRestore()
    expect(res.status).toBe(503)
    expect(state.getCurrentUserOrg).not.toHaveBeenCalled()
    expect(state.inserts).toEqual([])
    expect(state.updates).toEqual([])
  })

  it("leaves a login that already has an organisation to the usual path", async () => {
    state.memberships = [{ organization_id: "org-own", role: "owner" }]
    await callback()
    expect(state.getCurrentUserOrg).not.toHaveBeenCalled()
    expect(state.updates).toEqual([expect.objectContaining({ id: "org-own" })])
  })
})
