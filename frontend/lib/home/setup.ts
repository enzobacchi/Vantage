export const CONNECTIONS_HREF = "/settings?tab=integrations"
/** Giving, with the add-a-gift sheet open (the same address as ADD_GIFT_HREF in lib/giving/add-gift.ts; a unit test keeps them equal). */
export const LOG_GIFT_HREF = "/dashboard?view=donations&add=1"

export interface SetupProgress {
  hasPeople: boolean
  hasQuickBooks: boolean
  hasTouchpoint: boolean
}

export type SetupStepId = "people" | "quickbooks" | "touchpoint"

export type SetupAction =
  | { id: "import"; label: string; kind: "link"; href: string; primary: boolean }
  | { id: "add_person"; label: string; kind: "donors"; primary: false }
  | { id: "connect_quickbooks"; label: string; kind: "link"; href: string; primary: false }
  | { id: "log_touchpoint"; label: string; kind: "quick_log" | "capture"; primary: false }

export interface SetupStep {
  id: SetupStepId
  title: string
  /** One line of help, shown while the step is not done. */
  help: string
  done: boolean
  /** Buttons, only while not done. */
  actions: SetupAction[]
  /** A plain sentence shown instead of buttons when the step cannot be acted on yet; else null. */
  note: string | null
}

export interface SetupChecklist {
  steps: SetupStep[]
  doneCount: number
  total: number
  countLine: string
}

/** People and a first touchpoint. QuickBooks never counts here. */
export function basicsDone(p: SetupProgress): boolean {
  return p.hasPeople && p.hasTouchpoint
}

/** The checklist shows until the basics are done. */
export function shouldShowSetup(p: SetupProgress): boolean {
  return !basicsDone(p)
}

export function buildSetupChecklist(
  p: SetupProgress,
  opts: { canConnectQuickBooks: boolean; quickLog: boolean }
): SetupChecklist {
  const people: SetupStep = {
    id: "people",
    title: "Bring in your people",
    help: "Import a spreadsheet from your old system, or add someone by hand.",
    done: p.hasPeople,
    actions: p.hasPeople
      ? []
      : [
          { id: "import", label: "Bring in a spreadsheet", kind: "link", href: CONNECTIONS_HREF, primary: true },
          { id: "add_person", label: "Add a person", kind: "donors", primary: false },
        ],
    note: null,
  }

  let qbActions: SetupAction[] = []
  let qbNote: string | null = null
  if (!p.hasQuickBooks) {
    if (opts.canConnectQuickBooks) {
      qbActions = [
        { id: "connect_quickbooks", label: "Connect QuickBooks", kind: "link", href: CONNECTIONS_HREF, primary: false },
      ]
    } else {
      qbNote = "An owner or admin can connect it."
    }
  }
  const quickbooks: SetupStep = {
    id: "quickbooks",
    title: "Connect QuickBooks",
    help: "Gifts recorded in QuickBooks then arrive here on their own.",
    done: p.hasQuickBooks,
    actions: qbActions,
    note: qbNote,
  }

  let tpActions: SetupAction[] = []
  let tpNote: string | null = null
  if (!p.hasTouchpoint) {
    if (!p.hasPeople) {
      tpNote = "After your people are in."
    } else {
      tpActions = [
        opts.quickLog
          ? { id: "log_touchpoint", label: "Log a touchpoint", kind: "quick_log", primary: false }
          : { id: "log_touchpoint", label: "Tell Scout", kind: "capture", primary: false },
      ]
    }
  }
  const touchpoint: SetupStep = {
    id: "touchpoint",
    title: "Tell Scout about a touchpoint",
    help: "A coffee, a call, a text. One sentence is enough.",
    done: p.hasTouchpoint,
    actions: tpActions,
    note: tpNote,
  }

  const steps = [people, quickbooks, touchpoint]
  const doneCount = steps.filter((s) => s.done).length
  return { steps, doneCount, total: 3, countLine: `${doneCount} of 3 done` }
}

/** localStorage key that remembers "Hide" for one organisation in this browser. */
export function setupHiddenKey(orgId: string): string {
  return `vantage-v2-setup-hidden:${orgId}`
}

export function needsYouEmptyLine(hasPeople: boolean | null): string {
  if (hasPeople === false) {
    return "Nobody is here yet. Once your people are in, this is where you see who is ready to ask, who to thank and which follow-ups are due."
  }
  return "You're caught up. When a meter fills, a follow-up comes due or a gift needs a thank-you, it shows here."
}

export function recentGiftsEmptyLine(quickBooksConnected: boolean | null): string {
  if (quickBooksConnected === true) return "No gifts in the last 7 days. New ones show here as they arrive."
  if (quickBooksConnected === false) {
    return "No gifts in the last 7 days. Connect QuickBooks and they arrive on their own, or log one by hand."
  }
  return "No gifts in the last 7 days."
}
