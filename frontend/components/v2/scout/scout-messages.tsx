"use client"

import * as React from "react"
import Link from "next/link"
import { Check } from "lucide-react"
import type { UIMessage } from "ai"

import { BuildCustomReportCard } from "@/components/chat/build-custom-report-card"
import { describe, fieldsOf, useDonorNames } from "@/components/chat/chat-action-card"
import { ChatAtRiskCard } from "@/components/chat/chat-at-risk-card"
import { ChatCompareCard } from "@/components/chat/chat-compare-card"
import { ChatHealthScoreCard } from "@/components/chat/chat-health-score-card"
import { ChatMetricsCard } from "@/components/chat/chat-metrics-card"
import { ChatTimeseriesChart } from "@/components/chat/chat-timeseries-chart"
import { ScoutDot, ScoutLiveDot } from "@/components/v2/scout-dot"
import { groupSaveParts, type Part, type SaveOutput } from "@/lib/scout/parts"
import { isUuid } from "@/lib/scout/view"
import { cn } from "@/lib/utils"

/** Scout's words: people's names are links to their profile, `**bold**` is bold. */
export function ScoutWords({ text, streaming }: { text: string; streaming?: boolean }) {
  // While the answer is arriving, a half-typed link or bold mark is held back.
  const clean = streaming ? text.replace(/(?:\[[^\]]*(?:\](?:\([^)]*)?)?|\*\*[^*]*)$/, "") : text
  const out: React.ReactNode[] = []
  const pattern = /\[([^\]]+)\]\(donor:([^)]+)\)|\*\*([^*]+)\*\*/g
  let last = 0
  let match: RegExpExecArray | null
  while ((match = pattern.exec(clean)) !== null) {
    if (match.index > last) out.push(clean.slice(last, match.index))
    if (match[1] && match[2]) {
      out.push(
        isUuid(match[2]) ? (
          <Link
            key={match.index}
            href={`/dashboard/donors/${match[2]}`}
            className="rounded-sm text-indigo-text underline decoration-transparent underline-offset-[3px] transition-colors duration-150 hover:decoration-current focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo motion-reduce:transition-none"
          >
            {match[1]}
          </Link>
        ) : (
          match[1]
        )
      )
    } else if (match[3]) {
      out.push(
        <strong key={match.index} className="font-semibold">
          {match[3]}
        </strong>
      )
    }
    last = match.index + match[0].length
  }
  if (last < clean.length) out.push(clean.slice(last))
  return <>{out}</>
}

const PRIMARY =
  "inline-flex h-11 cursor-pointer items-center justify-center rounded-xl bg-indigo px-5 text-base font-semibold text-on-indigo transition-opacity duration-150 ease-out hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none"
export const TEXT_BUTTON =
  "inline-flex h-11 cursor-pointer items-center justify-center gap-1 rounded-xl px-3 text-sm font-semibold text-indigo-text transition-colors duration-150 ease-out hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none"

/**
 * What Scout would like to save, as one box. Nothing is written until Save is
 * pressed: Save and Don't save only send a reply, and the server's confirm
 * gate decides (lib/chat/confirm-gate.ts). The same step as v1's card, restyled.
 */
function SaveCard({
  items,
  status,
  onReply,
}: {
  items: { tool: string; output: SaveOutput }[]
  status: "pending" | "superseded" | "done"
  onReply?: (text: string) => void
}) {
  const names = useDonorNames(
    items.map((i) => fieldsOf(i.output).donor_id).filter((id): id is string => typeof id === "string" && id !== "")
  )
  const [replied, setReplied] = React.useState(false)
  const done = status === "done"
  const rows = items.map(({ tool, output }) => {
    const fields = fieldsOf(output)
    const donorId = typeof fields.donor_id === "string" ? fields.donor_id : ""
    return describe(tool, fields, done, names[donorId] ?? "")
  })

  if (done) {
    return (
      <div data-testid="scout-saved" className="flex gap-2 rounded-xl bg-green-soft px-4 py-3 text-green">
        <Check size={18} strokeWidth={1.75} aria-hidden="true" className="mt-[3px] shrink-0" />
        <div className="min-w-0">
          <p className="m-0 font-semibold">Saved.</p>
          {rows.map((row, i) => (
            <p key={i} className="m-0 text-sm leading-5 break-words">
              {[row.title, row.meta].filter(Boolean).join(" · ")}
            </p>
          ))}
        </div>
      </div>
    )
  }

  const reply = (text: string) => {
    setReplied(true)
    onReply?.(text)
  }
  const pending = status === "pending" && !!onReply
  return (
    <section
      aria-label={pending ? "Scout would like to save this" : "Not saved"}
      data-testid="scout-save-card"
      className="flex flex-col gap-3 rounded-2xl border-[1.5px] border-border-strong p-4"
    >
      <h3 className="m-0 text-sm leading-5 font-semibold text-ink-2">
        {pending ? "Scout would like to save this" : "Not saved"}
      </h3>
      <ul className="m-0 list-none p-0">
        {rows.map((row, i) => (
          <li key={i} className={cn("py-2.5", i > 0 && "border-t border-border")}>
            <p className="m-0 font-semibold break-words text-ink">{row.title}</p>
            {row.meta && <p className="m-0 text-sm leading-5 text-ink-2">{row.meta}</p>}
            {row.body && <p className="m-0 mt-1 line-clamp-3 text-sm leading-5 text-ink-2">&ldquo;{row.body}&rdquo;</p>}
          </li>
        ))}
      </ul>
      {pending && (
        <div className="flex flex-wrap gap-2">
          <button type="button" className={PRIMARY} disabled={replied} onClick={() => reply("Yes, go ahead.")}>
            Save
          </button>
          <button type="button" className={TEXT_BUTTON} disabled={replied} onClick={() => reply("Cancel — don't save that.")}>
            Don&rsquo;t save
          </button>
        </div>
      )}
    </section>
  )
}

type ToolPart = Part & { type: string; state: string }

function Card({ part }: { part: ToolPart }) {
  switch (part.type) {
    case "tool-create_custom_report":
      return <BuildCustomReportCard part={part} />
    case "tool-get_donation_metrics":
      return <ChatMetricsCard part={part} />
    case "tool-get_donation_timeseries":
      return <ChatTimeseriesChart part={part} />
    case "tool-compare_periods":
      return <ChatCompareCard part={part} />
    case "tool-get_donor_health_score":
      return <ChatHealthScoreCard part={part} />
    default:
      return null
  }
}

const CARD_TYPES = new Set([
  "tool-create_custom_report",
  "tool-get_donation_metrics",
  "tool-get_donation_timeseries",
  "tool-compare_periods",
  "tool-get_donor_health_score",
  "tool-get_at_risk_donors",
])

/** One message. What you asked sits in a soft box on the right; Scout's words are set in Lora beside its dot. */
export function ScoutMessage({
  message,
  streaming,
  latest,
  onReply,
  onOpenDonor,
}: {
  message: UIMessage
  /** This answer is still arriving. */
  streaming: boolean
  /** The last message, with nothing on its way: its save card can be answered. */
  latest: boolean
  onReply: (text: string) => void
  onOpenDonor: (id: string) => void
}) {
  const parts = (message.parts ?? []) as Part[]
  const saves = React.useMemo(() => groupSaveParts(parts), [parts])

  if (message.role === "user") {
    const text = parts
      .filter((p) => p.type === "text")
      .map((p) => p.text ?? "")
      .join("")
    return (
      <p
        data-testid="scout-you"
        className="m-0 max-w-[85%] self-end rounded-2xl bg-indigo-soft px-4 py-3 break-words whitespace-pre-wrap text-ink"
      >
        {text}
      </p>
    )
  }

  let dotShown = false
  const blocks = parts.map((part, i) => {
    if (part.type === "text") {
      if (!part.text?.trim()) return null
      const withDot = !dotShown
      dotShown = true
      return (
        <div key={i} className="flex min-w-0 gap-3">
          {withDot ? <ScoutDot className="mt-[9px]" /> : <span aria-hidden="true" className="w-2.5 shrink-0" />}
          <p className="font-scout m-0 min-w-0 flex-1 text-[17px] leading-[27px] break-words whitespace-pre-wrap text-ink">
            <ScoutWords text={part.text} streaming={streaming} />
          </p>
        </div>
      )
    }
    if (!part.type.startsWith("tool-")) return null
    const preview = saves.previews.find((s) => s.index === i)
    if (preview) {
      if (preview !== saves.previews[0]) return null
      return <SaveCard key={i} items={saves.previews} status={latest ? "pending" : "superseded"} onReply={onReply} />
    }
    const result = saves.results.find((s) => s.index === i)
    if (result) {
      if (result !== saves.results[0]) return null
      return <SaveCard key={i} items={saves.results} status="done" />
    }
    // Shown once the step has finished; until then the thinking line says what is happening.
    if (!CARD_TYPES.has(part.type) || (part.state !== "output-available" && part.state !== "output-error")) return null
    // The cards are full width in the panel; their own v1 margins are kept inside the box.
    return (
      <div key={i} data-testid="scout-card" className="min-w-0 [&>*]:my-0">
        {part.type === "tool-get_at_risk_donors" ? (
          <ChatAtRiskCard part={part as ToolPart} onDonorClick={onOpenDonor} />
        ) : (
          <Card part={part as ToolPart} />
        )}
      </div>
    )
  })

  if (blocks.every((b) => b === null)) return null
  return (
    <div data-testid="scout-answer" className="flex min-w-0 flex-col gap-3.5">
      {blocks}
    </div>
  )
}

/** The dot circling, with one plain line saying what Scout is doing. */
export function ScoutThinking({ words, className }: { words: string; className?: string }) {
  return (
    <div data-testid="scout-thinking" className={cn("flex items-center gap-3 text-sm leading-5 text-ink-2", className)}>
      <ScoutLiveDot thinking />
      <span>{words}</span>
    </div>
  )
}
