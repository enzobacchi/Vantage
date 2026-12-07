"use client"

import { Suspense, useEffect, useRef, useState } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import Link from "next/link"
import { createBrowserSupabaseClient } from "@/lib/supabase/client"
import { newPasswordProblem } from "@/lib/signed-out/messages"
import { FormMessage } from "@/components/v2/signed-out/form-message"
import { PasswordField } from "@/components/v2/signed-out/password-field"
import {
  PRIMARY_BUTTON,
  SignedOutSkeleton,
  SignedOutTitle,
  TEXT_LINK,
} from "@/components/v2/signed-out/signed-out-shell"

function ResetPasswordForm() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const [password, setPassword] = useState("")
  const [confirmPassword, setConfirmPassword] = useState("")
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [problem, setProblem] = useState<{ field: "password" | "confirm-password"; text: string } | null>(null)
  const passwordRef = useRef<HTMLInputElement>(null)
  const confirmPasswordRef = useRef<HTMLInputElement>(null)
  const [linkExpired, setLinkExpired] = useState(false)

  // Create client once on mount so it processes the #access_token hash fragment
  const [supabase] = useState(() => createBrowserSupabaseClient())

  useEffect(() => {
    // Check for explicit errors first
    if (searchParams.get("error") === "expired") {
      setLinkExpired(true)
      return
    }
    const hash = window.location.hash
    if (hash.includes("error_code=otp_expired") || hash.includes("error=access_denied")) {
      setLinkExpired(true)
      return
    }

    // @supabase/ssr defaults to PKCE flow and only looks for ?code= in query params.
    // The recovery link uses implicit flow (#access_token=...&type=recovery in hash),
    // so we manually parse the hash and establish the session.
    if (hash) {
      const params = new URLSearchParams(hash.substring(1))
      const accessToken = params.get("access_token")
      const refreshToken = params.get("refresh_token")
      if (accessToken && refreshToken) {
        supabase.auth.setSession({ access_token: accessToken, refresh_token: refreshToken })
      }
    }
  }, [searchParams, supabase])

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)

    setProblem(null)
    const found = newPasswordProblem(password, confirmPassword)
    if (found) {
      setProblem(found)
      ;(found.field === "password" ? passwordRef : confirmPasswordRef).current?.focus()
      return
    }

    setLoading(true)
    try {
      const { error: updateError } = await supabase.auth.updateUser({
        password,
      })
      if (updateError) {
        // If session is missing/expired, show the expired link UI
        if (updateError.message.toLowerCase().includes("session") ||
            updateError.status === 401) {
          setLinkExpired(true)
          return
        }
        setError(updateError.message)
        return
      }
      router.push("/dashboard")
      router.refresh()
    } finally {
      setLoading(false)
    }
  }

  if (linkExpired) {
    return (
      <div className="flex flex-col gap-4">
        <SignedOutTitle title="This link has expired">Reset links work once and for a short time.</SignedOutTitle>
        <Link href="/forgot-password" className={PRIMARY_BUTTON}>
          Send a new link
        </Link>
        <p className="m-0 text-center text-sm leading-5">
          <Link href="/login" className={TEXT_LINK}>
            Back to sign in
          </Link>
        </p>
      </div>
    )
  }

  return (
    <div className="flex flex-col">
      <SignedOutTitle title="Set a new password" />
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <PasswordField
          id="password"
          label="New password"
          value={password}
          onChange={setPassword}
          autoComplete="new-password"
          help="At least 8 characters."
          error={problem?.field === "password" ? problem.text : null}
          required
          inputRef={passwordRef}
        />
        <PasswordField
          id="confirm-password"
          label="Confirm new password"
          value={confirmPassword}
          onChange={setConfirmPassword}
          autoComplete="new-password"
          error={problem?.field === "confirm-password" ? problem.text : null}
          required
          inputRef={confirmPasswordRef}
        />
        {error && <FormMessage tone="error">{error}</FormMessage>}
        <button type="submit" className={PRIMARY_BUTTON} disabled={loading}>
          {loading ? "Saving…" : "Save password"}
        </button>
      </form>
    </div>
  )
}

export default function ResetPasswordPage() {
  return (
    <Suspense fallback={<SignedOutSkeleton />}>
      <ResetPasswordForm />
    </Suspense>
  )
}
