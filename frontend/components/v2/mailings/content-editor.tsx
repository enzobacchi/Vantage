"use client"

import * as React from "react"
import { Plus } from "lucide-react"

import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { BTN_SECONDARY } from "@/components/v2/home/home-utils"
import { BlockEditor, fieldId, type BlockPatch } from "@/components/v2/mailings/block-editor"
import { Segmented, TextField } from "@/components/v2/mailings/shared"
import { moveBlock, newBlock, removeBlock, updateBlock, type BlockIssue } from "@/lib/mailings/blocks"
import { MAX_BLOCKS } from "@/lib/mailings/caps"
import type { BlockType, FromStyle, Look, MailingContent, MailingEditorData } from "@/lib/mailings/types"

const ADDABLE: Array<{ type: BlockType; label: string }> = [
  { type: "greeting", label: "Greeting" },
  { type: "heading", label: "Heading" },
  { type: "text", label: "Text" },
  { type: "image", label: "Picture" },
  { type: "video", label: "Video" },
  { type: "button", label: "Button" },
  { type: "divider", label: "Divider" },
]

const FIRST_FIELD: Record<BlockType, string> = {
  greeting: "salutation",
  heading: "text",
  text: "text",
  image: "url",
  video: "url",
  button: "label",
  divider: "up",
}

export const SUBJECT_ID = "mailing-subject"
export const ADD_BLOCK_ID = "add-block"

/** Which field messages are due: the key is `blockId:field` (`_:subject` for the subject). */
export const touchKey = (blockId: string | null, field: string) => `${blockId ?? "_"}:${field}`

interface ContentEditorProps {
  content: MailingContent
  change: (fn: (content: MailingContent) => MailingContent) => void
  data: MailingEditorData
  issues: BlockIssue[]
  /** Send was pressed: every message is due. */
  submitted: boolean
  touched: ReadonlySet<string>
  touch: (key: string) => void
}

/** Section 2: the subject, the look, who it is from, the blocks and the fixed footer. */
export function ContentEditor({ content, change, data, issues, submitted, touched, touch }: ContentEditorProps) {
  const { blocks } = content
  const [announcement, setAnnouncement] = React.useState("")
  const pendingFocus = React.useRef<string | null>(null)

  // After a move, an add or a removal, put focus where the person was.
  React.useEffect(() => {
    const id = pendingFocus.current
    if (!id) return
    pendingFocus.current = null
    document.getElementById(id)?.focus()
  })

  const messageFor = (blockId: string | null, field: string): string | null => {
    if (!submitted && !touched.has(touchKey(blockId, field))) return null
    return issues.find((i) => i.blockId === blockId && i.field === field)?.message ?? null
  }

  function add(type: BlockType) {
    const id = crypto.randomUUID()
    const block = newBlock(type, id, { givingUrl: data.sender?.givingUrl ?? null })
    change((c) => ({ ...c, blocks: [...c.blocks, block] }))
    // A divider has no field of its own: its Move up button takes focus.
    pendingFocus.current = type === "divider" ? `block-${id}-up` : fieldId(id, FIRST_FIELD[type])
    setAnnouncement(`${ADDABLE.find((a) => a.type === type)?.label ?? "Block"} added. Block ${blocks.length + 1} of ${blocks.length + 1}.`)
  }

  function move(id: string, direction: "up" | "down") {
    const from = blocks.findIndex((b) => b.id === id)
    const to = direction === "up" ? from - 1 : from + 1
    if (from < 0 || to < 0 || to >= blocks.length) {
      setAnnouncement(direction === "up" ? "Already the first block." : "Already the last block.")
      return
    }
    pendingFocus.current = `block-${id}-${direction}`
    change((c) => ({ ...c, blocks: moveBlock(c.blocks, id, direction) }))
    setAnnouncement(`Moved ${direction}. Block ${to + 1} of ${blocks.length}.`)
  }

  function remove(id: string) {
    const index = blocks.findIndex((b) => b.id === id)
    change((c) => ({ ...c, blocks: removeBlock(c.blocks, id) }))
    // Focus goes to the block that took its place, or to Add a block.
    const next = blocks[index + 1] ?? blocks[index - 1]
    pendingFocus.current = next ? `block-${next.id}-up` : ADD_BLOCK_ID
    setAnnouncement(`Block removed. ${blocks.length - 1} ${blocks.length - 1 === 1 ? "block" : "blocks"} left.`)
  }

  const senderName = data.sender?.senderName ?? data.org.name
  const personLabel = data.identities?.person.fromName ?? `${data.viewer.name}, ${senderName}`
  const orgLabel = data.identities?.org.fromName ?? senderName
  const identity = data.identities?.[content.fromStyle] ?? null
  const full = blocks.length >= MAX_BLOCKS

  return (
    <div className="flex flex-col gap-6">
      <TextField
        id={SUBJECT_ID}
        label="Subject"
        value={content.subject}
        onChange={(subject) => change((c) => ({ ...c, subject }))}
        onBlur={() => touch(touchKey(null, "subject"))}
        error={messageFor(null, "subject")}
      />

      <Segmented<Look>
        legend="Look"
        name="mailing-look"
        value={content.look}
        onChange={(look) => change((c) => ({ ...c, look }))}
        options={[
          { value: "branded", label: "With your logo" },
          { value: "plain", label: "Plain, like a personal email" },
        ]}
      />

      <div className="flex flex-col gap-2">
        <Segmented<FromStyle>
          legend="Who it is from"
          name="mailing-from"
          value={content.fromStyle}
          onChange={(fromStyle) => change((c) => ({ ...c, fromStyle }))}
          options={[
            { value: "person", label: personLabel },
            { value: "org", label: orgLabel },
          ]}
        />
        <p className="m-0 text-sm leading-5 text-ink-2" data-testid="identity-line">
          {identity
            ? `It comes from ${identity.fromEmail}. Replies go to ${identity.replyTo}.`
            : "Fill in the sending details to see the address this comes from."}
        </p>
      </div>

      <div className="flex flex-col gap-4">
        <h3 className="m-0 font-semibold text-ink">Blocks</h3>
        {blocks.length === 0 ? (
          <p className="m-0 text-ink-2">No blocks yet. Add a greeting, some text or a picture.</p>
        ) : (
          <ol className="m-0 flex list-none flex-col gap-4 p-0" data-testid="blocks">
            {blocks.map((block, index) => (
              <BlockEditor
                key={block.id}
                block={block}
                index={index}
                total={blocks.length}
                message={(field) => messageFor(block.id, field)}
                touch={(field) => touch(touchKey(block.id, field))}
                onChange={(patch: BlockPatch) =>
                  change((c) => ({ ...c, blocks: updateBlock(c.blocks, block.id, patch) }))
                }
                onMove={(direction) => move(block.id, direction)}
                onRemove={() => remove(block.id)}
              />
            ))}
          </ol>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" id={ADD_BLOCK_ID} className={BTN_SECONDARY} disabled={full} data-testid="add-block">
                <Plus aria-hidden="true" className="size-[18px]" strokeWidth={1.75} />
                Add a block
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="start"
              onCloseAutoFocus={(event) => {
                if (pendingFocus.current) event.preventDefault()
              }}
            >
              {ADDABLE.map((a) => (
                <DropdownMenuItem key={a.type} className="min-h-11 cursor-pointer px-3" onSelect={() => add(a.type)}>
                  {a.label}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          {full && <p className="m-0 text-ink-2">An email can have {MAX_BLOCKS} blocks at most.</p>}
        </div>
        <p className="sr-only" role="status" aria-live="polite">
          {announcement}
        </p>
      </div>

      <div className="flex flex-col gap-1 rounded-xl border border-border bg-surface p-4 text-ink-2" data-testid="footer-box">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-sm leading-5 font-semibold">Footer</span>
          <span className="text-sm leading-5">Always included</span>
        </div>
        <p className="m-0 font-semibold">{senderName}</p>
        <p className="m-0 whitespace-pre-line">{data.sender?.postalAddress ?? "Your postal address"}</p>
        <p className="m-0 underline">Unsubscribe</p>
      </div>
    </div>
  )
}
