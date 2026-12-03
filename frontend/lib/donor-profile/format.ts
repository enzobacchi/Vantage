/**
 * Words and figures for the v2 donor profile. Pure; dates are local "YYYY-MM-DD" days.
 */

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const

const SMALL_NUMBERS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"] as const

function parts(date: string): { year: number; month: number; day: number } {
  const [year, month, day] = date.split("-").map(Number)
  return { year, month, day }
}

export function yearOf(date: string): number {
  return parts(date).year
}

/** "$8,640" for whole dollars; cents only when present. */
export function money(n: number): string {
  const whole = Math.round(n * 100) % 100 === 0
  return n.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: whole ? 0 : 2,
  })
}

/** "six" up to ten, then digits: "12", "1,204". */
export function countWord(n: number): string {
  return Number.isInteger(n) && n >= 0 && n <= 10 ? SMALL_NUMBERS[n] : n.toLocaleString("en-US")
}

export function capitalise(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/** "Coffee or meal" → "coffee or meal"; "DAF lunch" stays as it is. */
export function lowerFirst(label: string): string {
  if (label.length > 1 && label[1] === label[1].toUpperCase() && label[1] !== label[1].toLowerCase()) return label
  return label.charAt(0).toLowerCase() + label.slice(1)
}

/** "a visit", "an email". */
export function withArticle(label: string): string {
  const word = lowerFirst(label)
  return `${/^[aeiou]/i.test(word) ? "an" : "a"} ${word}`
}

/** "one gift", "eight gifts". */
export function plural(n: number, singular: string, pluralForm: string = `${singular}s`): string {
  return `${countWord(n)} ${n === 1 ? singular : pluralForm}`
}

/** "Nov 18" in the year of `today`, "Dec 19, 2025" otherwise. */
export function shortDate(date: string, today: string): string {
  const d = parts(date)
  const label = `${MONTHS[d.month - 1].slice(0, 3)} ${d.day}`
  return d.year === yearOf(today) ? label : `${label}, ${d.year}`
}

/** "November 4" in the year of `today`, "November 4, 2025" otherwise. */
export function longDate(date: string, today: string): string {
  const d = parts(date)
  const label = `${MONTHS[d.month - 1]} ${d.day}`
  return d.year === yearOf(today) ? label : `${label}, ${d.year}`
}

/** Always with the year: "March 3, 2026". */
export function fullDate(date: string): string {
  const d = parts(date)
  return `${MONTHS[d.month - 1]} ${d.day}, ${d.year}`
}

/** "June 2026". */
export function monthAndYear(date: string): string {
  const d = parts(date)
  return `${MONTHS[d.month - 1]} ${d.year}`
}

/** "June" in the year of `today`, "June 2025" otherwise. */
export function monthNear(date: string, today: string): string {
  const d = parts(date)
  return d.year === yearOf(today) ? MONTHS[d.month - 1] : monthAndYear(date)
}

/** 1–12 → "December". */
export function monthNameOf(month: number): string {
  return MONTHS[month - 1]
}
