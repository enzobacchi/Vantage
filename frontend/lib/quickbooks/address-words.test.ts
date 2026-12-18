import { describe, expect, it } from "vitest"

import { savedToast } from "@/lib/quickbooks/address-words"

describe("savedToast", () => {
  it("says what happened with QuickBooks", () => {
    expect(savedToast("sent")).toBe("Saved and sent to QuickBooks.")
    expect(savedToast("waiting")).toBe("Saved. QuickBooks will get it on the next sync.")
    expect(savedToast(null)).toBe("Saved")
  })
})
