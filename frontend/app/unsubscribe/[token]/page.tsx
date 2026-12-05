import type { Metadata } from "next"

import { isToken } from "@/lib/mailings/links"
import { findByToken, optOutReason, orgDisplayName } from "@/lib/mailings/service"
import { createAdminClient } from "@/lib/supabase/admin"

import { UnsubscribeForm } from "./unsubscribe-form"

/**
 * PUBLIC, no session: where each group email's "Unsubscribe" link leads. Not
 * inside the app frame: no menu, no sign-in, no links into the app. It shows
 * the organisation's name only, never the person's name or address. The token
 * is the only credential (see lib/mailings/service.ts `findByToken`).
 */

export const dynamic = "force-dynamic"

export const metadata: Metadata = {
  title: "Email preferences",
  robots: { index: false, follow: false },
}

type PageProps = { params: Promise<{ token: string }> }

type State =
  | { kind: "test" }
  | { kind: "invalid" }
  | { kind: "found"; orgName: string; out: boolean; canResubscribe: boolean }

async function stateFor(token: string): Promise<State> {
  if (token === "test") return { kind: "test" }
  if (!isToken(token)) return { kind: "invalid" }
  try {
    const admin = createAdminClient()
    const found = await findByToken(admin, token)
    if (!found) return { kind: "invalid" }
    const [orgName, reason] = await Promise.all([
      orgDisplayName(admin, found.orgId),
      optOutReason(admin, found.orgId, found.emailKey),
    ])
    return { kind: "found", orgName, out: reason !== null, canResubscribe: reason === "unsubscribed" }
  } catch (e) {
    console.error("[mailings-v2] unsubscribe page failed", e)
    return { kind: "invalid" }
  }
}

export default async function UnsubscribePage({ params }: PageProps) {
  const { token } = await params
  const state = await stateFor(token)

  return (
    <main className="flex min-h-dvh items-center justify-center bg-background px-6 py-16 text-foreground">
      <div className="w-full max-w-md rounded-lg border border-border bg-card p-8 shadow-sm">
        {state.kind === "test" && (
          <p className="text-base text-foreground">This was a test. In the real email this link is each person&apos;s own.</p>
        )}
        {state.kind === "invalid" && <p className="text-base text-foreground">This link is no longer valid.</p>}
        {state.kind === "found" && (
          <UnsubscribeForm
            token={token}
            orgName={state.orgName}
            initiallyOut={state.out}
            canResubscribe={state.canResubscribe}
          />
        )}
      </div>
    </main>
  )
}
