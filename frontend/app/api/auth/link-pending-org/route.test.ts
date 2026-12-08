import { beforeEach, describe, expect, it, vi } from "vitest"

const state = vi.hoisted(() => ({
  memberCount: 0,
  upserts: [] as unknown[],
  startNewOrgFeatures: vi.fn(async () => ({ ok: true as const })),
}))

vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => ({ value: "sealed-org-id" }) }),
}))
vi.mock("@/lib/encryption", () => ({ decrypt: () => "org-1" }))
vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: "user-1" } }, error: null }) },
  }),
}))
vi.mock("@/lib/org-features", () => ({ startNewOrgFeatures: state.startNewOrgFeatures }))
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from(table: string) {
      if (table === "organizations") {
        return {
          select: () => ({
            eq: () => ({ maybeSingle: async () => ({ data: { id: "org-1", qb_realm_id: "realm" }, error: null }) }),
          }),
        }
      }
      return {
        select: () => ({ eq: async () => ({ count: state.memberCount, error: null }) }),
        upsert: async (row: unknown) => {
          state.upserts.push(row)
          return { error: null }
        },
      }
    },
  }),
}))

import { POST } from "./route"

describe("POST /api/auth/link-pending-org", () => {
  beforeEach(() => {
    state.memberCount = 0
    state.upserts = []
    state.startNewOrgFeatures.mockClear()
  })

  it("starts an unclaimed QuickBooks organisation with the new-organisation features, then adds the owner", async () => {
    const res = await POST()
    expect(await res.json()).toEqual({ linked: true })
    expect(state.startNewOrgFeatures).toHaveBeenCalledWith({ orgId: "org-1", actorUserId: "user-1" }, expect.anything())
    expect(state.upserts).toEqual([{ user_id: "user-1", organization_id: "org-1", role: "owner" }])
  })

  it("touches no switches on an organisation someone already claimed", async () => {
    state.memberCount = 1
    const res = await POST()
    expect(await res.json()).toEqual({ linked: false })
    expect(state.startNewOrgFeatures).not.toHaveBeenCalled()
    expect(state.upserts).toEqual([])
  })

  it("still links the owner when the switches cannot be written", async () => {
    state.startNewOrgFeatures.mockResolvedValueOnce({ ok: false, error: "down" } as never)
    const errors = vi.spyOn(console, "error").mockImplementation(() => {})
    const res = await POST()
    errors.mockRestore()
    expect(await res.json()).toEqual({ linked: true })
    expect(state.upserts).toHaveLength(1)
  })
})
