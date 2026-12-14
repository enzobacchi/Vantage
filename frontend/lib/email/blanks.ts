/**
 * Blanks in an email sent from someone's own Gmail: `{{donor_name}}`,
 * `{{org_name}}` and `{{date}}`. The server fills them for every send, one
 * person at a time, and refuses to send text holding a blank it does not know
 * (a typo such as `{{donor_nam}}`), so a blank never reaches a donor as typed.
 *
 * Pure: no database, no clock (the caller passes the date in).
 */

export const BLANKS = ["donor_name", "org_name", "date"] as const
export type BlankName = (typeof BLANKS)[number]
export type BlankValues = Record<BlankName, string>

/** A whole blank: two braces each side, anything but braces inside. */
const WHOLE = /\{\{([^{}]*)\}\}/g
/** A blank that was opened and never closed, read from its "{{" on: "{{donor_name" or "{{donor_name}". */
const OPENED = /\{\{\s*\w*\s*\}?/y
const SPACE = /\s/
const WORD = /\w/

/**
 * What is left of a blank with a brace missing, once the whole ones are gone: "{{donor_name",
 * "donor_name}}", a bare "}}". One pass over the text, however long it is: the text is searched
 * for the two brace pairs and read outward from each, never retried from every character.
 */
function brokenBlanks(rest: string): string[] {
  const found: string[] = []
  let from = 0
  for (;;) {
    const open = rest.indexOf("{{", from)
    const close = rest.indexOf("}}", from)
    if (open === -1 && close === -1) return found
    if (open !== -1 && (close === -1 || open < close)) {
      OPENED.lastIndex = open
      const end = open + (OPENED.exec(rest)?.[0].length ?? 2)
      found.push(rest.slice(open, end).trim())
      from = end
      continue
    }
    // Closed and never opened: back over the name before it, and one stray brace if there is one.
    let at = close
    while (at > from && SPACE.test(rest[at - 1])) at--
    const nameEnd = at
    while (at > from && WORD.test(rest[at - 1])) at--
    if (at === nameEnd) at = close
    else {
      while (at > from && SPACE.test(rest[at - 1])) at--
      if (at > from && rest[at - 1] === "{") at--
    }
    found.push(rest.slice(at, close + 2).trim())
    from = close + 2
  }
}

function known(inner: string): BlankName | null {
  const name = inner.trim().toLowerCase()
  return (BLANKS as readonly string[]).includes(name) ? (name as BlankName) : null
}

/** The blank as it is typed into a message. */
export function blankToken(name: BlankName): string {
  return `{{${name}}}`
}

/** Fills the blanks Vantage knows. Anything else is left exactly as typed. */
export function fillBlanks(text: string, values: BlankValues): string {
  return text.replace(WHOLE, (whole, inner: string) => {
    const name = known(inner)
    return name ? values[name] : whole
  })
}

/** Every blank Vantage does not know, once each, in the order found. */
export function unknownBlanks(...texts: string[]): string[] {
  const found: string[] = []
  const add = (blank: string) => {
    if (!found.includes(blank)) found.push(blank)
  }
  for (const text of texts) {
    const rest = text.replace(WHOLE, (whole, inner: string) => {
      if (!known(inner)) add(`{{${inner.trim()}}}`)
      return " "
    })
    for (const broken of brokenBlanks(rest)) add(broken)
  }
  return found
}

function listed(items: string[]): string {
  if (items.length <= 1) return items.join("")
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`
}

/** "This email has a blank Vantage doesn't know: {{donor_nam}}." */
export function unknownBlankSentence(blanks: string[], thing: "email" | "template" = "email"): string {
  const noun = blanks.length === 1 ? "a blank" : "blanks"
  return `This ${thing} has ${noun} Vantage doesn't know: ${listed(blanks)}.`
}

export type BlankCheck = { ok: true } | { ok: false; blanks: string[]; sentence: string }

/** The check made before anything is sent or saved. */
export function checkBlanks(subject: string, message: string, thing: "email" | "template" = "email"): BlankCheck {
  const blanks = unknownBlanks(subject, message)
  if (blanks.length === 0) return { ok: true }
  return { ok: false, blanks, sentence: unknownBlankSentence(blanks, thing) }
}

/** Whether a blank is used anywhere in the texts (so its value is worth looking up). */
export function needsBlank(name: BlankName, ...texts: string[]): boolean {
  return texts.some((text) => {
    for (const match of text.matchAll(WHOLE)) {
      if (known(match[1]) === name) return true
    }
    return false
  })
}

/** Today as it is written into an email: "December 11, 2026", in the sender's time zone. */
export function blankDate(now: Date, timeZone?: string | null): string {
  const format = (zone: string) =>
    new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: zone }).format(now)
  if (timeZone) {
    try {
      return format(timeZone)
    } catch {
      // An unreadable zone falls through to UTC.
    }
  }
  return format("UTC")
}
