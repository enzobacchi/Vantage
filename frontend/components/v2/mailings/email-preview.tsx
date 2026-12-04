"use client"

import * as React from "react"

import { SECTION_TITLE, Segmented } from "@/components/v2/mailings/shared"
import { renderEmail } from "@/lib/mailings/render"
import type { Block, Look } from "@/lib/mailings/types"

type Width = "phone" | "computer"

const SAMPLE_FIRST_NAME = "Maria"
const PLACEHOLDER_ADDRESS = "Your postal address"
const FRAME_WIDTH: Record<Width, number> = { phone: 375, computer: 640 }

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
  /** The frame's height; it scrolls inside. */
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
  const [width, setWidth] = React.useState<Width>("computer")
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
          onChange={setWidth}
          options={[
            { value: "phone", label: "Phone" },
            { value: "computer", label: "Computer" },
          ]}
        />
      </div>
      <div className="overflow-x-auto rounded-[20px] border border-border bg-surface p-3 sm:p-4">
        <iframe
          sandbox=""
          srcDoc={html}
          title="Preview of the email"
          style={{ width: FRAME_WIDTH[width] }}
          className={`mx-auto block shrink-0 rounded-xl border-0 bg-white ${width === "computer" ? "" : "max-w-full"} ${frameClassName}`}
        />
      </div>
      <p className="m-0 text-sm leading-5 text-ink-2">
        Shown as {SAMPLE_FIRST_NAME} would see it. Each person gets their own first name.
      </p>
    </section>
  )
}
