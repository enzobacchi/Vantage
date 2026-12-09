# Signed-out pages and emails — page override

> Overrides `MASTER.md` where the two differ. Everything else in `MASTER.md` applies.
> **Not** behind the `experience_v2` organisation switch: a signed-out visitor has no organisation, so these pages and emails wear the new look for everyone. Once signed in, an organisation still on v1 sees its app exactly as before.
> No canvas board: designed from the person's job through the `ui-ux-pro-max` skill. Layout chosen by Enzo on 2026-12-07 (one column on a tinted ground; no second panel, no band, no product picture).

## Purpose

A director arriving from a demo, an invite email or a bookmark wants to get in, in under a minute, and to be sure this is the same Vantage they were shown.

Pages: sign in, sign up, forgot password, reset password, the invitation, page not found, and the last-resort "something went wrong" page. Plus the emails Vantage itself sends.

## The frame (every page)

- **Ground**: `--surface`.
- **Head**: centred above the card, 48px from the top (32px below 768px). The mark (`VantageMark`, 40px: indigo V, marigold dot) beside "Vantage" in the sans, 24/32 weight 700, `--ink`; together they link to `/`. Under them "See who needs you." 16/24 weight 500, `--indigo-text`.
- **Card**: centred, 24px under the head, 440px wide (480px for sign up). `--bg`, 1px `--border`, 20px radius, 32px padding (24px, with 16px page margins, at 375px). No shadow. It is the page's only card.
- **Corner mark**: one very large copy of the mark (about 520px) in the bottom right corner, half off the page, drawn entirely in `--border` (its dot too: marigold is never decoration). Behind everything, hidden from screen readers, left out below 768px.
- **Foot**: under the card, small `--ink-2` links: Terms · Privacy.
- No gradient, no band, no second panel, no picture.

## Type and controls

- Title 28/36 weight 700, tracking -0.02em (smaller than `MASTER.md`'s page title: the column is narrow). One sentence under it, 16/24 `--ink-2`.
- Labels 14/20 weight 600 above each field. Inputs and buttons 44px tall, 12px radius, full width.
- One filled indigo button per page. A second action is a secondary button or a text link.
- Links are `--indigo-text`, underlined on hover and focus.
- No Lora and no marigold dot except in the mark: Scout says nothing on these pages.
- A password field has a **Show** / **Hide** text button inside it. Its name is just "Show" or "Hide" (with `aria-pressed`), so the field is still the only thing labelled "Password".

## Messages

- An error is a `--red` sentence with `role="alert"`: under its field when it belongs to one, otherwise above the button. The first field in error takes focus.
- Good news is a `--green-soft` line with a check and words.
- Each says what happened and what to do. No developer words (no environment variable names, no "SMTP").

## Sign in (`/login`)

- "Welcome back" / "Sign in to Vantage."
- Email · Password (Show / Hide), with "Forgot your password?" beside the label.
- **Sign in** (filled). A ruled "or". **Sign in with QuickBooks** (secondary, words only, no brand logo).
- "New to Vantage? Start a free trial" (keeps `next`).

| Situation | Words |
|---|---|
| Wrong email or password | "That email and password don't match. Try again, or reset your password." |
| Arrived from QuickBooks | green: "QuickBooks is connected. Sign in or create an account to finish." |
| QuickBooks sign-in not set up | "Signing in with QuickBooks isn't available right now. Sign in with your email instead." |
| QuickBooks timed out | "QuickBooks took too long. Try again. If it keeps happening, check that your browser allows cookies." |
| Company already belongs to an organisation | "This QuickBooks company already belongs to a Vantage organisation. Sign in with your email; an owner or admin can reconnect QuickBooks in Settings." |
| Any other QuickBooks failure | "QuickBooks sign-in didn't work. Try again, or sign in with your email." |
| Anything else from sign-in | the reason as given |

## Sign up (`/signup`)

- "Start your free trial" / "14 days, every feature, no card needed." (the number is the trial length in code). From an invitation: "Create your account" / "Then you can join the team."
- Your name · Organisation or ministry name ("You can change this later in Settings.") · Email · Password ("At least 8 characters.", Show / Hide) · Confirm password.
- "About how many donors do you have?": three choices in a radio group. The chosen one is `--indigo-soft` with an indigo outline and a check. Their names, sizes and what they set are exactly as before (the pricing work owns them). Left out for an invitation, with the organisation name.
- The Terms and Privacy sentence, **Create account** (filled), "Already have an account? Sign in".

| Situation | Words |
|---|---|
| Password too short | "Use at least 8 characters." |
| Passwords differ | "The two passwords don't match." |
| No organisation name | "Enter your organisation's name." |
| Email already has an account | "There's already an account with this email. Sign in instead, or use a different email." |
| Confirmation email could not be sent | "We couldn't send your confirmation email. Try again in a few minutes." |
| Already signed in as someone | a `--surface` line: "You're signed in as **x**. Creating a new account will sign you out of it on this device." with "Back to that account" |
| Could not sign the other account out | "We couldn't sign you out of your current account. Try again." |

After: "Check your email" / "We sent a link to **x**. Open it to confirm your address, then sign in." **Go to sign in**.

## Forgot password (`/forgot-password`)

"Forgot your password?" / "Enter your email and we'll send a link to set a new one." **Send reset link**, "Back to sign in".
After: "Check your email" / "If there's a Vantage account for **x**, a link is on its way." **Back to sign in**. The page never says whether an account exists.

## Reset password (`/reset-password`)

"Set a new password" · New password (Show / Hide, "At least 8 characters.") · Confirm new password · **Save password**.
Expired or used link: "This link has expired" / "Reset links work once and for a short time." **Send a new link**, "Back to sign in".

## Invitation (`/join`)

| State | What it shows |
|---|---|
| Signed out | "Join {organisation}" / "This invitation is for **email**. Create an account to join, or sign in if you already have one." **Create account** (filled), **I already have an account** (secondary) |
| Signed in as the invited person | "Join {organisation}" / "You've been invited to join {organisation} on Vantage." **Join team** |
| Joined | green: "You joined {organisation}. Taking you in…" **Go to app** |
| Signed in as someone else | "This invitation is for someone else" / "It was sent to **a**. You're signed in as **b**." **Sign out and use the invited email** |
| Cannot be used (no token, expired, already used) | "This invitation can't be used" / the reason / "Ask whoever invited you for a new one." **Go to sign in** (secondary) |
| Loading | a skeleton in the card's shape, never the word "Loading…" |

## Page not found

"We couldn't find that page" / "It may have moved, or the link may be old." **Go to Vantage**. No giant "404".

## Something went wrong (the last-resort page)

"Something went wrong" / "It's on our side, not yours. Try again; if it keeps happening, write to us." **Try again** (filled), **Go to Vantage** (secondary), and "Reference: {id}" in small text when there is one.

## First-run wizard (v2 organisations only)

The step "Try the AI" becomes "Ask Scout", and its icon is the marigold dot on `--indigo-soft` instead of the sparkle. Nothing else changes, and a v1 organisation sees the wizard exactly as before.

## Emails

Light only. Literal colours, because mail is drawn outside the app's CSS. Tables and inline styles; no web fonts, and no pictures except the mark in the header.

- **Ground** `#F7F7FB`; one white box 560px wide, 1px `#E2E2EE` border, 20px radius, 32px padding.
- **Header**: the mark (indigo V, marigold dot) at 32px beside "Vantage" in `#14132E`, 22/28 weight 700, as in the app's menu (Enzo's decision, 2026-12-08). The mark is the one picture in an email: `frontend/public/email-mark.png` (drawn from `VantageMark` at 128px, see-through background), always loaded from the live app (`EMAIL_MARK_URL`), with empty alt text so a mail program that hides pictures shows the name alone. Redraw the file if the mark changes.
- **Type**: `'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif`. Title 24/32 weight 700 `#14132E`, sentence case. Body 16/26 `#14132E`. Small print 14/22 `#55546E`.
- **One button**: `#312E81` fill, white 16px weight 600, 12px radius, 14px by 24px padding. Under it the same link as plain text in `#312E81`.
- **Foot**: "Vantage · See who needs you." and one line on why this arrived, 13px `#6F6E87`. No "— The Vantage Team".
- **Scout's words** (the weekly digest only): `Georgia, 'Times New Roman', serif`, headed by the marigold dot and "Scout's week in review". No gradient bar, no sparkle, no "Powered by Vantage AI".

| Email | Title | Body | Button | Small print |
|---|---|---|---|---|
| Invite | "Join {organisation} on Vantage" | "{Name} invited you to join {organisation} on Vantage as a {role}, where the team keeps track of donors, gifts and who needs a call." | Accept invitation | "This invitation is for {email}. It works for 48 hours. If you weren't expecting it, ignore this email." |
| Confirm sign-up | "Confirm your email" | "One step left. Confirm this is your address and Vantage is ready for you." | Confirm email | |
| Password reset | "Set a new password" | "Someone asked to reset the password for your Vantage account. If it was you, choose a new one." | Set a new password | "If you didn't ask for this, ignore this email. Your password stays as it is." |

The weekly digest and the other notices (welcome, trial ending, new gift, milestone, team activity, alert) use the same frame, with titles in sentence case and their existing words.

The confirm sign-up email is sent by Supabase from a template pasted into its dashboard. `frontend/lib/email-templates/confirm-signup.html` is that template; a unit test keeps it equal to what the layout code produces.

## States

Every button says it is working ("Signing in…") and is disabled meanwhile. Light and dark are both designed. Checked at 375, 768, 1024 and 1440.

## Left out on purpose

- A second panel, an indigo band or a product picture (Enzo's decision); the old wordmark images.
- The error pages inside the signed-in frame (`dashboard`, `settings`, `donors`) and the wizard for v1 organisations: they follow the organisation's own look.
- Terms, Privacy, the API docs page and the unsubscribe page: plain pages that are not broken; a later pass.
- Donor receipts and year-end statements: they go out in the organisation's own name and template, with no Vantage look.
- Sending the confirm email ourselves; magic-link or Google sign-in; two-factor sign-in: not built.
- Prices and plan wording inside sign up and the trial emails: owned by the pricing work.
- Per-page browser tab titles and the tab icon.
- Dark-mode email.
