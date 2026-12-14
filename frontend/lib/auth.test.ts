import { beforeEach, describe, expect, it, vi } from "vitest"

/**
 * getSessionContext: the one lookup behind every org-scoped server call. The database and
 * Supabase Auth are stood in for; the organisation rule itself is checked against the real
 * database by supabase/rehearsals/20261216000001_current_membership.sql and
 * e2e/request-gate.e2e.ts.
 */

const state = vi.hoisted(() => ({
  claimsSub: null as string | null,
  bearerId: null as string | null,
  rpc: { data: null as unknown, error: null as { message: string } | null },
  /** Answers for the first current_membership calls, in order; then `rpc`. */
  rpcQueue: [] as Array<{ data: unknown; error: { message: string } | null }>,
  /** How many of the fallback's membership reads fail, counted from the first. */
  memberReadFailures: 0,
  /** Every organisation the code tried to make. */
  orgInserts: [] as unknown[],
  getUserCalls: 0,
  /** The full user record Auth answers with (needed to make a first organisation). */
  fullUser: null as { id: string; user_metadata: Record<string, unknown> } | null,
  claimCalls: [] as Array<{ userId: string; orgName: string }>,
  /** Fail the member-count read (the fallback's second query). */
  countReadFails: false,
  rpcCalls: [] as unknown[][],
  members: [] as Array<{ organization_id: string; role: string }>,
  allMembers: [] as Array<{ organization_id: string }>,
  org: null as { name: string; logo_url: string | null } | null,
  featureRows: [] as Array<{ feature_key: string; enabled: boolean }>,
  memberReads: 0,
}))

/** A query that answers `result` however it is chained. */
function query(result: unknown) {
  const chain: Record<string, unknown> = {}
  for (const m of ["select", "eq", "order", "in", "upsert"]) chain[m] = () => chain
  chain.insert = (row: unknown) => {
    state.orgInserts.push(row)
    return chain
  }
  chain.maybeSingle = async () => result
  chain.single = async () => result
  chain.then = (resolve: (v: unknown) => unknown) => Promise.resolve(result).then(resolve)
  return chain
}

const fakeAdmin = {
  rpc: async (...args: unknown[]) => {
    state.rpcCalls.push(args)
    return state.rpcQueue.shift() ?? state.rpc
  },
  from: (table: string) => {
    if (table === "organization_members") {
      // First call: the user's memberships; second: member counts.
      if (state.memberReadFailures > 0) {
        state.memberReadFailures -= 1
        return query({ data: null, error: { message: "TypeError: fetch failed" } })
      }
      state.memberReads += 1
      if (state.memberReads === 2 && state.countReadFails) {
        return query({ data: null, error: { message: "TypeError: fetch failed" } })
      }
      return query(state.memberReads === 1 ? { data: state.members, error: null } : { data: state.allMembers, error: null })
    }
    if (table === "organizations") return query({ data: state.org, error: null })
    if (table === "org_features") return query({ data: state.featureRows, error: null })
    throw new Error(`unexpected table ${table}`)
  },
}

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => fakeAdmin }))
vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: async () => ({
    auth: {
      getClaims: async () =>
        state.claimsSub ? { data: { claims: { sub: state.claimsSub } }, error: null } : { data: null, error: null },
      getUser: async () => {
        state.getUserCalls += 1
        return state.fullUser
          ? { data: { user: state.fullUser }, error: null }
          : { data: { user: null }, error: { message: "no user" } }
      },
    },
  }),
  getUserIdFromBearerToken: async () => state.bearerId,
  getUserFromBearerToken: async () => null,
}))
vi.mock("@/lib/first-organization", () => ({
  claimFirstOrganization: async (_admin: unknown, userId: string, orgName: string) => {
    state.claimCalls.push({ userId, orgName })
    return { orgId: "org-made", orgName, created: false }
  },
}))
vi.mock("@/lib/subscription", () => ({
  TRIAL_DURATION_DAYS: 14,
  clearPendingTrialTier: async () => {},
  parseTrialTier: () => null,
  readPendingTrialTier: async () => null,
}))
vi.mock("@/lib/email-templates", () => ({ welcomeTrialEmailHtml: () => "" }))
vi.mock("@/lib/audit", () => ({ logAuditEvent: async () => {} }))

import {
  featuresFromJson,
  getCurrentUserOrg,
  getCurrentUserOrgWithRole,
  getSessionContext,
  readBestMembership,
} from "./auth"

beforeEach(() => {
  state.claimsSub = null
  state.bearerId = null
  state.rpc = { data: null, error: null }
  state.rpcQueue = []
  state.memberReadFailures = 0
  state.orgInserts = []
  state.getUserCalls = 0
  state.fullUser = null
  state.claimCalls = []
  state.countReadFails = false
  state.rpcCalls = []
  state.members = []
  state.allMembers = []
  state.org = null
  state.featureRows = []
  state.memberReads = 0
})

describe("getSessionContext", () => {
  it("answers from one current_membership call for a cookie session", async () => {
    state.claimsSub = "user-1"
    state.rpc = {
      data: [
        {
          org_id: "org-1",
          role: "admin",
          org_name: "Grace Church",
          org_logo_url: "https://example.test/logo.png",
          features: [{ feature_key: "experience_v2", enabled: true }],
        },
      ],
      error: null,
    }
    const ctx = await getSessionContext()
    expect(state.rpcCalls).toEqual([["current_membership", { p_user_id: "user-1" }]])
    expect(ctx).toMatchObject({
      userId: "user-1",
      orgId: "org-1",
      role: "admin",
      orgName: "Grace Church",
      orgLogoUrl: "https://example.test/logo.png",
    })
    expect(ctx?.features.experience_v2).toBe(true)
    expect(ctx?.features.quick_log).toBe(false)
  })

  it("uses the Bearer token when there is no cookie session", async () => {
    state.bearerId = "phone-user"
    state.rpc = { data: [{ org_id: "org-2", role: null, org_name: null, org_logo_url: null, features: [] }], error: null }
    const ctx = await getSessionContext()
    expect(ctx).toMatchObject({ userId: "phone-user", orgId: "org-2", role: "member" })
  })

  it("is null when nobody is signed in, without touching the database", async () => {
    expect(await getSessionContext()).toBeNull()
    expect(state.rpcCalls).toEqual([])
  })

  it("falls back to the separate queries when the function cannot be called", async () => {
    state.claimsSub = "user-3"
    state.rpc = { data: null, error: { message: "function public.current_membership does not exist" } }
    state.members = [
      { organization_id: "solo-new", role: "owner" },
      { organization_id: "shared-old", role: "member" },
    ]
    state.allMembers = [
      { organization_id: "solo-new" },
      { organization_id: "shared-old" },
      { organization_id: "shared-old" },
    ]
    state.org = { name: "Shared", logo_url: null }
    state.featureRows = [{ feature_key: "quick_log", enabled: true }]
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    const ctx = await getSessionContext()
    warn.mockRestore()
    expect(ctx).toMatchObject({ userId: "user-3", orgId: "shared-old", role: "member", orgName: "Shared" })
    expect(ctx?.features.quick_log).toBe(true)
  })

  it("makes no organisation when the membership cannot be read at all", async () => {
    // What happened on 2026-12-14: the database dropped both reads for a moment, the login was
    // taken for a new one, and it was given a second, empty organisation.
    state.claimsSub = "user-6"
    state.rpc = { data: null, error: { message: "TypeError: fetch failed" } }
    state.memberReadFailures = 99
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    const error = vi.spyOn(console, "error").mockImplementation(() => {})
    const ctx = await getSessionContext()
    warn.mockRestore()
    error.mockRestore()

    expect(ctx).toBeNull()
    expect(state.getUserCalls).toBe(0)
    expect(state.claimCalls).toEqual([])
    expect(state.rpcCalls).toHaveLength(2)
  })

  it("asks once more after a failed read and answers with the organisation the login is in", async () => {
    state.claimsSub = "user-7"
    state.rpcQueue = [{ data: null, error: { message: "TypeError: fetch failed" } }]
    state.memberReadFailures = 1
    state.rpc = { data: [{ org_id: "org-7", role: "owner", org_name: "Real", org_logo_url: null, features: [] }], error: null }
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    const error = vi.spyOn(console, "error").mockImplementation(() => {})
    const ctx = await getSessionContext()
    warn.mockRestore()
    error.mockRestore()

    expect(ctx).toMatchObject({ userId: "user-7", orgId: "org-7", orgName: "Real" })
    expect(state.getUserCalls).toBe(0)
    expect(state.orgInserts).toEqual([])
  })

  it("does not take an answer that is not a list for 'no organisation'", async () => {
    state.claimsSub = "user-8"
    state.rpc = { data: null, error: null }
    state.members = [{ organization_id: "org-8", role: "owner" }]
    state.allMembers = [{ organization_id: "org-8" }]
    state.org = { name: "Eight", logo_url: null }
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    const ctx = await getSessionContext()
    warn.mockRestore()

    expect(ctx).toMatchObject({ orgId: "org-8", orgName: "Eight" })
    expect(state.orgInserts).toEqual([])
  })

  it("still makes a first organisation for a login confirmed to have none", async () => {
    state.claimsSub = "user-9"
    state.rpc = { data: [], error: null }
    state.fullUser = { id: "user-9", user_metadata: { org_name: "Hope Church" } }
    const ctx = await getSessionContext()
    expect(state.claimCalls).toEqual([{ userId: "user-9", orgName: "Hope Church" }])
    expect(ctx).toMatchObject({ userId: "user-9", orgId: "org-made", role: "owner", orgName: "Hope Church" })
  })

  it("makes no organisation when the member counts cannot be read, and picks none on a guess", async () => {
    state.claimsSub = "user-10"
    state.rpc = { data: null, error: { message: "TypeError: fetch failed" } }
    state.members = [
      { organization_id: "solo-new", role: "owner" },
      { organization_id: "shared-old", role: "member" },
    ]
    state.countReadFails = true
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    const error = vi.spyOn(console, "error").mockImplementation(() => {})
    const first = await readBestMembership("user-10")
    state.memberReads = 0
    const ctx = await getSessionContext()
    warn.mockRestore()
    error.mockRestore()

    expect(first).toEqual({ ok: false })
    expect(ctx).toBeNull()
    expect(state.claimCalls).toEqual([])
  })

  it("answers null for a user with no organisation when asked not to create one", async () => {
    state.claimsSub = "user-4"
    state.rpc = { data: [], error: null }
    expect(await getSessionContext({ createOrg: false })).toBeNull()
    expect(await getCurrentUserOrgWithRole()).toBeNull()
  })

  it("keeps getCurrentUserOrg's shape", async () => {
    state.claimsSub = "user-5"
    state.rpc = { data: [{ org_id: "org-5", role: "owner", org_name: "X", org_logo_url: null, features: [] }], error: null }
    expect(await getCurrentUserOrg()).toEqual({ userId: "user-5", orgId: "org-5" })
  })
})

describe("getSessionContext when the function is not there yet", () => {
  // Last on purpose: once told the function is missing, this module stops asking for it.
  it("stops asking for a missing function and keeps answering from the separate queries", async () => {
    state.claimsSub = "user-6"
    state.rpc = { data: null, error: { message: "Could not find the function public.current_membership", code: "PGRST202" } as { message: string } }
    state.members = [{ organization_id: "org-6", role: "owner" }]
    state.allMembers = [{ organization_id: "org-6" }]
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    expect((await getSessionContext())?.orgId).toBe("org-6")
    state.memberReads = 0
    expect((await getSessionContext())?.orgId).toBe("org-6")
    warn.mockRestore()
    expect(state.rpcCalls.length).toBe(1)
  })
})

describe("featuresFromJson", () => {
  it("keeps well-formed switches and ignores anything else", () => {
    const f = featuresFromJson([
      { feature_key: "experience_v2", enabled: true },
      { feature_key: "quick_log", enabled: "yes" },
      { feature_key: "not_a_feature", enabled: true },
      null,
      "junk",
    ])
    expect(f.experience_v2).toBe(true)
    expect(f.quick_log).toBe(false)
    expect("not_a_feature" in f).toBe(false)
  })

  it("is the registry defaults for anything that is not an array", () => {
    expect(featuresFromJson(null).experience_v2).toBe(false)
  })
})
