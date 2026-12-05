import { NextResponse } from "next/server"

import { getCurrentUserOrgWithRole } from "@/lib/auth"
import { uploadImage, type ImageExt } from "@/lib/mailings/service"
import { getOrgFeatures } from "@/lib/org-features"
import { checkRateLimit } from "@/lib/rate-limit"
import { createAdminClient } from "@/lib/supabase/admin"

/**
 * Pictures inside a group email (Experience v2 Mailings). Signed-in members of
 * an organisation with `experience_v2` on. The picture is stored in that
 * organisation's own folder of the `mailing-images` bucket, named by its
 * content; its kind is read from its first bytes, never from the file name or
 * the type the browser declares.
 */

export const dynamic = "force-dynamic"

const MAX_BYTES = 2 * 1024 * 1024
const HOUR_MS = 60 * 60 * 1000

const error = (message: string, status: number) => NextResponse.json({ error: message }, { status })

/** The picture's kind from its signature; null for anything else. */
function sniff(b: Uint8Array): ImageExt | null {
  const starts = (sig: number[], at = 0) => b.length >= at + sig.length && sig.every((v, i) => b[at + i] === v)
  if (starts([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "png"
  if (starts([0xff, 0xd8, 0xff])) return "jpg"
  // "GIF87a" / "GIF89a"
  if (starts([0x47, 0x49, 0x46, 0x38]) && (b[4] === 0x37 || b[4] === 0x39) && b[5] === 0x61) return "gif"
  // "RIFF" .... "WEBP"
  if (starts([0x52, 0x49, 0x46, 0x46]) && starts([0x57, 0x45, 0x42, 0x50], 8)) return "webp"
  return null
}

export async function POST(request: Request) {
  try {
    const auth = await getCurrentUserOrgWithRole()
    if (!auth) return error("Sign in to add a picture.", 401)

    const admin = createAdminClient()
    const features = await getOrgFeatures(auth.orgId, admin)
    if (!features.experience_v2) return error("Not found.", 404)

    const limit = await checkRateLimit(`mailings-v2:image:${auth.userId}`, 120, HOUR_MS)
    if (limit.limited) return error("Too many pictures in a short time. Try again later.", 429)

    let form: FormData
    try {
      form = await request.formData()
    } catch {
      return error("Choose a picture to add.", 400)
    }
    const file = form.get("file")
    if (!(file instanceof File)) return error("Choose a picture to add.", 400)
    if (file.size === 0) return error("That file is empty.", 400)
    if (file.size > MAX_BYTES) return error("That picture is larger than 2 MB.", 413)

    const bytes = new Uint8Array(await file.arrayBuffer())
    if (bytes.byteLength > MAX_BYTES) return error("That picture is larger than 2 MB.", 413)
    const ext = sniff(bytes)
    if (!ext) return error("Use a PNG, JPEG, WebP or GIF picture.", 415)

    const url = await uploadImage(admin, auth.orgId, bytes, ext)
    return NextResponse.json({ url })
  } catch (e) {
    console.error("[mailings-v2] picture upload failed", e)
    return error("Couldn't add the picture. Try again.", 500)
  }
}
