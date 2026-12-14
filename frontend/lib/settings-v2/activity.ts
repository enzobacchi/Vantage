/**
 * v2 Activity log: the "Show" groups over `audit_logs.entity_type`, and the sentence for a row.
 * Pure and unit-tested. Every writer (`logAuditEvent` in `lib/audit.ts`) stores a plain sentence
 * in `summary`, written when the change happened and naming what changed; the screen shows it.
 * A row without one reads "{action} on a {thing}" in plain words, never an underscore.
 */

export type ActivityGroupId = "people" | "gifts" | "mailings" | "campaigns" | "team" | "api-keys"

export const ACTIVITY_GROUPS: readonly { id: ActivityGroupId; label: string; types: readonly string[] }[] = [
  { id: "people", label: "People", types: ["donor", "follow_up", "todo"] },
  { id: "gifts", label: "Gifts", types: ["donation"] },
  { id: "mailings", label: "Group email", types: ["mailing"] },
  { id: "campaigns", label: "Campaigns and grants", types: ["campaign", "grant"] },
  {
    id: "team",
    label: "Team and settings",
    types: ["organization", "org_feature", "member", "invitation", "fund", "category", "tag", "custom_field"],
  },
  { id: "api-keys", label: "API keys", types: ["api_key"] },
]

export const ACTIVITY_PAGE_SIZE = 25

export function isActivityGroup(value: unknown): value is ActivityGroupId {
  return typeof value === "string" && ACTIVITY_GROUPS.some((group) => group.id === value)
}

export function groupTypes(id: ActivityGroupId): readonly string[] {
  return ACTIVITY_GROUPS.find((group) => group.id === id)?.types ?? []
}

/** The groups that have at least one entity type among `written`, in list order. */
export function groupsWritten(written: Iterable<string>): ActivityGroupId[] {
  const seen = new Set(written)
  return ACTIVITY_GROUPS.filter((group) => group.types.some((type) => seen.has(type))).map((group) => group.id)
}

const THING: Record<string, string> = {
  donor: "person",
  donation: "gift",
  follow_up: "follow-up",
  todo: "to-do",
  mailing: "group email",
  campaign: "campaign",
  grant: "grant",
  organization: "organisation",
  org_feature: "setting",
  member: "team member",
  invitation: "invitation",
  api_key: "API key",
  fund: "fund",
  category: "category",
  tag: "tag",
  custom_field: "custom field",
}

function plain(words: string): string {
  return words.replace(/[._]+/g, " ").replace(/\s+/g, " ").trim()
}

export function activitySentence(row: { summary: string | null; action: string; entity_type: string }): string {
  const summary = row.summary?.trim()
  if (summary) return summary
  const action = plain(row.action) || "changed"
  const thing = THING[row.entity_type] ?? (plain(row.entity_type) || "record")
  const article = /^[aeiou]|^API/i.test(thing) ? "an" : "a"
  const sentence = `${action} on ${article} ${thing}`
  return sentence.charAt(0).toUpperCase() + sentence.slice(1)
}
