/** "$8,640" for whole dollars; cents only when present. */
export function formatMoney(n: number): string {
  const whole = Math.round(n * 100) % 100 === 0
  return n.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: whole ? 0 : 2,
  })
}

const FOCUS =
  "cursor-pointer transition-colors duration-150 ease-out focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none"

export const BTN_PRIMARY = `${FOCUS} inline-flex h-11 items-center justify-center gap-2 rounded-xl border-0 bg-indigo px-5 font-semibold text-on-indigo hover:opacity-90`
export const BTN_SECONDARY = `${FOCUS} inline-flex h-11 items-center justify-center gap-2 rounded-xl border-[1.5px] border-border-strong bg-background px-5 font-semibold text-ink hover:bg-surface-2`
export const BTN_TEXT = `${FOCUS} inline-flex h-11 items-center justify-center gap-2 rounded-xl px-2 font-semibold text-indigo-text hover:opacity-80`
export const LINK_FOCUS =
  "cursor-pointer rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo"
