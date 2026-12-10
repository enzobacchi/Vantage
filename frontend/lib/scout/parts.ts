/**
 * Reading a message's parts: which saved changes wait for a yes, what Scout is
 * doing right now in plain words, and whether an answer fits under the capture
 * bar or needs the panel.
 */

/** Write tools whose preview and result are drawn as one "save this" card. */
export const SAVE_TOOLS = new Set(["log_interaction", "create_task", "create_donation"])
/** Every tool that can write. A quick answer never handles one. */
const WRITE_TOOLS = new Set([...SAVE_TOOLS, "create_donor", "create_custom_report"])
/** Tools whose result is drawn as a card or chart. */
const CARD_TOOLS = new Set([
  "get_donation_metrics",
  "get_donation_timeseries",
  "compare_periods",
  "get_donor_health_score",
  "get_at_risk_donors",
  "create_custom_report",
])

export type Part = { type: string; state?: string; text?: string; toolCallId?: string; output?: unknown }

export type SaveOutput = {
  requires_confirmation?: boolean
  success?: boolean
  error?: unknown
  preview?: Record<string, unknown>
} & Record<string, unknown>

const toolOf = (part: Part) => (part.type.startsWith("tool-") ? part.type.slice(5) : null)

/** A message's save previews and finished saves, each group drawn as one card. */
export function groupSaveParts(parts: readonly Part[] | undefined) {
  const previews: { index: number; tool: string; output: SaveOutput }[] = []
  const results: { index: number; tool: string; output: SaveOutput }[] = []
  parts?.forEach((part, index) => {
    const tool = toolOf(part)
    if (!tool || !SAVE_TOOLS.has(tool) || part.state !== "output-available") return
    const output = part.output as SaveOutput | undefined
    if (output?.requires_confirmation) previews.push({ index, tool, output })
    else if (output?.success) results.push({ index, tool, output })
  })
  return { previews, results }
}

const WORKING: Record<string, string> = {
  search_donors: "Finding people",
  get_donor_summary: "Reading their record",
  get_donation_metrics: "Adding up gifts",
  compare_periods: "Comparing the two periods",
  get_donation_timeseries: "Looking through gifts",
  filter_donations: "Looking through gifts",
  get_recent_activity: "Looking through touchpoints",
  get_donor_locations: "Looking at where people live",
  get_donor_health_score: "Reading their record",
  get_at_risk_donors: "Finding who is slipping away",
  get_ready_to_ask: "Checking meters",
  create_custom_report: "Building the list",
  create_donor: "Getting that ready to save",
  create_donation: "Getting that ready to save",
  log_interaction: "Getting that ready to save",
  create_task: "Getting that ready to save",
}

const FINISHED = new Set(["output-available", "output-error"])

/** One plain line for what Scout is doing, from the step still running. */
export function workingWords(parts: readonly Part[] | undefined): string {
  for (let i = (parts?.length ?? 0) - 1; i >= 0; i--) {
    const part = parts![i]
    const tool = toolOf(part)
    if (tool && !FINISHED.has(part.state ?? "")) return `${WORKING[tool] ?? "Working it out"}…`
  }
  return "Working it out…"
}

/** True once any of Scout's own words have arrived. */
export function hasWords(parts: readonly Part[] | undefined): boolean {
  return (parts ?? []).some((p) => p.type === "text" && !!p.text?.trim())
}

export function wordsOf(parts: readonly Part[] | undefined): string {
  return (parts ?? [])
    .filter((p) => p.type === "text")
    .map((p) => p.text ?? "")
    .join("")
}

/** A quick answer is words only. A card, a chart or anything to save belongs in the panel. */
export function needsPanel(parts: readonly Part[] | undefined): boolean {
  return (parts ?? []).some((part) => {
    const tool = toolOf(part)
    return tool !== null && (WRITE_TOOLS.has(tool) || CARD_TOOLS.has(tool))
  })
}

/** Longer than this and a quick answer moves to the panel. */
export const QUICK_ANSWER_MAX_CHARS = 600
