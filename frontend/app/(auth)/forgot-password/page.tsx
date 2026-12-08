"use client"

import { useState } from "react"
import Link from "next/link"
import { sendPasswordResetEmail } from "@/app/actions/auth"
import { FormMessage } from "@/components/v2/signed-out/form-message"
import {
  FIELD_INPUT,
  FIELD_LABEL,
  PRIMARY_BUTTON,
  SignedOutTitle,
  TEXT_LINK,
} from "@/components/v2/signed-out/signed-out-shell"

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("")
  const [loading, setLoading] = useState(false)
  const [submitted, setSubmitted] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setLoading(true)
    try {
      const result = await sendPasswordResetEmail(email)
      if (result.error) {
        setError(result.error)
        return
      }
      setSubmitted(true)
    } finally {
      setLoading(false)
    }
  }

  if (submitted) {
    return (
      <div className="flex flex-col">
        <SignedOutTitle title="Check your email">
          If there&apos;s a Vantage account for <strong className="font-semibold text-ink">{email}</strong>, a link is
          on its way.
        </SignedOutTitle>
        <Link href="/login" className={PRIMARY_BUTTON}>
          Back to sign in
        </Link>
      </div>
    )
  }

  return (
    <div className="flex flex-col">
      <SignedOutTitle title="Forgot your password?">
        Enter your email and we&apos;ll send a link to set a new one.
      </SignedOutTitle>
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
        {error && <FormMessage tone="error">{error}</FormMessage>}
        <button type="submit" className={PRIMARY_BUTTON} disabled={loading}>
          {loading ? "Sending…" : "Send reset link"}
        </button>
        <p className="m-0 text-center text-sm leading-5">
          <Link href="/login" className={TEXT_LINK}>
            Back to sign in
          </Link>
        </p>
      </form>
    </div>
  )
}
