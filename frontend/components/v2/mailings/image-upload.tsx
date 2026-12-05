"use client"

import * as React from "react"

import { BTN_SECONDARY } from "@/components/v2/home/home-utils"
import type { ImageBlock } from "@/lib/mailings/types"

const MAX_WIDTH = 1200
const MAX_BYTES = 2 * 1024 * 1024
const ACCEPT = "image/png,image/jpeg,image/webp,image/gif"
const TYPES = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"])
const TOO_LARGE = "That picture is too large. Try a smaller one."

interface Prepared {
  blob: Blob
  width: number
  height: number
  name: string
}

class PictureError extends Error {}

function extensionOf(type: string): string {
  return type === "image/jpeg" ? "jpg" : type.slice("image/".length)
}

/** Gifs go as they are; the rest are drawn smaller (1200px wide at most) and saved again as the same type. */
async function prepare(file: File): Promise<Prepared> {
  if (!TYPES.has(file.type)) throw new PictureError("Choose a PNG, JPEG, WebP or GIF picture.")
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file)
  } catch {
    throw new PictureError("That file could not be read as a picture.")
  }
  try {
    if (file.type === "image/gif") {
      if (file.size > MAX_BYTES) throw new PictureError(TOO_LARGE)
      return { blob: file, width: bitmap.width, height: bitmap.height, name: file.name }
    }
    const scale = Math.min(1, MAX_WIDTH / bitmap.width)
    const width = Math.max(1, Math.round(bitmap.width * scale))
    const height = Math.max(1, Math.round(bitmap.height * scale))
    const canvas = document.createElement("canvas")
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext("2d")
    if (!context) throw new PictureError("That picture could not be made smaller. Try another.")
    context.drawImage(bitmap, 0, 0, width, height)
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, file.type, file.type === "image/jpeg" ? 0.85 : undefined)
    )
    if (!blob) throw new PictureError("That picture could not be made smaller. Try another.")
    if (blob.size > MAX_BYTES) throw new PictureError(TOO_LARGE)
    return { blob, width, height, name: `picture.${extensionOf(blob.type || file.type)}` }
  } finally {
    bitmap.close()
  }
}

async function upload(prepared: Prepared): Promise<string> {
  const form = new FormData()
  form.append("file", prepared.blob, prepared.name)
  let response: Response
  try {
    response = await fetch("/api/mailings/image", { method: "POST", body: form })
  } catch {
    throw new PictureError("Couldn't upload that picture. Check your connection and try again.")
  }
  let body: { url?: unknown; error?: unknown } = {}
  try {
    body = (await response.json()) as typeof body
  } catch {
    // Handled below.
  }
  if (response.ok && typeof body.url === "string") return body.url
  throw new PictureError(typeof body.error === "string" && body.error ? body.error : "Couldn't upload that picture. Try again.")
}

interface ImageUploadProps {
  block: ImageBlock
  /** Id of the button, so the form can focus it. */
  buttonId: string
  error: string | null
  onUploaded: (patch: { url: string; width: number; height: number }) => void
  onBlur: () => void
}

export function ImageUpload({ block, buttonId, error, onUploaded, onBlur }: ImageUploadProps) {
  const inputRef = React.useRef<HTMLInputElement>(null)
  const [busy, setBusy] = React.useState(false)
  const [problem, setProblem] = React.useState<string | null>(null)
  const alive = React.useRef(true)
  React.useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  async function choose(file: File) {
    setBusy(true)
    setProblem(null)
    try {
      const prepared = await prepare(file)
      const url = await upload(prepared)
      if (alive.current) onUploaded({ url, width: prepared.width, height: prepared.height })
    } catch (e) {
      if (alive.current) setProblem(e instanceof PictureError ? e.message : "Couldn't upload that picture. Try again.")
    } finally {
      if (alive.current) setBusy(false)
    }
  }

  const message = problem ?? error
  const errorId = `${buttonId}-error`
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <span className="font-semibold text-ink" id={`${buttonId}-label`}>
        Picture
      </span>
      {block.url && (
        // eslint-disable-next-line @next/next/no-img-element -- an uploaded file in the organisation's own folder
        <img
          src={block.url}
          alt={block.alt}
          width={block.width ?? undefined}
          height={block.height ?? undefined}
          className="max-h-40 w-auto max-w-full self-start rounded-xl border border-border bg-surface object-contain"
        />
      )}
      <input
        ref={inputRef}
        type="file"
        accept={ACCEPT}
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ""
          if (file) void choose(file)
        }}
      />
      <div className="flex flex-wrap items-center gap-3">
        <button
          id={buttonId}
          type="button"
          className={BTN_SECONDARY}
          disabled={busy}
          aria-labelledby={`${buttonId}-label ${buttonId}`}
          aria-describedby={message ? errorId : undefined}
          onClick={() => inputRef.current?.click()}
          onBlur={onBlur}
        >
          {busy ? "Uploading…" : block.url ? "Replace" : "Choose a picture"}
        </button>
        <span className="text-sm leading-5 text-ink-2">PNG, JPEG, WebP or GIF. 2 MB at most.</span>
      </div>
      <div role="status" aria-live="polite" className="text-base">
        {busy && <span className="sr-only">Uploading the picture</span>}
        {message && (
          <p id={errorId} className="m-0 text-red">
            {message}
          </p>
        )}
      </div>
    </div>
  )
}
