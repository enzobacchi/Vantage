import { describe, expect, it } from "vitest"
import {
  resolveMemberProfiles,
  type MemberAuthUser,
  type MemberRow,
} from "./org-member-profiles"

const row = (n: number): MemberRow => ({
  id: `m${n}`,
  user_id: `u${n}`,
  role: n === 1 ? "owner" : "member",
  created_at: `2026-12-0${n}T00:00:00Z`,
})

describe("resolveMemberProfiles", () => {
  it("keeps the rows' order even when lookups finish out of order", async () => {
    const rows = [row(3), row(2), row(1)]
    const delays: Record<string, number> = { u3: 30, u2: 0, u1: 15 }
    const lookup = (id: string) =>
      new Promise<MemberAuthUser>((resolve) =>
        setTimeout(() => resolve({ email: `${id}@example.org` }), delays[id])
      )

    const members = await resolveMemberProfiles(rows, lookup)
    expect(members.map((m) => m.id)).toEqual(["m3", "m2", "m1"])
  })

  it("starts every lookup before any of them finishes", async () => {
    const started: string[] = []
    const releases: Array<() => void> = []
    const lookup = (id: string) => {
      started.push(id)
      return new Promise<MemberAuthUser>((resolve) => {
        releases.push(() => resolve({ email: `${id}@example.org` }))
      })
    }

    const pending = resolveMemberProfiles([row(1), row(2), row(3)], lookup)
    await Promise.resolve()
    expect(started).toEqual(["u1", "u2", "u3"])
    releases.forEach((release) => release())
    await pending
  })

  it("returns the same fields in the same shape", async () => {
    const [member] = await resolveMemberProfiles([row(1)], async () => ({
      email: "ada@example.org",
      user_metadata: { full_name: "Ada Lovelace" },
    }))
    expect(member).toEqual({
      id: "m1",
      user_id: "u1",
      email: "ada@example.org",
      name: "Ada Lovelace",
      role: "owner",
      created_at: "2026-12-01T00:00:00Z",
    })
    expect(Object.keys(member)).toEqual(["id", "user_id", "email", "name", "role", "created_at"])
  })

  it("falls back from full_name to name to the email's local part to a dash", async () => {
    const users: Record<string, MemberAuthUser | null> = {
      u1: { email: "a@x.org", user_metadata: { full_name: "  Full  ", name: "Short" } },
      u2: { email: "b@x.org", user_metadata: { name: "Short" } },
      u3: { email: "carol@x.org", user_metadata: {} },
      u4: { user_metadata: {} },
    }
    const members = await resolveMemberProfiles(
      [row(1), row(2), row(3), row(4)],
      async (id) => users[id]
    )
    expect(members.map((m) => [m.name, m.email])).toEqual([
      ["Full", "a@x.org"],
      ["Short", "b@x.org"],
      ["carol", "carol@x.org"],
      ["—", ""],
    ])
  })

  it("keeps a member whose lookup finds no user, with the fallbacks", async () => {
    const members = await resolveMemberProfiles([row(1), row(2)], async (id) =>
      id === "u1" ? null : { email: "b@x.org" }
    )
    expect(members).toHaveLength(2)
    expect(members[0]).toMatchObject({ id: "m1", user_id: "u1", email: "", name: "—" })
    expect(members[1]).toMatchObject({ id: "m2", email: "b@x.org", name: "b" })
  })

  it("does not let one failed lookup reject the whole list", async () => {
    const members = await resolveMemberProfiles([row(1), row(2)], async (id) => {
      if (id === "u1") throw new Error("auth API down")
      return { email: "b@x.org" }
    })
    expect(members.map((m) => [m.id, m.name, m.email])).toEqual([
      ["m1", "—", ""],
      ["m2", "b", "b@x.org"],
    ])
  })
})
