/**
 * Rows grouped so every row in a group has exactly the same keys.
 *
 * supabase-js sends a bulk upsert with the union of its rows' keys as the columns, and a key
 * missing from one row is written as null for that row. So one upsert that mixes donors given a
 * new map pin with donors that keep theirs would wipe the kept pins. Upsert each group on its own.
 */
export function groupBySameKeys<T extends Record<string, unknown>>(rows: T[]): T[][] {
  const groups = new Map<string, T[]>()
  for (const row of rows) {
    const key = Object.keys(row).sort().join("\u0000")
    const group = groups.get(key)
    if (group) group.push(row)
    else groups.set(key, [row])
  }
  return [...groups.values()]
}
