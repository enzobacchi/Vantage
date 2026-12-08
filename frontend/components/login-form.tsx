"use client"

import { useState } from "react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { cn } from "@/lib/utils"
import { createBrowserSupabaseClient } from "@/lib/supabase/client"
import { safeNext } from "@/lib/safe-next"
import { quickBooksNotice, signInErrorText } from "@/lib/signed-out/messages"
import { FormMessage } from "@/components/v2/signed-out/form-message"
import { PasswordField } from "@/components/v2/signed-out/password-field"
import {
  FIELD_INPUT,
  FIELD_LABEL,
  PRIMARY_BUTTON,
  SECONDARY_BUTTON,
  SignedOutTitle,
  TEXT_LINK,
} from "@/components/v2/signed-out/signed-out-shell"

export function LoginForm({
  className,
  ...props
}: React.ComponentProps<"div">) {
  const router = useRouter()
  const searchParams = useSearchParams()
  const next = safeNext(searchParams.get("next"))
  const notice = quickBooksNotice(searchParams.get("qb"), searchParams.get("error"))
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setLoading(true)
    try {
      const supabase = createBrowserSupabaseClient()
      const { error: signInError } = await supabase.auth.signInWithPassword({
        email,
        password,
      })
      if (signInError) {
        setError(signInErrorText(signInError.message))
        return
      }
      await fetch("/api/auth/link-pending-org", {
        method: "POST",
        credentials: "include",
      })
      router.push(next)
      router.refresh()
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className={cn("flex flex-col", className)} {...props}>
      <SignedOutTitle title="Welcome back">Sign in to Vantage.</SignedOutTitle>
      {notice && (
        <div className="mb-4">
          <FormMessage tone={notice.tone}>{notice.text}</FormMessage>
        </div>
      )}
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="email" className={FIELD_LABEL}>
            Email
          </label>
          <input
            id="email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            autoComplete="email"
            className={FIELD_INPUT}
          />
        </div>
        <PasswordField
          id="password"
          label="Password"
          value={password}
          onChange={setPassword}
          autoComplete="current-password"
          required
          labelAside={
            <Link href="/forgot-password" className={cn(TEXT_LINK, "text-sm")}>
              Forgot your password?
            </Link>
          }
        />
        {error && <FormMessage tone="error">{error}</FormMessage>}
        <button type="submit" className={PRIMARY_BUTTON} disabled={loading}>
          {loading ? "Signing in…" : "Sign in"}
        </button>
        <div className="flex items-center gap-3 text-sm text-ink-2" aria-hidden="true">
          <span className="h-px flex-1 bg-border" />
          <span>or</span>
          <span className="h-px flex-1 bg-border" />
        </div>
        <a href="/api/quickbooks/auth" className={SECONDARY_BUTTON}>
          Sign in with QuickBooks
        </a>
      </form>
      <p className="mt-6 mb-0 text-center text-sm leading-5 text-ink-2">
        New to Vantage?{" "}
        <Link
          href={next !== "/dashboard" ? `/signup?next=${encodeURIComponent(next)}` : "/signup"}
          className={TEXT_LINK}
        >
          Start a free trial
        </Link>
      </p>
    </div>
  )
}
