import { describe, expect, it, vi } from "vitest"

import { retryWhileUnavailable } from "./retry-unavailable"

const answer = (status: number) => new Response(null, { status })
const sleep = vi.fn(async () => {})

describe("retryWhileUnavailable", () => {
  it("returns a good answer without asking again", async () => {
    const send = vi.fn(async () => answer(200))
    expect((await retryWhileUnavailable(send, { sleep })).status).toBe(200)
    expect(send).toHaveBeenCalledTimes(1)
  })

  it("asks again after a 503 and returns the answer that follows", async () => {
    const answers = [answer(503), answer(200)]
    const send = vi.fn(async () => answers.shift()!)
    expect((await retryWhileUnavailable(send, { sleep })).status).toBe(200)
    expect(send).toHaveBeenCalledTimes(2)
  })

  it("gives up after the tries allowed and returns the last 503", async () => {
    const send = vi.fn(async () => answer(503))
    expect((await retryWhileUnavailable(send, { tries: 3, sleep })).status).toBe(503)
    expect(send).toHaveBeenCalledTimes(3)
  })

  it("never repeats a request that failed any other way", async () => {
    for (const status of [400, 403, 409, 500]) {
      const send = vi.fn(async () => answer(status))
      expect((await retryWhileUnavailable(send, { sleep })).status).toBe(status)
      expect(send).toHaveBeenCalledTimes(1)
    }
  })
})
