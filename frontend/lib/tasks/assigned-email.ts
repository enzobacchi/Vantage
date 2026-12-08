/**
 * The words of the "you were given a task" email, as plain strings. Turning
 * them into HTML (and escaping) happens where the email is built.
 */

const NAME_MAX = 80

/** "Eric gave you a task"; with a blank or unknown name, "A teammate gave you a task". */
export function taskAssignedSubject(actorName: string | null): string {
  const name = (actorName ?? "").split(/\r?\n/)[0].trim().slice(0, NAME_MAX).trim()
  return `${name || "A teammate"} gave you a task`
}

/** "Due Tuesday, December 9" from a "YYYY-MM-DD" day, formatted in UTC so the day never shifts. Invalid day: "". */
export function taskAssignedDue(dueDay: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dueDay)
  if (!match) return ""
  const [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])]
  const date = new Date(Date.UTC(y, m - 1, d))
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return ""
  const text = new Intl.DateTimeFormat("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  }).format(date)
  return `Due ${text}`
}

/** The Tasks screen's address (the same one `lib/app-shell.ts` builds for the `tasks` view). */
export function tasksLink(appUrl: string): string {
  return `${appUrl.replace(/\/+$/, "")}/dashboard?view=tasks`
}

export interface TaskAssignedEmail {
  subject: string
  heading: string
  task: string
  about: string | null
  due: string
  link: string
}

export function buildTaskAssignedEmail(input: {
  actorName: string | null
  text: string
  donorName: string | null
  dueDay: string
  appUrl: string
}): TaskAssignedEmail {
  const subject = taskAssignedSubject(input.actorName)
  const donor = input.donorName?.trim() ?? ""
  return {
    subject,
    heading: `${subject}.`,
    task: input.text.trim(),
    about: donor ? `About ${donor}` : null,
    due: taskAssignedDue(input.dueDay),
    link: tasksLink(input.appUrl),
  }
}
