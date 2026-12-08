// Words for the signed-out pages. Pure: no React, no Supabase.

export type QuickBooksNotice = { tone: "good" | "error"; text: string }

const QB_ERRORS: Record<string, string> = {
  qb_not_configured: "Signing in with QuickBooks isn't available right now. Sign in with your email instead.",
  qb_state: "QuickBooks took too long. Try again. If it keeps happening, check that your browser allows cookies.",
  qb_realm_claimed:
    "This QuickBooks company already belongs to a Vantage organisation. Sign in with your email; an owner or admin can reconnect QuickBooks in Settings.",
  qb_error: "QuickBooks sign-in didn't work. Try again, or sign in with your email.",
}

/** `qb` and `error` are the raw ?qb= and ?error= query values from /login. */
export function quickBooksNotice(qb: string | null, error: string | null): QuickBooksNotice | null {
  if (error) {
    const text = Object.hasOwn(QB_ERRORS, error) ? QB_ERRORS[error] : null
    return text ? { tone: "error", text } : null
  }
  if (qb === "1") {
    return { tone: "good", text: "QuickBooks is connected. Sign in or create an account to finish." }
  }
  return null
}

/** Turns Supabase's sign-in error message into words for the page. */
export function signInErrorText(message: string): string {
  if (!message.trim()) return "We couldn't sign you in. Try again."
  if (/invalid login credentials/i.test(message)) {
    return "That email and password don't match. Try again, or reset your password."
  }
  return message
}

export type SignUpField = "password" | "confirm-password" | "org-name"

const SHORT = "Use at least 8 characters."
const DIFFER = "The two passwords don't match."

export function newPasswordProblem(
  password: string,
  confirmPassword: string,
): { field: "password" | "confirm-password"; text: string } | null {
  if (password.length < 8) return { field: "password", text: SHORT }
  if (password !== confirmPassword) return { field: "confirm-password", text: DIFFER }
  return null
}

/** Checks in order: password length, match, organisation name (only when needed). */
export function signUpProblem(input: {
  password: string
  confirmPassword: string
  orgName: string
  needsOrgName: boolean
}): { field: SignUpField; text: string } | null {
  const passwordProblem = newPasswordProblem(input.password, input.confirmPassword)
  if (passwordProblem) return passwordProblem
  if (input.needsOrgName && !input.orgName.trim()) {
    return { field: "org-name", text: "Enter your organisation's name." }
  }
  return null
}

/** True when Supabase's sign-up error means the address is taken. */
export function isExistingAccountError(message: string): boolean {
  return /already (been )?registered|already exists/i.test(message)
}

export function signUpErrorText(message: string): string {
  const lower = message.toLowerCase()
  if (["email", "confirmation", "rate limit", "500"].some((word) => lower.includes(word))) {
    return "We couldn't send your confirmation email. Try again in a few minutes."
  }
  return message
}
