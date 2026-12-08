import { beforeEach, describe, expect, it, vi } from "vitest"

// A plain function (not a spy) stands in for the lookup: vitest's spies mark a
// test failed when the stubbed call throws, even if the code under test catches it.
const lookup = vi.hoisted(() => ({
  calls: [] as unknown[][],
  impl: (async () => false) as (...args: unknown[]) => Promise<boolean>,
}))

vi.mock("./index", () => ({
  isFeatureEnabled: (...args: unknown[]) => {
    lookup.calls.push(args)
    return lookup.impl(...args)
  },
}))

import { getShellUi } from "./shell-ui"

describe("getShellUi", () => {
  beforeEach(() => {
    lookup.calls = []
  })

  it("is v2 when experience_v2 is on for the org", async () => {
    lookup.impl = async () => true
    expect(await getShellUi("org-1")).toBe("v2")
    expect(lookup.calls).toEqual([["org-1", "experience_v2"]])
  })

  it("is v1 when it is off", async () => {
    lookup.impl = async () => false
    expect(await getShellUi("org-1")).toBe("v1")
  })

  it("is v1 when the lookup throws", async () => {
    lookup.impl = async () => {
      throw new Error("boom")
    }
    expect(await getShellUi("org-1")).toBe("v1")
  })
})

describe("shellUiOf", () => {
  it("reads experience_v2 from features already loaded, without a lookup", async () => {
    const { shellUiOf } = await import("./shell-ui")
    lookup.calls = []
    expect(shellUiOf({ experience_v2: true } as Parameters<typeof shellUiOf>[0])).toBe("v2")
    expect(shellUiOf({ experience_v2: false } as Parameters<typeof shellUiOf>[0])).toBe("v1")
    expect(lookup.calls).toEqual([])
  })
})
