/** The whole of "which rows show": filter, sort, page. Pure. */

import { chipMatches } from "./chips"
import { matchesText, tokens } from "./show-me"
import { pageOf, sortRows } from "./sort"
import { NO_OWNER, type GivenTotals, type IndexRow, type ListState, type QueryResult, type StandContext } from "./types"

export function runQuery(
  rows: readonly IndexRow[],
  state: ListState,
  ctx: StandContext,
  tagMembers: ReadonlySet<string> | null,
  listMembers?: ReadonlySet<string> | null,
  /** Everyone's total for this year, needed only to sort by Given this year; null until it is loaded. */
  given: GivenTotals | null = null
): QueryResult {
  const toks = tokens(state.q)
  const kept = rows.filter((row) => {
    if (state.list !== null) {
      // A chosen list replaces the suggestion and the tag; words and owner still narrow it.
      if (!(listMembers != null && listMembers.has(row.id))) return false
    } else {
      if (!chipMatches(state.chip, row, ctx)) return false
      if (state.tagId !== null && !(tagMembers !== null && tagMembers.has(row.id))) return false
    }
    if (!matchesText(row, toks)) return false
    if (state.owner !== null) {
      if (state.owner === NO_OWNER ? row.assignedTo !== null : row.assignedTo !== state.owner) return false
    }
    return true
  })
  const matching = sortRows(kept, state.sort, ctx, given)
  const page = pageOf(matching, state.page)
  return { matching, rows: page.rows, page: page.page, from: page.from, to: page.to, total: matching.length }
}
