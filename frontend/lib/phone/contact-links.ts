const PLAIN_NUMBER = /^\+?[\d \u00a0\-.()]+$/

/** The digits of one plain phone number (with a leading plus kept), or null for anything a dialler could read as more. */
function plainNumber(phone: string | null | undefined): string | null {
  if (typeof phone !== "string") return null
  const typed = phone.trim()
  if (!PLAIN_NUMBER.test(typed)) return null
  const digits = typed.replace(/\D/g, "")
  if (digits.length < 3 || digits.length > 15) return null
  return `${typed.startsWith("+") ? "+" : ""}${digits}`
}

/** A call link for one plain phone number; null for anything a dialler could read as more than a number. */
export function telHref(phone: string | null | undefined): string | null {
  const number = plainNumber(phone)
  return number === null ? null : `tel:${number}`
}

/** A text-message link, with the same rule. */
export function smsHref(phone: string | null | undefined): string | null {
  const number = plainNumber(phone)
  return number === null ? null : `sms:${number}`
}
