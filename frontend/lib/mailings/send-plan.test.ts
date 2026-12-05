import { describe, expect, it } from "vitest"

import {
  afterBatchFailure,
  afterSingleFailure,
  batchKey,
  batchMode,
  isFirstAttempt,
  isKeyReuse,
  outcomeFor,
  singleKey,
  sortForBatch,
} from "./send-plan"

const rows = (...attempts: number[]) => attempts.map((a) => ({ attempts: a, singles: false }))
const single = (...attempts: number[]) => attempts.map((a) => ({ attempts: a, singles: true }))

describe("batchMode", () => {
  it("sends the whole batch as one call", () => {
    expect(batchMode(rows(1, 1, 1), 3)).toBe("batch")
  })

  it("sends a retried whole batch as one call again (same key)", () => {
    expect(batchMode(rows(2, 2, 2), 3)).toBe("batch")
  })

  it("never sends a partial batch as one call", () => {
    expect(batchMode(rows(2, 2), 3)).toBe("singles")
    expect(batchMode(rows(1), 100)).toBe("singles")
  })

  it("never goes back to one call once the batch is marked one by one, even when every row is still waiting", () => {
    expect(batchMode(single(2, 2, 2), 3)).toBe("singles")
    expect(batchMode(single(1), 1)).toBe("singles")
    expect(batchMode([...rows(2), ...single(2)], 2)).toBe("singles")
  })
})

describe("isFirstAttempt", () => {
  it("is true only when every row is on its first try", () => {
    expect(isFirstAttempt(rows(1, 1))).toBe(true)
    expect(isFirstAttempt(rows(1, 2))).toBe(false)
    expect(isFirstAttempt(rows(3))).toBe(false)
  })
})

describe("isKeyReuse", () => {
  it("recognises the service's idempotency refusal", () => {
    expect(isKeyReuse("This idempotency key has already been used on a request with a different payload.")).toBe(true)
    expect(isKeyReuse("invalid_idempotent_request")).toBe(true)
    expect(isKeyReuse("Idempotent request mismatch")).toBe(true)
  })

  it("does not mistake other refusals", () => {
    expect(isKeyReuse("Invalid `to` field.")).toBe(false)
    expect(isKeyReuse("")).toBe(false)
  })
})

const KINDS = ["validation", "retry", "busy", "config"] as const

describe("afterBatchFailure", () => {
  it("refused as invalid: nothing went, send one by one", () => {
    expect(afterBatchFailure("validation", false, true)).toBe("singles")
    // A later try refused the same way: the first call was refused too.
    expect(afterBatchFailure("validation", false, false)).toBe("singles")
  })

  it("key reuse is never re-sent, whatever the try and whatever else the refusal says", () => {
    for (const kind of KINDS) {
      expect(afterBatchFailure(kind, true, true)).toBe("unconfirmed")
      expect(afterBatchFailure(kind, true, false)).toBe("unconfirmed")
    }
  })

  it("not known whether it went: leave the rows handed out for a retry under the same key", () => {
    expect(afterBatchFailure("retry", false, true)).toBe("leave")
    expect(afterBatchFailure("retry", false, false)).toBe("leave")
  })

  it("cannot send or turned away on a first try: nothing was sent, hand the rows back", () => {
    expect(afterBatchFailure("config", false, true)).toBe("release")
    expect(afterBatchFailure("busy", false, true)).toBe("release")
  })

  it("cannot send or turned away on a later try: an earlier call may have gone, never a new key", () => {
    expect(afterBatchFailure("config", false, false)).toBe("leave")
    expect(afterBatchFailure("busy", false, false)).toBe("leave")
  })

  it("only an outright refusal of a batch never tried under another key moves it on", () => {
    // Nothing but "validation" may lead to a send under different keys.
    for (const kind of KINDS) {
      for (const first of [true, false]) {
        const next = afterBatchFailure(kind, false, first)
        if (next === "singles") expect(kind).toBe("validation")
        if (next === "release") expect(first).toBe(true)
      }
    }
  })
})

describe("afterSingleFailure", () => {
  it("refused: failed, the only state that may be tried again", () => {
    expect(afterSingleFailure("validation", false, true)).toBe("failed")
    expect(afterSingleFailure("validation", false, false)).toBe("failed")
  })

  it("key reuse is not confirmed, never failed (failed rows can be tried again under a new key)", () => {
    for (const kind of KINDS) {
      expect(afterSingleFailure(kind, true, true)).toBe("unconfirmed")
      expect(afterSingleFailure(kind, true, false)).toBe("unconfirmed")
    }
  })

  it("not known whether it went: stays handed out", () => {
    expect(afterSingleFailure("retry", false, true)).toBe("leave")
    expect(afterSingleFailure("retry", false, false)).toBe("leave")
  })

  it("hands a row back only when nothing was ever sent under its own key", () => {
    expect(afterSingleFailure("config", false, true)).toBe("release")
    expect(afterSingleFailure("busy", false, true)).toBe("release")
    expect(afterSingleFailure("config", false, false)).toBe("leave")
    expect(afterSingleFailure("busy", false, false)).toBe("leave")
  })
})

describe("outcomeFor", () => {
  it("tells the browser to wait for a fix only when the server cannot send", () => {
    expect(outcomeFor("config")).toBe("config")
    expect(outcomeFor("retry")).toBe("retry")
    expect(outcomeFor("busy")).toBe("retry")
    expect(outcomeFor("validation")).toBe("retry")
  })
})

describe("keys", () => {
  it("builds the batch key", () => {
    expect(batchKey("m1", "b1")).toBe("mailing/m1/b/b1")
  })

  it("builds a single key that differs per recipient and from the batch key", () => {
    expect(singleKey("m1", "b1", "r1")).toBe("mailing/m1/b/b1/r/r1")
    expect(singleKey("m1", "b1", "r1")).not.toBe(singleKey("m1", "b1", "r2"))
    expect(singleKey("m1", "b1", "r1")).not.toBe(batchKey("m1", "b1"))
  })

  it("stays within the service's 256-character key limit for UUIDs", () => {
    const u = "123e4567-e89b-12d3-a456-426614174000"
    expect(singleKey(u, u, u).length).toBeLessThanOrEqual(256)
  })
})

describe("sortForBatch", () => {
  it("orders by email_key then id, without changing the input", () => {
    const input = [
      { id: "2", email_key: "b@x.org" },
      { id: "3", email_key: "a@x.org" },
      { id: "1", email_key: "b@x.org" },
    ]
    const sorted = sortForBatch(input)
    expect(sorted.map((r) => r.id)).toEqual(["3", "1", "2"])
    expect(input.map((r) => r.id)).toEqual(["2", "3", "1"])
  })

  it("gives the same order whatever order the claim returned", () => {
    const a = [
      { id: "1", email_key: "c@x.org" },
      { id: "2", email_key: "a@x.org" },
      { id: "3", email_key: "b@x.org" },
    ]
    const b = [a[2], a[0], a[1]]
    expect(sortForBatch(a)).toEqual(sortForBatch(b))
  })
})
