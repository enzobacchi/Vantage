import { SectionError } from "@/components/v2/home/section-error"
import { latestLine, type WeekPanel } from "@/lib/home/week"

interface WeekPanelsProps {
  panels: WeekPanel[] | null
  onRetry: () => void
}

function lowerFirst(s: string): string {
  return s.charAt(0).toLowerCase() + s.slice(1)
}

export function WeekPanels({ panels, onRetry }: WeekPanelsProps) {
  return (
    <section data-testid="week-touchpoints" className="flex flex-col gap-4">
      <h2 className="m-0 text-xl leading-7 font-bold tracking-[-0.01em]">Your team this week</h2>
      {panels === null ? (
        <SectionError onRetry={onRetry} />
      ) : panels.length === 0 ? (
        <div className="rounded-[20px] bg-surface px-6 py-5 text-ink-2">
          No touchpoints logged this week yet. Tell Scout what happened in the bar at the top and it shows here.
        </div>
      ) : (
        <div className="grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(min(260px,100%),1fr))]">
          {panels.map((p) => (
            <div key={p.userId} className="flex min-w-0 flex-col gap-1.5 rounded-[20px] bg-surface px-6 py-5">
              <div className="flex justify-between gap-3">
                <span className="min-w-0 font-semibold">{p.name}</span>
                <span className="shrink-0 text-ink-2 tabular-nums">
                  {p.count} {p.count === 1 ? "touchpoint" : "touchpoints"}
                </span>
              </div>
              <div className="text-sm leading-5 text-ink-2">Latest: {lowerFirst(latestLine(p.latest))}</div>
            </div>
          ))}
        </div>
      )}
    </section>
  )
}
