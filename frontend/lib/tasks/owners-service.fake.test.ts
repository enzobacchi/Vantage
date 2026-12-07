import { afterEach, beforeEach, describe, expect, it } from "vitest"

import { deleteTask, isOrgMember, setFollowUpOwner, updateTask } from "./owners-service"

/**
 * owners-service.ts against a hand-written fake of the admin client. The fake
 * records every builder call and answers from a script, so these tests pin the
 * exact statements: which table, which filters, which patch. After every test,
 * each recorded statement is checked for the organisation filter (and, on
 * interactions, `type = 'task'`).
 */

type Admin = Parameters<typeof updateTask>[0]

const ORG = "0a0a0a0a-0000-4000-8000-00000000000a"
const ID = "11111111-1111-4111-8111-111111111111"
const DONOR = "22222222-2222-4222-8222-222222222222"
const OWNER = "33333333-3333-4333-8333-333333333333"
const OTHER_OWNER = "44444444-4444-4444-8444-444444444444"
const TZ = "America/Chicago"

type Op = "select" | "update" | "delete"

/** One statement as the fake client saw it. */
type Query = {
  table: string
  op: Op
  payload: Record<string, unknown> | null
  /** Every builder call after the first, in order (select, eq, is, limit, maybeSingle). */
  steps: [string, unknown[]][]
}

type DbError = { message: string; code?: string }
type Answer = { data: unknown; error: DbError | null }

const ok = (data: unknown): Answer => ({ data, error: null })
const fail = (message: string, code?: string): Answer => ({ data: null, error: { message, code } })

let recorded: Query[] = []

/** Answers are handed out in order, one per statement; a statement with no answer fails the test. */
function fakeAdmin(...answers: Answer[]): { admin: Admin; queries: Query[] } {
  const queries: Query[] = []
  const queue = [...answers]
  const builder = (q: Query) => {
    const b: Record<string, unknown> = {}
    for (const name of ["select", "eq", "is", "limit", "maybeSingle"]) {
      b[name] = (...args: unknown[]) => {
        q.steps.push([name, args])
        return b
      }
    }
    b.then = (resolve: (a: Answer) => unknown, reject: (e: unknown) => unknown) => {
      const answer = queue.shift()
      if (!answer) return Promise.reject(new Error(`no scripted answer for ${q.op} on ${q.table}`)).then(resolve, reject)
      return Promise.resolve(answer).then(resolve, reject)
    }
    return b
  }
  const admin = {
    from: (table: string) => {
      const start = (op: Op, payload: Record<string, unknown> | null) => {
        const q: Query = { table, op, payload, steps: [] }
        queries.push(q)
        recorded.push(q)
        return builder(q)
      }
      return {
        select: (...args: unknown[]) => {
          const b = start("select", null) as { select: (...a: unknown[]) => unknown }
          return b.select(...args)
        },
        update: (payload: Record<string, unknown>) => start("update", payload),
        delete: () => start("delete", null),
      }
    },
  }
  return { admin: admin as unknown as Admin, queries }
}

// ── Reading what a statement carries ─────────────────────────────────────────

const filters = (q: Query) => q.steps.filter(([name]) => name === "eq" || name === "is")
const eqs = (q: Query) =>
  Object.fromEntries(q.steps.filter(([name]) => name === "eq").map(([, [col, val]]) => [col as string, val]))
const isNulls = (q: Query) => q.steps.filter(([name]) => name === "is").map(([, [col]]) => col as string)
const columnsSelected = (q: Query) => q.steps.filter(([name]) => name === "select").map(([, [cols]]) => cols as string)
const filteredColumns = (q: Query) => filters(q).map(([, [col]]) => col as string)

beforeEach(() => {
  recorded = []
})

afterEach(() => {
  for (const q of recorded) {
    const e = eqs(q)
    const scoped = e.org_id === ORG || e.organization_id === ORG
    expect(scoped, `${q.op} on ${q.table} must be filtered by the organisation`).toBe(true)
    // No filter ever names another organisation.
    expect([e.org_id, e.organization_id, e["donors.org_id"]].filter((v) => v !== undefined && v !== ORG)).toEqual([])
    if (q.table === "interactions") {
      expect(e.type, `${q.op} on interactions must carry type = 'task'`).toBe("task")
    }
  }
})

// ── Rows as the database would return them ───────────────────────────────────

/** 18:00 UTC on 9 December is 12:00 on 9 December in Chicago. */
const STORED_DATE = "2026-12-09T18:00:00+00:00"
const STORED_DAY = "2026-12-09"

function followUpRow(over: Partial<{ subject: string | null; content: string | null; date: string | null; assigned_to: string | null }> = {}) {
  return {
    id: ID,
    donor_id: DONOR,
    date: STORED_DATE,
    subject: "Call about the gala",
    content: "Call about the gala",
    assigned_to: OWNER,
    donors: { display_name: " Ruth Example ", org_id: ORG },
    ...over,
  }
}

function todoRow(over: Partial<{ title: string; due_on: string; assigned_to: string | null }> = {}) {
  return { id: ID, title: "Order stamps", due_on: "2026-12-12", assigned_to: OWNER, ...over }
}

const missingOwnerColumn = (table: string) => fail(`column ${table}.assigned_to does not exist`, "42703")
const notMember = () => fail("task_owner_not_member: the owner is not a member of the task's organisation", "23514")

// ── updateTask: follow-ups ───────────────────────────────────────────────────

describe("updateTask (follow-up)", () => {
  const edit = (over: Partial<Parameters<typeof updateTask>[2]> = {}): Parameters<typeof updateTask>[2] => ({
    kind: "follow_up",
    id: ID,
    text: "Call about the spring gala",
    due: STORED_DAY,
    ownerId: OTHER_OWNER,
    was: { text: "Call about the gala", due: STORED_DAY, ownerId: OWNER },
    timeZone: TZ,
    ...over,
  })

  it("reads the open task in the organisation, then writes a patch pinned to what it read", async () => {
    const { admin, queries } = fakeAdmin(ok(followUpRow()), ok([{ id: ID }]))
    const result = await updateTask(admin, ORG, edit())

    expect(result).toEqual({
      status: "ok",
      ownerBefore: OWNER,
      ownerAfter: OTHER_OWNER,
      donorName: "Ruth Example",
      ownersAvailable: true,
    })
    expect(queries).toHaveLength(2)

    const [read, write] = queries
    expect(read.table).toBe("interactions")
    expect(read.op).toBe("select")
    expect(columnsSelected(read)[0]).toContain("assigned_to")
    expect(columnsSelected(read)[0]).toContain("donors!inner(display_name, org_id)")
    expect(eqs(read)).toEqual({ id: ID, org_id: ORG, "donors.org_id": ORG, type: "task", status: "pending" })
    expect(read.steps.at(-1)?.[0]).toBe("maybeSingle")

    expect(write.table).toBe("interactions")
    expect(write.op).toBe("update")
    // Same day: the stored instant is kept, so no `date` in the patch.
    expect(write.payload).toEqual({
      subject: "Call about the spring gala",
      content: "Call about the spring gala",
      assigned_to: OTHER_OWNER,
    })
    expect(eqs(write)).toEqual({
      id: ID,
      org_id: ORG,
      type: "task",
      status: "pending",
      subject: "Call about the gala",
      content: "Call about the gala",
      date: STORED_DATE,
      assigned_to: OWNER,
    })
    expect(isNulls(write)).toEqual([])
    expect(columnsSelected(write)).toEqual(["id"])
  })

  it("pins nulls with `is null`, not `= null`", async () => {
    const row = followUpRow({ subject: null, content: "Ring back", assigned_to: null })
    const { admin, queries } = fakeAdmin(ok(row), ok([{ id: ID }]))
    const result = await updateTask(
      admin,
      ORG,
      edit({ text: "Ring back soon", ownerId: OWNER, was: { text: "Ring back", due: STORED_DAY, ownerId: null } })
    )

    expect(result).toMatchObject({ status: "ok", ownerBefore: null, ownerAfter: OWNER })
    const write = queries[1]
    expect(isNulls(write).sort()).toEqual(["assigned_to", "subject"])
    expect(eqs(write)).toMatchObject({ content: "Ring back", date: STORED_DATE })
    expect(Object.keys(eqs(write))).not.toContain("subject")
    expect(Object.keys(eqs(write))).not.toContain("assigned_to")
  })

  it("writes `date` (noon UTC) only when the day changed", async () => {
    const { admin, queries } = fakeAdmin(ok(followUpRow()), ok([{ id: ID }]))
    await updateTask(admin, ORG, edit({ due: "2026-12-15" }))
    expect(queries[1].payload).toMatchObject({ date: "2026-12-15T12:00:00.000Z" })
    // Still pinned to the stored instant.
    expect(eqs(queries[1]).date).toBe(STORED_DATE)
  })

  it("reads the due day in the viewer's time zone, not UTC", async () => {
    // 03:00 UTC on 10 December is still 9 December in Chicago.
    const { admin, queries } = fakeAdmin(ok(followUpRow({ date: "2026-12-10T03:00:00+00:00" })), ok([{ id: ID }]))
    const result = await updateTask(admin, ORG, edit({ due: "2026-12-09", was: { text: "Call about the gala", due: "2026-12-09", ownerId: OWNER } }))
    expect(result.status).toBe("ok")
    expect(queries[1].payload).not.toHaveProperty("date")
  })

  it("leaves the owner out of the patch when the edit does not name one", async () => {
    const { admin, queries } = fakeAdmin(ok(followUpRow()), ok([{ id: ID }]))
    const result = await updateTask(admin, ORG, edit({ ownerId: undefined }))
    expect(result).toMatchObject({ status: "ok", ownerBefore: OWNER, ownerAfter: OWNER })
    expect(queries[1].payload).not.toHaveProperty("assigned_to")
    // Still pinned, so a change of owner in between makes the write miss.
    expect(eqs(queries[1]).assigned_to).toBe(OWNER)
  })

  it("can clear the owner", async () => {
    const { admin, queries } = fakeAdmin(ok(followUpRow()), ok([{ id: ID }]))
    const result = await updateTask(admin, ORG, edit({ ownerId: null }))
    expect(result).toMatchObject({ status: "ok", ownerAfter: null })
    expect(queries[1].payload).toMatchObject({ assigned_to: null })
  })

  it("is stale when the stored text differs from what was shown, and writes nothing", async () => {
    const { admin, queries } = fakeAdmin(ok(followUpRow({ subject: "Someone changed this" })))
    expect(await updateTask(admin, ORG, edit())).toEqual({ status: "stale" })
    expect(queries).toHaveLength(1)
  })

  it("is stale when the stored due day differs from what was shown", async () => {
    const { admin, queries } = fakeAdmin(ok(followUpRow({ date: "2026-12-11T18:00:00+00:00" })))
    expect(await updateTask(admin, ORG, edit())).toEqual({ status: "stale" })
    expect(queries).toHaveLength(1)
  })

  it("is stale when the stored owner differs from what was shown", async () => {
    const { admin, queries } = fakeAdmin(ok(followUpRow({ assigned_to: OTHER_OWNER })))
    expect(await updateTask(admin, ORG, edit())).toEqual({ status: "stale" })
    expect(queries).toHaveLength(1)
  })

  it("is stale when the stored owner went from someone to no one", async () => {
    const { admin } = fakeAdmin(ok(followUpRow({ assigned_to: null })))
    expect(await updateTask(admin, ORG, edit())).toEqual({ status: "stale" })
  })

  it("does not compare owners when the browser did not show one", async () => {
    const { admin } = fakeAdmin(ok(followUpRow({ assigned_to: OTHER_OWNER })), ok([{ id: ID }]))
    const result = await updateTask(
      admin,
      ORG,
      edit({ ownerId: undefined, was: { text: "Call about the gala", due: STORED_DAY } })
    )
    expect(result.status).toBe("ok")
  })

  it("is stale when the pinned update matches no row (changed, finished or removed in between)", async () => {
    const { admin, queries } = fakeAdmin(ok(followUpRow()), ok([]))
    expect(await updateTask(admin, ORG, edit())).toEqual({ status: "stale" })
    expect(queries).toHaveLength(2)
  })

  it("is not_found when there is no such open follow-up in the organisation", async () => {
    const { admin, queries } = fakeAdmin(ok(null))
    expect(await updateTask(admin, ORG, edit())).toEqual({ status: "not_found" })
    expect(queries).toHaveLength(1)
  })

  it("is not_member when the database refuses the owner", async () => {
    const { admin } = fakeAdmin(ok(followUpRow()), notMember())
    expect(await updateTask(admin, ORG, edit())).toEqual({ status: "not_member" })
  })

  it("throws on any other update error", async () => {
    const { admin } = fakeAdmin(ok(followUpRow()), fail("db down"))
    await expect(updateTask(admin, ORG, edit())).rejects.toThrow(/update follow-up failed: db down/)
  })

  it("throws on a read error that is not the missing owner column", async () => {
    const { admin, queries } = fakeAdmin(fail("column interactions.points does not exist", "42703"))
    await expect(updateTask(admin, ORG, edit())).rejects.toThrow(/read follow-up failed/)
    expect(queries).toHaveLength(1)
  })

  describe("without the assigned_to column", () => {
    it("reads again without it, and leaves the owner out of the patch and the pins", async () => {
      const row = followUpRow()
      const { assigned_to: _dropped, ...withoutOwner } = row
      void _dropped
      const { admin, queries } = fakeAdmin(missingOwnerColumn("interactions"), ok(withoutOwner), ok([{ id: ID }]))
      // The browser still sends an owner; it must be ignored.
      const result = await updateTask(admin, ORG, edit())

      expect(result).toEqual({
        status: "ok",
        ownerBefore: null,
        ownerAfter: null,
        donorName: "Ruth Example",
        ownersAvailable: false,
      })
      expect(queries).toHaveLength(3)
      expect(columnsSelected(queries[0])[0]).toContain("assigned_to")
      expect(columnsSelected(queries[1])[0]).not.toContain("assigned_to")
      expect(eqs(queries[1])).toEqual(eqs(queries[0]))
      const write = queries[2]
      expect(write.op).toBe("update")
      expect(write.payload).not.toHaveProperty("assigned_to")
      expect(filteredColumns(write)).not.toContain("assigned_to")
    })

    it("does not call a different owner stale", async () => {
      const { assigned_to: _dropped, ...withoutOwner } = followUpRow()
      void _dropped
      const { admin } = fakeAdmin(missingOwnerColumn("interactions"), ok(withoutOwner), ok([{ id: ID }]))
      const result = await updateTask(admin, ORG, edit({ was: { text: "Call about the gala", due: STORED_DAY, ownerId: OTHER_OWNER } }))
      expect(result.status).toBe("ok")
    })

    it("also falls back on PostgREST's schema-cache message", async () => {
      const { assigned_to: _dropped, ...withoutOwner } = followUpRow()
      void _dropped
      const { admin, queries } = fakeAdmin(
        fail("Could not find the 'assigned_to' column of 'interactions' in the schema cache", "PGRST204"),
        ok(withoutOwner),
        ok([{ id: ID }])
      )
      expect((await updateTask(admin, ORG, edit())).status).toBe("ok")
      expect(queries).toHaveLength(3)
    })
  })
})

// ── updateTask: to-dos ───────────────────────────────────────────────────────

describe("updateTask (to-do)", () => {
  const edit = (over: Partial<Parameters<typeof updateTask>[2]> = {}): Parameters<typeof updateTask>[2] => ({
    kind: "todo",
    id: ID,
    text: "Order more stamps",
    due: "2026-12-12",
    ownerId: OTHER_OWNER,
    was: { text: "Order stamps", due: "2026-12-12", ownerId: OWNER },
    timeZone: TZ,
    ...over,
  })

  it("reads the open to-do in the organisation, then writes a patch pinned to what it read", async () => {
    const { admin, queries } = fakeAdmin(ok(todoRow()), ok([{ id: ID }]))
    const result = await updateTask(admin, ORG, edit({ due: "2026-12-14" }))

    expect(result).toEqual({
      status: "ok",
      ownerBefore: OWNER,
      ownerAfter: OTHER_OWNER,
      donorName: null,
      ownersAvailable: true,
    })
    const [read, write] = queries
    expect(read.table).toBe("org_todos")
    expect(read.op).toBe("select")
    expect(columnsSelected(read)).toEqual(["id, title, due_on, assigned_to"])
    expect(eqs(read)).toEqual({ id: ID, org_id: ORG })
    expect(isNulls(read)).toEqual(["done_at"])
    expect(read.steps.at(-1)?.[0]).toBe("maybeSingle")

    expect(write.table).toBe("org_todos")
    expect(write.op).toBe("update")
    expect(write.payload).toEqual({ title: "Order more stamps", due_on: "2026-12-14", assigned_to: OTHER_OWNER })
    expect(eqs(write)).toEqual({
      id: ID,
      org_id: ORG,
      title: "Order stamps",
      due_on: "2026-12-12",
      assigned_to: OWNER,
    })
    expect(isNulls(write)).toEqual(["done_at"])
    expect(columnsSelected(write)).toEqual(["id"])
  })

  it("pins a null owner with `is null`", async () => {
    const { admin, queries } = fakeAdmin(ok(todoRow({ assigned_to: null })), ok([{ id: ID }]))
    await updateTask(admin, ORG, edit({ was: { text: "Order stamps", due: "2026-12-12", ownerId: null } }))
    expect(isNulls(queries[1]).sort()).toEqual(["assigned_to", "done_at"])
    expect(Object.keys(eqs(queries[1]))).not.toContain("assigned_to")
  })

  it("leaves the owner out of the patch when the edit does not name one", async () => {
    const { admin, queries } = fakeAdmin(ok(todoRow()), ok([{ id: ID }]))
    const result = await updateTask(admin, ORG, edit({ ownerId: undefined }))
    expect(result).toMatchObject({ status: "ok", ownerAfter: OWNER })
    expect(queries[1].payload).toEqual({ title: "Order more stamps", due_on: "2026-12-12" })
  })

  it("is stale when the text, the due day or the owner differs from what was shown", async () => {
    for (const row of [todoRow({ title: "Order envelopes" }), todoRow({ due_on: "2026-12-13" }), todoRow({ assigned_to: OTHER_OWNER })]) {
      const { admin, queries } = fakeAdmin(ok(row))
      expect(await updateTask(admin, ORG, edit())).toEqual({ status: "stale" })
      expect(queries).toHaveLength(1)
    }
  })

  it("is stale when the pinned update matches no row", async () => {
    const { admin } = fakeAdmin(ok(todoRow()), ok([]))
    expect(await updateTask(admin, ORG, edit())).toEqual({ status: "stale" })
  })

  it("is not_found when there is no such open to-do, or no to-dos table", async () => {
    const none = fakeAdmin(ok(null))
    expect(await updateTask(none.admin, ORG, edit())).toEqual({ status: "not_found" })
    expect(none.queries).toHaveLength(1)

    const noTable = fakeAdmin(fail('relation "public.org_todos" does not exist', "42P01"))
    expect(await updateTask(noTable.admin, ORG, edit())).toEqual({ status: "not_found" })
  })

  it("is not_member when the database refuses the owner", async () => {
    const { admin } = fakeAdmin(ok(todoRow()), notMember())
    expect(await updateTask(admin, ORG, edit())).toEqual({ status: "not_member" })
  })

  it("throws on any other update error", async () => {
    const { admin } = fakeAdmin(ok(todoRow()), fail("db down"))
    await expect(updateTask(admin, ORG, edit())).rejects.toThrow(/update to-do failed: db down/)
  })

  it("without the assigned_to column: reads again without it, no owner in the patch or the pins", async () => {
    const { assigned_to: _dropped, ...withoutOwner } = todoRow()
    void _dropped
    const { admin, queries } = fakeAdmin(missingOwnerColumn("org_todos"), ok(withoutOwner), ok([{ id: ID }]))
    const result = await updateTask(admin, ORG, edit())

    expect(result).toEqual({ status: "ok", ownerBefore: null, ownerAfter: null, donorName: null, ownersAvailable: false })
    expect(queries).toHaveLength(3)
    expect(columnsSelected(queries[0])).toEqual(["id, title, due_on, assigned_to"])
    expect(columnsSelected(queries[1])).toEqual(["id, title, due_on"])
    expect(queries[2].payload).toEqual({ title: "Order more stamps", due_on: "2026-12-12" })
    expect(filteredColumns(queries[2])).not.toContain("assigned_to")
  })
})

// ── deleteTask ───────────────────────────────────────────────────────────────

describe("deleteTask", () => {
  it("deletes only an open follow-up of the organisation and returns its text and donor", async () => {
    const { admin, queries } = fakeAdmin(ok([{ id: ID, donor_id: DONOR, subject: null, content: " Ring back " }]))
    expect(await deleteTask(admin, ORG, { kind: "follow_up", id: ID })).toEqual({
      status: "ok",
      text: "Ring back",
      donorId: DONOR,
    })
    const [q] = queries
    expect(q.table).toBe("interactions")
    expect(q.op).toBe("delete")
    expect(eqs(q)).toEqual({ id: ID, org_id: ORG, type: "task", status: "pending" })
    expect(columnsSelected(q)).toEqual(["id, donor_id, subject, content"])
  })

  it("is not_found when no open follow-up matched", async () => {
    const { admin } = fakeAdmin(ok([]))
    expect(await deleteTask(admin, ORG, { kind: "follow_up", id: ID })).toEqual({ status: "not_found" })
  })

  it("throws on a follow-up delete error", async () => {
    const { admin } = fakeAdmin(fail("db down"))
    await expect(deleteTask(admin, ORG, { kind: "follow_up", id: ID })).rejects.toThrow(/delete follow-up failed/)
  })

  it("deletes only an open to-do of the organisation and returns its title", async () => {
    const { admin, queries } = fakeAdmin(ok([{ id: ID, title: "Order stamps" }]))
    expect(await deleteTask(admin, ORG, { kind: "todo", id: ID })).toEqual({ status: "ok", text: "Order stamps", donorId: null })
    const [q] = queries
    expect(q.table).toBe("org_todos")
    expect(q.op).toBe("delete")
    expect(eqs(q)).toEqual({ id: ID, org_id: ORG })
    expect(isNulls(q)).toEqual(["done_at"])
    expect(columnsSelected(q)).toEqual(["id, title"])
  })

  it("is not_found for a to-do that did not match, or when there is no to-dos table", async () => {
    expect(await deleteTask(fakeAdmin(ok([])).admin, ORG, { kind: "todo", id: ID })).toEqual({ status: "not_found" })
    expect(
      await deleteTask(fakeAdmin(fail("Could not find the table 'public.org_todos' in the schema cache", "PGRST205")).admin, ORG, {
        kind: "todo",
        id: ID,
      })
    ).toEqual({ status: "not_found" })
  })

  it("throws on any other to-do delete error", async () => {
    await expect(deleteTask(fakeAdmin(fail("db down")).admin, ORG, { kind: "todo", id: ID })).rejects.toThrow(
      /delete to-do failed/
    )
  })
})

// ── isOrgMember ──────────────────────────────────────────────────────────────

describe("isOrgMember", () => {
  it("looks the person up in this organisation's members, one row at most", async () => {
    const { admin, queries } = fakeAdmin(ok([{ user_id: OWNER }]))
    expect(await isOrgMember(admin, ORG, OWNER)).toBe(true)
    const [q] = queries
    expect(q.table).toBe("organization_members")
    expect(q.op).toBe("select")
    expect(eqs(q)).toEqual({ organization_id: ORG, user_id: OWNER })
    expect(q.steps).toContainEqual(["limit", [1]])
  })

  it("is false when no row comes back", async () => {
    expect(await isOrgMember(fakeAdmin(ok([])).admin, ORG, OWNER)).toBe(false)
    expect(await isOrgMember(fakeAdmin(ok(null)).admin, ORG, OWNER)).toBe(false)
  })

  it("throws on a database error rather than answering no", async () => {
    await expect(isOrgMember(fakeAdmin(fail("db down")).admin, ORG, OWNER)).rejects.toThrow(/membership check failed/)
  })
})

// ── setFollowUpOwner ─────────────────────────────────────────────────────────

describe("setFollowUpOwner", () => {
  it("writes only assigned_to, on a task of the organisation, whatever its status", async () => {
    const { admin, queries } = fakeAdmin(ok([{ id: ID }]))
    expect(await setFollowUpOwner(admin, ORG, ID, OWNER)).toBe("ok")
    const [q] = queries
    expect(q.table).toBe("interactions")
    expect(q.op).toBe("update")
    expect(q.payload).toEqual({ assigned_to: OWNER })
    expect(eqs(q)).toEqual({ id: ID, org_id: ORG, type: "task" })
    expect(filteredColumns(q)).not.toContain("status")
    expect(columnsSelected(q)).toEqual(["id"])
  })

  it("can clear the owner", async () => {
    const { admin, queries } = fakeAdmin(ok([{ id: ID }]))
    expect(await setFollowUpOwner(admin, ORG, ID, null)).toBe("ok")
    expect(queries[0].payload).toEqual({ assigned_to: null })
  })

  it("is not_found when no task matched", async () => {
    expect(await setFollowUpOwner(fakeAdmin(ok([])).admin, ORG, ID, OWNER)).toBe("not_found")
  })

  it("is unavailable when the column does not exist", async () => {
    expect(await setFollowUpOwner(fakeAdmin(missingOwnerColumn("interactions")).admin, ORG, ID, OWNER)).toBe("unavailable")
  })

  it("is not_member when the database refuses the owner", async () => {
    expect(await setFollowUpOwner(fakeAdmin(notMember()).admin, ORG, ID, OWNER)).toBe("not_member")
  })

  it("throws on any other error", async () => {
    await expect(setFollowUpOwner(fakeAdmin(fail("db down")).admin, ORG, ID, OWNER)).rejects.toThrow(
      /set follow-up owner failed/
    )
  })
})
