"use client"

import * as React from "react"
import { ArrowDown, ArrowUp, Trash2 } from "lucide-react"

import { ImageUpload } from "@/components/v2/mailings/image-upload"
import { BTN_ICON, INPUT, TextField } from "@/components/v2/mailings/shared"
import { greetingLine, type updateBlock } from "@/lib/mailings/blocks"
import type { Block, BlockType, Salutation } from "@/lib/mailings/types"
import { SALUTATIONS } from "@/lib/mailings/types"

export type BlockPatch = Parameters<typeof updateBlock>[2]

const KIND_LABEL: Record<BlockType, string> = {
  greeting: "Greeting",
  heading: "Heading",
  text: "Text",
  image: "Picture",
  video: "Video",
  button: "Button",
  divider: "Divider",
}

export const fieldId = (blockId: string, field: string) => `b-${blockId}-${field}`

interface BlockEditorProps {
  block: Block
  index: number
  total: number
  /** The message for a field, once it is due (after leaving it, or after Send was pressed). */
  message: (field: string) => string | null
  touch: (field: string) => void
  onChange: (patch: BlockPatch) => void
  onMove: (direction: "up" | "down") => void
  onRemove: () => void
}

/** One block: a hairline box with its kind, its fields and Move up, Move down and Remove. */
export function BlockEditor({ block, index, total, message, touch, onChange, onMove, onRemove }: BlockEditorProps) {
  const kind = KIND_LABEL[block.type]
  const where = `${kind.toLowerCase()}, block ${index + 1} of ${total}`
  const f = (field: string) => fieldId(block.id, field)

  return (
    <li
      id={`block-${block.id}`}
      className="flex min-w-0 flex-col gap-4 rounded-xl border border-border p-4"
      data-testid="block"
      data-block-type={block.type}
    >
      <div className="flex items-center justify-between gap-2">
        <h3 className="m-0 text-sm leading-5 font-semibold text-ink-2">{kind}</h3>
        <div className="flex gap-2">
          <button
            type="button"
            id={`block-${block.id}-up`}
            className={BTN_ICON}
            aria-disabled={index === 0 ? true : undefined}
            onClick={() => onMove("up")}
          >
            <ArrowUp aria-hidden="true" className="size-[18px]" strokeWidth={1.75} />
            <span className="sr-only">Move up ({where})</span>
          </button>
          <button
            type="button"
            id={`block-${block.id}-down`}
            className={BTN_ICON}
            aria-disabled={index === total - 1 ? true : undefined}
            onClick={() => onMove("down")}
          >
            <ArrowDown aria-hidden="true" className="size-[18px]" strokeWidth={1.75} />
            <span className="sr-only">Move down ({where})</span>
          </button>
          <button type="button" className={BTN_ICON} onClick={onRemove}>
            <Trash2 aria-hidden="true" className="size-[18px]" strokeWidth={1.75} />
            <span className="sr-only">Remove ({where})</span>
          </button>
        </div>
      </div>

      {block.type === "greeting" && (
        <>
          <div className="flex min-w-0 flex-col gap-2">
            <label htmlFor={f("salutation")} className="font-semibold text-ink">
              Greeting word
            </label>
            <select
              id={f("salutation")}
              value={block.salutation}
              onChange={(e) => onChange({ salutation: e.target.value as Salutation })}
              className={INPUT}
            >
              {SALUTATIONS.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
          <TextField
            id={f("fallback")}
            label="Word to use when there is no first name"
            value={block.fallback}
            onChange={(fallback) => onChange({ fallback })}
            onBlur={() => touch("fallback")}
            error={message("fallback")}
          />
          <p className="m-0 text-ink-2">Example: {greetingLine(block, "Maria")}</p>
        </>
      )}

      {block.type === "heading" && (
        <TextField
          id={f("text")}
          label="Heading"
          value={block.text}
          onChange={(text) => onChange({ text })}
          onBlur={() => touch("text")}
          error={message("text")}
        />
      )}

      {block.type === "text" && (
        <TextField
          id={f("text")}
          label="Text"
          value={block.text}
          onChange={(text) => onChange({ text })}
          onBlur={() => touch("text")}
          error={message("text")}
          multiline
          rows={6}
          hint="A blank line starts a new paragraph. A web address you type becomes a link."
        />
      )}

      {block.type === "image" && (
        <>
          <ImageUpload
            block={block}
            buttonId={f("url")}
            error={message("url")}
            onBlur={() => touch("url")}
            onUploaded={(patch) => onChange(patch)}
          />
          <TextField
            id={f("alt")}
            label="Description, for people who cannot see the picture"
            value={block.alt}
            onChange={(alt) => onChange({ alt })}
            onBlur={() => touch("alt")}
            error={message("alt")}
          />
          <TextField
            id={f("href")}
            label="Link when the picture is clicked"
            optional
            type="url"
            value={block.href ?? ""}
            onChange={(href) => onChange({ href })}
            onBlur={() => touch("href")}
            error={message("href")}
          />
        </>
      )}

      {block.type === "video" && (
        <>
          <TextField
            id={f("url")}
            label="YouTube link"
            type="url"
            value={block.url}
            onChange={(url) => onChange({ url })}
            onBlur={() => touch("url")}
            error={message("url")}
          />
          <TextField
            id={f("label")}
            label="Words on the button"
            value={block.label}
            onChange={(label) => onChange({ label })}
            onBlur={() => touch("label")}
            error={message("label")}
          />
          <p className="m-0 text-sm leading-5 text-ink-2">
            No mail program plays video inside an email, so people get the cover picture and a button.
          </p>
        </>
      )}

      {block.type === "button" && (
        <>
          <TextField
            id={f("label")}
            label="Words on the button"
            value={block.label}
            onChange={(label) => onChange({ label })}
            onBlur={() => touch("label")}
            error={message("label")}
          />
          <TextField
            id={f("href")}
            label="Link"
            type="url"
            value={block.href}
            onChange={(href) => onChange({ href })}
            onBlur={() => touch("href")}
            error={message("href")}
          />
        </>
      )}

      {block.type === "divider" && <p className="m-0 text-ink-2">A thin line across the email.</p>}
    </li>
  )
}
