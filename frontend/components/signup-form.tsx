"use client"

import { useEffect, useRef, useState } from "react"
import { Check } from "lucide-react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { createBrowserSupabaseClient } from "@/lib/supabase/client"
import { safeNext } from "@/lib/safe-next"
import { SIGNUP_INTERVAL_KEY, TRIAL_DURATION_DAYS, parseBillingInterval } from "@/lib/subscription"
import {
  isExistingAccountError,
  signUpErrorText,
  signUpProblem,
  type SignUpField,
} from "@/lib/signed-out/messages"
import { cleanPhone } from "@/lib/signup-follow-up/phone"
import { FormMessage } from "@/components/v2/signed-out/form-message"
import { PasswordField } from "@/components/v2/signed-out/password-field"
import {
  FIELD_HELP,
  FIELD_INPUT,
  FIELD_LABEL,
  PRIMARY_BUTTON,
  SignedOutTitle,
  TEXT_LINK,
} from "@/components/v2/signed-out/signed-out-shell"

type TrialSize = "essentials" | "growth" | "pro"

/** Map the website's public plan slugs to internal trial tiers. */
function planParamToTrialSize(param: string | null): TrialSize | null {
  switch (param) {
    case "starter":
    case "essentials":
      return "essentials"
    case "growth":
      return "growth"
    case "pro":
      return "pro"
    default:
      return null
  }
}

const TRIAL_SIZES: Array<{
  value: TrialSize
  label: string
  donors: string
  description: string
}> = [
  {
    value: "essentials",
    label: "Small",
    donors: "Up to 1,000 donors",
    description: "Most small ministries and startups",
  },
  {
    value: "growth",
    label: "Medium",
    donors: "1,000 – 5,000 donors",
    description: "Growing nonprofits",
  },
  {
    value: "pro",
    label: "Large",
    donors: "5,000 – 10,000 donors",
    description: "Established ministries",
  },
]

export function SignupForm({
  className,
  ...props
}: React.ComponentProps<"div">) {
  const router = useRouter()
  const searchParams = useSearchParams()
  const next = safeNext(searchParams.get("next"))
  // Payment Link flow: checkout_session_id is passed from the Stripe success URL
  const checkoutSessionId = searchParams.get("checkout_session_id")
  const isJoinFlow = !!(next && next.includes("/join"))
  const [name, setName] = useState("")
  const [orgName, setOrgName] = useState("")
  const [email, setEmail] = useState("")
  const [phone, setPhone] = useState("")
  const [password, setPassword] = useState("")
  const [confirmPassword, setConfirmPassword] = useState("")
  const [trialSize, setTrialSize] = useState<TrialSize>(
    () => planParamToTrialSize(searchParams.get("plan")) ?? "essentials"
  )
  // Monthly or yearly, as picked on the website's pricing page. Nothing is
  // charged during the trial; the billing page opens on this choice later.
  const billingInterval = parseBillingInterval(searchParams.get("interval"))
  const [error, setError] = useState<string | null>(null)
  const [problem, setProblem] = useState<{ field: SignUpField; text: string } | null>(null)
  const [loading, setLoading] = useState(false)
  const [emailConfirmRequired, setEmailConfirmRequired] = useState(false)
  const [existingAccount, setExistingAccount] = useState(false)
  // Email of an account already signed in on this browser, if any. Signing up
  // must not leave that session active — otherwise, when the new account
  // needs email confirmation, the app keeps showing the OLD account's data.
  const [signedInAs, setSignedInAs] = useState<string | null>(null)
  // Once the form is submitted, a slow initial lookup must not bring the
  // "signed in as" notice back after we've signed that account out.
  const submittedRef = useRef(false)
  const orgNameRef = useRef<HTMLInputElement>(null)
  const passwordRef = useRef<HTMLInputElement>(null)
  const confirmPasswordRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    let cancelled = false
    createBrowserSupabaseClient()
      .auth.getUser()
      .then(({ data }) => {
        if (!cancelled && !submittedRef.current) setSignedInAs(data.user?.email ?? null)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [])

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setExistingAccount(false)
    setEmailConfirmRequired(false)

    setProblem(null)
    const found = signUpProblem({ password, confirmPassword, orgName, needsOrgName: !isJoinFlow })
    if (found) {
      setProblem(found)
      const target =
        found.field === "password" ? passwordRef : found.field === "confirm-password" ? confirmPasswordRef : orgNameRef
      target.current?.focus()
      return
    }

    setLoading(true)
    submittedRef.current = true
    try {
      // Drop handoff cookies left by an earlier, abandoned signup in this
      // browser so /auth/callback can't apply them to this new account.
      // They're set again below only if this signup needs them.
      if (typeof document !== "undefined") {
        document.cookie = "stripe_checkout_session_id=; path=/; max-age=0; SameSite=Lax"
        document.cookie = "auth_next_redirect=; path=/; max-age=0; SameSite=Lax"
      }

      // Persist the picked trial tier so getOrgSubscription() can read it when
      // it auto-creates the subscription on first dashboard load. Skipped for
      // team-join invites (they inherit the inviter's org + plan).
      if (!isJoinFlow && typeof document !== "undefined") {
        document.cookie = `pending_trial_tier=${trialSize}; path=/; max-age=3600; SameSite=Lax`
      }

      const supabase = createBrowserSupabaseClient()

      // A new account always starts from a blank slate: end any session
      // already open in this browser (this device only) before signing up.
      const { data: current } = await supabase.auth.getSession()
      if (current.session) {
        const { error: signOutError } = await supabase.auth.signOut({ scope: "local" })
        // signOut keeps the session when the request fails (network/5xx);
        // signing up anyway would bring back the old account. Stop instead.
        const { data: after } = await supabase.auth.getSession()
        if (signOutError || after.session) {
          setError("We couldn't sign you out of your current account. Try again.")
          return
        }
        setSignedInAs(null)
      }

      const baseUrl =
        (typeof window !== "undefined" ? window.location.origin : null) ||
        process.env.NEXT_PUBLIC_APP_URL ||
        ""
      const callbackUrl = baseUrl
        ? `${baseUrl}/auth/callback${next && next !== "/dashboard" ? `?next=${encodeURIComponent(next)}` : ""}`
        : undefined
      const { data, error: signUpError } = await supabase.auth.signUp({
        email,
        password,
        options: {
          data: {
            full_name: name.trim() || undefined,
            // Names the org on first load (lib/auth.ts). Team-join inherits the
            // inviter's org, so no org name is collected there.
            org_name: isJoinFlow ? undefined : orgName.trim() || undefined,
            // Sets the trial's donor/AI caps when the org is created
            // (lib/auth.ts). Kept on the account so it survives email
            // confirmation in a different browser, where the cookie is absent.
            trial_tier: isJoinFlow ? undefined : trialSize,
            // Optional, so Enzo can call to help them get set up; it goes in his
            // signup heads-up (lib/signup-follow-up). Not asked when joining a team.
            phone: isJoinFlow ? undefined : cleanPhone(phone) ?? undefined,
            // Read by /api/stripe/status so Settings → Billing opens on it.
            [SIGNUP_INTERVAL_KEY]: isJoinFlow ? undefined : billingInterval ?? undefined,
          },
          emailRedirectTo: callbackUrl,
        },
      })
      if (signUpError) {
        const msg = signUpError.message
        // Email confirmation off: Supabase rejects an email that's taken.
        if (isExistingAccountError(msg)) {
          setExistingAccount(true)
          return
        }
        setError(signUpErrorText(msg))
        return
      }
      // Email confirmation on: for an email that's taken, Supabase returns a
      // placeholder user with no identities instead of an error (and sends no
      // email). Don't tell them to check their inbox — point them to sign in.
      if (data.user && (data.user.identities?.length ?? 0) === 0) {
        setExistingAccount(true)
        return
      }
      if (data.session) {
        await fetch("/api/auth/link-pending-org", {
          method: "POST",
          credentials: "include",
        })
        // Payment Link flow: link the Stripe checkout session to this new account
        if (checkoutSessionId) {
          await fetch("/api/auth/link-stripe-checkout", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            credentials: "include",
            body: JSON.stringify({ checkout_session_id: checkoutSessionId }),
          })
        }
        router.push(next)
        router.refresh()
        return
      }
      // Supabase may not preserve ?next= when redirecting after email confirmation.
      // Store it in a cookie so the auth callback can redirect back to /join?token=xxx
      if (next && next !== "/dashboard" && typeof document !== "undefined") {
        document.cookie = `auth_next_redirect=${encodeURIComponent(next)}; path=/; max-age=3600; SameSite=Lax`
      }
      // Preserve checkout_session_id through email confirmation flow
      if (checkoutSessionId && typeof document !== "undefined") {
        document.cookie = `stripe_checkout_session_id=${encodeURIComponent(checkoutSessionId)}; path=/; max-age=3600; SameSite=Lax`
      }
      setEmailConfirmRequired(true)
    } finally {
      setLoading(false)
    }
  }

  const loginHref = next ? `/login?next=${encodeURIComponent(next)}` : "/login"

  if (emailConfirmRequired) {
    return (
      <div className="flex flex-col">
        <SignedOutTitle title="Check your email">
          We sent a link to <strong className="font-semibold text-ink">{email}</strong>. Open it to confirm your
          address, then sign in.
        </SignedOutTitle>
        <Link href={loginHref} className={PRIMARY_BUTTON}>
          Go to sign in
        </Link>
      </div>
    )
  }

  return (
    <div className={className} {...props}>
      <SignedOutTitle title={isJoinFlow ? "Create your account" : "Start your free trial"}>
        {isJoinFlow ? "Then you can join the team." : `${TRIAL_DURATION_DAYS} days, every feature, no card needed.`}
      </SignedOutTitle>
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        {signedInAs && (
          <FormMessage tone="note">
            You&apos;re signed in as <strong className="font-semibold text-ink">{signedInAs}</strong>. Creating a new
            account will sign you out of it on this device.{" "}
            <Link href={next && next !== "/dashboard" ? next : "/dashboard"} className={TEXT_LINK}>
              Back to that account
            </Link>
          </FormMessage>
        )}
        <div className="flex flex-col gap-1.5">
          <label htmlFor="name" className={FIELD_LABEL}>
            Your name
          </label>
          <input
            id="name"
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            autoComplete="name"
            className={FIELD_INPUT}
          />
        </div>
        {!isJoinFlow && (
          <div className="flex flex-col gap-1.5">
            <label htmlFor="org-name" className={FIELD_LABEL}>
              Organisation or ministry name
            </label>
            <input
              ref={orgNameRef}
              id="org-name"
              type="text"
              value={orgName}
              onChange={(e) => setOrgName(e.target.value)}
              autoComplete="organization"
              required
              aria-invalid={problem?.field === "org-name" ? true : undefined}
              aria-describedby={problem?.field === "org-name" ? "org-name-error org-name-help" : "org-name-help"}
              className={FIELD_INPUT}
            />
            <p id="org-name-help" className={FIELD_HELP}>
              You can change this later in Settings.
            </p>
            {problem?.field === "org-name" && <FormMessage tone="error" id="org-name-error">{problem.text}</FormMessage>}
          </div>
        )}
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
        {!isJoinFlow && (
          <div className="flex flex-col gap-1.5">
            <label htmlFor="phone" className={FIELD_LABEL}>
              Phone (optional)
            </label>
            <input
              id="phone"
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              autoComplete="tel"
              maxLength={40}
              aria-describedby="phone-help"
              className={FIELD_INPUT}
            />
            <p id="phone-help" className={FIELD_HELP}>
              If you&apos;d like a hand getting set up.
            </p>
          </div>
        )}
        <PasswordField
          id="password"
          label="Password"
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
          label="Confirm password"
          value={confirmPassword}
          onChange={setConfirmPassword}
          autoComplete="new-password"
          error={problem?.field === "confirm-password" ? problem.text : null}
          required
          inputRef={confirmPasswordRef}
        />
        {!isJoinFlow && (
          <fieldset role="radiogroup" className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0">
            <legend className={`${FIELD_LABEL} mb-1.5 p-0`}>About how many donors do you have?</legend>
            {TRIAL_SIZES.map((size, index) => {
              const selected = trialSize === size.value
              return (
                <button
                  key={size.value}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  tabIndex={selected ? 0 : -1}
                  onClick={() => setTrialSize(size.value)}
                  onKeyDown={(event) => {
                    // A radio group is one tab stop; the arrow keys move and choose.
                    const step =
                      event.key === "ArrowDown" || event.key === "ArrowRight"
                        ? 1
                        : event.key === "ArrowUp" || event.key === "ArrowLeft"
                          ? -1
                          : 0
                    if (step === 0) return
                    event.preventDefault()
                    const radios = Array.from(
                      event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="radio"]') ?? [],
                    )
                    const next = (index + step + TRIAL_SIZES.length) % TRIAL_SIZES.length
                    setTrialSize(TRIAL_SIZES[next].value)
                    radios[next]?.focus()
                  }}
                  className={`flex min-h-11 w-full cursor-pointer items-center gap-3 rounded-xl border-[1.5px] p-3 text-left transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo motion-reduce:transition-none ${
                    selected ? "border-indigo bg-indigo-soft" : "border-border-strong hover:bg-surface-2"
                  }`}
                >
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="flex flex-wrap items-baseline justify-between gap-x-2">
                      <span className="text-base leading-6 font-semibold text-ink">{size.label}</span>
                      <span className="text-sm leading-5 text-ink-2">{size.donors}</span>
                    </span>
                    <span className="text-sm leading-5 text-ink-2">{size.description}</span>
                  </span>
                  {selected && (
                    <Check aria-hidden="true" size={18} strokeWidth={1.75} className="shrink-0 text-indigo-text" />
                  )}
                </button>
              )
            })}
          </fieldset>
        )}
        {!isJoinFlow && (
          <p className={FIELD_HELP}>
            More than 10,000 donors?{" "}
            <a
              href="mailto:sales@vantagedonorai.com?subject=Vantage%20Enterprise%20inquiry"
              className={TEXT_LINK}
            >
              Contact us
            </a>{" "}
            and we&apos;ll get you set up.
          </p>
        )}
        {error && <FormMessage tone="error">{error}</FormMessage>}
        {existingAccount && (
          <FormMessage tone="error">
            There&apos;s already an account with this email.{" "}
            <Link href={loginHref} className={TEXT_LINK}>
              Sign in instead
            </Link>
            , or use a different email.
          </FormMessage>
        )}
        <p className="m-0 text-center text-sm leading-5 text-ink-2">
          By creating an account, you agree to our{" "}
          <Link href="/terms" target="_blank" className={TEXT_LINK}>
            Terms of Service
          </Link>{" "}
          and{" "}
          <Link href="/privacy" target="_blank" className={TEXT_LINK}>
            Privacy Policy
          </Link>
          .
        </p>
        <button type="submit" className={PRIMARY_BUTTON} disabled={loading}>
          {loading ? "Creating account…" : "Create account"}
        </button>
        <p className="m-0 text-center text-sm leading-5 text-ink-2">
          Already have an account?{" "}
          <Link href={loginHref} className={TEXT_LINK}>
            Sign in
          </Link>
        </p>
      </form>
    </div>
  )
}
