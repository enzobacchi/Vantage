import { describe, expect, it } from "vitest"

import {
  blockHasContent,
  greetingLine,
  moveBlock,
  newBlock,
  parseAudience,
  parseBlocks,
  parseContent,
  removeBlock,
  sendProblems,
  updateBlock,
  type BlockContext,
} from "./blocks"
import type { Block, GreetingBlock, MailingContent } from "./types"

const ctx: BlockContext = { imageBase: "https://files.example.org/mailing-images/org-1/" }
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`
const FILE = `${"a".repeat(32)}.png`
const YT = "https://youtu.be/dQw4w9WgXcQ"

const good: Block[] = [
  { id: id(1), type: "greeting", salutation: "Hi", fallback: "Friend" },
  { id: id(2), type: "heading", text: "Thank you" },
  { id: id(3), type: "text", text: "Line one\nLine two\n\nSecond paragraph" },
  { id: id(4), type: "image", url: ctx.imageBase + FILE, alt: "Volunteers", href: null, width: 800, height: 400 },
  { id: id(5), type: "video", url: YT, label: "Watch the video" },
  { id: id(6), type: "button", label: "Give now", href: "https://example.org/give" },
  { id: id(7), type: "divider" },
]

function issuesOf(raw: unknown, mode: "draft" | "send" = "send") {
  const r = parseBlocks(raw, ctx, { mode })
  if (r.ok) throw new Error("expected issues")
  return r.issues
}

describe("parseBlocks", () => {
  it("accepts a good list unchanged", () => {
    const r = parseBlocks(good, ctx)
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.blocks).toEqual(good)
  })

  it("strips unknown keys and trims", () => {
    const r = parseBlocks(
      [{ id: id(1), type: "heading", text: "  Hello  ", onclick: "x", extra: 1 }, { id: id(2), type: "text", text: "  a\n\n  b  \n" }],
      ctx,
    )
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.blocks).toEqual([
      { id: id(1), type: "heading", text: "Hello" },
      { id: id(2), type: "text", text: "a\n\n  b" },
    ])
  })

  it("turns CRLF in text into new lines", () => {
    const r = parseBlocks([{ id: id(1), type: "text", text: "a\r\nb\r\rc" }], ctx)
    if (!r.ok) throw new Error("x")
    expect(r.blocks[0]).toMatchObject({ text: "a\nb\n\nc" })
  })

  it("is not a list", () => {
    expect(issuesOf("nope")[0].field).toBe("blocks")
    expect(issuesOf(null)[0].field).toBe("blocks")
    expect(issuesOf([42])[0]).toMatchObject({ blockId: null })
  })

  it("allows 40 blocks and refuses 41", () => {
    const many = (n: number) => Array.from({ length: n }, (_, i) => ({ id: id(i + 1), type: "divider" }))
    expect(parseBlocks(many(40), ctx).ok).toBe(true)
    expect(issuesOf(many(41))[0]).toMatchObject({ field: "blocks", blockId: null })
  })

  it("refuses repeated or malformed ids", () => {
    const dup = issuesOf([{ id: id(1), type: "divider" }, { id: id(1), type: "divider" }])
    expect(dup[0]).toMatchObject({ blockId: id(1), field: "id" })
    expect(issuesOf([{ id: "not-a-uuid", type: "divider" }])[0]).toMatchObject({ blockId: "not-a-uuid", field: "id" })
  })

  it("refuses an unknown kind", () => {
    const i = issuesOf([{ id: id(1), type: "script", text: "x" }])[0]
    expect(i).toMatchObject({ blockId: id(1), field: "type" })
    expect(i.message).toBe("That kind of block is not available.")
  })

  it("caps lengths", () => {
    expect(issuesOf([{ id: id(1), type: "text", text: "x".repeat(10001) }])[0]).toMatchObject({ blockId: id(1), field: "text" })
    expect(issuesOf([{ id: id(1), type: "heading", text: "x".repeat(201) }])[0].field).toBe("text")
    expect(issuesOf([{ id: id(1), type: "button", label: "x".repeat(61), href: "https://a.org" }])[0].field).toBe("label")
    expect(issuesOf([{ id: id(1), type: "greeting", salutation: "Hi", fallback: "x".repeat(41) }])[0].field).toBe("fallback")
    expect(issuesOf([{ id: id(1), type: "button", label: "Go", href: "https://a.org/" + "x".repeat(2000) }])[0].field).toBe("href")
  })

  it("greeting needs a known word and a fallback to send", () => {
    expect(issuesOf([{ id: id(1), type: "greeting", salutation: "Yo", fallback: "Friend" }])[0].field).toBe("salutation")
    expect(issuesOf([{ id: id(1), type: "greeting", salutation: "Hi", fallback: "  " }])[0].field).toBe("fallback")
  })

  it("picture needs a description and one of the organisation's own files", () => {
    expect(issuesOf([{ ...good[3], alt: "  " }])[0]).toMatchObject({
      field: "alt",
      message: "Add a description for people who cannot see the picture.",
    })
    for (const url of [
      "https://evil.test/a.png",
      ctx.imageBase + "../" + FILE,
      ctx.imageBase + "sub/" + FILE,
      ctx.imageBase + FILE + "?x=1",
      ctx.imageBase + "short.png",
      ctx.imageBase + "a".repeat(32) + ".svg",
      ctx.imageBase + "A".repeat(32) + ".png",
      "data:image/png;base64,AAAA",
      "javascript:alert(1)",
      "",
    ]) {
      expect(issuesOf([{ ...good[3], url }])[0].field, url).toBe("url")
    }
    for (const ext of ["png", "jpg", "jpeg", "webp", "gif"]) {
      expect(parseBlocks([{ ...good[3], url: `${ctx.imageBase}${"b".repeat(16)}.${ext}` }], ctx).ok).toBe(true)
    }
  })

  it("picture link and size", () => {
    expect(issuesOf([{ ...good[3], href: "javascript:alert(1)" }])[0]).toMatchObject({
      field: "href",
      message: "That link needs to start with https://",
    })
    expect(parseBlocks([{ ...good[3], href: "https://example.org/x" }], ctx).ok).toBe(true)
    expect(parseBlocks([{ ...good[3], href: "" }], ctx).ok).toBe(true)
    expect(issuesOf([{ ...good[3], width: 0 }])[0].field).toBe("width")
    expect(issuesOf([{ ...good[3], width: 10001 }])[0].field).toBe("width")
    expect(issuesOf([{ ...good[3], height: 1.5 }])[0].field).toBe("height")
    const r = parseBlocks([{ id: id(4), type: "image", url: ctx.imageBase + FILE, alt: "x" }], ctx)
    if (!r.ok) throw new Error("x")
    expect(r.blocks[0]).toMatchObject({ href: null, width: null, height: null })
  })

  it("video must be a YouTube link", () => {
    expect(issuesOf([{ id: id(5), type: "video", url: "https://vimeo.com/1", label: "Go" }])[0]).toMatchObject({
      field: "url",
      message: "That is not a YouTube link.",
    })
    expect(issuesOf([{ id: id(5), type: "video", url: YT, label: "" }])[0].field).toBe("label")
  })

  it("button needs a safe link and a label", () => {
    for (const href of ["javascript:alert(1)", "data:text/html,x", "//evil.test", "example.org", "mailto:a@b.org?cc=x@y.org", ""]) {
      expect(issuesOf([{ id: id(6), type: "button", label: "Go", href }])[0].field, href).toBe("href")
    }
    expect(parseBlocks([{ id: id(6), type: "button", label: "Write", href: "mailto:a@example.org" }], ctx).ok).toBe(true)
    expect(issuesOf([{ id: id(6), type: "button", label: " ", href: "https://a.org" }])[0].field).toBe("label")
  })

  it("draft mode allows empty and half-typed fields but nothing malformed", () => {
    const half: unknown[] = [
      { id: id(1), type: "greeting", salutation: "Hi", fallback: "" },
      { id: id(2), type: "heading", text: "" },
      { id: id(3), type: "text", text: "" },
      { id: id(4), type: "image", url: "", alt: "", href: null, width: null, height: null },
      { id: id(5), type: "video", url: "", label: "" },
      { id: id(6), type: "button", label: "", href: "" },
    ]
    expect(parseBlocks(half, ctx, { mode: "draft" }).ok).toBe(true)
    expect(parseBlocks(half, ctx).ok).toBe(false)
    // Half-typed links and video addresses are kept in a draft, and refused only when sending.
    const typing: unknown[] = [
      { id: id(4), type: "image", url: "", alt: "", href: "www.exa", width: null, height: null },
      { id: id(5), type: "video", url: "https://youtu", label: "Watch" },
      { id: id(6), type: "button", label: "Give", href: "javascript:x" },
    ]
    const kept = parseBlocks(typing, ctx, { mode: "draft" })
    expect(kept.ok).toBe(true)
    if (kept.ok) expect(kept.blocks[0]).toMatchObject({ href: "www.exa" })
    expect(issuesOf(typing).map((i) => i.field).sort()).toEqual(expect.arrayContaining(["href", "url"]))
    expect(issuesOf([{ id: id(6), type: "button", label: "", href: "x".repeat(2001) }], "draft")[0].field).toBe("href")
    // A picture's address is never typed, so it is checked in a draft too.
    expect(
      issuesOf([{ id: id(4), type: "image", url: "https://elsewhere.example/x.png", alt: "", href: null, width: null, height: null }], "draft")[0].field,
    ).toBe("url")
    expect(issuesOf([{ id: id(1), type: "text", text: "x".repeat(10001) }], "draft")[0].field).toBe("text")
    expect(issuesOf([{ id: id(1), type: "heading", text: 5 }], "draft")[0].field).toBe("text")
    expect(issuesOf([{ id: "x", type: "divider" }], "draft")[0].field).toBe("id")
  })
})

describe("parseAudience", () => {
  const ok = (raw: unknown) => {
    const r = parseAudience(raw)
    if (!r.ok) throw new Error("expected ok")
    return r.audience
  }
  const U1 = "11111111-1111-4111-8111-111111111111"
  const U2 = "22222222-2222-4222-8222-222222222222"

  it("accepts every group", () => {
    for (const group of [
      null,
      { kind: "everyone" },
      { kind: "gave_between", from: "2026-11-01", to: "2026-11-30" },
      { kind: "gave_between", from: "2026-11-04", to: "2026-11-04" },
      { kind: "tag", tagId: U1 },
      { kind: "owner", userId: U1 },
      { kind: "gave_last_year_not_this" },
      { kind: "major_gifts" },
      { kind: "report", reportId: U1 },
    ]) {
      expect(ok({ group, excludedDonorIds: [], extraEmails: [] }).group).toEqual(group)
    }
  })

  it("refuses a bad group", () => {
    for (const group of [
      { kind: "tag", tagId: "nope" },
      { kind: "tag" },
      { kind: "everything" },
      { kind: "gave_between", from: "2026-11-30", to: "2026-11-01" },
      { kind: "gave_between", from: "2026-02-30", to: "2026-03-01" },
      { kind: "gave_between", from: "11/01/2026", to: "2026-11-30" },
      "everyone",
    ]) {
      expect(parseAudience({ group, excludedDonorIds: [], extraEmails: [] }).ok, JSON.stringify(group)).toBe(false)
    }
    expect(parseAudience(null).ok).toBe(false)
    expect(parseAudience("x").ok).toBe(false)
  })

  it("strips unknown keys", () => {
    expect(ok({ group: { kind: "major_gifts", evil: 1 }, excludedDonorIds: [], extraEmails: [], more: 2 })).toEqual({
      group: { kind: "major_gifts" },
      excludedDonorIds: [],
      extraEmails: [],
    })
  })

  it("checks excluded ids", () => {
    expect(ok({ group: null, excludedDonorIds: [U1, U2, U1], extraEmails: [] }).excludedDonorIds).toEqual([U1, U2])
    expect(parseAudience({ group: null, excludedDonorIds: ["x"], extraEmails: [] }).ok).toBe(false)
    const many = Array.from({ length: 5001 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`)
    expect(parseAudience({ group: null, excludedDonorIds: many, extraEmails: [] }).ok).toBe(false)
    expect(parseAudience({ group: null, excludedDonorIds: many.slice(0, 5000), extraEmails: [] }).ok).toBe(true)
  })

  it("keeps only valid, unique typed addresses, at most twenty", () => {
    expect(ok({ group: null, excludedDonorIds: [], extraEmails: [" a@x.org ", "bad", "A@x.org", "b@x.org\r\nBcc: z@z.org", "c@x.org"] }).extraEmails).toEqual([
      "a@x.org",
      "c@x.org",
    ])
    const twenty = Array.from({ length: 20 }, (_, i) => `p${i}@x.org`)
    expect(ok({ group: null, excludedDonorIds: [], extraEmails: twenty }).extraEmails).toHaveLength(20)
    expect(parseAudience({ group: null, excludedDonorIds: [], extraEmails: [...twenty, "p20@x.org"] }).ok).toBe(false)
    expect(parseAudience({ group: null, excludedDonorIds: [], extraEmails: [5] }).ok).toBe(false)
  })
})

describe("parseContent", () => {
  const audience = { group: { kind: "everyone" }, excludedDonorIds: [], extraEmails: [] }
  const raw = { subject: "  Hello\r\n there\t friend  ", look: "branded", fromStyle: "person", blocks: good, audience }

  it("accepts and cleans the subject", () => {
    const r = parseContent(raw, ctx)
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.content.subject).toBe("Hello there friend")
      expect(r.content.blocks).toEqual(good)
      expect(r.content.audience.group).toEqual({ kind: "everyone" })
    }
  })

  it("never lets a new line into the subject", () => {
    const r = parseContent({ ...raw, subject: "A\nBcc: x@y.org\r\n\r\nB\u2028C" }, ctx)
    if (!r.ok) throw new Error("x")
    expect(r.content.subject).not.toMatch(/[\r\n\u2028]/)
    expect(r.content.subject).toBe("A Bcc: x@y.org B C")
  })

  it("caps the subject", () => {
    expect(parseContent({ ...raw, subject: "x".repeat(150) }, ctx).ok).toBe(true)
    const r = parseContent({ ...raw, subject: "x".repeat(151) }, ctx)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.issues[0]).toMatchObject({ blockId: null, field: "subject" })
  })

  it("needs a subject only to send", () => {
    expect(parseContent({ ...raw, subject: " " }, ctx).ok).toBe(false)
    expect(parseContent({ ...raw, subject: " " }, ctx, { mode: "draft" }).ok).toBe(true)
  })

  it("refuses a bad look, style or audience", () => {
    expect(parseContent({ ...raw, look: "fancy" }, ctx).ok).toBe(false)
    expect(parseContent({ ...raw, fromStyle: "x" }, ctx).ok).toBe(false)
    const r = parseContent({ ...raw, audience: { group: { kind: "tag", tagId: "x" }, excludedDonorIds: [], extraEmails: [] } }, ctx)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.issues[0].field).toBe("audience")
    expect(parseContent(null, ctx).ok).toBe(false)
  })

  it("points block problems at the block", () => {
    const r = parseContent({ ...raw, blocks: [{ id: id(6), type: "button", label: "Go", href: "javascript:x" }] }, ctx)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.issues[0]).toMatchObject({ blockId: id(6), field: "href", message: "That link needs to start with https://" })
  })

  it("starts an empty audience when none is given", () => {
    const { audience: _a, ...rest } = raw
    void _a
    const r = parseContent(rest, ctx)
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.content.audience).toEqual({ group: null, excludedDonorIds: [], extraEmails: [] })
  })
})

describe("editing helpers", () => {
  it("makes starting blocks", () => {
    expect(newBlock("greeting", id(1))).toEqual({ id: id(1), type: "greeting", salutation: "Hi", fallback: "Friend" })
    expect(newBlock("button", id(2), { givingUrl: "https://example.org/give" })).toEqual({
      id: id(2),
      type: "button",
      label: "Give now",
      href: "https://example.org/give",
    })
    expect(newBlock("button", id(2))).toMatchObject({ label: "Give now", href: "" })
    expect(newBlock("video", id(3))).toEqual({ id: id(3), type: "video", url: "", label: "Watch the video" })
    expect(newBlock("image", id(4))).toEqual({ id: id(4), type: "image", url: "", alt: "", href: null, width: null, height: null })
    expect(newBlock("text", id(5))).toEqual({ id: id(5), type: "text", text: "" })
    expect(newBlock("heading", id(6))).toEqual({ id: id(6), type: "heading", text: "" })
    expect(newBlock("divider", id(7))).toEqual({ id: id(7), type: "divider" })
  })

  it("moves blocks and stops at the ends", () => {
    const ids = (b: Block[]) => b.map((x) => x.id)
    const three = [newBlock("text", "a"), newBlock("text", "b"), newBlock("text", "c")]
    expect(ids(moveBlock(three, "b", "up"))).toEqual(["b", "a", "c"])
    expect(ids(moveBlock(three, "b", "down"))).toEqual(["a", "c", "b"])
    expect(ids(moveBlock(three, "a", "up"))).toEqual(["a", "b", "c"])
    expect(ids(moveBlock(three, "c", "down"))).toEqual(["a", "b", "c"])
    expect(ids(moveBlock(three, "zzz", "down"))).toEqual(["a", "b", "c"])
    expect(ids(three)).toEqual(["a", "b", "c"])
  })

  it("removes and updates", () => {
    const three = [newBlock("text", "a"), newBlock("heading", "b")]
    expect(removeBlock(three, "a").map((x) => x.id)).toEqual(["b"])
    expect(removeBlock(three, "zzz")).toHaveLength(2)
    const updated = updateBlock(three, "b", { text: "New" })
    expect(updated[1]).toEqual({ id: "b", type: "heading", text: "New" })
    expect(three[1]).toEqual({ id: "b", type: "heading", text: "" })
    // @ts-expect-error a patch cannot change the type
    updateBlock(three, "b", { type: "text" })
    // @ts-expect-error a patch cannot change the id
    updateBlock(three, "b", { id: "x" })
  })

  it("knows what counts as content", () => {
    expect(blockHasContent(newBlock("greeting", "a"))).toBe(false)
    expect(blockHasContent(newBlock("divider", "a"))).toBe(false)
    expect(blockHasContent({ id: "a", type: "text", text: " \n " })).toBe(false)
    expect(blockHasContent({ id: "a", type: "text", text: "Hi" })).toBe(true)
    expect(blockHasContent({ id: "a", type: "heading", text: "  " })).toBe(false)
    expect(blockHasContent({ id: "a", type: "heading", text: "T" })).toBe(true)
    expect(blockHasContent(newBlock("image", "a"))).toBe(false)
    expect(blockHasContent({ ...(newBlock("image", "a") as Block), url: "https://x.org/a.png" } as Block)).toBe(true)
    expect(blockHasContent(newBlock("video", "a"))).toBe(false)
    expect(blockHasContent({ id: "a", type: "video", url: YT, label: "Go" })).toBe(true)
    expect(blockHasContent({ id: "a", type: "button", label: "Go", href: "" })).toBe(false)
    expect(blockHasContent({ id: "a", type: "button", label: "", href: "https://a.org" })).toBe(false)
    expect(blockHasContent({ id: "a", type: "button", label: "Go", href: "https://a.org" })).toBe(true)
  })
})

describe("sendProblems", () => {
  const content = (patch: Partial<MailingContent> = {}): MailingContent => ({
    subject: "Hello",
    look: "branded",
    fromStyle: "person",
    blocks: [{ id: "a", type: "text", text: "Hi" }],
    audience: { group: { kind: "everyone" }, excludedDonorIds: [], extraEmails: [] },
    ...patch,
  })
  const fine = { count: 10, hasSender: true, overCap: false }

  it("has none when ready", () => {
    expect(sendProblems(content(), fine)).toEqual([])
  })
  it("lists every reason in order", () => {
    const empty = content({ subject: " ", blocks: [newBlock("greeting", "g")], audience: { group: null, excludedDonorIds: [], extraEmails: [] } })
    expect(sendProblems(empty, { count: null, hasSender: false, overCap: false })).toEqual([
      "Fill in the sending details.",
      "Choose who it goes to.",
      "Add a subject.",
      "Write something in the email.",
    ])
  })
  it("treats typed addresses as a group of their own", () => {
    const onlyExtra = content({ audience: { group: null, excludedDonorIds: [], extraEmails: ["a@x.org"] } })
    expect(sendProblems(onlyExtra, fine)).toEqual([])
  })
  it("says when nobody can be sent to, and waits while loading", () => {
    expect(sendProblems(content(), { ...fine, count: 0 })).toEqual(["Nobody in this group can be sent to."])
    expect(sendProblems(content(), { ...fine, count: null })).toEqual([])
    expect(sendProblems(content(), { ...fine, overCap: true })).toEqual(["This group is too large for one email."])
  })
})

describe("greetingLine", () => {
  const g: GreetingBlock = { id: "a", type: "greeting", salutation: "Hi", fallback: "Friend" }
  it("uses the first name or the fallback", () => {
    expect(greetingLine(g, "Maria")).toBe("Hi Maria,")
    expect(greetingLine(g, "  Maria ")).toBe("Hi Maria,")
    expect(greetingLine(g, null)).toBe("Hi Friend,")
    expect(greetingLine(g, "   ")).toBe("Hi Friend,")
    expect(greetingLine({ ...g, salutation: "Dear" }, "Maria")).toBe("Dear Maria,")
  })
})
