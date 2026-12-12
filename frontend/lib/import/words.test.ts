import { describe, expect, it } from "vitest"

import type { RowProblem } from "./rows"
import {
  WAITING_TO_RESEND,
  fileProblem,
  limitLine,
  newLabelsLine,
  problemsCsv,
  progressLine,
  resultLines,
  reviewLines,
  startLabel,
  stoppedLine,
  tooManyLabelsText,
} from "./words"

describe("fileProblem", () => {
  it("accepts a CSV whatever the capitals", () => {
    expect(fileProblem("donors.csv")).toBeNull()
    expect(fileProblem("DONORS.CSV")).toBeNull()
  })

  it("tells someone with an Excel file what to do next", () => {
    expect(fileProblem("donors.xlsx")).toBe(
      "That's an Excel file. In Excel choose File, Save As, CSV, then bring that file in."
    )
    expect(fileProblem("donors.xls")).toContain("Excel file")
  })

  it("asks for a CSV otherwise", () => {
    expect(fileProblem("donors.pdf")).toBe("Choose a CSV file (a spreadsheet saved as .csv).")
  })
})

describe("reviewLines", () => {
  it("says what will come in for donors", () => {
    expect(reviewLines("donors", { rows: 3, people: 3, gifts: 1 }, [])).toEqual({
      summary: "3 people and 1 gift will be brought in.",
      warning: null,
    })
  })

  it("says the people still come in when only their gifts are left out", () => {
    const problems: RowProblem[] = [
      { row: 2, kind: "amount", effect: "gift", message: "x" },
      { row: 3, kind: "date", effect: "gift", message: "x" },
      { row: 4, kind: "no_name", effect: "row", message: "x" },
    ]
    expect(reviewLines("donors", { rows: 10, people: 9, gifts: 5 }, problems).warning).toBe(
      "2 gifts won't come in (the people still will), and 1 row will be left out."
    )
  })

  it("counts a row once however many problems it has", () => {
    const problems: RowProblem[] = [
      { row: 2, kind: "amount", effect: "row", message: "x" },
      { row: 2, kind: "date", effect: "row", message: "x" },
    ]
    expect(reviewLines("donations", { rows: 4, gifts: 3 }, problems)).toEqual({
      summary: "3 gifts will be brought in.",
      warning: "1 row will be left out.",
    })
  })
})

describe("progressLine", () => {
  it("counts rows sent so far", () => {
    expect(progressLine(2400, 9273)).toBe("Bringing in 2,400 of 9,273 rows…")
  })
})

describe("resultLines", () => {
  it("lists only what happened", () => {
    expect(
      resultLines({ peopleAdded: 2990, peopleUpdated: 10, giftsAdded: 9273, giftsAlready: 0, rowsLeftOut: 0, giftsLeftOut: 0 })
    ).toEqual(["2,990 people added", "10 people updated", "9,273 gifts added"])
  })

  it("says plainly when a second run added nothing", () => {
    expect(
      resultLines({ peopleAdded: 0, peopleUpdated: 0, giftsAdded: 0, giftsAlready: 12, rowsLeftOut: 0, giftsLeftOut: 0 })
    ).toEqual(["Nothing new to add", "12 gifts were already in Vantage"])
  })

  it("counts what was left out", () => {
    expect(
      resultLines({ peopleAdded: 1, peopleUpdated: 0, giftsAdded: 1, giftsAlready: 1, rowsLeftOut: 2, giftsLeftOut: 1 })
    ).toEqual(["1 person added", "1 gift added", "1 gift was already in Vantage", "2 rows left out", "1 gift left out"])
  })
})

describe("problemsCsv", () => {
  const headers = ["Name", "Amount", "Date"]
  const cells = [
    ["Ruth Alvarez", "twelve", "3/5/2024"],
    ["", "50", "soon"],
    ["=HYPERLINK(1)", "50", "3/5/2024"],
  ]

  it("gives each row once with what happened, why, and the row as it was in the file", () => {
    const problems: RowProblem[] = [
      { row: 3, kind: "date", effect: "row", message: "No date." },
      { row: 2, kind: "amount", effect: "gift", message: '"twelve" isn\'t an amount.' },
      { row: 3, kind: "no_name", effect: "row", message: "The row has no name." },
    ]
    expect(problemsCsv(headers, cells, problems).split("\n")).toEqual([
      "Row,What happened,Why,Name,Amount,Date",
      '2,"Gift left out, person kept","""twelve"" isn\'t an amount.",Ruth Alvarez,twelve,3/5/2024',
      "3,Row left out,No date. The row has no name.,,50,soon",
    ])
  })

  it("names a gift that was already in Vantage", () => {
    const problems: RowProblem[] = [{ row: 2, kind: "already", effect: "gift", message: "This gift is already in Vantage." }]
    expect(problemsCsv(headers, cells, problems).split("\n")[1]).toContain("Already in Vantage")
  })

  it("stops a spreadsheet running a cell from the file as a formula", () => {
    const problems: RowProblem[] = [{ row: 4, kind: "no_match", effect: "row", message: "x" }]
    expect(problemsCsv(headers, cells, problems).split("\n")[1]).toBe("4,Row left out,x,'=HYPERLINK(1),50,3/5/2024")
  })
})

describe("stoppedLine", () => {
  it("says how far it got and that trying again is safe", () => {
    expect(stoppedLine(2400, 9273)).toBe(
      "The import stopped after 2,400 of 9,273 rows. Those rows are saved. Try again to bring in the rest; nothing will be added twice."
    )
  })

  it("says so when nothing was saved yet", () => {
    expect(stoppedLine(0, 40)).toBe("The import stopped before any rows were saved. Try again; nothing will be added twice.")
  })
})

describe("limitLine", () => {
  it("names the plan's limit and how many rows it cost", () => {
    expect(limitLine(12, 1000)).toBe(
      "12 rows were left out because your plan allows 1,000 donors. Choose a larger plan to bring in the rest."
    )
    expect(limitLine(1, 250)).toContain("1 row was left out")
  })
})

describe("newLabelsLine", () => {
  const labels = [
    { type: "fund" as const, name: "Building" },
    { type: "fund" as const, name: "Missions" },
    { type: "campaign" as const, name: "Year-end 2024" },
  ]

  it("is silent when the file names nothing new", () => {
    expect(newLabelsLine([], "before")).toBeNull()
  })

  it("says before the import what will be added", () => {
    expect(newLabelsLine(labels, "before")).toBe(
      "This file names 2 funds and 1 campaign that aren't in Vantage yet. They will be added: Building, Missions, Year-end 2024."
    )
  })

  it("says after the import what was added", () => {
    expect(newLabelsLine(labels, "after")).toBe("Added 2 funds and 1 campaign: Building, Missions, Year-end 2024.")
  })

  it("speaks of one new name in the singular", () => {
    expect(newLabelsLine([{ type: "fund", name: "Building" }], "before")).toBe(
      "This file names 1 fund that isn't in Vantage yet. It will be added: Building."
    )
  })

  it("names the first eight and counts the rest", () => {
    const many = Array.from({ length: 11 }, (_, i) => ({ type: "category" as const, name: `C${i + 1}` }))
    expect(newLabelsLine(many, "after")).toBe("Added 11 categories: C1, C2, C3, C4, C5, C6, C7, C8 and 3 more.")
  })
})

describe("tooManyLabelsText", () => {
  it("points at the column that is probably wrong", () => {
    expect(tooManyLabelsText("fund", 100)).toBe(
      "This file names more than 100 new funds. Check which column is matched to Fund."
    )
    expect(tooManyLabelsText("category", 100)).toContain("new categories")
  })
})

describe("startLabel", () => {
  it("names what the button will bring in", () => {
    expect(startLabel("donors", { rows: 3, people: 1, gifts: 3 })).toBe("Bring in 1 person")
    expect(startLabel("donors", { rows: 1300, people: 1204, gifts: 0 })).toBe("Bring in 1,204 people")
    expect(startLabel("donations", { rows: 9273, gifts: 9273 })).toBe("Bring in 9,273 gifts")
  })
})

describe("WAITING_TO_RESEND", () => {
  it("says why it is waiting and what to do", () => {
    expect(WAITING_TO_RESEND).toBe(
      "Lost touch with Vantage for a moment. Waiting a minute before trying again, so nothing is added twice. Keep this page open."
    )
  })
})
