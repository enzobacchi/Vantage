import { describe, expect, it } from "vitest"

import {
  bulkConfirm,
  bulkTitle,
  changeLine,
  currentSentence,
  hasMeter,
  isMeterMode,
  noMeterLine,
  parseMeterMode,
  people,
  savedToast,
  showsSwitches,
  switchedByLine,
  switchedToast,
} from "./rules"

describe("modes", () => {
  it("reads only the two modes; anything else is everyone", () => {
    expect(isMeterMode("everyone")).toBe(true)
    expect(isMeterMode("chosen")).toBe(true)
    expect(isMeterMode("Chosen")).toBe(false)
    expect(isMeterMode(null)).toBe(false)
    expect(parseMeterMode("chosen")).toBe("chosen")
    expect(parseMeterMode(undefined)).toBe("everyone")
    expect(parseMeterMode("some")).toBe("everyone")
  })

  it("everyone: every donor has a meter whatever the switch says", () => {
    expect(hasMeter("everyone", true)).toBe(true)
    expect(hasMeter("everyone", false)).toBe(true)
    expect(hasMeter("everyone", null)).toBe(true)
    expect(hasMeter("everyone", undefined)).toBe(true)
  })

  it("chosen: only a switch that is on", () => {
    expect(hasMeter("chosen", true)).toBe(true)
    expect(hasMeter("chosen", false)).toBe(false)
    expect(hasMeter("chosen", null)).toBe(false)
    expect(hasMeter("chosen", undefined)).toBe(false)
  })

  it("switches show only in chosen", () => {
    expect(showsSwitches("chosen")).toBe(true)
    expect(showsSwitches("everyone")).toBe(false)
  })
})

describe("words", () => {
  it("counts people", () => {
    expect(people(1)).toBe("1 person")
    expect(people(0)).toBe("0 people")
    expect(people(1200)).toBe("1,200 people")
  })

  it("explains the change before saving", () => {
    expect(changeLine("chosen", 38)).toBe("38 people already being worked will keep a meter.")
    expect(changeLine("chosen", 1)).toBe("1 person already being worked will keep a meter.")
    expect(changeLine("chosen", 0)).toMatch(/^No one is being worked yet/)
    expect(changeLine("chosen", null)).toBe("Working out who keeps a meter…")
    expect(changeLine("everyone", 12)).toBe(
      "Everyone will have a meter again. Who you switched on or off is remembered."
    )
  })

  it("tells a member the current choice", () => {
    expect(currentSentence("everyone", 5)).toBe("Everyone has a meter.")
    expect(currentSentence("chosen", 38)).toBe("Only people someone switches on have a meter (38 now).")
    expect(currentSentence("chosen", null)).toBe("Only people someone switches on have a meter.")
  })

  it("confirms saves and switches", () => {
    expect(savedToast("chosen")).toBe("Saved. Only people you switch on have a meter.")
    expect(savedToast("everyone")).toBe("Saved. Everyone has a meter.")
    expect(switchedToast(true, "Vanessa")).toBe("Meter on for Vanessa.")
    expect(switchedToast(false, 12)).toBe("Meter off for 12 people.")
    expect(switchedToast(true, 1)).toBe("Meter on for 1 person.")
    expect(noMeterLine("Vanessa")).toBe("No meter for Vanessa. Touchpoints are still kept.")
    expect(bulkTitle(12)).toBe("Meter for 12 people")
    expect(bulkConfirm(true)).toBe("Turn on")
    expect(bulkConfirm(false)).toBe("Turn off")
  })

  it("says who switched it only when both who and when are known", () => {
    expect(switchedByLine(true, "Dana", "2026-12-05T15:00:00Z")).toBe("Switched on by Dana on Dec 5")
    expect(switchedByLine(false, "Dana", "2026-12-05T15:00:00Z")).toBe("Switched off by Dana on Dec 5")
    expect(switchedByLine(true, null, "2026-12-05T15:00:00Z")).toBeNull()
    expect(switchedByLine(true, "Dana", null)).toBeNull()
    expect(switchedByLine(true, "Dana", "not a date")).toBeNull()
    // The viewer's day: 03:47 UTC on Dec 6 is still Dec 5 in New York.
    expect(switchedByLine(false, "Dana", "2026-12-06T03:47:00Z", "America/New_York")).toBe(
      "Switched off by Dana on Dec 5"
    )
    expect(switchedByLine(true, "Dana", "2026-12-06T03:47:00Z", "Not/AZone")).toBe("Switched on by Dana on Dec 6")
  })
})
