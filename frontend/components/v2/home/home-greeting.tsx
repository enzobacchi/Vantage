import { ScoutLine } from "@/components/v2/scout-line"
import { headline } from "@/lib/home/needs-you"
import { monthDay, weekdayName } from "@/lib/home/week"

interface HomeGreetingProps {
  firstName: string | null
  hour: number
  today: string
  /** Visible, unresolved rows in the main Needs-you list; null when that section failed to load. */
  count: number | null
  /** false only when the organisation is known to have nobody in it yet. */
  hasPeople: boolean | null
}

export function HomeGreeting({ firstName, hour, today, count, hasPeople }: HomeGreetingProps) {
  const full = headline({ firstName, count: count ?? 0, hour, hasPeople })
  const text = count === null ? `${full.split(". ")[0]}.` : full
  return (
    <header className="flex flex-col gap-2.5">
      <ScoutLine as="h1" size="headline" dot data-testid="home-headline">
        {text}
      </ScoutLine>
      <p className="m-0 ml-[26px] text-ink-2 sm:ml-[30px]">
        {weekdayName(today)}, {monthDay(today)}
      </p>
    </header>
  )
}
