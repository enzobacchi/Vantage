/**
 * Checking and editing the blocks of an email and the rest of its content.
 * Everything a draft holds passes through `parseContent` on the server before
 * it is saved or sent; the same schema gives the messages beside the fields.
 * Pure.
 */

import { z } from "zod"

import { isIsoDate } from "./audience"
import {
  MAX_ALT,
  MAX_BLOCKS,
  MAX_EXTRA_EMAILS,
  MAX_FALLBACK,
  MAX_HEADING,
  MAX_LABEL,
  MAX_RECIPIENTS_PER_MAILING,
  MAX_SUBJECT,
  MAX_TEXT,
  MAX_URL,
} from "./caps"
import { normaliseEmail, safeHref } from "./links"
import type {
  Audience,
  AudienceGroup,
  Block,
  BlockType,
  DividerBlock,
  GreetingBlock,
  MailingContent,
} from "./types"
import { EMPTY_AUDIENCE, FROM_STYLES, LOOKS, SALUTATIONS } from "./types"
import { youtubeId } from "./youtube"

export interface BlockContext {
  /** The only prefix a picture's address may start with; ends with "/". */
  imageBase: string
}

export interface BlockIssue {
  /** The block the problem is in; null for the email as a whole. */
  blockId: string | null
  field: string
  message: string
}

export type ParseMode = "draft" | "send"

const LINK_MESSAGE = "That link needs to start with https://"
const IMAGE_FILE = /^[a-f0-9]{16,64}\.(png|jpg|jpeg|webp|gif)$/

const grouped = (n: number): string => n.toLocaleString("en-US")
const tooLong = (max: number): string => `That is too long. ${grouped(max)} characters at most.`
const custom = (ctx: z.RefinementCtx, message: string): void => ctx.addIssue({ code: z.ZodIssueCode.custom, message })

interface TextRules {
  max: number
  /** The sentence beside the field when it is empty and the email is being sent. */
  required: string
  /** Keep inner new lines (a text block's body). */
  keepLines?: boolean
  /** A problem with a non-empty value, or null. */
  check?: (value: string) => string | null
  /**
   * The check is about what was typed (a link, a YouTube address), so a draft
   * keeps a half-typed value and only sending refuses it. Without this a save
   * fails while someone is still typing "www.exa…" and everything else typed
   * since the last save is at risk. Nothing unchecked reaches an email:
   * `render.ts` checks every address again and leaves out what fails.
   */
  sendOnly?: boolean
}

/** A trimmed string; empty is fine in a draft; a non-empty one must pass (see `sendOnly`). */
function textField(mode: ParseMode, rules: TextRules) {
  return z
    .string({ invalid_type_error: "That needs to be text.", required_error: rules.required })
    .transform((s) => (rules.keepLines ? s.replace(/\r\n?/g, "\n").trim() : s.replace(/[\r\n\t]+/g, " ").trim()))
    .superRefine((s, ctx) => {
      if (s === "") {
        if (mode === "send") custom(ctx, rules.required)
        return
      }
      if (s.length > rules.max) return custom(ctx, tooLong(rules.max))
      if (rules.sendOnly && mode === "draft") return
      const problem = rules.check?.(s)
      if (problem) custom(ctx, problem)
    })
}

const linkCheck = (s: string): string | null => (safeHref(s) === null ? LINK_MESSAGE : null)

/** A link that may be left empty at any time (stored as null); a draft keeps a half-typed one. */
const optionalLink = (mode: ParseMode) =>
  z
    .string({ invalid_type_error: "That needs to be text." })
    .nullish()
    .transform((v, ctx) => {
      const s = (v ?? "").replace(/[\r\n\t]+/g, " ").trim()
      if (s === "") return null
      if (s.length > MAX_URL) {
        custom(ctx, tooLong(MAX_URL))
        return z.NEVER
      }
      if (mode === "send" && safeHref(s) === null) {
        custom(ctx, LINK_MESSAGE)
        return z.NEVER
      }
      return s
    })

const pixels = z
  .number({ invalid_type_error: "The picture's size must be a number." })
  .int("The picture's size must be a whole number of pixels.")
  .min(1, "The picture's size must be at least 1 pixel.")
  .max(10000, "The picture's size must be 10,000 pixels at most.")
  .nullish()
  .transform((v) => v ?? null)

function blockSchema(ctx: BlockContext, mode: ParseMode) {
  const id = z
    .string({ invalid_type_error: "Something went wrong with this block. Remove it and add it again.", required_error: "Something went wrong with this block. Remove it and add it again." })
    .uuid("Something went wrong with this block. Remove it and add it again.")
  const imageUrlCheck = (s: string): string | null =>
    s.startsWith(ctx.imageBase) && IMAGE_FILE.test(s.slice(ctx.imageBase.length))
      ? null
      : "That picture is not available. Choose the file again."

  return z.discriminatedUnion("type", [
    z.object({
      id,
      type: z.literal("greeting"),
      salutation: z.enum(SALUTATIONS, { errorMap: () => ({ message: "Choose Hi, Hello or Dear." }) }),
      fallback: textField(mode, { max: MAX_FALLBACK, required: "Add a word to use when there is no first name." }),
    }),
    z.object({
      id,
      type: z.literal("heading"),
      text: textField(mode, { max: MAX_HEADING, required: "Write the heading." }),
    }),
    z.object({
      id,
      type: z.literal("text"),
      text: textField(mode, { max: MAX_TEXT, required: "Write something here.", keepLines: true }),
    }),
    z.object({
      id,
      type: z.literal("image"),
      url: textField(mode, { max: MAX_URL, required: "Choose a picture.", check: imageUrlCheck }),
      alt: textField(mode, { max: MAX_ALT, required: "Add a description for people who cannot see the picture." }),
      href: optionalLink(mode),
      width: pixels,
      height: pixels,
    }),
    z.object({
      id,
      type: z.literal("video"),
      url: textField(mode, {
        max: MAX_URL,
        required: "Add a YouTube link.",
        check: (s) => (youtubeId(s) === null ? "That is not a YouTube link." : null),
        sendOnly: true,
      }),
      label: textField(mode, { max: MAX_LABEL, required: "Add the words for the button." }),
    }),
    z.object({
      id,
      type: z.literal("button"),
      label: textField(mode, { max: MAX_LABEL, required: "Add the words for the button." }),
      href: textField(mode, { max: MAX_URL, required: "Add a link for the button.", check: linkCheck, sendOnly: true }),
    }),
    z.object({ id, type: z.literal("divider") }),
  ])
}

function blocksSchema(ctx: BlockContext, mode: ParseMode) {
  return z
    .array(blockSchema(ctx, mode), { invalid_type_error: "The blocks need to be a list." })
    .max(MAX_BLOCKS, `An email can have ${MAX_BLOCKS} blocks at most.`)
    .superRefine((blocks, rc) => {
      const seen = new Set<string>()
      blocks.forEach((b, i) => {
        if (seen.has(b.id)) rc.addIssue({ code: z.ZodIssueCode.custom, path: [i, "id"], message: "Two blocks share an id." })
        seen.add(b.id)
      })
    })
}

function toIssues(error: z.ZodError, raw: unknown): BlockIssue[] {
  const rawBlocks =
    raw !== null && typeof raw === "object" && Array.isArray((raw as { blocks?: unknown }).blocks)
      ? ((raw as { blocks: unknown[] }).blocks)
      : []
  return error.issues.map((issue) => {
    const [head, index, ...rest] = issue.path
    const message = issue.code === "invalid_union_discriminator" ? "That kind of block is not available." : issue.message
    if (head === "blocks" && typeof index === "number") {
      const entry = rawBlocks[index]
      const entryId = entry !== null && typeof entry === "object" ? (entry as { id?: unknown }).id : undefined
      return { blockId: typeof entryId === "string" ? entryId : null, field: rest.join(".") || "block", message }
    }
    return { blockId: null, field: issue.path.join(".") || "content", message }
  })
}

export function parseBlocks(
  raw: unknown,
  ctx: BlockContext,
  opts?: { mode?: ParseMode },
): { ok: true; blocks: Block[] } | { ok: false; issues: BlockIssue[] } {
  const wrapped = { blocks: raw }
  const r = z.object({ blocks: blocksSchema(ctx, opts?.mode ?? "send") }).safeParse(wrapped)
  return r.success ? { ok: true, blocks: r.data.blocks as Block[] } : { ok: false, issues: toIssues(r.error, wrapped) }
}

// ── Audience ────────────────────────────────────────────────────────────────

const uuid = z.string().uuid()
const isoDate = z.string().refine(isIsoDate, "That is not a date.")

const groupSchema = z
  .discriminatedUnion("kind", [
    z.object({ kind: z.literal("everyone") }),
    z.object({ kind: z.literal("gave_between"), from: isoDate, to: isoDate }),
    z.object({ kind: z.literal("tag"), tagId: uuid }),
    z.object({ kind: z.literal("owner"), userId: uuid }),
    z.object({ kind: z.literal("gave_last_year_not_this") }),
    z.object({ kind: z.literal("major_gifts") }),
    z.object({ kind: z.literal("report"), reportId: uuid }),
  ])
  .refine((g) => g.kind !== "gave_between" || g.from <= g.to, "The first date must not be after the last.")

const audienceSchema = z.object({
  group: groupSchema.nullish().transform((g): AudienceGroup | null => g ?? null),
  excludedDonorIds: z
    .array(uuid)
    .max(MAX_RECIPIENTS_PER_MAILING)
    .default([])
    .transform((ids) => Array.from(new Set(ids))),
  extraEmails: z
    .array(z.string())
    .default([])
    .transform((list) => {
      const seen = new Set<string>()
      const kept: string[] = []
      for (const raw of list) {
        const n = normaliseEmail(raw)
        if (n && !seen.has(n.key)) {
          seen.add(n.key)
          kept.push(n.email)
        }
      }
      return kept
    })
    .pipe(z.array(z.string()).max(MAX_EXTRA_EMAILS)),
})

export function parseAudience(raw: unknown): { ok: true; audience: Audience } | { ok: false } {
  const r = audienceSchema.safeParse(raw)
  return r.success ? { ok: true, audience: r.data } : { ok: false }
}

// ── Whole content ───────────────────────────────────────────────────────────

export function parseContent(
  raw: unknown,
  ctx: BlockContext,
  opts?: { mode?: ParseMode },
): { ok: true; content: MailingContent } | { ok: false; issues: BlockIssue[] } {
  const mode = opts?.mode ?? "send"
  const subject = z
    .string({ invalid_type_error: "That needs to be text.", required_error: "Add a subject." })
    .transform((s) => s.replace(/\s*[\u0000-\u001f\u007f\u2028\u2029]+\s*/g, " ").trim())
    .superRefine((s, rc) => {
      if (s === "") {
        if (mode === "send") custom(rc, "Add a subject.")
        return
      }
      if (s.length > MAX_SUBJECT) custom(rc, `The subject can be ${MAX_SUBJECT} characters at most.`)
    })
  const audience = z.unknown().transform((v, rc) => {
    const r = parseAudience(v === undefined ? EMPTY_AUDIENCE : v)
    if (!r.ok) {
      custom(rc, "Choose who it goes to again.")
      return z.NEVER
    }
    return r.audience
  })
  const schema = z.object({
    subject,
    look: z.enum(LOOKS, { errorMap: () => ({ message: "Choose a look." }) }),
    fromStyle: z.enum(FROM_STYLES, { errorMap: () => ({ message: "Choose who it is from." }) }),
    blocks: blocksSchema(ctx, mode),
    audience,
  })
  const r = schema.safeParse(raw)
  if (!r.success) return { ok: false, issues: toIssues(r.error, raw) }
  const { subject: s, look, fromStyle, blocks, audience: a } = r.data
  return { ok: true, content: { subject: s, look, fromStyle, blocks: blocks as Block[], audience: a } }
}

// ── Editing ─────────────────────────────────────────────────────────────────

export function newBlock(type: BlockType, id: string, defaults?: { givingUrl?: string | null }): Block {
  switch (type) {
    case "greeting":
      return { id, type, salutation: "Hi", fallback: "Friend" }
    case "heading":
      return { id, type, text: "" }
    case "text":
      return { id, type, text: "" }
    case "image":
      return { id, type, url: "", alt: "", href: null, width: null, height: null }
    case "video":
      return { id, type, url: "", label: "Watch the video" }
    case "button":
      return { id, type, label: "Give now", href: defaults?.givingUrl ?? "" }
    case "divider":
      return { id, type }
  }
}

export function moveBlock(blocks: Block[], id: string, direction: "up" | "down"): Block[] {
  const from = blocks.findIndex((b) => b.id === id)
  const to = direction === "up" ? from - 1 : from + 1
  if (from < 0 || to < 0 || to >= blocks.length) return blocks.slice()
  const next = blocks.slice()
  const [moved] = next.splice(from, 1)
  next.splice(to, 0, moved)
  return next
}

export function removeBlock(blocks: Block[], id: string): Block[] {
  return blocks.filter((b) => b.id !== id)
}

type PatchOf<B> = B extends Block ? Partial<Omit<B, "type" | "id">> & { type?: never; id?: never } : never

/** Changes fields of one block; the patch cannot change its `type` or `id`. */
export function updateBlock(blocks: Block[], id: string, patch: PatchOf<Exclude<Block, DividerBlock>>): Block[] {
  return blocks.map((b) => (b.id === id ? ({ ...b, ...patch, type: b.type, id: b.id } as Block) : b))
}

export function blockHasContent(block: Block): boolean {
  switch (block.type) {
    case "greeting":
    case "divider":
      return false
    case "heading":
    case "text":
      return block.text.trim() !== ""
    case "image":
    case "video":
      return block.url.trim() !== ""
    case "button":
      return block.label.trim() !== "" && block.href.trim() !== ""
  }
}

/** Why the send button is disabled, in the order they are shown. */
export function sendProblems(
  content: MailingContent,
  extra: { count: number | null; hasSender: boolean; overCap: boolean },
): string[] {
  const problems: string[] = []
  if (!extra.hasSender) problems.push("Fill in the sending details.")
  if (content.audience.group === null && content.audience.extraEmails.length === 0) problems.push("Choose who it goes to.")
  else if (extra.count === 0) problems.push("Nobody in this group can be sent to.")
  else if (extra.overCap) problems.push("This group is too large for one email.")
  if (content.subject.trim() === "") problems.push("Add a subject.")
  if (!content.blocks.some(blockHasContent)) problems.push("Write something in the email.")
  return problems
}

export function greetingLine(block: GreetingBlock, firstName: string | null): string {
  const first = firstName?.trim()
  return `${block.salutation} ${first ? first : block.fallback},`
}
