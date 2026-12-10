import { beforeEach, describe, expect, it, vi } from "vitest"

/**
 * The route against an in-memory database that keeps the rules the claim relies on: one membership
 * per login and organisation, one subscription per organisation. Every call yields to the event
 * loop first, so parallel requests interleave as they would against Postgres.
 */
type Org = { id: string; name: string; qb_realm_id: string | null }
type Member = { user_id: string; organization_id: string; role: string }
type Sub = { org_id: string; plan_id: string; trial_tier: string | null; status: string; trial_ends_at: string | null }

const state = vi.hoisted(() => ({
  orgs: new Map<string, { id: string; name: string; qb_realm_id: string | null }>(),
  members: [] as Array<{ user_id: string; organization_id: string; role: string }>,
  subs: [] as Array<Record<string, unknown>>,
  cookie: "sealed-org-1" as string | undefined,
  pendingTier: undefined as string | undefined,
  deletedCookies: [] as string[],
  user: null as null | Record<string, unknown>,
  welcome: vi.fn(async (_signup: unknown) => {}),
  startNewOrgFeatures: vi.fn(async (_args: unknown, _admin: unknown) => ({ ok: true as const })),
}))

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => {
      if (name === "qb_pending_org_id") return state.cookie ? { value: state.cookie } : undefined
      if (name === "pending_trial_tier") return state.pendingTier ? { value: state.pendingTier } : undefined
      return undefined
    },
    delete: (name: string) => void state.deletedCookies.push(name),
  }),
}))
vi.mock("@/lib/encryption", () => ({
  decrypt: (blob: string) => {
    if (!blob.startsWith("sealed-")) throw new Error("bad tag")
    return blob.slice("sealed-".length)
  },
}))
vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: async () => ({
    auth: { getUser: async () => ({ data: { user: state.user }, error: null }) },
  }),
}))
vi.mock("@/lib/org-features", () => ({ startNewOrgFeatures: state.startNewOrgFeatures }))
vi.mock("@/lib/signup-follow-up/welcome", () => ({ sendSignupEmails: state.welcome }))

const tick = () => new Promise((resolve) => setTimeout(resolve, 0))

function from(table: string) {
  const filters: Array<[string, unknown]> = []
  let op: "select" | "count" | "update" = "select"
  let patch: Record<string, unknown> = {}
  const matches = (row: Record<string, unknown>) => filters.every(([c, v]) => row[c] === v)

  const run = async () => {
    await tick()
    if (op === "count") {
      const rows = table === "organization_members" ? state.members : []
      return { count: rows.filter((r) => matches(r)).length, error: null }
    }
    if (op === "update") {
      if (table !== "organizations") throw new Error(`update ${table}`)
      for (const org of state.orgs.values()) if (matches(org)) Object.assign(org, patch)
      return { error: null }
    }
    throw new Error(`awaited a plain select on ${table}`)
  }

  const chain = {
    select: (_cols: string, opts?: { count?: string; head?: boolean }) => {
      if (opts?.head) op = "count"
      return chain
    },
    update: (row: Record<string, unknown>) => {
      op = "update"
      patch = row
      return chain
    },
    eq: (column: string, value: unknown) => {
      filters.push([column, value])
      return chain
    },
    maybeSingle: async () => {
      await tick()
      if (table === "subscriptions") return { data: state.subs.find((s) => matches(s)) ?? null, error: null }
      if (table !== "organizations") throw new Error(`maybeSingle on ${table}`)
      return { data: [...state.orgs.values()].find((o) => matches(o)) ?? null, error: null }
    },
    insert: async (row: Member) => {
      await tick()
      if (table !== "organization_members") throw new Error(`insert into ${table}`)
      if (state.members.some((m) => m.user_id === row.user_id && m.organization_id === row.organization_id)) {
        return { error: { code: "23505", message: "duplicate key" } }
      }
      state.members.push(row)
      return { error: null }
    },
    // Answers, like PostgREST with ignoreDuplicates, with only the rows it inserted.
    upsert: (row: Sub, opts: { onConflict: string; ignoreDuplicates?: boolean }) => ({
      select: async () => {
        await tick()
        if (table !== "subscriptions" || opts.onConflict !== "org_id") throw new Error(`upsert into ${table}`)
        const i = state.subs.findIndex((s) => s.org_id === row.org_id)
        if (i < 0) {
          state.subs.push(row)
          return { data: [{ org_id: row.org_id }], error: null }
        }
        if (!opts.ignoreDuplicates) state.subs[i] = row
        return { data: opts.ignoreDuplicates ? [] : [{ org_id: row.org_id }], error: null }
      },
    }),
    then: (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) => run().then(resolve, reject),
  }
  return chain
}

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from }) }))

import { POST } from "./route"

const NEW_USER = {
  id: "user-1",
  email: "pastor@hope.org",
  created_at: "2026-12-08T15:00:00.000Z",
  user_metadata: { full_name: "Ruth Ames", org_name: "Hope Church", trial_tier: "growth", phone: "(555) 123-4567" },
}

function seedPendingOrg(overrides: Partial<Org> = {}) {
  state.orgs.set("org-1", { id: "org-1", name: "Default Organization", qb_realm_id: "realm-1", ...overrides })
}

beforeEach(() => {
  state.orgs.clear()
  state.members = []
  state.subs = []
  state.cookie = "sealed-org-1"
  state.pendingTier = undefined
  state.deletedCookies = []
  state.user = { ...NEW_USER }
  state.welcome.mockClear()
  state.startNewOrgFeatures.mockClear()
  seedPendingOrg()
})

const clearsPendingCookie = (res: Response) =>
  /qb_pending_org_id=;.*Expires=Thu, 01 Jan 1970/i.test(res.headers.get("set-cookie") ?? "")

describe("POST /api/auth/link-pending-org, a new sign-up claiming its QuickBooks organisation", () => {
  it("renames it to the name they typed, starts their trial, makes them owner and welcomes them", async () => {
    const res = await POST()

    expect(await res.json()).toEqual({ linked: true })
    expect(clearsPendingCookie(res)).toBe(true)
    expect(state.orgs.get("org-1")?.name).toBe("Hope Church")
    expect(state.subs).toEqual([
      expect.objectContaining({ org_id: "org-1", plan_id: "trial", trial_tier: "growth", status: "trialing" }),
    ])
    expect(state.members).toEqual([{ user_id: "user-1", organization_id: "org-1", role: "owner" }])
    expect(state.startNewOrgFeatures).toHaveBeenCalledWith({ orgId: "org-1", actorUserId: "user-1" }, expect.anything())

    expect(state.welcome).toHaveBeenCalledTimes(1)
    expect(state.welcome).toHaveBeenCalledWith({
      email: "pastor@hope.org",
      fullName: "Ruth Ames",
      phone: "(555) 123-4567",
      orgName: "Hope Church",
      trialTier: "growth",
      trialEndsAt: state.subs[0].trial_ends_at,
      signedUpAt: new Date("2026-12-08T15:00:00.000Z"),
    })
  })

  it("does nothing on a repeat call", async () => {
    await POST()
    state.welcome.mockClear()
    state.startNewOrgFeatures.mockClear()
    const subsBefore = JSON.stringify(state.subs)

    const res = await POST()

    expect(await res.json()).toEqual({ linked: false })
    expect(state.welcome).not.toHaveBeenCalled()
    expect(state.startNewOrgFeatures).not.toHaveBeenCalled()
    expect(JSON.stringify(state.subs)).toBe(subsBefore)
    expect(state.members).toHaveLength(1)
  })

  it("welcomes them once when two claims arrive together", async () => {
    const results = await Promise.all([POST(), POST(), POST()])
    const bodies = await Promise.all(results.map((r) => r.json()))

    expect(bodies.filter((b) => b.linked)).not.toHaveLength(0)
    expect(state.welcome).toHaveBeenCalledTimes(1)
    expect(state.members).toHaveLength(1)
    expect(state.subs).toHaveLength(1)
  })

  it("takes the size from the signup cookie when the account has none, and clears that cookie", async () => {
    state.user = { ...NEW_USER, user_metadata: { org_name: "Hope Church" } }
    state.pendingTier = "pro"
    await POST()
    expect(state.subs[0]).toMatchObject({ trial_tier: "pro" })
    expect(state.deletedCookies).toContain("pending_trial_tier")
  })

  it("keeps the QuickBooks name when no name was typed", async () => {
    state.user = { ...NEW_USER, user_metadata: {} }
    await POST()
    expect(state.orgs.get("org-1")?.name).toBe("Default Organization")
    expect(state.subs[0]).toMatchObject({ trial_tier: null })
    expect(state.welcome).toHaveBeenCalledTimes(1)
  })

  it("never renames an organisation whose name was already changed", async () => {
    seedPendingOrg({ name: "Hope Church of Springfield" })
    await POST()
    expect(state.orgs.get("org-1")?.name).toBe("Hope Church of Springfield")
  })

  it("never writes over a paid subscription the organisation already has, nor welcomes it to a trial", async () => {
    state.subs.push({ org_id: "org-1", plan_id: "growth", trial_tier: null, status: "active", trial_ends_at: null })
    const res = await POST()
    expect(await res.json()).toEqual({ linked: true })
    expect(state.subs).toEqual([
      { org_id: "org-1", plan_id: "growth", trial_tier: null, status: "active", trial_ends_at: null },
    ])
    expect(state.orgs.get("org-1")?.name).toBe("Hope Church")
    expect(state.welcome).not.toHaveBeenCalled()
  })

  it("welcomes them to the trial already there when one was written first", async () => {
    state.subs.push({
      org_id: "org-1",
      plan_id: "trial",
      trial_tier: "pro",
      status: "trialing",
      trial_ends_at: "2026-12-22T00:00:00.000Z",
    })
    await POST()
    expect(state.subs).toHaveLength(1)
    expect(state.welcome).toHaveBeenCalledWith(
      expect.objectContaining({ trialTier: "pro", trialEndsAt: "2026-12-22T00:00:00.000Z" })
    )
  })

  it("still links the owner when the feature switches cannot be written", async () => {
    state.startNewOrgFeatures.mockResolvedValueOnce({ ok: false, error: "down" } as never)
    const errors = vi.spyOn(console, "error").mockImplementation(() => {})
    const res = await POST()
    errors.mockRestore()
    expect(await res.json()).toEqual({ linked: true })
    expect(state.members).toHaveLength(1)
  })
})

describe("POST /api/auth/link-pending-org, someone who already has an organisation", () => {
  beforeEach(() => {
    state.orgs.set("org-own", { id: "org-own", name: "Grace Fellowship", qb_realm_id: null })
    state.members.push({ user_id: "user-1", organization_id: "org-own", role: "owner" })
  })

  it("links them as before, without renaming, a trial or a welcome", async () => {
    const res = await POST()
    expect(await res.json()).toEqual({ linked: true })
    expect(state.members).toContainEqual({ user_id: "user-1", organization_id: "org-1", role: "owner" })
    expect(state.orgs.get("org-1")?.name).toBe("Default Organization")
    expect(state.subs).toEqual([])
    expect(state.welcome).not.toHaveBeenCalled()
  })
})

describe("POST /api/auth/link-pending-org, refusals", () => {
  it("answers 401 when signed out", async () => {
    state.user = null
    const res = await POST()
    expect(res.status).toBe(401)
  })

  it("does nothing without the cookie", async () => {
    state.cookie = undefined
    const res = await POST()
    expect(await res.json()).toEqual({ linked: false })
    expect(state.members).toEqual([])
  })

  it("drops a cookie that does not decrypt", async () => {
    state.cookie = "forged"
    const res = await POST()
    expect(await res.json()).toEqual({ linked: false })
    expect(clearsPendingCookie(res)).toBe(true)
    expect(state.members).toEqual([])
  })

  it("touches nothing on an organisation someone already claimed", async () => {
    state.members.push({ user_id: "someone-else", organization_id: "org-1", role: "owner" })
    const res = await POST()
    expect(await res.json()).toEqual({ linked: false })
    expect(state.startNewOrgFeatures).not.toHaveBeenCalled()
    expect(state.orgs.get("org-1")?.name).toBe("Default Organization")
    expect(state.subs).toEqual([])
    expect(state.welcome).not.toHaveBeenCalled()
  })

  it("touches nothing on an organisation that did not come from QuickBooks", async () => {
    seedPendingOrg({ qb_realm_id: null })
    const res = await POST()
    expect(await res.json()).toEqual({ linked: false })
    expect(state.members).toEqual([])
    expect(state.welcome).not.toHaveBeenCalled()
  })
})
