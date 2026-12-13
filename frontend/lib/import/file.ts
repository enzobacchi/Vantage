/** A chosen file -> its text -> the header row and the rows under it. Pure. */

import Papa from "papaparse"

/**
 * The file's text. Excel on Windows saves "CSV" in Windows-1252 unless told otherwise, and
 * "Unicode Text" in UTF-16: read as UTF-8, both turn accented letters into question marks.
 */
export function decodeFile(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes)
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes)
  const utf8 = new TextDecoder("utf-8").decode(bytes)
  // U+FFFD is what a byte that is not UTF-8 decodes to.
  return utf8.includes("�") ? new TextDecoder("windows-1252").decode(bytes) : utf8
}

export interface Table {
  headers: string[]
  /** Every line under the header, blank ones included: line `i` is spreadsheet row `i + 2`. */
  cells: string[][]
}

const isBlank = (line: readonly string[]) => !line.some((cell) => (cell ?? "").trim() !== "")

/** Null when the file has no header or nothing under it. Commas, tabs and semicolons are all read. */
export function readTable(text: string): Table | null {
  const lines = Papa.parse<string[]>(text, { skipEmptyLines: false }).data
  while (lines.length > 0 && isBlank(lines[lines.length - 1])) lines.pop()
  if (lines.length < 2 || isBlank(lines[0])) return null
  return { headers: lines[0], cells: lines.slice(1) }
}
