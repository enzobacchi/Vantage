"use client"

import * as React from "react"
import { Suspense } from "react"
import { useSearchParams, useRouter } from "next/navigation"
import { toast } from "sonner"

import { acceptInvitation, getInvitationPreview } from "@/app/actions/team"
import { useAuthUser } from "@/hooks/use-auth-user"
import { createBrowserSupabaseClient } from "@/lib/supabase/client"
import { FormMessage } from "@/components/v2/signed-out/form-message"
import {
  PRIMARY_BUTTON,
  SECONDARY_BUTTON,
  SignedOutSkeleton,
  SignedOutTitle,
} from "@/components/v2/signed-out/signed-out-shell"

function JoinPageContent() {
  const searchParams = useSearchParams()
  const router = useRouter()
  const token = searchParams.get("token") ?? ""
  const { user, loading: authLoading } = useAuthUser()
  const [orgName, setOrgName] = React.useState<string | null>(null)
  const [inviteEmail, setInviteEmail] = React.useState<string | null>(null)
  const [previewError, setPreviewError] = React.useState<string | null>(null)
  const [joining, setJoining] = React.useState(false)
  const [joined, setJoined] = React.useState(false)
  const [signingOut, setSigningOut] = React.useState(false)

  React.useEffect(() => {
    if (!token.trim()) {
      setPreviewError("This link is missing its invitation code.")
      return
    }
    getInvitationPreview(token).then((r) => {
      if (r.error) setPreviewError(r.error)
      else {
        setOrgName(r.orgName ?? "this organization")
        setInviteEmail(r.email ?? null)
      }
    })
  }, [token])

  // A signed-out invitee chooses: most are new to Vantage and need the sign-up
  // form (which keeps `next` through email confirmation); people who already
  // have a login sign in. Both come back here to accept.
  const { loginUrl, signupUrl } = React.useMemo(() => {
    if (!token) return { loginUrl: "/login", signupUrl: "/signup" }
    const next = encodeURIComponent(`/join?token=${encodeURIComponent(token)}`)
    return { loginUrl: `/login?next=${next}`, signupUrl: `/signup?next=${next}` }
  }, [token])

  const handleJoin = async () => {
    if (!token) return
    setJoining(true)
    try {
      const result = await acceptInvitation(token)
      if (result.error) {
        toast.error(result.error)
        return
      }
      toast.success(`You joined ${result.orgName ?? "the team"}.`)
      setJoined(true)
      // Redirect to dashboard after a short delay so the success state is visible
      setTimeout(() => {
        window.location.href = "/dashboard"
      }, 800)
    } finally {
      setJoining(false)
    }
  }

  const goToApp = () => {
    window.location.href = "/dashboard"
  }

  const cannotUse = (reason: string) => (
    <div className="flex flex-col">
      <SignedOutTitle title="This invitation can't be used">
        {/[.!?]$/.test(reason.trim()) ? reason.trim() : `${reason.trim()}.`} Ask whoever invited you for a new one.
      </SignedOutTitle>
      <button type="button" className={SECONDARY_BUTTON} onClick={() => router.push("/login")}>
        Go to sign in
      </button>
    </div>
  )

  if (!token) {
    return cannotUse("This link is missing its invitation code.")
  }

  if (previewError) {
    return cannotUse(previewError)
  }

  if (authLoading) {
    return <SignedOutSkeleton />
  }

  const org = orgName ?? "the team"

  if (!user) {
    return (
      <div className="flex flex-col">
        <SignedOutTitle title={`Join ${org}`}>
          {inviteEmail ? (
            <>This invitation is for <strong className="font-semibold text-ink">{inviteEmail}</strong>. </>
          ) : null}
          Create an account to join, or sign in if you already have one.
        </SignedOutTitle>
        <div className="flex flex-col gap-3">
          <a href={signupUrl} className={PRIMARY_BUTTON}>
            Create account
          </a>
          <a href={loginUrl} className={SECONDARY_BUTTON}>
            I already have an account
          </a>
        </div>
      </div>
    )
  }

  const invitedEmailLower = (inviteEmail ?? "").trim().toLowerCase()
  const currentEmailLower = (user.email ?? "").trim().toLowerCase()
  const wrongAccount = invitedEmailLower && currentEmailLower !== invitedEmailLower

  if (wrongAccount) {
    return (
      <div className="flex flex-col">
        <SignedOutTitle title="This invitation is for someone else">
          It was sent to <strong className="font-semibold text-ink">{inviteEmail}</strong>. You&apos;re signed in as <strong className="font-semibold text-ink">{user.email}</strong>.
        </SignedOutTitle>
        <button
          type="button"
          className={PRIMARY_BUTTON}
          disabled={signingOut}
          onClick={async () => {
            setSigningOut(true)
            const supabase = createBrowserSupabaseClient()
            await supabase.auth.signOut()
            router.push(`/join?token=${encodeURIComponent(token)}`)
            router.refresh()
          }}
        >
          {signingOut ? "Signing out…" : "Sign out and use the invited email"}
        </button>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-4">
      <SignedOutTitle title={`Join ${org}`}>
        {joined ? null : `You've been invited to join ${org} on Vantage.`}
      </SignedOutTitle>
      {joined && (
        <FormMessage tone="good">You joined {org}. Taking you in…</FormMessage>
      )}
      <button
        type="button"
        className={PRIMARY_BUTTON}
        onClick={joined ? goToApp : handleJoin}
        disabled={joining}
      >
        {joining ? "Joining…" : joined ? "Go to app" : "Join team"}
      </button>
    </div>
  )
}

export default function JoinPage() {
  return (
    <Suspense
      fallback={<SignedOutSkeleton />}
    >
      <JoinPageContent />
    </Suspense>
  )
}
