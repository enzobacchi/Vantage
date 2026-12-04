import { describe, expect, it } from "vitest"

import { quickBooksState, quickBooksWords } from "./quickbooks-state"

describe("quickBooksState", () => {
  it("takes the first rule that applies", () => {
    expect(quickBooksState({ qbStatus: "failed", source: "quickbooks" })).toBe("failed")
    expect(quickBooksState({ qbStatus: "pending", source: "quickbooks" })).toBe("pending")
    expect(quickBooksState({ qbStatus: "synced", source: "manual" })).toBe("synced")
    expect(quickBooksState({ qbStatus: null, source: "quickbooks" })).toBe("from_quickbooks")
    expect(quickBooksState({ qbStatus: null, source: "manual" })).toBe("none")
    expect(quickBooksState({ qbStatus: null, source: "" })).toBe("none")
  })
})

describe("quickBooksWords", () => {
  it("says it in words", () => {
    expect(quickBooksWords("failed")).toBe("Didn't go through")
    expect(quickBooksWords("pending")).toBe("Waiting to go")
    expect(quickBooksWords("synced")).toBe("Sent to QuickBooks")
    expect(quickBooksWords("from_quickbooks")).toBe("Came from QuickBooks")
    expect(quickBooksWords("none")).toBe("Not in QuickBooks")
  })
})
