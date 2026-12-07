import { afterEach, describe, expect, it, vi } from "vitest"

import { buildUserPrompt } from "./prompt"
import { fixedReader, pickReader } from "./reader"

const read = (note: string) =>
  fixedReader()({ system: "ignored", prompt: buildUserPrompt({ redactedNote: note, today: "2026-12-06", weekday: "Sunday" }) })

describe("fixedReader", () => {
  it("makes one touchpoint per sentence that names someone, with every token in it", async () => {
    const answer = await read("Had coffee with [PERSON_1] and [PERSON_2]. Then called [PERSON_3]! Nice weather.")
    expect(answer.heardNothing).toBe(false)
    expect(answer.touchpoints).toHaveLength(2)
    expect(answer.touchpoints[0].people).toEqual(["[PERSON_1]", "[PERSON_2]"])
    expect(answer.touchpoints[0].kind).toBe("coffee")
    expect(answer.touchpoints[0].words).toBe("Had coffee with [PERSON_1] and [PERSON_2]")
    expect(answer.touchpoints[1]).toMatchObject({ people: ["[PERSON_3]"], kind: "call" })
  })

  it("reads each kind word, and note when there is none", async () => {
    const cases: [string, string][] = [
      ["Lunch with [PERSON_1]", "coffee"],
      ["Phoned [PERSON_1]", "call"],
      ["Texted [PERSON_1]", "text"],
      ["Visited [PERSON_1]", "visit"],
      ["Emailed [PERSON_1]", "email"],
      ["Met [PERSON_1]", "meeting"],
      ["Thinking about [PERSON_1]", "note"],
    ]
    for (const [note, kind] of cases) {
      expect((await read(note)).touchpoints[0].kind).toBe(kind)
    }
  })

  it("takes a coffee word over a call word in the same sentence (list order)", async () => {
    expect((await read("Called [PERSON_1] about coffee")).touchpoints[0].kind).toBe("coffee")
  })

  it("does not take kind words inside other words", async () => {
    expect((await read("Recalled [PERSON_1] metric")).touchpoints[0].kind).toBe("note")
  })

  it("reads remember after 'remember' and after a family word, to the end of the clause", async () => {
    const a = await read("Called [PERSON_1], remember her knee surgery")
    expect(a.touchpoints[0].remember).toBe("her knee surgery")
    const b = await read("Visited [PERSON_1], his daughter starts college, lovely chat")
    expect(b.touchpoints[0].remember).toBe("his daughter starts college")
    const c = await read("Visited [PERSON_1]")
    expect(c.touchpoints[0].remember).toBeNull()
  })

  it("reads a follow-up only with both the words and a time", async () => {
    const a = await read("Called [PERSON_1], follow up in 2 weeks")
    expect(a.touchpoints[0].followUp).toEqual({ what: "Follow up", phrase: "in 2 weeks", date: null })
    const b = await read("Texted [PERSON_1], check in Friday")
    expect(b.touchpoints[0].followUp).toEqual({ what: "Follow up", phrase: "Friday", date: null })
    const c = await read("Texted [PERSON_1], call back tomorrow")
    expect(c.touchpoints[0].followUp?.phrase).toBe("tomorrow")
    const d = await read("Texted [PERSON_1], follow up sometime")
    expect(d.touchpoints[0].followUp).toBeNull()
    const e = await read("Texted [PERSON_1] in 2 weeks")
    expect(e.touchpoints[0].followUp).toBeNull()
  })

  it("sets giftMentioned for a dollar sign and heardNothing when no one is named", async () => {
    const a = await read("Got a check for $500 today")
    expect(a.giftMentioned).toBe(true)
    expect(a.heardNothing).toBe(true)
    expect(a.touchpoints).toEqual([])
    const b = await read("Called [PERSON_1]")
    expect(b.giftMentioned).toBe(false)
  })

  it("reads only the note part of the prompt", async () => {
    const answer = await fixedReader()({ system: "[PERSON_9]", prompt: "Today is [PERSON_8].\n<<<\nCalled [PERSON_1]\n>>>" })
    expect(answer.touchpoints.map((t) => t.people)).toEqual([["[PERSON_1]"]])
  })

  it("is the same every time", async () => {
    const note = "Coffee with [PERSON_1]. Texted [PERSON_2], follow up in 3 days."
    expect(await read(note)).toEqual(await read(note))
  })
})

describe("pickReader", () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  function local() {
    vi.stubEnv("NODE_ENV", "test")
    vi.stubEnv("VERCEL", "")
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:55321")
  }

  it("gives the fixed reader on a local stack when asked", () => {
    local()
    expect(pickReader({ testHeader: "fixed-reader" }).fixed).toBe(true)
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://localhost:55321")
    expect(pickReader({ testHeader: "fixed-reader" }).fixed).toBe(true)
  })

  it("refuses without the header, or with another value", () => {
    local()
    expect(pickReader({ testHeader: null }).fixed).toBe(false)
    expect(pickReader({ testHeader: "fixed" }).fixed).toBe(false)
  })

  it("refuses in a production build", () => {
    local()
    vi.stubEnv("NODE_ENV", "production")
    expect(pickReader({ testHeader: "fixed-reader" }).fixed).toBe(false)
  })

  it("refuses on Vercel", () => {
    local()
    vi.stubEnv("VERCEL", "1")
    expect(pickReader({ testHeader: "fixed-reader" }).fixed).toBe(false)
  })

  it("refuses a database that is not local, or a missing or broken address", () => {
    local()
    for (const url of ["https://abc.supabase.co", "http://127.0.0.1.example.com", "not a url", ""]) {
      vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", url)
      expect(pickReader({ testHeader: "fixed-reader" }).fixed).toBe(false)
    }
  })
})

describe("fixedReader: someone not in the list", () => {
  it("reports the capitalised word after a contact verb as the person", async () => {
    const answer = await fixedReader()({ system: "", prompt: "Today is Sunday, 2026-12-06.\n\nNote:\n<<<\nCoffee with Bob today.\n>>>" })
    expect(answer.heardNothing).toBe(false)
    expect(answer.touchpoints.map((t) => t.people)).toEqual([["Bob"]])
  })
})

