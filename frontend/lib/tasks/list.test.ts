import { describe, expect, it } from "vitest"

import {
  DONE_LIMIT,
  GROUP_CAP,
  buildTaskRows,
  countTasks,
  filterTasks,
  groupTasks,
  mergeDone,
  showTeam,
  taskKey,
  visibleRows,
} from "./list"
import type { DoneItem, TaskItem, TaskKind } from "./types"

const TODAY = "2026-12-06"

const item = (id: string, over: Partial<TaskItem> = {}): TaskItem => {
  const kind: TaskKind = over.kind ?? "follow_up"
  return {
    key: taskKey(kind, id),
    kind,
    id,
    text: `Text ${id}`,
    dueDay: TODAY,
    donor: kind === "todo" ? null : { id: `d-${id}`, name: `Donor ${id}` },
    addedBy: null,
    ownerId: null,
    ...over,
  }
}

const rowsOf = (items: TaskItem[], people: Record<string, string> = {}) =>
  buildTaskRows(items, { today: TODAY, people, userId: "me" })
const ids = (rows: { id: string }[]) => rows.map((r) => r.id)

describe("taskKey", () => {
  it("joins kind and id", () => {
    expect(taskKey("follow_up", "a")).toBe("follow_up:a")
    expect(taskKey("todo", "b")).toBe("todo:b")
  })
})

describe("buildTaskRows", () => {
  it("adds state, label and adder name", () => {
    const [a, b, c] = rowsOf(
      [
        item("a", { dueDay: "2026-12-05", addedBy: "u1" }),
        item("b", { dueDay: TODAY }),
        item("c", { dueDay: "2026-12-07", addedBy: "gone" }),
      ],
      { u1: "Dana" }
    )
    expect(a.state).toBe("overdue")
    expect(a.dueLabel).toBe("Due yesterday")
    expect(a.addedByName).toBe("Dana")
    expect(b.state).toBe("today")
    expect(b.addedByName).toBeNull()
    expect(c.state).toBe("upcoming")
    expect(c.dueLabel).toBe("Due tomorrow")
    expect(c.addedByName).toBeNull()
  })

  it("words whose it is", () => {
    const [a, b, c, d] = rowsOf(
      [
        item("a", { ownerId: "me" }),
        item("b", { ownerId: "u2" }),
        item("c", { addedBy: "u1" }),
        item("d", { addedBy: "gone" }),
      ],
      { u1: "Sam", u2: "Seho" }
    )
    expect(a.ownerLabel).toBe("For you")
    expect(b.ownerLabel).toBe("For Seho")
    expect(c.ownerLabel).toBe("Added by Sam")
    expect(d.ownerLabel).toBeNull()
  })
})

describe("filterTasks", () => {
  const rows = rowsOf([item("a", { addedBy: "me" }), item("b", { addedBy: "you" }), item("c")])
  it("everyone keeps all", () => {
    expect(ids(filterTasks(rows, "everyone", "me"))).toEqual(["a", "b", "c"])
  })
  it("mine keeps the viewer's", () => {
    expect(ids(filterTasks(rows, "mine", "me"))).toEqual(["a"])
  })
  it("mine includes a task assigned to the viewer that someone else added", () => {
    const r = rowsOf([item("a", { addedBy: "you", ownerId: "me" })])
    expect(ids(filterTasks(r, "mine", "me"))).toEqual(["a"])
  })
  it("mine leaves out a task the viewer added but gave to someone else", () => {
    const r = rowsOf([item("a", { addedBy: "me", ownerId: "you" })])
    expect(ids(filterTasks(r, "mine", "me"))).toEqual([])
  })
})

describe("groupTasks", () => {
  it("omits empty groups and orders Overdue, Today, Coming up", () => {
    const groups = groupTasks(
      rowsOf([item("u", { dueDay: "2026-12-09" }), item("o", { dueDay: "2026-12-01" }), item("t")])
    )
    expect(groups.map((g) => g.title)).toEqual(["Overdue", "Today", "Coming up"])
    expect(groups.map((g) => g.state)).toEqual(["overdue", "today", "upcoming"])
    expect(groupTasks(rowsOf([item("t")])).map((g) => g.title)).toEqual(["Today"])
    expect(groupTasks([])).toEqual([])
  })

  it("orders overdue by earliest day, then falls back to key", () => {
    const [g] = groupTasks(
      rowsOf([
        item("c", { dueDay: "2026-12-04" }),
        item("b", { dueDay: "2026-12-01" }),
        item("a", { dueDay: "2026-12-04" }),
      ])
    )
    expect(ids(g.rows)).toEqual(["b", "a", "c"])
  })

  it("orders today: follow-ups by donor name first, then to-dos by text, ties by key", () => {
    const [g] = groupTasks(
      rowsOf([
        item("t2", { kind: "todo", text: "Order stamps" }),
        item("f1", { donor: { id: "x", name: "Zed" } }),
        item("t1", { kind: "todo", text: "Book room" }),
        item("f2", { donor: { id: "y", name: "Amy" }, text: "B text" }),
        item("f3", { donor: { id: "y2", name: "Amy" }, text: "A text" }),
        item("f4", { donor: { id: "y3", name: "Amy" }, text: "A text" }),
      ])
    )
    expect(ids(g.rows)).toEqual(["f3", "f4", "f2", "f1", "t1", "t2"])
  })

  it("orders coming up: day, then donor name (to-dos last), text, key", () => {
    const [g] = groupTasks(
      rowsOf([
        item("late", { dueDay: "2026-12-20" }),
        item("todo", { kind: "todo", dueDay: "2026-12-08", text: "A" }),
        item("zed", { dueDay: "2026-12-08", donor: { id: "z", name: "Zed" } }),
        item("amy", { dueDay: "2026-12-08", donor: { id: "a", name: "Amy" } }),
        item("early", { dueDay: "2026-12-07" }),
      ])
    )
    expect(ids(g.rows)).toEqual(["early", "amy", "zed", "todo", "late"])
  })

  it("does not depend on input order", () => {
    const items = [
      item("a", { dueDay: "2026-12-08" }),
      item("b", { dueDay: "2026-12-08" }),
      item("c", { kind: "todo", dueDay: "2026-12-08" }),
      item("d", { dueDay: "2026-12-01" }),
      item("e"),
    ]
    const forward = groupTasks(rowsOf(items)).map((g) => ids(g.rows))
    const backward = groupTasks(rowsOf([...items].reverse())).map((g) => ids(g.rows))
    expect(backward).toEqual(forward)
  })
})

describe("countTasks", () => {
  it("counts each state and finds the next due day", () => {
    const counts = countTasks(
      rowsOf([
        item("a", { dueDay: "2026-12-01" }),
        item("b"),
        item("c"),
        item("d", { dueDay: "2026-12-10" }),
        item("e", { dueDay: "2026-12-08" }),
      ])
    )
    expect(counts).toEqual({ overdue: 1, today: 2, upcoming: 2, nextDueDay: "2026-12-08" })
  })
  it("has a null next day without upcoming rows", () => {
    expect(countTasks(rowsOf([item("a")]))).toEqual({ overdue: 0, today: 1, upcoming: 0, nextDueDay: null })
    expect(countTasks([])).toEqual({ overdue: 0, today: 0, upcoming: 0, nextDueDay: null })
  })
})

describe("visibleRows", () => {
  const make = (n: number) =>
    groupTasks(rowsOf(Array.from({ length: n }, (_, i) => item(String(i).padStart(3, "0")))))[0]
  it("shows all 25 at the cap", () => {
    expect(GROUP_CAP).toBe(25)
    expect(visibleRows(make(25), false)).toHaveLength(25)
  })
  it("cuts 26 to 25 unless expanded", () => {
    const g = make(26)
    expect(visibleRows(g, false)).toHaveLength(25)
    expect(visibleRows(g, true)).toHaveLength(26)
  })
})

describe("showTeam", () => {
  it("needs two people", () => {
    expect(showTeam(0)).toBe(false)
    expect(showTeam(1)).toBe(false)
    expect(showTeam(2)).toBe(true)
  })
})

describe("mergeDone", () => {
  const done = (id: string, dueDay: string, doneDay: string | null): DoneItem => ({
    key: taskKey("todo", id),
    kind: "todo",
    id,
    text: id,
    donor: null,
    dueDay,
    doneDay,
  })
  it("sorts newest first by doneDay falling back to dueDay, then key", () => {
    const out = mergeDone([
      done("a", "2026-12-01", null),
      done("b", "2026-11-01", "2026-12-03"),
      done("c", "2026-12-03", null),
      done("d", "2026-12-05", "2026-12-05"),
    ])
    expect(ids(out)).toEqual(["d", "b", "c", "a"])
  })
  it("breaks ties by key", () => {
    expect(ids(mergeDone([done("b", "2026-12-01", null), done("a", "2026-12-01", null)]))).toEqual(["a", "b"])
  })
  it("limits", () => {
    const many = Array.from({ length: 60 }, (_, i) => done(`x${String(i).padStart(2, "0")}`, "2026-12-01", null))
    expect(DONE_LIMIT).toBe(50)
    expect(mergeDone(many)).toHaveLength(50)
    expect(mergeDone(many, 3)).toHaveLength(3)
  })
})
