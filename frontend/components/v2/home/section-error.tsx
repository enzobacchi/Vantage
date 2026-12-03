import { BTN_TEXT } from "@/components/v2/home/home-utils"

export function SectionError({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-x-2">
      <p className="m-0 text-ink-2">Couldn&apos;t load this.</p>
      <button type="button" onClick={onRetry} className={BTN_TEXT}>
        Try again
      </button>
    </div>
  )
}
