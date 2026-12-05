"use server"

import { isToken } from "@/lib/mailings/links"
import { addOptOut, findByToken, removeOptOut } from "@/lib/mailings/service"
import { checkRateLimit } from "@/lib/rate-limit"
import { createAdminClient } from "@/lib/supabase/admin"

/**
 * PUBLIC, no session: the two buttons of the unsubscribe page. The token in
 * the link is the only credential; it is checked again here, each token may
 * act 10 times an hour, and the answer is only whether it worked. Nothing
 * about the person is returned.
 */

const HOUR_MS = 60 * 60 * 1000

async function withToken(
  token: unknown,
  act: (found: { orgId: string; mailingId: string; emailKey: string }) => Promise<boolean>,
): Promise<{ ok: boolean }> {
  try {
    if (typeof token !== "string" || !isToken(token)) return { ok: false }
    const limit = await checkRateLimit(`mailings-v2:unsubscribe-page:${token}`, 10, HOUR_MS)
    if (limit.limited) return { ok: false }
    const admin = createAdminClient()
    const found = await findByToken(admin, token)
    if (!found) return { ok: false }
    return { ok: await act(found) }
  } catch (e) {
    console.error("[mailings-v2] unsubscribe page action failed", e)
    return { ok: false }
  }
}

export async function unsubscribe(token: string): Promise<{ ok: boolean }> {
  return withToken(token, async (found) => {
    await addOptOut(createAdminClient(), {
      orgId: found.orgId,
      emailKey: found.emailKey,
      reason: "unsubscribed",
      mailingId: found.mailingId,
    })
    return true
  })
}

/** Clears only the person's own unsubscribe; a bounce or complaint stays. */
export async function resubscribe(token: string): Promise<{ ok: boolean }> {
  return withToken(token, (found) => removeOptOut(createAdminClient(), found.orgId, found.emailKey))
}
