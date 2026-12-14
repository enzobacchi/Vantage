import { describe, expect, it } from "vitest"

import { decodeFile, readTable } from "./file"

const bytes = (...values: number[]) => new Uint8Array(values)

describe("decodeFile", () => {
  it("reads UTF-8, with or without a byte-order mark", () => {
    expect(decodeFile(new TextEncoder().encode("Name\nJosé"))).toBe("Name\nJosé")
    expect(decodeFile(bytes(0xef, 0xbb, 0xbf, 0x4e))).toBe("N")
  })

  it("reads a file Excel saved in Windows-1252 instead of garbling accents", () => {
    // "José" with é as the single byte 0xE9, which is not valid UTF-8.
    expect(decodeFile(bytes(0x4a, 0x6f, 0x73, 0xe9))).toBe("José")
  })

  it("reads Excel's Unicode Text (UTF-16)", () => {
    expect(decodeFile(bytes(0xff, 0xfe, 0x4e, 0x00, 0xe9, 0x00))).toBe("Né")
    expect(decodeFile(bytes(0xfe, 0xff, 0x00, 0x4e, 0x00, 0xe9))).toBe("Né")
  })
})

describe("readTable", () => {
  it("splits the header from the rows under it", () => {
    expect(readTable("Name,Amount\nAda,\"$1,234.56\"\nBo,5")).toEqual({
      headers: ["Name", "Amount"],
      cells: [
        ["Ada", "$1,234.56"],
        ["Bo", "5"],
      ],
    })
  })

  it("keeps a blank line in the middle, so row numbers match the spreadsheet", () => {
    const table = readTable("Name\nAda\n\nBo\n")
    expect(table?.cells).toEqual([["Ada"], [""], ["Bo"]])
  })

  it("drops blank lines at the end", () => {
    expect(readTable("Name\nAda\n\n,\n")?.cells).toEqual([["Ada"]])
  })

  it("reads tab- and semicolon-separated files", () => {
    expect(readTable("Name\tAmount\nAda\t5")?.headers).toEqual(["Name", "Amount"])
    expect(readTable("Name;Amount\nAda;5")?.cells).toEqual([["Ada", "5"]])
  })

  it("is null when there is no row under the header", () => {
    expect(readTable("Name,Amount\n")).toBeNull()
    expect(readTable("")).toBeNull()
  })
})
