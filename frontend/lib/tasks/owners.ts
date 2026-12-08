/**
 * Who a task is for. Pure rules for the owner picker, the small wording on a
 * row, "Mine", Home's filter and when an assignment email is due.
 */

export interface Teammate {
  userId: string
  name: string
}

/** The picker's value for "No one yet". */
export const NO_OWNER = "none"

type Owned = { ownerId: string | null; addedBy: string | null }

/** "Mine": assigned to the viewer, or added by the viewer with no owner. */
export function isMine(task: Owned, userId: string): boolean {
  if (task.ownerId !== null) return task.ownerId === userId
  return task.addedBy === userId
}

/** Home's rule: a follow-up is shown to the viewer when it is theirs or nobody's. */
export function isForViewer(ownerId: string | null, userId: string): boolean {
  return ownerId === null || ownerId === userId
}

/**
 * The small wording on a row. Owner is the viewer: "For you". Owner known:
 * "For Seho". Owner set but name unknown: nothing. No owner: "Added by Sam"
 * when the adder is known, otherwise nothing.
 */
export function ownerWording(
  task: Owned,
  opts: { userId: string; people: Record<string, string> }
): string | null {
  if (task.ownerId !== null) {
    if (task.ownerId === opts.userId) return "For you"
    const name = opts.people[task.ownerId]
    return name ? `For ${name}` : null
  }
  if (task.addedBy !== null) {
    const name = opts.people[task.addedBy]
    if (name) return `Added by ${name}`
  }
  return null
}

/** Picker options: Me first, the other teammates by name, then "No one yet". The viewer is listed once. */
export function ownerOptions(
  team: readonly Teammate[],
  userId: string
): Array<{ value: string; label: string }> {
  const seen = new Set<string>([userId])
  const others: Teammate[] = []
  for (const member of team) {
    if (seen.has(member.userId)) continue
    seen.add(member.userId)
    others.push(member)
  }
  others.sort((a, b) => a.name.localeCompare(b.name, "en"))
  return [
    { value: userId, label: "Me" },
    ...others.map((m) => ({ value: m.userId, label: m.name })),
    { value: NO_OWNER, label: "No one yet" },
  ]
}

/** The picker's starting value for a new task: the viewer. */
export function defaultOwnerChoice(userId: string): string {
  return userId
}

/** Picker value for an existing owner. */
export function choiceFromOwner(ownerId: string | null): string {
  return ownerId === null ? NO_OWNER : ownerId
}

/** Picker value to owner id. */
export function ownerFromChoice(value: string): string | null {
  return value === NO_OWNER ? null : value
}

/** An email is due only when the task now has an owner, who is not the person saving, and the owner changed. */
export function shouldNotifyOwner(input: {
  actorId: string
  before: string | null
  after: string | null
}): boolean {
  return input.after !== null && input.after !== input.actorId && input.after !== input.before
}
