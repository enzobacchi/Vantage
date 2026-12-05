import { afterEach, describe, expect, it, vi } from "vitest"

import { loadDonorWordSources, loadTeam } from "./service"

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
