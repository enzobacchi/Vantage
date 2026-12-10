/**
 * What Scout is told about where the person is: the screen's name and, on a
 * donor's profile, that donor's id. Nothing else on the screen is ever sent.
 * Pure: the browser reads the address, the server checks what it was sent.
 */

export const SCOUT_SCREENS = [
  "home",
  "donors",
  "donor",
  "tasks",
  "major-gifts",
  "giving",
  "campaigns",
  "grants",
  "mailings",
  "reports",
  "settings",
  "other",
] as const

export type ScoutScreen = (typeof SCOUT_SCREENS)[number]

export type ScoutView = { screen: ScoutScreen; donorId: string | null }

/** The screen's name as the menu says it. */
export const SCREEN_LABEL: Record<ScoutScreen, string> = {
  home: "Home",
  donors: "Donors",
  donor: "a donor's profile",
  tasks: "Tasks",
  "major-gifts": "Major gifts",
  giving: "Giving",
  campaigns: "Campaigns",
  grants: "Grants",
  mailings: "Mailings",
  reports: "Reports",
  settings: "Settings",
  other: "Vantage",
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID.test(value)
}

const VIEW_SCREEN: Record<string, ScoutScreen> = {
  dashboard: "home",
  "donor-crm": "donors",
  "donor-map": "donors",
  tasks: "tasks",
  donations: "giving",
  "saved-reports": "reports",
  settings: "settings",
}

/** The screen and donor at this address. */
export function scoutViewOf(pathname: string, search: string): ScoutView {
  const under = (base: string) => pathname === base || pathname.startsWith(`${base}/`)
  const at = (screen: ScoutScreen): ScoutView => ({ screen, donorId: null })
  if (pathname === "/dashboard") {
    const view = new URLSearchParams(search).get("view")
    return at(view === null ? "home" : (VIEW_SCREEN[view] ?? "other"))
  }
  const profile = /^\/(?:dashboard\/)?donors\/([^/]+)\/?$/.exec(pathname)
  if (profile) return isUuid(profile[1]) ? { screen: "donor", donorId: profile[1].toLowerCase() } : at("donors")
  if (under("/dashboard/donors") || under("/donors")) return at("donors")
  if (under("/dashboard/pipeline")) return at("major-gifts")
  if (under("/dashboard/campaigns")) return at("campaigns")
  if (under("/dashboard/grants")) return at("grants")
  if (under("/dashboard/mailings")) return at("mailings")
  if (under("/dashboard/donations")) return at("giving")
  if (under("/settings")) return at("settings")
  return at("other")
}

/** What the browser sent, checked: an unknown screen is "other", a malformed donor id is dropped. */
export function parseScoutView(raw: unknown): ScoutView | null {
  if (!raw || typeof raw !== "object") return null
  const { screen, donorId } = raw as { screen?: unknown; donorId?: unknown }
  const known = (SCOUT_SCREENS as readonly string[]).includes(screen as string) ? (screen as ScoutScreen) : "other"
  return { screen: known, donorId: isUuid(donorId) ? donorId.toLowerCase() : null }
}

/** The first name to use in Scout's lines; a pronoun is never guessed. */
export function firstNameOf(displayName: string | null | undefined): string {
  const name = (displayName ?? "").trim()
  if (!name || name.includes(",") || /\s(&|and)\s/i.test(name)) return name
  return name.split(/\s+/)[0]
}

/** The line under the panel's header: what Scout can see. */
export function viewLine(view: ScoutView, donorName: string | null): { lead: string; name: string | null } {
  if (view.screen === "donor") {
    return donorName ? { lead: "Looking at", name: donorName } : { lead: "On a donor's profile", name: null }
  }
  if (view.screen === "other") return { lead: "Ask about anything in Vantage", name: null }
  return { lead: `On ${SCREEN_LABEL[view.screen]}`, name: null }
}

/** Scout's opening line in an empty conversation. */
export function emptyLine(view: ScoutView, donorName: string | null): string {
  if (view.screen === "donor" && donorName) return `Ask me about ${firstNameOf(donorName)}, or anything else.`
  if (view.screen === "giving") return "What would you like to know about giving?"
  if (view.screen === "donors") return "What would you like to know about your donors?"
  return "What would you like to know?"
}

const GENERAL = ["Who needs a call this week?", "How are we doing this year?", "Who is ready to ask?"]

/** Three starting questions for this screen. */
export function suggestionsFor(view: ScoutView, donorName: string | null): string[] {
  switch (view.screen) {
    case "donor": {
      if (!donorName) return GENERAL
      const first = firstNameOf(donorName)
      return [
        "What should I know before I call?",
        `How has ${first}’s giving changed?`,
        "When did we last talk?",
      ]
    }
    case "donors":
      return ["Who is slipping away?", "Who gave for the first time this year?", "Who haven’t we thanked?"]
    case "giving":
      return ["How does this month compare with last year?", "Which gifts have no fund?", "Who gave most this year?"]
    case "major-gifts":
      return ["Who is ready to ask?", "Who have I not spoken to in 60 days?", "What is still open?"]
    default:
      return GENERAL
  }
}

/**
 * The lines added to Scout's instructions. `donorRef` is the donor's name
 * already swapped for its placeholder; the real name never goes in here.
 */
export function viewPrompt(view: ScoutView, donor: { id: string; ref: string } | null): string {
  const lines = ["## Where the user is", `The user has Vantage open on: ${SCREEN_LABEL[view.screen]}.`]
  if (donor) {
    lines.push(
      `They are looking at the profile of ${donor.ref} (donor id ${donor.id}).`,
      `"She", "he", "they", "this donor" or "this person" with no one else named means ${donor.ref}: use that donor id with your tools instead of asking who.`
    )
  } else {
    lines.push('No donor is open. If they say "she", "he" or "this donor" without a name, ask who they mean.')
  }
  lines.push("Use this only to understand what they mean. Do not mention it unless it helps.")
  return lines.join("\n")
}
