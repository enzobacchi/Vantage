/** "Show me": typed words, and the tag or owner suggestions they point at. Pure. */

import { NO_OWNER, type FilterSuggestion, type IndexRow, type OwnerOption, type TagOption } from "./types"

const MAX_QUERY_CHARS = 100
const MAX_TOKENS = 8
const MAX_SUGGESTIONS = 4

/** Lower case, no accents, every run of anything but letters and digits a single space. */
export function normalise(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
}

/** The words of the first 100 characters: two letters or more, at most eight. */
export function tokens(q: string): string[] {
  return normalise(q.slice(0, MAX_QUERY_CHARS))
    .split(" ")
    .filter((w) => w.length >= 2)
    .slice(0, MAX_TOKENS)
}

export function matchesText(row: IndexRow, toks: readonly string[]): boolean {
  if (toks.length === 0) return true
  const hay = normalise(`${row.name} ${row.city ?? ""} ${row.state ?? ""}`)
  return toks.every((t) => hay.includes(t))
}

function everyTokenStartsAWord(toks: readonly string[], name: string): boolean {
  const words = normalise(name).split(" ").filter(Boolean)
  return toks.every((t) => words.some((w) => w.startsWith(t)))
}

const byName = (a: string, b: string): number => a.localeCompare(b, "en", { sensitivity: "base" })

export function suggestFilters(
  q: string,
  tags: readonly TagOption[],
  owners: readonly OwnerOption[],
  viewerId: string
): FilterSuggestion[] {
  const toks = tokens(q)
  if (toks.length === 0) return []

  const out: FilterSuggestion[] = []

  const tagHits = tags.filter((t) => everyTokenStartsAWord(toks, t.name)).sort((a, b) => byName(a.name, b.name))
  const seenTags = new Set<string>()
  for (const t of tagHits) {
    if (seenTags.has(t.id)) continue
    seenTags.add(t.id)
    out.push({ kind: "tag", tagId: t.id, label: `Tagged ${t.name}` })
  }

  const wantsViewer = toks.length === 1 && (toks[0] === "me" || toks[0] === "mine" || toks[0] === "my")
  const ownerHits = owners.filter((o) => everyTokenStartsAWord(toks, o.name))
  if (wantsViewer && !ownerHits.some((o) => o.userId === viewerId)) {
    ownerHits.push(owners.find((o) => o.userId === viewerId) ?? { userId: viewerId, name: "" })
  }
  ownerHits.sort((a, b) => byName(a.name, b.name))
  const seenOwners = new Set<string>()
  for (const o of ownerHits) {
    if (seenOwners.has(o.userId)) continue
    seenOwners.add(o.userId)
    const first = o.name.trim().split(/\s+/)[0] ?? ""
    out.push({
      kind: "owner",
      owner: o.userId,
      label: o.userId === viewerId ? "You look after" : `${first} looks after`,
    })
  }

  const nq = normalise(q.slice(0, MAX_QUERY_CHARS))
  if (nq.length >= 4 && ["no one", "nobody", "unassigned"].some((w) => w.startsWith(nq))) {
    out.push({ kind: "owner", owner: NO_OWNER, label: "No one looks after" })
  }

  return out.slice(0, MAX_SUGGESTIONS)
}
