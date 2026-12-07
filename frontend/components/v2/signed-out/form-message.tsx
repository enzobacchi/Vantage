import { Check } from "lucide-react"

type Tone = "error" | "good" | "note"

/** A sentence for the page: an error, good news or a plain note. */
export function FormMessage({ tone, children, id }: { tone: Tone; children: React.ReactNode; id?: string }) {
  if (tone === "error") {
    return (
      <p id={id} role="alert" className="m-0 text-sm leading-5 text-red">
        {children}
      </p>
    )
  }
  if (tone === "good") {
    return (
      <div id={id} role="status" className="flex items-start gap-2 rounded-xl bg-green-soft p-3 text-sm leading-5 text-green">
        <Check aria-hidden="true" size={18} strokeWidth={1.75} className="mt-px shrink-0" />
        <span>{children}</span>
      </div>
    )
  }
  return (
    <div id={id} role="status" className="rounded-xl bg-surface p-3 text-sm leading-5 text-ink-2">
      {children}
    </div>
  )
}
