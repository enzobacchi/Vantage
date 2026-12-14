"use client"

import * as React from "react"

import { SECTION_TITLE, Segmented } from "@/components/v2/mailings/shared"
import { renderEmail } from "@/lib/mailings/render"
import type { Block, Look } from "@/lib/mailings/types"

type Width = "phone" | "computer"

const SAMPLE_FIRST_NAME = "Maria"
const PLACEHOLDER_ADDRESS = "Your postal address"
const FRAME_WIDTH: Record<Width, number> = { phone: 375, computer: 640 }
/** Shrunk below this share of its true size the computer width is too small to read: open at phone width instead. */
const MIN_COMPUTER_SCALE = 0.6

interface PreviewInput {
  subject: string
  look: Look
  blocks: Block[]
}

interface EmailPreviewProps extends PreviewInput {
  /** The name shown in the footer: the sending details' name, else the organisation's. */
  orgName: string
  logoUrl: string | null
  /** Null before the sending details exist: the footer shows a placeholder. */
  postalAddress: string | null
  /** Heading level is fixed (h2); the id lets a section point at it. */
  headingId?: string
  /** The frame's height; the email scrolls up and down inside it. */
  frameClassName?: string
}

function buildHtml(input: PreviewInput, org: { name: string; logoUrl: string | null; postalAddress: string }): string {
  try {
    const origin = typeof window === "undefined" ? "" : window.location.origin
    return renderEmail({
      subject: input.subject,
      look: input.look,
      blocks: input.blocks,
      org,
      firstName: SAMPLE_FIRST_NAME,
      unsubscribeUrl: `${origin}/unsubscribe/test`,
    }).html
  } catch {
    return ""
  }
}

/**
 * The frame a ready email is shown in: Phone / Computer, the email at its true
 * width (shrunk as a whole when the box is narrower, never scrolled sideways),
 * and a line underneath. Nothing inside it can run (`sandbox=""`).
 */
export function PreviewFrame({
  html,
  headingId = "preview-heading",
  frameClassName = "h-[560px]",
  title = "Preview of the email",
  controls,
  note,
}: {
  /** The whole email as HTML. */
  html: string
  /** Heading level is fixed (h2); the id lets a section point at it. */
  headingId?: string
  /** The frame's height; the email scrolls up and down inside it. */
  frameClassName?: string
  /** What the frame is called to a screen reader. */
  title?: string
  /** Shown between the heading row and the frame (the statements tab's "Show" picker). */
  controls?: React.ReactNode
  /** The line under the frame. */
  note: string
}) {
  // Null until the person picks a width: until then it follows the room there is.
  const [choice, setChoice] = React.useState<Width | null>(null)
  const boxRef = React.useRef<HTMLDivElement>(null)
  const [room, setRoom] = React.useState<number | null>(null)

  // The frame keeps its true width, so the email is laid out as a mail program would, and is
  // shrunk as a whole when the box is narrower. It never scrolls sideways.
  React.useLayoutEffect(() => {
    const box = boxRef.current
    if (!box) return
    const measure = () => {
      const style = getComputedStyle(box)
      setRoom(box.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(box)
    return () => observer.disconnect()
  }, [])

  const fits = (w: Width) => (room === null || room <= 0 ? 1 : Math.min(1, room / FRAME_WIDTH[w]))
  const width: Width = choice ?? (fits("computer") < MIN_COMPUTER_SCALE ? "phone" : "computer")
  const scale = fits(width)

  return (
    <section aria-labelledby={headingId} className="flex min-w-0 flex-col gap-4" data-testid="email-preview">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h2 id={headingId} className={SECTION_TITLE}>
          Preview
        </h2>
        <Segmented
          legend="Preview width"
          hideLegend
          name={`${headingId}-width`}
          value={width}
          onChange={setChoice}
          options={[
            { value: "phone", label: "Phone" },
            { value: "computer", label: "Computer" },
          ]}
        />
      </div>
      {controls}
      <div ref={boxRef} className="overflow-hidden rounded-[20px] border border-border bg-surface p-3 sm:p-4">
        <div
          className={`mx-auto overflow-hidden rounded-xl bg-white ${frameClassName}`}
          style={{ width: FRAME_WIDTH[width] * scale }}
          data-testid="preview-frame"
          data-scale={scale.toFixed(3)}
        >
          <iframe
            sandbox=""
            srcDoc={html}
            title={title}
            style={{
              width: FRAME_WIDTH[width],
              height: `${100 / scale}%`,
              transform: scale < 1 ? `scale(${scale})` : undefined,
              transformOrigin: "top left",
            }}
            className="block max-w-none border-0 bg-white"
          />
        </div>
      </div>
      <p className="m-0 text-sm leading-5 text-ink-2">
        {note}
        {scale < 1 && " Made smaller here to fit."}
      </p>
    </section>
  )
}

/** The real email in a frame. It follows the editor 250ms after typing stops. */
export function EmailPreview({
  subject,
  look,
  blocks,
  orgName,
  logoUrl,
  postalAddress,
  headingId = "preview-heading",
  frameClassName = "h-[560px]",
}: EmailPreviewProps) {
  const live = { subject, look, blocks, orgName, logoUrl, postalAddress }
  const [shown, setShown] = React.useState(live)

  // `blocks` changes identity on every edit, which is what restarts the wait.
  React.useEffect(() => {
    const timer = setTimeout(() => setShown({ subject, look, blocks, orgName, logoUrl, postalAddress }), 250)
    return () => clearTimeout(timer)
  }, [subject, look, blocks, orgName, logoUrl, postalAddress])

  const html = React.useMemo(
    () =>
      buildHtml(
        { subject: shown.subject, look: shown.look, blocks: shown.blocks },
        { name: shown.orgName, logoUrl: shown.logoUrl, postalAddress: shown.postalAddress ?? PLACEHOLDER_ADDRESS }
      ),
    [shown]
  )

  return (
    <PreviewFrame
      html={html}
      headingId={headingId}
      frameClassName={frameClassName}
      note={`Shown as ${SAMPLE_FIRST_NAME} would see it. Each person gets their own first name.`}
    />
  )
}
