import { describe, expect, it } from "vitest"

import { DEFAULT_BREAKS, countByBand } from "./bands"
import {
  DEFAULT_PANEL,
  EMPTY_SHOW_ME,
  NO_OWNER,
  hasAnything,
  isNarrowed,
  matchesShowMe,
  parsePanelMemory,
  serialisePanelMemory,
  showMeCountLine,
  showMePeople,
  toggleIn,
  usableShowMe,
  STAND_CHOICES,
} from "./show-me"
import type { ShowMeState } from "./show-me"
import { isRecentReturn, returnFlag, shouldReplan, TRIP_RETURN_MS } from "./trip-state"
import type { MapPerson } from "./types"

function person(id: string, over: Partial<MapPerson> = {}): MapPerson {
  return {
    id,
    name: `Person ${id}`,
    city: "Winter Park",
    state: "FL",
    lat: 28.6,
    lng: -81.35,
    lastGiftDate: null,
    lastGiftAmount: null,
    lifetimeGiving: 0,
    meter: null,
    assignedTo: null,
    stand: "giving",
    ...over,
  }
}

const state = (over: Partial<ShowMeState> = {}): ShowMeState => ({ ...EMPTY_SHOW_ME, ...over })

const PEOPLE: MapPerson[] = [
  person("a", { name: "Vanessa Hart", lifetimeGiving: 25_000, stand: "giving", assignedTo: "u1", meter: { fill: 80, capacity: 80 } }),
  person("b", { name: "Daniel Okoye", city: "Sanford", lifetimeGiving: 600, stand: "slipping", assignedTo: "u2" }),
  person("c", { name: "Zoë Brandt", city: "Orlando", lifetimeGiving: 0, stand: "none" }),
  person("d", { name: "Ann Hartley", city: "Maitland", lifetimeGiving: 7_000, stand: "quiet", meter: { fill: 10, capacity: 80 } }),
  person("e", { name: "Ben New", lifetimeGiving: 100, stand: "new", assignedTo: "u1" }),
]

const ids = (s: ShowMeState): string[] | null => showMePeople(PEOPLE, s, DEFAULT_BREAKS)?.map((p) => p.id) ?? null

describe("isNarrowed and hasAnything", () => {
  it("nothing set shows everyone", () => {
    expect(isNarrowed(EMPTY_SHOW_ME)).toBe(false)
    expect(hasAnything(EMPTY_SHOW_ME)).toBe(false)
    expect(ids(EMPTY_SHOW_ME)).toBeNull()
  })
  it("a single letter is something to clear but does not narrow", () => {
    expect(isNarrowed(state({ q: "h" }))).toBe(false)
    expect(hasAnything(state({ q: "h" }))).toBe(true)
  })
  it("each filter narrows", () => {
    expect(isNarrowed(state({ q: "ha" }))).toBe(true)
    expect(isNarrowed(state({ stands: ["new"] }))).toBe(true)
    expect(isNarrowed(state({ bands: [0] }))).toBe(true)
    expect(isNarrowed(state({ owner: NO_OWNER }))).toBe(true)
    expect(isNarrowed(state({ ready: true }))).toBe(true)
  })
})

describe("matching", () => {
  it("typed words must all be in the name or town, ignoring case and accents", () => {
    expect(ids(state({ q: "hart" }))).toEqual(["d", "a"])
    expect(ids(state({ q: "HART maitland" }))).toEqual(["d"])
    expect(ids(state({ q: "zoe" }))).toEqual(["c"])
    expect(ids(state({ q: "sanford" }))).toEqual(["b"])
    expect(ids(state({ q: "nobody" }))).toEqual([])
  })
  it("choices inside a filter add together", () => {
    expect(ids(state({ stands: ["slipping", "quiet"] }))).toEqual(["d", "b"])
    expect(ids(state({ bands: [0, 3] }))).toEqual(["e", "a", "c"])
  })
  it("filters together must all match", () => {
    expect(ids(state({ stands: ["giving", "new"], owner: "u1" }))).toEqual(["e", "a"])
    expect(ids(state({ stands: ["giving", "new"], owner: "u1", bands: [3] }))).toEqual(["a"])
    expect(ids(state({ q: "hart", ready: true }))).toEqual(["a"])
  })
  it("owner: a team member, or no one", () => {
    expect(ids(state({ owner: "u2" }))).toEqual(["b"])
    expect(ids(state({ owner: NO_OWNER }))).toEqual(["d", "c"])
  })
  it("ready means a full meter, the map's Ready tag", () => {
    expect(ids(state({ ready: true }))).toEqual(["a"])
  })
  it("bands follow the user's own band edges", () => {
    expect(showMePeople(PEOPLE, state({ bands: [3] }), [100, 500, 600])?.map((p) => p.id)).toEqual(["d", "b", "a"])
  })
  it("a person whose stand is unknown never matches a stand filter", () => {
    const p = person("x", { stand: null })
    expect(matchesShowMe(p, state({ stands: STAND_CHOICES.slice() }), [], DEFAULT_BREAKS)).toBe(false)
  })
  it("the shown people's band counts add up to the count line", () => {
    const s = state({ stands: ["giving", "slipping", "quiet"] })
    const shown = showMePeople(PEOPLE, s, DEFAULT_BREAKS) ?? []
    const counts = countByBand(shown.map((p) => p.lifetimeGiving), DEFAULT_BREAKS)
    expect(counts.reduce((a, b) => a + b, 0)).toBe(shown.length)
    expect(showMeCountLine(shown.length, PEOPLE.length, true)).toBe("3 of 5 people on the map")
  })
})

describe("usableShowMe", () => {
  const s = state({ stands: ["new"], owner: "u1", ready: true, bands: [1] })
  it("keeps what the page can offer", () => {
    expect(usableShowMe(s, { stand: true, owners: [{ userId: "u1" }], meter: true })).toEqual(s)
  })
  it("drops a filter the page cannot offer, so it hides no one", () => {
    expect(usableShowMe(s, { stand: false, owners: null, meter: false })).toEqual(
      state({ bands: [1], owner: null, stands: [], ready: false })
    )
  })
  it("drops an owner who is not on the team, keeps No one", () => {
    expect(usableShowMe(state({ owner: "gone" }), { stand: true, owners: [{ userId: "u1" }], meter: true }).owner).toBeNull()
    expect(usableShowMe(state({ owner: NO_OWNER }), { stand: true, owners: [], meter: true }).owner).toBe(NO_OWNER)
  })
})

describe("showMeCountLine", () => {
  it("says the whole when nothing narrows", () => {
    expect(showMeCountLine(2950, 2950, false)).toBe("2,950 people on the map")
    expect(showMeCountLine(1, 1, false)).toBe("1 person on the map")
  })
  it("says the part of the whole when narrowed", () => {
    expect(showMeCountLine(128, 2950, true)).toBe("128 of 2,950 people on the map")
    expect(showMeCountLine(0, 2950, true)).toBe("0 of 2,950 people on the map")
  })
})

describe("toggleIn", () => {
  it("adds and removes, in the chips' order", () => {
    expect(toggleIn(["quiet"], "new", STAND_CHOICES)).toEqual(["new", "quiet"])
    expect(toggleIn(["new", "quiet"], "new", STAND_CHOICES)).toEqual(["quiet"])
  })
})

describe("remembered for the tab", () => {
  it("round trips", () => {
    const m = { tab: "show" as const, showMe: state({ q: "hart", stands: ["new", "quiet"], bands: [0, 2], owner: "u1", ready: true }) }
    expect(parsePanelMemory(serialisePanelMemory(m))).toEqual(m)
  })
  it("opens on Plan a trip with nothing set when missing or broken", () => {
    expect(DEFAULT_PANEL.tab).toBe("trip")
    expect(parsePanelMemory(null)).toEqual(DEFAULT_PANEL)
    expect(parsePanelMemory("{nope")).toEqual(DEFAULT_PANEL)
    expect(parsePanelMemory("[1]")).toEqual(DEFAULT_PANEL)
  })
  it("keeps only known choices", () => {
    const raw = JSON.stringify({ tab: "elsewhere", showMe: { q: 7, stands: ["new", "lapsed"], bands: [9, 1], owner: "", ready: "yes" } })
    expect(parsePanelMemory(raw)).toEqual({ tab: "trip", showMe: state({ stands: ["new"], bands: [1] }) })
  })
})

describe("the way Back", () => {
  it("counts only a recent flag", () => {
    const now = 1_000_000_000
    expect(isRecentReturn(String(now - 1000), now)).toBe(true)
    expect(isRecentReturn(String(now - TRIP_RETURN_MS - 1), now)).toBe(false)
    expect(isRecentReturn(String(now + 1000), now)).toBe(false)
    expect(isRecentReturn("nope", now)).toBe(false)
    expect(isRecentReturn(null, now)).toBe(false)
  })
  it("plans the trip again only with a place", () => {
    const now = 1_000_000_000
    expect(shouldReplan(String(now), { where: "", within: 25, atLeast: 1000 }, now)).toBe(false)
    expect(shouldReplan(String(now), { where: "Orlando", within: 25, atLeast: 1000 }, now)).toBe(true)
    // Open profile with no trip on screen: Back restores the panel but never plans a remembered trip.
    const orlando = { where: "Orlando", within: 25, atLeast: 1000 } as const
    expect(shouldReplan(returnFlag(now, true), orlando, now)).toBe(true)
    expect(shouldReplan(returnFlag(now, false), orlando, now)).toBe(false)
    expect(isRecentReturn(returnFlag(now - 1000, false), now)).toBe(true)
    expect(isRecentReturn(returnFlag(now - TRIP_RETURN_MS - 1, false), now)).toBe(false)
  })
})
