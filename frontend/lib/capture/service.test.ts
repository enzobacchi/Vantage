import { beforeEach, describe, expect, it } from "vitest"

import { DEFAULT_TOUCHPOINT_KINDS } from "@/lib/meter/rules"

import {
  CaptureCardError,
  loadCapturePeople,
  loadDueCheckIns,
  loadIndexPeople,
  undoWritten,
  writeCard,
  type WriteContext,
} from "./service"
import type { CardWritten, SaveCard } from "./types"

type Admin = Parameters<typeof loadIndexPeople>[0]

const ORG = "org-session"
const USER = "user-me"
const DONOR = "11111111-1111-4111-8111-111111111111"
const TP = "22222222-2222-4222-8222-222222222222"
const TASK = "33333333-3333-4333-8333-333333333333"
const NOTE = "44444444-4444-4444-8444-444444444444"
const CHECK_IN = "55555555-5555-4555-8555-555555555555"
const OTHER_TASK = "66666666-6666-4666-8666-666666666666"

/** One query as the fake client saw it. */
type Query = {
  table: string
  op: "select" | "insert" | "update" | "delete" | "rpc"
  payload: unknown
  steps: [string, unknown[]][]
}

type Answer = { data: unknown; error: { message: string; code?: string } | null }

/**
 * Just enough of the admin client: every builder method is recorded, and the
 * query resolves to whatever `respond` says for it.
 */
function fakeAdmin(respond: (q: Query) => Answer): { admin: Admin; queries: Query[] } {
  const queries: Query[] = []
  const builder = (q: Query) => {
    const b: Record<string, unknown> = {}
    const record =
      (name: string) =>
      (...args: unknown[]) => {
        q.steps.push([name, args])
        return b
      }
    for (const name of ["eq", "in", "not", "lt", "lte", "neq", "or", "order", "limit", "range", "single", "maybeSingle"]) {
      b[name] = record(name)
    }
    b.select = (...args: unknown[]) => {
      q.steps.push(["select", args])
      return b
    }
    b.then = (resolve: (a: Answer) => unknown, reject: (e: unknown) => unknown) => {
      try {
        return Promise.resolve(respond(q)).then(resolve, reject)
      } catch (e) {
        return Promise.reject(e).then(resolve, reject)
      }
    }
    return b
  }
  const admin = {
    from: (table: string) => {
      const start = (op: Query["op"], payload: unknown = null) => {
        const q: Query = { table, op, payload, steps: [] }
        queries.push(q)
        return builder(q)
      }
      return {
        select: (...args: unknown[]) => {
          const b = start("select") as { select: (...a: unknown[]) => unknown }
          return b.select(...args)
        },
        insert: (payload: unknown) => start("insert", payload),
        update: (payload: unknown) => start("update", payload),
        delete: () => start("delete"),
      }
    },
    rpc: (name: string, args: unknown) => {
      const q: Query = { table: name, op: "rpc", payload: args, steps: [] }
      queries.push(q)
      return builder(q)
    },
  }
  return { admin: admin as unknown as Admin, queries }
}

const has = (q: Query, name: string, ...args: unknown[]) =>
  q.steps.some(([n, a]) => n === name && JSON.stringify(a) === JSON.stringify(args))

const ok = (data: unknown): Answer => ({ data, error: null })

/** Every query on an org-scoped table carries the session's organisation. */
function expectOrgScoped(queries: Query[]) {
  for (const q of queries) {
    if (q.op === "rpc") {
      expect((q.payload as { p_org_id?: string }).p_org_id, q.table).toBe(ORG)
    } else if (q.table === "donor_notes") {
      // No org_id on notes: reads go through the donor; writes only for confirmed donors, deletes by donor too.
      if (q.op === "select") expect(has(q, "eq", "donors.org_id", ORG), "donor_notes select").toBe(true)
      if (q.op === "delete") expect(q.steps.some(([n, a]) => n === "eq" || (n === "in" && a[0] === "donor_id"))).toBe(true)
    } else if (q.op !== "insert") {
      expect(has(q, "eq", "org_id", ORG), `${q.op} ${q.table}`).toBe(true)
    }
  }
}

// ── Reads ───────────────────────────────────────────────────────────────────

describe("loadIndexPeople", () => {
  it("reads every name field of this organisation's donors and skips people with no name at all", async () => {
    const { admin, queries } = fakeAdmin(() =>
      ok([
        { id: "a", display_name: "Ruth Ames", first_name: "Ruthie", last_name: "Ames-Cole", household_greeting: "Ruth and Ned" },
        { id: "b", display_name: "  ", first_name: null, last_name: null, household_greeting: null },
        { id: "c", display_name: null, first_name: "Olu", last_name: null, household_greeting: null },
        { id: "d", display_name: null, first_name: null, last_name: null, household_greeting: " " },
      ]),
    )
    expect(await loadIndexPeople(admin, ORG)).toEqual([
      { id: "a", displayName: "Ruth Ames", otherNames: ["Ruthie", "Ames-Cole", "Ruthie Ames-Cole", "Ruth and Ned"] },
      { id: "c", displayName: "Olu", otherNames: ["Olu"] },
    ])
    expect(queries[0].table).toBe("donors")
    expect(String(queries[0].payload ?? queries[0].steps.find(([m]) => m === "select")?.[1][0])).toContain("household_greeting")
    expectOrgScoped(queries)
  })

  it("throws on a database error rather than returning part of the list", async () => {
    const { admin } = fakeAdmin(() => ({ data: null, error: { message: "db down" } }))
    await expect(loadIndexPeople(admin, ORG)).rejects.toThrow("db down")
  })
})

describe("loadCapturePeople", () => {
  it("scopes donors, gifts and last touchpoints by the organisation and builds each person", async () => {
    const { admin, queries } = fakeAdmin((q) => {
      if (q.table === "donors") {
        return ok([
          { id: "a", display_name: "Ruth Ames", city: "Austin", state: "TX" },
          { id: "b", display_name: null, city: null, state: "OK" },
        ])
      }
      if (q.table === "donations") {
        return ok([
          { donor_id: "a", amount: "100", date: "2026-03-01" },
          { donor_id: "a", amount: "250", date: "2026-09-01" },
        ])
      }
      if (q.table === "donor_last_touchpoints") return ok([{ donor_id: "a", type: "call", touchpoint_type: "call", date: "2026-12-01T15:00:00Z" }])
      throw new Error(`unexpected ${q.table}`)
    })
    const people = await loadCapturePeople(admin, ORG, ["a", "b"], DEFAULT_TOUCHPOINT_KINDS, "UTC")
    expect(people.a).toEqual({
      id: "a",
      name: "Ruth Ames",
      town: "Austin",
      lastGift: { amount: 250, date: "2026-09-01" },
      lastTouchpointAt: "2026-12-01",
    })
    expect(people.b).toMatchObject({ town: "OK", lastGift: null, lastTouchpointAt: null })
    const gifts = queries.find((q) => q.table === "donations") as Query
    expect(has(gifts, "eq", "donors.org_id", ORG)).toBe(true)
    expectOrgScoped(queries)
  })
})

describe("loadDueCheckIns", () => {
  it("reads pending tasks of this organisation due by the end of today, with a subject fallback", async () => {
    const { admin, queries } = fakeAdmin(() =>
      ok([
        { id: "t1", donor_id: "a", date: "2026-12-05T12:00:00Z", subject: null, content: " " },
        { id: "t2", donor_id: "a", date: "2026-12-06T12:00:00Z", subject: "Call about pledge", content: "" },
      ]),
    )
    const due = await loadDueCheckIns(admin, ORG, ["a"], "UTC", "2026-12-06")
    expect(due.a).toEqual([
      { interactionId: "t1", subject: "Follow-up", dueDate: "2026-12-05" },
      { interactionId: "t2", subject: "Call about pledge", dueDate: "2026-12-06" },
    ])
    const q = queries[0]
    expect(has(q, "eq", "type", "task")).toBe(true)
    expect(has(q, "eq", "status", "pending")).toBe(true)
    expect(has(q, "lt", "date", "2026-12-07T00:00:00.000Z")).toBe(true)
    expectOrgScoped(queries)
  })
})

// ── writeCard ───────────────────────────────────────────────────────────────

const CREATED = "2026-12-06T10:00:00.123456+00:00"

const ctx: WriteContext = {
  orgId: ORG,
  userId: USER,
  timeZone: "UTC",
  today: "2026-12-06",
  kinds: DEFAULT_TOUCHPOINT_KINDS,
  writtenTaskIds: new Set(),
}
beforeEach(() => ctx.writtenTaskIds.clear())

function card(over: Partial<SaveCard> = {}): SaveCard {
  return {
    key: "c1",
    personId: DONOR,
    planOnly: false,
    kindKey: "coffee",
    happenedOn: "2026-12-04",
    words: "Coffee with Ruth",
    remember: "Her knee surgery",
    followUp: { what: "Call about the pledge", date: "2026-12-20" },
    checkInId: CHECK_IN,
    ...over,
  }
}

/** A database where every write succeeds; `dueTasks` are the donor's pending tasks due today. */
function writeDb(opts: { dueTasks?: { id: string }[]; noteFails?: boolean } = {}) {
  let inserted = 0
  return fakeAdmin((q) => {
    if (q.table === "donors") return ok({ id: DONOR })
    if (q.table === "interactions" && q.op === "insert") {
      inserted += 1
      const row = q.payload as Record<string, unknown>
      return ok({ ...row, id: inserted === 1 ? TP : TASK, created_at: CREATED })
    }
    if (q.table === "donor_notes" && q.op === "insert") {
      return opts.noteFails ? { data: null, error: { message: "no" } } : ok({ id: NOTE })
    }
    if (q.table === "interactions" && q.op === "select") return ok(opts.dueTasks ?? [{ id: CHECK_IN }])
    if (q.table === "interactions" && q.op === "update") return ok([{ id: CHECK_IN }])
    if (q.op === "delete") return ok(null)
    throw new Error(`unexpected ${q.op} ${q.table}`)
  })
}

describe("writeCard", () => {
  it("writes only the follow-up task for a plan: no touchpoint, note or check-in", async () => {
    const { admin, queries } = writeDb()
    const written = await writeCard(
      admin,
      ctx,
      card({ planOnly: true, remember: null, checkInId: null, followUp: { what: "Call about the pledge", date: "2026-12-07" } }),
    )
    expect(written).toEqual({ key: "c1", touchpointId: null, touchpointCreatedAt: CREATED, noteId: null, followUpId: TP, checkInId: null })
    const changed = queries.filter((q) => q.op !== "select")
    expect(changed).toHaveLength(1)
    expect(changed[0].table).toBe("interactions")
    expect(changed[0].payload).toMatchObject({ type: "task", status: "pending", subject: "Call about the pledge", date: "2026-12-07T12:00:00.000Z" })
    expect(ctx.writtenTaskIds.has(TP)).toBe(true)
    expectOrgScoped(queries)
  })

  it("refuses a plan with no follow-up", async () => {
    const { admin, queries } = writeDb()
    await expect(writeCard(admin, ctx, card({ planOnly: true, followUp: null }))).rejects.toThrow("Add a follow-up date")
    expect(queries.filter((q) => q.op === "insert")).toHaveLength(0)
  })

  it("writes the touchpoint, the note with the touchpoint's exact stamp, the follow-up and the check-in", async () => {
    const { admin, queries } = writeDb()
    const written = await writeCard(admin, ctx, card())
    expect(written).toEqual({
      key: "c1",
      touchpointId: TP,
      touchpointCreatedAt: CREATED,
      noteId: NOTE,
      followUpId: TASK,
      checkInId: CHECK_IN,
    })

    const inserts = queries.filter((q) => q.op === "insert")
    const tp = inserts[0].payload as Record<string, unknown>
    expect(tp).toMatchObject({ donor_id: DONOR, touchpoint_type: "coffee", subject: "Coffee or meal", created_by: USER })
    // A past day is stored at local noon.
    expect(tp.date).toBe("2026-12-04T12:00:00.000Z")
    expect(inserts[1].payload).toEqual({ donor_id: DONOR, note: "Her knee surgery", created_at: CREATED })
    expect(inserts[2].payload).toMatchObject({ type: "task", status: "pending", subject: "Call about the pledge", date: "2026-12-20T12:00:00.000Z" })

    const update = queries.find((q) => q.op === "update") as Query
    expect(update.payload).toEqual({ status: "completed" })
    for (const [col, val] of [["id", CHECK_IN], ["org_id", ORG], ["donor_id", DONOR], ["type", "task"], ["status", "pending"]]) {
      expect(has(update, "eq", col, val)).toBe(true)
    }
    expectOrgScoped(queries)
  })

  it("leaves this save's own follow-ups out of the check-in's \"only one due\" re-check", async () => {
    const { admin, queries } = writeDb()
    ctx.writtenTaskIds.add(OTHER_TASK) // a due-today follow-up an earlier card of this save wrote
    const written = await writeCard(admin, ctx, card({ followUp: { what: "Call back", date: "2026-12-06" } }))
    expect(written.checkInId).toBe(CHECK_IN)
    const recheck = queries.find((q) => q.table === "interactions" && q.op === "select") as Query
    const excluded = recheck.steps.filter(([name, args]) => name === "not" && args[0] === "id")
    expect(excluded).toHaveLength(1)
    expect(excluded[0][1][1]).toBe("in")
    expect(String(excluded[0][1][2])).toContain(OTHER_TASK)
    expect(String(excluded[0][1][2])).toContain(TASK)
    expect(ctx.writtenTaskIds.has(TASK)).toBe(true)
  })

  it("skips the check-in when the donor has more than one due task", async () => {
    const { admin, queries } = writeDb({ dueTasks: [{ id: CHECK_IN }, { id: OTHER_TASK }] })
    const written = await writeCard(admin, ctx, card())
    expect(written.checkInId).toBeNull()
    expect(queries.some((q) => q.op === "update")).toBe(false)
  })

  it("skips the check-in when it is not the donor's due task", async () => {
    const { admin, queries } = writeDb({ dueTasks: [{ id: OTHER_TASK }] })
    expect((await writeCard(admin, ctx, card())).checkInId).toBeNull()
    expect(queries.some((q) => q.op === "update")).toBe(false)
  })

  it("refuses a kind that is not offered, before writing anything", async () => {
    const { admin, queries } = writeDb()
    await expect(writeCard(admin, ctx, card({ kindKey: "receipt" }))).rejects.toThrow("That kind of touchpoint is not available.")
    expect(queries).toEqual([])
  })

  it("refuses a follow-up when tasks are switched off, before writing anything", async () => {
    const { admin, queries } = writeDb()
    const noTask = { ...ctx, kinds: DEFAULT_TOUCHPOINT_KINDS.filter((k) => k.key !== "task") }
    await expect(writeCard(admin, noTask, card())).rejects.toBeInstanceOf(CaptureCardError)
    await expect(writeCard(admin, noTask, card())).rejects.toThrow("Follow-ups are switched off for your organisation.")
    expect(queries).toEqual([])
  })

  it("takes back the touchpoint when the note fails, and fails the card", async () => {
    const { admin, queries } = writeDb({ noteFails: true })
    await expect(writeCard(admin, ctx, card())).rejects.toBeInstanceOf(CaptureCardError)
    const del = queries.filter((q) => q.op === "delete")
    expect(del).toHaveLength(1)
    expect(del[0].table).toBe("interactions")
    expect(has(del[0], "in", "id", [TP])).toBe(true)
    expect(has(del[0], "eq", "org_id", ORG)).toBe(true)
  })
})

// ── undoWritten ─────────────────────────────────────────────────────────────

const NOW = Date.parse("2026-12-06T10:05:00Z")

const written: CardWritten = {
  key: "c1",
  touchpointId: TP,
  touchpointCreatedAt: CREATED,
  noteId: NOTE,
  followUpId: TASK,
  checkInId: CHECK_IN,
}

function undoDb(over: {
  author?: string
  createdAt?: string
  noteCreatedAt?: string
  checkInStatus?: string
  /** An earlier, interrupted Undo already removed the note and the follow-up. */
  partlyUndone?: boolean
} = {}) {
  const createdAt = over.createdAt ?? CREATED
  return fakeAdmin((q) => {
    if (q.table === "interactions" && q.op === "select") {
      if (has(q, "eq", "type", "task")) {
        return ok([{ id: CHECK_IN, donor_id: DONOR, created_by: "someone", created_at: "2026-12-01T00:00:00Z", type: "task", status: over.checkInStatus ?? "completed" }])
      }
      const tp = { id: TP, donor_id: DONOR, created_by: over.author ?? USER, created_at: createdAt, type: "meeting", status: null }
      const task = { id: TASK, donor_id: DONOR, created_by: over.author ?? USER, created_at: createdAt, type: "task", status: "pending" }
      return ok(over.partlyUndone ? [tp] : [tp, task])
    }
    if (q.table === "donor_notes" && q.op === "select") {
      if (over.partlyUndone) return ok([])
      // Postgres may render the same instant either way.
      return ok([{ id: NOTE, donor_id: DONOR, created_at: over.noteCreatedAt ?? "2026-12-06T10:00:00.123456Z" }])
    }
    if (q.op === "delete" || q.op === "update") return ok(null)
    throw new Error(`unexpected ${q.op} ${q.table}`)
  })
}

const changes = (queries: Query[]) => queries.filter((q) => q.op === "delete" || q.op === "update")

describe("undoWritten", () => {
  const plan: CardWritten = { key: "c2", touchpointId: null, touchpointCreatedAt: CREATED, noteId: null, followUpId: TASK, checkInId: null }

  it("takes back a plan's follow-up and nothing else", async () => {
    const { admin, queries } = undoDb()
    expect(await undoWritten(admin, { orgId: ORG, userId: USER }, [plan], NOW)).toEqual({ ok: true })
    const done = changes(queries)
    expect(done.map((q) => `${q.op} ${q.table}`)).toEqual(["delete interactions"])
    expect(has(done[0], "in", "id", [TASK])).toBe(true)
    expect(has(done[0], "eq", "org_id", ORG)).toBe(true)
  })

  it("refuses a plan's follow-up written by someone else, or more than ten minutes ago", async () => {
    expect(await undoWritten(undoDb({ author: "someone-else" }).admin, { orgId: ORG, userId: USER }, [plan], NOW)).toEqual({ ok: false, reason: "not_yours" })
    expect(await undoWritten(undoDb({ createdAt: "2026-12-06T09:00:00Z" }).admin, { orgId: ORG, userId: USER }, [plan], NOW)).toEqual({ ok: false, reason: "too_late" })
  })

  it("takes back the note, follow-up, touchpoint and check-in, all scoped to the organisation", async () => {
    const { admin, queries } = undoDb()
    expect(await undoWritten(admin, { orgId: ORG, userId: USER }, [written], NOW)).toEqual({ ok: true })
    const done = changes(queries)
    // The check-in first and the touchpoints last, so an interrupted Undo can be tried again.
    expect(done.map((q) => `${q.op} ${q.table}`)).toEqual([
      "update interactions",
      "delete donor_notes",
      "delete interactions",
      "delete interactions",
    ])
    const reopen = done[0]
    expect(reopen.payload).toEqual({ status: "pending" })
    expect(has(reopen, "eq", "status", "completed")).toBe(true)
    expect(has(reopen, "eq", "type", "task")).toBe(true)
    expectOrgScoped(queries)
  })

  it("finishes an interrupted Undo: a note and follow-up already gone are skipped, the touchpoint still goes", async () => {
    const { admin, queries } = undoDb({ partlyUndone: true })
    expect(await undoWritten(admin, { orgId: ORG, userId: USER }, [written], NOW)).toEqual({ ok: true })
    expect(changes(queries).some((q) => q.op === "delete" && q.table === "interactions" && has(q, "in", "id", [TP]))).toBe(true)
  })

  it("still refuses another user's touchpoint when retrying an interrupted Undo", async () => {
    const { admin, queries } = undoDb({ partlyUndone: true, author: "user-other" })
    expect(await undoWritten(admin, { orgId: ORG, userId: USER }, [written], NOW)).toEqual({ ok: false, reason: "not_yours" })
    expect(changes(queries)).toEqual([])
  })

  it("refuses another user's touchpoints and changes nothing", async () => {
    const { admin, queries } = undoDb({ author: "user-other" })
    expect(await undoWritten(admin, { orgId: ORG, userId: USER }, [written], NOW)).toEqual({ ok: false, reason: "not_yours" })
    expect(changes(queries)).toEqual([])
  })

  it("refuses after ten minutes and changes nothing", async () => {
    const { admin, queries } = undoDb({ createdAt: "2026-12-06T09:54:00Z" })
    expect(await undoWritten(admin, { orgId: ORG, userId: USER }, [written], NOW)).toEqual({ ok: false, reason: "too_late" })
    expect(changes(queries)).toEqual([])
  })

  it("refuses a note whose stamp is not the touchpoint's and changes nothing", async () => {
    const { admin, queries } = undoDb({ noteCreatedAt: "2026-12-06T10:00:00.123457Z" })
    expect(await undoWritten(admin, { orgId: ORG, userId: USER }, [written], NOW)).toEqual({ ok: false, reason: "not_yours" })
    expect(changes(queries)).toEqual([])
  })

  it("goes on when the check-in is already pending (an earlier, interrupted Undo put it back)", async () => {
    const { admin, queries } = undoDb({ checkInStatus: "pending" })
    expect(await undoWritten(admin, { orgId: ORG, userId: USER }, [written], NOW)).toEqual({ ok: true })
    // The update only ever touches completed check-ins, so it changes nothing here.
    const reopen = changes(queries)[0]
    expect(has(reopen, "eq", "status", "completed")).toBe(true)
  })

  it("refuses when a touchpoint is not in the organisation and changes nothing", async () => {
    const { admin, queries } = fakeAdmin((q) => (q.op === "select" ? ok([]) : ok(null)))
    expect(await undoWritten(admin, { orgId: ORG, userId: USER }, [written], NOW)).toEqual({ ok: false, reason: "not_found" })
    expect(changes(queries)).toEqual([])
  })
})
