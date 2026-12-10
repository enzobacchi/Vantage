import { describe, expect, it } from "vitest"

import { ADD_GIFT_HREF } from "../giving/add-gift"
import {
  CONNECTIONS_HREF,
  LOG_GIFT_HREF,
  basicsDone,
  buildSetupChecklist,
  needsYouEmptyLine,
  recentGiftsEmptyLine,
  setupHiddenKey,
  shouldShowSetup,
  type SetupProgress,
} from "./setup"

const BOOLS = [false, true]

describe("constants", () => {
  it("pins the hrefs", () => {
    expect(CONNECTIONS_HREF).toBe("/settings?tab=integrations")
    expect(LOG_GIFT_HREF).toBe(ADD_GIFT_HREF)
    expect(LOG_GIFT_HREF).toBe("/dashboard?view=donations&add=1")
  })
})

describe("basicsDone and shouldShowSetup", () => {
  for (const hasPeople of BOOLS) {
    for (const hasQuickBooks of BOOLS) {
      for (const hasTouchpoint of BOOLS) {
        const p: SetupProgress = { hasPeople, hasQuickBooks, hasTouchpoint }
        const basics = hasPeople && hasTouchpoint
        it(`people=${hasPeople} qb=${hasQuickBooks} touch=${hasTouchpoint}`, () => {
          expect(basicsDone(p)).toBe(basics)
          expect(shouldShowSetup(p)).toBe(!basics)
        })
      }
    }
  }
})

describe("buildSetupChecklist", () => {
  for (const hasPeople of BOOLS) {
    for (const hasQuickBooks of BOOLS) {
      for (const hasTouchpoint of BOOLS) {
        for (const canConnectQuickBooks of BOOLS) {
          for (const quickLog of BOOLS) {
            const name = `people=${hasPeople} qb=${hasQuickBooks} touch=${hasTouchpoint} can=${canConnectQuickBooks} quickLog=${quickLog}`
            it(name, () => {
              const c = buildSetupChecklist(
                { hasPeople, hasQuickBooks, hasTouchpoint },
                { canConnectQuickBooks, quickLog }
              )
              expect(c.steps.map((s) => s.id)).toEqual(["people", "quickbooks", "touchpoint"])
              expect(c.total).toBe(3)
              const done = [hasPeople, hasQuickBooks, hasTouchpoint].filter(Boolean).length
              expect(c.doneCount).toBe(done)
              expect(c.countLine).toBe(`${done} of 3 done`)
              const [people, qb, touch] = c.steps

              expect(people.title).toBe("Bring in your people")
              expect(people.help).toBe("Import a spreadsheet from your old system, or add someone by hand.")
              expect(people.done).toBe(hasPeople)
              expect(people.note).toBeNull()
              expect(people.actions).toEqual(
                hasPeople
                  ? []
                  : [
                      { id: "import", label: "Bring in a spreadsheet", kind: "link", href: CONNECTIONS_HREF, primary: true },
                      { id: "add_person", label: "Add a person", kind: "donors", primary: false },
                    ]
              )

              expect(qb.title).toBe("Connect QuickBooks")
              expect(qb.help).toBe("Gifts recorded in QuickBooks then arrive here on their own.")
              expect(qb.done).toBe(hasQuickBooks)
              if (hasQuickBooks) {
                expect(qb.actions).toEqual([])
                expect(qb.note).toBeNull()
              } else if (canConnectQuickBooks) {
                expect(qb.actions).toEqual([
                  { id: "connect_quickbooks", label: "Connect QuickBooks", kind: "link", href: CONNECTIONS_HREF, primary: false },
                ])
                expect(qb.note).toBeNull()
              } else {
                expect(qb.actions).toEqual([])
                expect(qb.note).toBe("An owner or admin can connect it.")
              }

              expect(touch.title).toBe("Tell Scout about a touchpoint")
              expect(touch.help).toBe("A coffee, a call, a text. One sentence is enough.")
              expect(touch.done).toBe(hasTouchpoint)
              if (hasTouchpoint) {
                expect(touch.actions).toEqual([])
                expect(touch.note).toBeNull()
              } else if (!hasPeople) {
                expect(touch.actions).toEqual([])
                expect(touch.note).toBe("After your people are in.")
              } else {
                expect(touch.note).toBeNull()
                expect(touch.actions).toEqual([
                  quickLog
                    ? { id: "log_touchpoint", label: "Log a touchpoint", kind: "quick_log", primary: false }
                    : { id: "log_touchpoint", label: "Tell Scout", kind: "capture", primary: false },
                ])
              }
            })
          }
        }
      }
    }
  }
})

describe("setupHiddenKey", () => {
  it("is per organisation", () => {
    expect(setupHiddenKey("org-1")).toBe("vantage-v2-setup-hidden:org-1")
  })
})

describe("empty lines", () => {
  const caughtUp =
    "You're caught up. When a meter fills, a follow-up comes due or a gift needs a thank-you, it shows here."
  it("needsYouEmptyLine", () => {
    expect(needsYouEmptyLine(false)).toBe(
      "Nobody is here yet. Once your people are in, this is where you see who is ready to ask, who to thank and which follow-ups are due."
    )
    expect(needsYouEmptyLine(true)).toBe(caughtUp)
    expect(needsYouEmptyLine(null)).toBe(caughtUp)
  })
  it("recentGiftsEmptyLine", () => {
    expect(recentGiftsEmptyLine(true)).toBe("No gifts in the last 7 days. New ones show here as they arrive.")
    expect(recentGiftsEmptyLine(false)).toBe(
      "No gifts in the last 7 days. Connect QuickBooks and they arrive on their own, or log one by hand."
    )
    expect(recentGiftsEmptyLine(null)).toBe("No gifts in the last 7 days.")
  })
})
