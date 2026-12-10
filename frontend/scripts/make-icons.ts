/**
 * Draws the app icons into public/ from lib/frame-extras/icon.ts.
 * Run from frontend/: npx tsx scripts/make-icons.ts
 */
import fs from "node:fs"
import path from "node:path"
import sharp from "sharp"

import { iconSvg } from "../lib/frame-extras/icon"

const publicDir = path.resolve(__dirname, "..", "public")

/** Render at high density, then resize, so small sizes stay crisp. */
async function png(svg: string, size: number): Promise<Buffer> {
  const big = await sharp(Buffer.from(svg), { density: 600 })
    .resize(size * 4, size * 4)
    .png()
    .toBuffer()
  return sharp(big).resize(size, size, { kernel: "lanczos3" }).png({ compressionLevel: 9 }).toBuffer()
}

function ico(images: ReadonlyArray<{ size: number; data: Buffer }>): Buffer {
  const header = Buffer.alloc(6)
  header.writeUInt16LE(0, 0)
  header.writeUInt16LE(1, 2)
  header.writeUInt16LE(images.length, 4)
  const entries = Buffer.alloc(16 * images.length)
  let offset = 6 + entries.length
  images.forEach((img, i) => {
    const o = i * 16
    entries.writeUInt8(img.size >= 256 ? 0 : img.size, o)
    entries.writeUInt8(img.size >= 256 ? 0 : img.size, o + 1)
    entries.writeUInt8(0, o + 2)
    entries.writeUInt8(0, o + 3)
    entries.writeUInt16LE(1, o + 4)
    entries.writeUInt16LE(32, o + 6)
    entries.writeUInt32LE(img.data.length, o + 8)
    entries.writeUInt32LE(offset, o + 12)
    offset += img.data.length
  })
  return Buffer.concat([header, entries, ...images.map((i) => i.data)])
}

async function main(): Promise<void> {
  const bare = iconSvg()
  const write = (name: string, data: Buffer | string) => {
    fs.writeFileSync(path.join(publicDir, name), data)
    const bytes = typeof data === "string" ? Buffer.byteLength(data) : data.length
    console.log(`${name}\t${bytes} bytes`)
  }

  write("icon.svg", iconSvg({ adaptive: true }))
  write("icon-32.png", await png(bare, 32))
  write("apple-icon.png", await png(iconSvg({ square: true }), 180))
  const tile = iconSvg({ tile: true })
  write("icon-192.png", await png(tile, 192))
  write("icon-512.png", await png(tile, 512))
  write("icon-maskable-512.png", await png(iconSvg({ maskable: true }), 512))

  const sizes = [16, 32, 48]
  const images = await Promise.all(sizes.map(async (size) => ({ size, data: await png(bare, size) })))
  write("favicon.ico", ico(images))
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
