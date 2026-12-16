import { afterEach, describe, expect, it, vi } from "vitest"

import type { FieldCondition } from "./fields"
import { loadDonorWordSources, loadFieldAnswers, loadFieldDefs, loadTeam, namesOnlyOwnOrg } from "./service"
import type { Criteria } from "./types"

type Admin = Parameters<typeof loadTeam>[0]

type Lookup =
  | { user: { email: string; user_metadata: Record<string, unknown> } }
  | { error: { message: string; status: number } }

/**
 * Just enough of the admin client for `loadTeam`: the membership query
 * (`from().select().eq().order().order().range()`, as `fetchAllRows` pages
 * it) and `auth.admin.getUserById`.
 */
function stubAdmin(
  members: string[],
  lookups: Record<string, Lookup>,
  membershipError: { message: string } | null = null,
): Admin {
  const rows = members.map((user_id, i) => ({ user_id, created_at: `2026-01-0${i + 1}T00:00:00Z` }))
  const query = {
    select: () => query,
    eq: () => query,
    order: () => query,
    range: (from: number, to: number) =>
      Promise.resolve(
        membershipError ? { data: null, error: membershipError } : { data: rows.slice(from, to + 1), error: null },
      ),
  }
  const client = {
    from: () => query,
    auth: {
      admin: {
        getUserById: async (id: string) => {
          const found = lookups[id]
          if (!found) return { data: { user: null }, error: { message: "User not found", status: 404 } }
          if ("error" in found) return { data: { user: null }, error: found.error }
          return { data: { user: found.user }, error: null }
        },
      },
    },
  }
  return client as unknown as Admin
}

const lookups: Record<string, Lookup> = {
  "u-ana": { user: { email: "ana@example.org", user_metadata: { full_name: "Ana Diaz" } } },
  "u-broken": { error: { message: "upstream timeout", status: 500 } },
  "u-ben": { user: { email: "ben@example.org", user_metadata: {} } },
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe("loadTeam", () => {
  it("keeps a member whose name lookup failed as 'A teammate' in placeholder mode, and logs no id or name", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {})
    const team = await loadTeam(stubAdmin(["u-ana", "u-broken", "u-ben"], lookups), "org-1", {
      onUnknownName: "placeholder",
    })
    expect(team).toEqual([
      { userId: "u-ana", name: "Ana Diaz" },
      { userId: "u-broken", name: "A teammate" },
      { userId: "u-ben", name: "ben" },
    ])
    expect(log).toHaveBeenCalledTimes(1)
    const logged = log.mock.calls[0].map(String).join(" ")
    expect(logged).toContain("upstream timeout")
    expect(logged).not.toContain("u-broken")
    expect(logged).not.toMatch(/ana|ben/i)
  })

  it("throws when a name lookup fails in throw mode", async () => {
    await expect(
      loadTeam(stubAdmin(["u-ana", "u-broken"], lookups), "org-1", { onUnknownName: "throw" }),
    ).rejects.toThrow("upstream timeout")
  })

  it("skips a membership whose login is gone (404) in both modes", async () => {
    for (const onUnknownName of ["throw", "placeholder"] as const) {
      const team = await loadTeam(stubAdmin(["u-ana", "u-deleted"], lookups), "org-1", { onUnknownName })
      expect(team).toEqual([{ userId: "u-ana", name: "Ana Diaz" }])
    }
  })

  it("throws when the membership query fails, in both modes", async () => {
    for (const onUnknownName of ["throw", "placeholder"] as const) {
      await expect(
        loadTeam(stubAdmin(["u-ana"], lookups, { message: "db down" }), "org-1", { onUnknownName }),
      ).rejects.toThrow("db down")
    }
  })
})

describe("loadDonorWordSources", () => {
  it("reads only this organisation's donors and returns distinct name parts and places", async () => {
    const calls: Array<[string, unknown]> = []
    const rows = [
      { first_name: "Margaret", last_name: "Okonkwo", household_greeting: "Dear Margaret", city: "Austin", state: "TX" },
      { first_name: null, last_name: "Okonkwo", household_greeting: " ", city: "Austin", state: null },
    ]
    const query = {
      select: (cols: string) => (calls.push(["select", cols]), query),
      eq: (col: string, value: unknown) => (calls.push([col, value]), query),
      order: () => query,
      range: (from: number, to: number) => Promise.resolve({ data: rows.slice(from, to + 1), error: null }),
    }
    const admin = { from: (table: string) => (calls.push(["from", table]), query) } as unknown as Parameters<
      typeof loadDonorWordSources
    >[0]

    const out = await loadDonorWordSources(admin, "org-1")

    expect(calls).toContainEqual(["from", "donors"])
    expect(calls).toContainEqual(["org_id", "org-1"])
    expect(out.nameParts.sort()).toEqual(["Dear Margaret", "Margaret", "Okonkwo"])
    expect(out.places.sort()).toEqual(["Austin", "TX"])
  })
})

// ── The organisation's own fields ───────────────────────────────────────────

type Row = Record<string, unknown> & { org_id: string }

/**
 * A client holding rows per table. `eq` really filters, so a query without the organisation's
 * filter would see another organisation's rows. Records every table read.
 */
function tableAdmin(tables: Record<string, Row[]>, failing: string | null = null) {
  const reads: string[] = []
  const admin = {
    from: (table: string) => {
      reads.push(table)
      let rows = tables[table] ?? []
      const query = {
        select: () => query,
        eq: (col: string, value: unknown) => ((rows = rows.filter((r) => r[col] === value)), query),
        order: () => query,
        range: (from: number, to: number) =>
          Promise.resolve(
            table === failing ? { data: null, error: { message: "db down" } } : { data: rows.slice(from, to + 1), error: null }
          ),
      }
      return query
    },
  } as unknown as Admin
  return { admin, reads }
}

const ORG = "org-1"
const CHURCH = "11111111-1111-4111-8111-111111111111"
const OTHER_ORG_FIELD = "22222222-2222-4222-8222-222222222222"

const defRows: Row[] = [
  { org_id: ORG, id: CHURCH, key: "church", label: "Church", field_type: "select", options: ["Grace", "Hope"] },
  { org_id: "org-2", id: OTHER_ORG_FIELD, key: "church", label: "Church", field_type: "select", options: ["Grace"] },
]

const fieldCriteria = (c: FieldCondition): Criteria => ({ conditions: [c] })
const isGrace = (fieldId: string): FieldCondition => ({
  kind: "field",
  fieldId,
  test: { type: "choice", op: "one_of", choices: ["Grace"] },
})

describe("namesOnlyOwnOrg with field conditions", () => {
  it("accepts the organisation's own field of the right kind with offered choices", async () => {
    const { admin } = tableAdmin({ custom_field_definitions: defRows })
    expect(await namesOnlyOwnOrg(admin, ORG, fieldCriteria(isGrace(CHURCH)))).toBe(true)
  })

  it("refuses another organisation's field id", async () => {
    const { admin } = tableAdmin({ custom_field_definitions: defRows })
    expect(await namesOnlyOwnOrg(admin, ORG, fieldCriteria(isGrace(OTHER_ORG_FIELD)))).toBe(false)
  })

  it("refuses a deleted field", async () => {
    const { admin } = tableAdmin({ custom_field_definitions: [] })
    expect(await namesOnlyOwnOrg(admin, ORG, fieldCriteria(isGrace(CHURCH)))).toBe(false)
    expect(
      await namesOnlyOwnOrg(admin, ORG, fieldCriteria({ kind: "field", fieldId: CHURCH, test: { type: "any", op: "empty" } }))
    ).toBe(false)
  })

  it("refuses a choice the field no longer offers", async () => {
    const { admin } = tableAdmin({
      custom_field_definitions: [{ ...defRows[0], options: ["Hope"] }],
    })
    expect(await namesOnlyOwnOrg(admin, ORG, fieldCriteria(isGrace(CHURCH)))).toBe(false)
  })

  it("refuses a test of another kind than the field", async () => {
    const { admin } = tableAdmin({ custom_field_definitions: defRows })
    const textTest: FieldCondition = { kind: "field", fieldId: CHURCH, test: { type: "text", op: "is", text: "Grace" } }
    expect(await namesOnlyOwnOrg(admin, ORG, fieldCriteria(textTest))).toBe(false)
  })

  it("reads no fields when there is no field condition", async () => {
    const { admin, reads } = tableAdmin({ custom_field_definitions: defRows })
    expect(await namesOnlyOwnOrg(admin, ORG, { conditions: [{ kind: "monthly_missed" }] })).toBe(true)
    expect(reads).toEqual([])
  })

  it("throws, never passes, when the fields cannot be read", async () => {
    const { admin } = tableAdmin({ custom_field_definitions: defRows }, "custom_field_definitions")
    await expect(namesOnlyOwnOrg(admin, ORG, fieldCriteria(isGrace(CHURCH)))).rejects.toThrow("db down")
  })
})

describe("loadFieldDefs and loadFieldAnswers", () => {
  it("reads only the organisation's definitions", async () => {
    const { admin, reads } = tableAdmin({ custom_field_definitions: defRows })
    const defs = await loadFieldDefs(admin, ORG)
    expect(reads).toEqual(["custom_field_definitions"])
    expect(defs).toEqual([{ id: CHURCH, key: "church", label: "Church", kind: "choice", choices: ["Grace", "Hope"] }])
  })

  it("reads only the organisation's donors, an odd value counting as no answers", async () => {
    const { admin, reads } = tableAdmin({
      donors: [
        { org_id: ORG, id: "d1", custom_fields: { church: "Grace" } },
        { org_id: ORG, id: "d2", custom_fields: null },
        { org_id: ORG, id: "d3", custom_fields: ["x"] },
        { org_id: "org-2", id: "d9", custom_fields: { church: "Grace" } },
      ],
    })
    const answers = await loadFieldAnswers(admin, ORG)
    expect(reads).toEqual(["donors"])
    expect([...answers.entries()]).toEqual([
      ["d1", { church: "Grace" }],
      ["d2", {}],
      ["d3", {}],
    ])
  })

  it("throws when either read fails", async () => {
    await expect(loadFieldDefs(tableAdmin({}, "custom_field_definitions").admin, ORG)).rejects.toThrow("db down")
    await expect(loadFieldAnswers(tableAdmin({}, "donors").admin, ORG)).rejects.toThrow("db down")
  })
})
