"use client"

import * as React from "react"
import { Suspense } from "react"
import { useSearchParams, useRouter } from "next/navigation"
import { toast } from "sonner"

import { acceptInvitation, getInvitationPreview } from "@/app/actions/team"
import { useAuthUser } from "@/hooks/use-auth-user"
import { Button } from "@/components/ui/button"
import { createBrowserSupabaseClient } from "@/lib/supabase/client"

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
      setPreviewError("Missing invite token.")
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

  if (!token) {
    return (
      <div className="flex min-h-svh w-full items-center justify-center p-6">
        <div className="text-center space-y-4">
          <h1 className="text-xl font-semibold">Invalid invite</h1>
          <p className="text-sm text-muted-foreground">
            This invite link is missing a token. Ask your admin for a new link.
          </p>
          <Button variant="outline" onClick={() => router.push("/login")}>
            Go to sign in
          </Button>
        </div>
      </div>
    )
  }

  if (previewError) {
    return (
      <div className="flex min-h-svh w-full items-center justify-center p-6">
        <div className="text-center space-y-4">
          <h1 className="text-xl font-semibold">Invalid or expired invite</h1>
          <p className="text-sm text-muted-foreground">{previewError}</p>
          <Button variant="outline" onClick={() => router.push("/login")}>
            Go to sign in
          </Button>
        </div>
      </div>
    )
  }

  if (authLoading) {
    return (
      <div className="flex min-h-svh w-full items-center justify-center p-6">
        <p className="text-sm text-muted-foreground">Loading…</p>
      </div>
    )
  }

  if (!user) {
    return (
      <div className="flex min-h-svh w-full items-center justify-center p-6">
        <div className="text-center space-y-4 max-w-sm">
          <h1 className="text-xl font-semibold">Join {orgName ?? "the team"}</h1>
          <p className="text-sm text-muted-foreground">
            {inviteEmail ? (
              <>This invitation is for <strong>{inviteEmail}</strong>. </>
            ) : null}
            Create an account to join, or sign in if you already have one.
          </p>
          <Button asChild className="w-full">
            <a href={signupUrl}>Create account</a>
          </Button>
          <Button asChild variant="outline" className="w-full">
            <a href={loginUrl}>I already have an account</a>
          </Button>
        </div>
      </div>
    )
  }

  const invitedEmailLower = (inviteEmail ?? "").trim().toLowerCase()
  const currentEmailLower = (user.email ?? "").trim().toLowerCase()
  const wrongAccount = invitedEmailLower && currentEmailLower !== invitedEmailLower

  if (wrongAccount) {
    return (
      <div className="flex min-h-svh w-full items-center justify-center p-6">
        <div className="text-center space-y-4 max-w-sm">
          <h1 className="text-xl font-semibold">Wrong account</h1>
          <p className="text-sm text-muted-foreground">
            This invite was sent to <strong>{inviteEmail}</strong>. You're signed in as{" "}
            <strong>{user.email}</strong>. Sign out and open this link again to sign in or create an
            account with the invited email.
          </p>
          <Button
            className="w-full"
            disabled={signingOut}
            onClick={async () => {
              setSigningOut(true)
              const supabase = createBrowserSupabaseClient()
              await supabase.auth.signOut()
              router.push(`/join?token=${encodeURIComponent(token)}`)
              router.refresh()
            }}
          >
            {signingOut ? "Signing out…" : "Sign out and use invite email"}
          </Button>
        </div>
      </div>
    )
  }

  return (
    <div className="flex min-h-svh w-full items-center justify-center p-6">
      <div className="w-full max-w-sm space-y-6 text-center">
        <h1 className="text-xl font-semibold">
          {joined ? "You’re in!" : "You’re invited"}
        </h1>
        <p className="text-sm text-muted-foreground">
          {joined ? (
            <>
              You joined <strong>{orgName ?? "the team"}</strong>. Redirecting to the app…
            </>
          ) : (
            <>
              You have been invited to join <strong>{orgName ?? "this organization"}</strong>.
            </>
          )}
        </p>
        <Button
          className="w-full"
          onClick={joined ? goToApp : handleJoin}
          disabled={joining}
        >
          {joining ? "Joining…" : joined ? "Go to app" : "Join team"}
        </Button>
      </div>
    </div>
  )
}

export default function JoinPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-svh w-full items-center justify-center p-6">
          <p className="text-sm text-muted-foreground">Loading…</p>
        </div>
      }
    >
      <JoinPageContent />
    </Suspense>
  )
}
