import { beforeEach, describe, expect, it, vi } from "vitest"

const state = vi.hoisted(() => ({
  pendingCookie: undefined as string | undefined,
  exchangeError: null as null | { message: string },
  claim: vi.fn(async (_admin: unknown, _user: unknown, _sealed: string) => ({ outcome: "linked" as string })),
  order: [] as string[],
}))

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) =>
      name === "qb_pending_org_id" && state.pendingCookie ? { value: state.pendingCookie } : undefined,
  }),
}))
vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: async () => ({
    auth: {
      exchangeCodeForSession: async () => {
        state.order.push("exchange")
        return state.exchangeError
          ? { data: { user: null, session: null }, error: state.exchangeError }
          : { data: { user: { id: "user-1" }, session: {} }, error: null }
      },
    },
  }),
}))
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ admin: true }) }))
vi.mock("@/lib/pending-qb-org", () => ({
  PENDING_QB_ORG_COOKIE: "qb_pending_org_id",
  claimPendingQuickBooksOrg: (...args: [unknown, unknown, string]) => {
    state.order.push("claim")
    return state.claim(...args)
  },
}))

import { GET } from "./route"

const confirm = () => GET(new Request("https://app.test/auth/callback?code=abc"))
const clearsPendingCookie = (res: Response) =>
  /qb_pending_org_id=;.*Expires=Thu, 01 Jan 1970/i.test(res.headers.get("set-cookie") ?? "")

beforeEach(() => {
  state.pendingCookie = undefined
  state.exchangeError = null
  state.claim.mockClear()
  state.claim.mockResolvedValue({ outcome: "linked" })
  state.order = []
})

describe("GET /auth/callback", () => {
  it("claims a waiting QuickBooks organisation for the confirmed login before sending it to the dashboard", async () => {
    state.pendingCookie = "sealed-org-1"
    const res = await confirm()

    expect(state.order).toEqual(["exchange", "claim"])
    expect(state.claim).toHaveBeenCalledWith({ admin: true }, { id: "user-1" }, "sealed-org-1")
    expect(res.headers.get("location")).toBe("https://app.test/dashboard")
    expect(clearsPendingCookie(res)).toBe(true)
  })

  it("drops the cookie when there was nothing to claim", async () => {
    state.pendingCookie = "sealed-org-1"
    state.claim.mockResolvedValue({ outcome: "refused" })
    expect(clearsPendingCookie(await confirm())).toBe(true)
  })

  it("tries a failed claim once more", async () => {
    state.pendingCookie = "sealed-org-1"
    state.claim.mockResolvedValueOnce({ outcome: "failed" })
    const res = await confirm()
    expect(state.order).toEqual(["exchange", "claim", "claim"])
    expect(clearsPendingCookie(res)).toBe(true)
  })

  it("drops the cookie when the claim keeps failing, so no later claim can add a second organisation", async () => {
    state.pendingCookie = "sealed-org-1"
    state.claim.mockResolvedValue({ outcome: "failed" })
    const errors = vi.spyOn(console, "error").mockImplementation(() => {})
    const res = await confirm()
    errors.mockRestore()
    expect(state.claim).toHaveBeenCalledTimes(2)
    expect(res.headers.get("location")).toBe("https://app.test/dashboard")
    expect(clearsPendingCookie(res)).toBe(true)
  })

  it("claims nothing without the cookie", async () => {
    const res = await confirm()
    expect(state.claim).not.toHaveBeenCalled()
    expect(clearsPendingCookie(res)).toBe(false)
  })

  it("claims nothing when the link could not be exchanged", async () => {
    state.pendingCookie = "sealed-org-1"
    state.exchangeError = { message: "expired" }
    const errors = vi.spyOn(console, "error").mockImplementation(() => {})
    const res = await confirm()
    errors.mockRestore()
    expect(state.claim).not.toHaveBeenCalled()
    expect(res.headers.get("location")).toBe("https://app.test/login?error=callback")
  })
})
