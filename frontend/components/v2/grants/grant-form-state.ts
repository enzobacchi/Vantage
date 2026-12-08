import type { LinkedDonor } from "@/components/v2/grants/funder-link"
import type { OneOffRow } from "@/components/v2/grants/one-off-rows"
import type { GrantKind, GrantView, RepeatCadence, RepeatRule } from "@/lib/grants/types"

export interface FormState {
  funderName: string
  linked: LinkedDonor | null
  purpose: string
  kind: GrantKind
  awardedAmount: string
  startsOn: string
  endsOn: string
  cadence: "" | RepeatCadence
  repeatDay: string
  repeatLabel: string
  labelTouched: boolean
  note: string
  oneOffs: OneOffRow[]
}

let rowCounter = 0
export function newRow(partial: Partial<OneOffRow> = {}): OneOffRow {
  rowCounter += 1
  return { key: `row-${rowCounter}`, title: "", dueOn: "", paymentFollowsAmount: "", ...partial }
}

export function initialState(view: GrantView | null): FormState {
  if (!view) {
    return {
      funderName: "",
      linked: null,
      purpose: "",
      kind: "reimbursement",
      awardedAmount: "",
      startsOn: "",
      endsOn: "",
      cadence: "",
      repeatDay: "",
      repeatLabel: "",
      labelTouched: false,
      note: "",
      oneOffs: [],
    }
  }
  const g = view.grant
  return {
    funderName: g.funderName,
    linked: g.donorId && g.donorName ? { id: g.donorId, name: g.donorName } : null,
    purpose: g.purpose ?? "",
    kind: g.kind,
    awardedAmount: String(g.awardedAmount),
    startsOn: g.startsOn,
    endsOn: g.endsOn ?? "",
    cadence: g.repeat?.cadence ?? "",
    repeatDay: g.repeat ? String(g.repeat.day) : "",
    repeatLabel: g.repeat?.label ?? "",
    labelTouched: g.repeat !== null,
    note: g.note ?? "",
    // Only the one-offs that can still change: not sent, not made by the repeating rule.
    oneOffs: view.items
      .filter((i) => !i.fromRepeat && i.sentAt === null)
      .sort((a, b) => a.dueOn.localeCompare(b.dueOn))
      .map((i) =>
        newRow({
          id: i.id,
          title: i.title,
          dueOn: i.dueOn,
          paymentFollowsAmount: i.paymentFollowsAmount === null ? "" : String(i.paymentFollowsAmount),
        })
      ),
  }
}

/** The repeating rule the fields describe, when they describe a whole one. */
export function ruleOf(s: FormState, label: string): RepeatRule | null {
  if (s.cadence === "") return null
  const day = /^\d{1,2}$/.test(s.repeatDay.trim()) ? Number(s.repeatDay.trim()) : NaN
  const name = label.trim()
  if (!(day >= 1 && day <= 31) || name === "" || name.length > 80) return null
  return { cadence: s.cadence, day, label: name }
}

