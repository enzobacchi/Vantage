import type { ChartTipContent } from "@/lib/giving/trends"

interface ChartTipProps {
  content: ChartTipContent
  /** Where the point is, as a share of the chart's width (0–100). */
  leftPct: number
  /** Distance from the top of the chart box, in px. */
  topPx?: number
  /** Put the card to the left of the point instead of the right. */
  flip: boolean
}

/** A hover card placed inside a chart's `relative` box. Never takes the pointer. */
export function ChartTip({ content, leftPct, topPx = 8, flip }: ChartTipProps) {
  return (
    <div
      data-testid="chart-tip"
      aria-hidden="true"
      className="pointer-events-none absolute z-10 min-w-40 rounded-xl border border-border bg-card px-3 py-2 text-sm tabular-nums shadow-sm animate-in fade-in-0 duration-100 motion-reduce:animate-none"
      style={{
        left: `${leftPct}%`,
        top: topPx,
        transform: `translateX(${flip ? "calc(-100% - 12px)" : "12px"})`,
      }}
    >
      <p className="m-0 font-semibold text-ink">{content.title}</p>
      <dl className="m-0 mt-1 flex flex-col gap-0.5">
        {content.lines.map((line) => (
          <div key={line.label} className="flex items-baseline justify-between gap-4">
            <dt className="text-ink-2">{line.label}</dt>
            <dd className={`m-0 text-right text-ink ${line.strong ? "font-semibold" : ""}`}>{line.value}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}
