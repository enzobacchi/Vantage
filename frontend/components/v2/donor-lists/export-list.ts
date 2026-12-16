import { getListExportV2 } from "@/app/actions/donor-lists"
import { mergeValues, type PageValues } from "@/lib/catalogue/cells"
import { exportCells, exportHeaders } from "@/lib/catalogue/export"
import { partOf, type ColumnId, type PartId } from "@/lib/catalogue/parts"
import { buildDonorCsv } from "@/lib/donors-list/csv"
import type { ExportRow } from "@/lib/donors-list/types"

/** How many people the server is asked for at a time. */
export const EXPORT_BATCH = 500

function download(csv: string, fileName: string) {
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" })
  const url = URL.createObjectURL(blob)
  const link = document.createElement("a")
  link.href = url
  link.download = fileName
  link.click()
  URL.revokeObjectURL(url)
}

/**
 * Builds and downloads one file for these people, in this order: today's Donors columns, then the
 * list's columns that file does not already have. The people are asked for in batches, one at a
 * time; if any batch fails nothing is downloaded. `local` writes the columns the browser already
 * holds (Where they stand, Meter, Owner). Resolves to the number of people written, or null when
 * the file could not be made.
 */
export async function exportListFile(args: {
  ids: readonly string[]
  columns: readonly ColumnId[]
  fileName: string
  local: Partial<Record<PartId, (donorId: string) => string>>
}): Promise<number | null> {
  const { ids, columns } = args
  // The file already has a column for every field, so field columns are not sent: one whose
  // field was deleted meanwhile would make the server refuse the whole file.
  const parts = columns.filter((id) => partOf(id) !== null)
  if (ids.length === 0) return null
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const rows = new Map<string, ExportRow>()
  let values: PageValues = {}
  let customFields: Array<{ key: string; label: string }> | null = null
  try {
    for (let at = 0; at < ids.length; at += EXPORT_BATCH) {
      const res = await getListExportV2({ ids: ids.slice(at, at + EXPORT_BATCH), parts: [...parts], timeZone })
      if (!res.ok) return null
      for (const row of res.rows) rows.set(row.id, row)
      values = mergeValues(values, res.values)
      // One set of custom columns for the whole file: the first batch's.
      customFields ??= res.customFields
    }
  } catch {
    return null
  }
  // Someone deleted since the page loaded has no row: they are left out.
  const ordered = ids.map((id) => rows.get(id)).filter((row): row is ExportRow => row !== undefined)
  if (ordered.length === 0) return null
  const csv = buildDonorCsv(ordered, customFields ?? [], {
    headers: exportHeaders(columns),
    cells: (donorId) => exportCells(columns, donorId, values, args.local),
  })
  download(csv, args.fileName)
  return ordered.length
}
