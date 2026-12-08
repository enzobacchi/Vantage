/**
 * The optional phone number a new signup may give so Enzo can call them.
 * Shared by the signup form (browser) and the server, so it imports nothing.
 */

const MAX_LENGTH = 30
const MIN_DIGITS = 7

/**
 * A tidy phone number, or null when what was typed is not one. Keeps digits, `+ - ( ) .`,
 * spaces and an "x" / "ext" extension; drops anything else rather than refusing the signup.
 */
export function cleanPhone(raw: unknown): string | null {
  if (typeof raw !== "string") return null
  const kept = raw
    .toLowerCase()
    .replace(/[^0-9+\-(). xet]/g, "")
    // Letters survive only as part of an extension marker.
    .replace(/[a-z]+/g, (word) => (word === "x" || word === "ext" ? word : ""))
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_LENGTH)
    .trim()
  const digits = kept.replace(/\D/g, "")
  return digits.length >= MIN_DIGITS ? kept : null
}

/** The number for a `tel:` link: a leading + and digits, without any extension. */
export function phoneHref(phone: string): string {
  const main = phone.split(/x|ext/)[0] ?? ""
  const digits = main.replace(/\D/g, "")
  return main.trim().startsWith("+") ? `+${digits}` : digits
}
