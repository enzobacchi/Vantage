import { describe, expect, it, vi } from "vitest"

import {
  FIRST_ORG_TRIES,
  FRESH_MS,
  WAIT_MS,
  claimFirstOrganization,
  firstOrganizationId,
  type Clock,
} from "./first-organization"
import { NEW_ORG_FEATURE_KEYS } from "./org-features"

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => null }))
vi.mock("@/lib/audit", () => ({ logAuditEvent: vi.fn(() => Promise.resolve()) }))

/**
 * The database stood in for by two in-memory tables that keep the constraints the claim relies on:
 * the organisations primary key and the one-membership-per-pair rule. Every call yields to the
 * event loop first, so requests run in parallel interleave as they would against Postgres.
 */
type Org = { id: string; name: string; created_at: string }
type Member = { user_id: string; organization_id: string; role: string }
type Feature = { org_id: string; feature_key: string; enabled: boolean }

function fakeDb(
  opts: {
    now?: () => number
    insertError?: { code: string; message: string }
    /** Membership upserts to refuse, counted from the first. */
    failUpserts?: number
    /** Refuse every write of feature switches. */
    failFeatures?: boolean
    /** Fail the read of all of a login's memberships (the check before anything is made). */
    failMembershipList?: boolean
  } = {}
) {
  let upsertsToFail = opts.failUpserts ?? 0
  const orgs = new Map<string, Org>()
  const members: Member[] = []
  const features: Feature[] = []
  const now = opts.now ?? (() => Date.now())
  const tick = () => new Promise((resolve) => setTimeout(resolve, 0))

  function from(table: string) {
    const filters: Array<[string, string]> = []
    const chain = {
      insert: async (row: { id: string; name: string }) => {
        await tick()
        if (table !== "organizations") throw new Error(`insert into ${table}`)
        if (opts.insertError) return { error: opts.insertError }
        if (orgs.has(row.id)) return { error: { code: "23505", message: "duplicate key" } }
        orgs.set(row.id, { ...row, created_at: new Date(now()).toISOString() })
        return { error: null }
      },
      upsert: async (row: Member | Feature[]) => {
        await tick()
        if (table === "org_features" && Array.isArray(row)) {
          if (opts.failFeatures) return { error: { code: "08006", message: "connection lost" } }
          for (const f of row) {
            const i = features.findIndex((x) => x.org_id === f.org_id && x.feature_key === f.feature_key)
            if (i >= 0) features[i] = f
            else features.push(f)
          }
          return { error: null }
        }
        if (table !== "organization_members" || Array.isArray(row)) throw new Error(`upsert into ${table}`)
        if (upsertsToFail > 0) {
          upsertsToFail -= 1
          return { error: { code: "08006", message: "connection lost" } }
        }
        if (!members.some((m) => m.user_id === row.user_id && m.organization_id === row.organization_id)) {
          members.push(row)
        }
        return { error: null }
      },
      select: () => chain,
      delete: () => ({
        eq: async (column: string, value: string) => {
          await tick()
          if (table !== "organizations" || column !== "id") throw new Error(`delete from ${table}`)
          orgs.delete(value)
          // The membership, trial and feature switches cascade with the organisation.
          for (let i = members.length - 1; i >= 0; i--) if (members[i].organization_id === value) members.splice(i, 1)
          for (let i = features.length - 1; i >= 0; i--) if (features[i].org_id === value) features.splice(i, 1)
          return { error: null }
        },
      }),
      eq: (column: string, value: string) => {
        filters.push([column, value])
        return chain
      },
      maybeSingle: async () => {
        await tick()
        const match = (row: Record<string, unknown>) => filters.every(([c, v]) => row[c] === v)
        const rows: Array<Record<string, unknown>> =
          table === "organizations" ? [...orgs.values()] : members.map((m) => ({ ...m }))
        return { data: rows.find(match) ?? null, error: null }
      },
      // Awaited without maybeSingle: every matching row (the login's memberships).
      then: (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) =>
        tick()
          .then(() => {
            if (table !== "organization_members") throw new Error(`list of ${table}`)
            if (opts.failMembershipList) return { data: null, error: { code: "", message: "TypeError: fetch failed" } }
            return { data: members.filter((m) => filters.every(([c, v]) => (m as Record<string, unknown>)[c] === v)), error: null }
          })
          .then(resolve, reject),
    }
    return chain
  }

  return { admin: { from } as never, orgs, members, features }
}

const USER = "11111111-2222-4333-8444-555555555555"

describe("firstOrganizationId", () => {
  it("is a version 5 UUID, the same for the same login and try", () => {
    const id = firstOrganizationId(USER, 0)
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
    expect(firstOrganizationId(USER, 0)).toBe(id)
  })

  it("differs by login and by try", () => {
    const ids = new Set([
      firstOrganizationId(USER, 0),
      firstOrganizationId(USER, 1),
      firstOrganizationId("99999999-2222-4333-8444-555555555555", 0),
    ])
    expect(ids.size).toBe(3)
  })

  it("is pinned: changing the namespace would change ids still to be made", () => {
    expect(firstOrganizationId(USER, 0)).toMatchInlineSnapshot(`"d8250403-22cb-53d6-860f-ae668bf5f35b"`)
  })
})

describe("claimFirstOrganization", () => {
  it("makes one organisation for many parallel first requests", async () => {
    const db = fakeDb()
    const before = vi.fn(async () => {})
    const claims = await Promise.all(
      Array.from({ length: 8 }, () => claimFirstOrganization(db.admin, USER, "Hope Church", { beforeMembership: before }))
    )

    expect(db.orgs.size).toBe(1)
    expect(db.members).toEqual([{ user_id: USER, organization_id: firstOrganizationId(USER, 0), role: "owner" }])
    expect(claims.every((c) => c?.orgId === firstOrganizationId(USER, 0))).toBe(true)
    expect(claims.filter((c) => c?.created)).toHaveLength(1)
    expect(claims.every((c) => c?.orgName === "Hope Church")).toBe(true)
    expect(before).toHaveBeenCalledTimes(1)
  })

  it("runs beforeMembership before the membership is added", async () => {
    const db = fakeDb()
    let membersWhenCalled = -1
    await claimFirstOrganization(db.admin, USER, "Hope Church", {
      beforeMembership: async () => {
        membersWhenCalled = db.members.length
      },
    })
    expect(membersWhenCalled).toBe(0)
    expect(db.members).toHaveLength(1)
  })

  it("answers with the organisation the login is already in, without making another", async () => {
    const db = fakeDb()
    await claimFirstOrganization(db.admin, USER, "Hope Church")
    const again = await claimFirstOrganization(db.admin, USER, "Other name")
    expect(again).toEqual({ orgId: firstOrganizationId(USER, 0), orgName: "Hope Church", created: false })
    expect(db.orgs.size).toBe(1)
  })

  it("makes nothing when the login's memberships cannot be read", async () => {
    const db = fakeDb({ failMembershipList: true })
    const before = vi.fn(async () => {})
    const error = vi.spyOn(console, "error").mockImplementation(() => {})
    const claim = await claimFirstOrganization(db.admin, USER, "Hope Church", { beforeMembership: before })
    error.mockRestore()

    expect(claim).toBeNull()
    expect(db.orgs.size).toBe(0)
    expect(db.members).toEqual([])
    expect(before).not.toHaveBeenCalled()
  })

  it("makes nothing for a login that already belongs to another organisation", async () => {
    const db = fakeDb()
    db.orgs.set("org-existing", { id: "org-existing", name: "Sample Outreach", created_at: new Date(0).toISOString() })
    db.members.push({ user_id: USER, organization_id: "org-existing", role: "owner" })
    const before = vi.fn(async () => {})
    const error = vi.spyOn(console, "error").mockImplementation(() => {})
    const claim = await claimFirstOrganization(db.admin, USER, "My Organization", { beforeMembership: before })
    error.mockRestore()

    expect(claim).toBeNull()
    expect([...db.orgs.keys()]).toEqual(["org-existing"])
    expect(db.members).toHaveLength(1)
    expect(db.features).toEqual([])
    expect(before).not.toHaveBeenCalled()
  })

  it("answers with the login's own first organisation even when it is in another one too", async () => {
    const db = fakeDb()
    await claimFirstOrganization(db.admin, USER, "Hope Church")
    db.members.push({ user_id: USER, organization_id: "org-joined", role: "member" })
    const again = await claimFirstOrganization(db.admin, USER, "Other name")
    expect(again).toEqual({ orgId: firstOrganizationId(USER, 0), orgName: "Hope Church", created: false })
    expect(db.orgs.size).toBe(1)
  })

  it("steps past an old first organisation the login is no longer in, never joining it", async () => {
    const db = fakeDb()
    const oldId = firstOrganizationId(USER, 0)
    db.orgs.set(oldId, { id: oldId, name: "Old", created_at: new Date(Date.now() - FRESH_MS - 60_000).toISOString() })
    db.members.push({ user_id: "someone-else", organization_id: oldId, role: "owner" })

    const claim = await claimFirstOrganization(db.admin, USER, "Hope Church")
    expect(claim).toEqual({ orgId: firstOrganizationId(USER, 1), orgName: "Hope Church", created: true })
    expect(db.members.filter((m) => m.user_id === USER)).toEqual([
      { user_id: USER, organization_id: firstOrganizationId(USER, 1), role: "owner" },
    ])
  })

  it("gives up after every try's id is taken by an old organisation", async () => {
    const db = fakeDb()
    for (let attempt = 0; attempt < FIRST_ORG_TRIES; attempt++) {
      const id = firstOrganizationId(USER, attempt)
      db.orgs.set(id, { id, name: "Old", created_at: new Date(Date.now() - FRESH_MS - 60_000).toISOString() })
    }
    const error = vi.spyOn(console, "error").mockImplementation(() => {})
    expect(await claimFirstOrganization(db.admin, USER, "Hope Church")).toBeNull()
    expect(db.members).toHaveLength(0)
    error.mockRestore()
  })

  it("answers null when a parallel request made the organisation but never added the membership", async () => {
    let now = Date.now()
    const clock: Clock = { now: () => now, sleep: async (ms) => void (now += ms) }
    const db = fakeDb({ now: () => now })
    const id = firstOrganizationId(USER, 0)
    db.orgs.set(id, { id, name: "Half made", created_at: new Date(now).toISOString() })

    const error = vi.spyOn(console, "error").mockImplementation(() => {})
    const started = now
    expect(await claimFirstOrganization(db.admin, USER, "Hope Church", { clock })).toBeNull()
    expect(now - started).toBeGreaterThanOrEqual(WAIT_MS)
    expect(db.members).toHaveLength(0)
    expect(db.orgs.size).toBe(1)
    error.mockRestore()
  })

  it("answers null on any other insert error, making nothing", async () => {
    const db = fakeDb({ insertError: { code: "42501", message: "permission denied" } })
    const error = vi.spyOn(console, "error").mockImplementation(() => {})
    expect(await claimFirstOrganization(db.admin, USER, "Hope Church")).toBeNull()
    expect(db.orgs.size).toBe(0)
    error.mockRestore()
  })

  it("removes the organisation when the membership cannot be added, so the next request makes it afresh", async () => {
    const db = fakeDb({ failUpserts: 1 })
    const error = vi.spyOn(console, "error").mockImplementation(() => {})
    expect(await claimFirstOrganization(db.admin, USER, "Hope Church")).toBeNull()
    expect(db.orgs.size).toBe(0)

    const again = await claimFirstOrganization(db.admin, USER, "Hope Church")
    expect(again).toEqual({ orgId: firstOrganizationId(USER, 0), orgName: "Hope Church", created: true })
    error.mockRestore()
  })

  it("removes the organisation when beforeMembership throws", async () => {
    const db = fakeDb()
    const error = vi.spyOn(console, "error").mockImplementation(() => {})
    const claim = await claimFirstOrganization(db.admin, USER, "Hope Church", {
      beforeMembership: async () => {
        throw new Error("fetch failed")
      },
    })
    expect(claim).toBeNull()
    expect(db.orgs.size).toBe(0)
    expect(db.members).toHaveLength(0)
    error.mockRestore()
  })

  it("still makes one organisation when the first maker fails while others wait", async () => {
    const db = fakeDb({ failUpserts: 1 })
    const error = vi.spyOn(console, "error").mockImplementation(() => {})
    const claims = await Promise.all(
      Array.from({ length: 6 }, () => claimFirstOrganization(db.admin, USER, "Hope Church"))
    )
    expect(db.orgs.size).toBe(1)
    expect([...db.orgs.keys()]).toEqual([firstOrganizationId(USER, 0)])
    expect(db.members).toHaveLength(1)
    // The one that failed answers null; every other request ends in the same organisation.
    expect(claims.filter((c) => c === null)).toHaveLength(1)
    expect(claims.filter((c) => c?.created)).toHaveLength(1)
    expect(claims.filter((c) => c !== null).every((c) => c?.orgId === firstOrganizationId(USER, 0))).toBe(true)
    error.mockRestore()
  })

  it("never joins a fresh organisation the login is not a member of", async () => {
    let now = Date.now()
    const clock: Clock = { now: () => now, sleep: async (ms) => void (now += ms) }
    const db = fakeDb({ now: () => now })
    const id = firstOrganizationId(USER, 0)
    db.orgs.set(id, { id, name: "Someone's", created_at: new Date(now).toISOString() })
    db.members.push({ user_id: "someone-else", organization_id: id, role: "owner" })

    const error = vi.spyOn(console, "error").mockImplementation(() => {})
    expect(await claimFirstOrganization(db.admin, USER, "Hope Church", { clock })).toBeNull()
    expect(db.members.filter((m) => m.user_id === USER)).toHaveLength(0)
    error.mockRestore()
  })

  it("treats an unreadable creation date as old and steps past it", async () => {
    const db = fakeDb()
    const id = firstOrganizationId(USER, 0)
    db.orgs.set(id, { id, name: "Odd", created_at: "not a date" })
    const claim = await claimFirstOrganization(db.admin, USER, "Hope Church")
    expect(claim?.orgId).toBe(firstOrganizationId(USER, 1))
    expect(claim?.created).toBe(true)
  })
})

describe("claimFirstOrganization: a new organisation's features", () => {
  it("switches on every new-organisation feature once, for the organisation it made", async () => {
    const db = fakeDb()
    await Promise.all(Array.from({ length: 4 }, () => claimFirstOrganization(db.admin, USER, "Hope Church")))

    const orgId = firstOrganizationId(USER, 0)
    expect(db.features.map((f) => f.feature_key).sort()).toEqual([...NEW_ORG_FEATURE_KEYS].sort())
    expect(db.features.every((f) => f.org_id === orgId && f.enabled)).toBe(true)
    expect(NEW_ORG_FEATURE_KEYS).toContain("experience_v2")
  })

  it("adds no switches to an organisation the login is already in", async () => {
    const db = fakeDb()
    await claimFirstOrganization(db.admin, USER, "Hope Church")
    db.features.length = 0

    const again = await claimFirstOrganization(db.admin, USER, "Hope Church")
    expect(again?.created).toBe(false)
    expect(db.features).toEqual([])
  })

  it("still makes the organisation when the switches cannot be written", async () => {
    const db = fakeDb({ failFeatures: true })
    const errors = vi.spyOn(console, "error").mockImplementation(() => {})
    const claim = await claimFirstOrganization(db.admin, USER, "Hope Church")
    errors.mockRestore()

    expect(claim).toMatchObject({ orgId: firstOrganizationId(USER, 0), created: true })
    expect(db.members).toHaveLength(1)
    expect(db.features).toEqual([])
  })

  it("removes the switches with the organisation when the membership cannot be added", async () => {
    const db = fakeDb({ failUpserts: 1 })
    const errors = vi.spyOn(console, "error").mockImplementation(() => {})
    const claim = await claimFirstOrganization(db.admin, USER, "Hope Church")
    errors.mockRestore()

    expect(claim).toBeNull()
    expect(db.orgs.size).toBe(0)
    expect(db.features).toEqual([])
  })
})
