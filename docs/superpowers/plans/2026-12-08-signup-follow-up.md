# Signup follow-up, slice 1: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** When someone starts a new organisation, send them one personal email from Enzo (replacing the automatic welcome), send Enzo a heads-up, and collect an optional phone number at signup.

**Architecture:** Pure builders (email words, test-address rule, phone cleaning) in `frontend/lib/signup-follow-up/`, one sender (`welcomeNewSignup`) with Resend injected, called from the one place a new organisation is made at signup (`createFirstOrganization` in `lib/auth.ts`, when `claim.created`). No schema change, no cron.

**Tech Stack:** Next.js 16, Supabase Auth `user_metadata`, Resend, Vitest, Playwright (local stack).

**Spec:** `docs/superpowers/specs/2026-12-08-signup-follow-up-design.md`

## Global Constraints

- `FOUNDER_EMAIL_FROM` unset → today's `welcomeTrialEmailHtml` email goes out unchanged, from `Vantage <notifications@vantagedonorai.com>`.
- Heads-up goes to `FEEDBACK_EMAIL_TO`, from `Vantage <notifications@vantagedonorai.com>`, reply-to the new signup's address. Skipped when unset.
- Test addresses (domain ends `.local`, `.test`, `.example`, `.invalid`, or is `example.com` / `example.org` / `example.net`) get neither email.
- Every send is best effort: errors are logged, never thrown into org creation.
- Every value typed by the signup (name, organisation, phone, email) is HTML-escaped in both emails.
- Founder email: no button, no banner, no card frame; HTML plus a plain-text version.
- Phone: optional, new-organisation signup only, saved as `user_metadata.phone`.

## Review Focus

1. A signup with no name → "Hi there," and subject "Welcome to Vantage" (test in Task 1).
2. Organisation still called "My Organization" (blank/legacy) → the sentence names no organisation (Task 1).
3. Hostile text in name, organisation or phone → escaped, never raw HTML (Task 1).
4. Resend throws or returns an error for one email → the other still goes, no throw (Task 2).
5. Phone typed with letters or as "N/A" → saved as nothing rather than junk (Task 1).

---

### Task 1: Pure builders

**Files:**
- Create: `frontend/lib/signup-follow-up/phone.ts` (client-safe, no imports beyond TS)
- Create: `frontend/lib/signup-follow-up/emails.ts`
- Test: `frontend/lib/signup-follow-up/emails.test.ts`

**Interfaces (produces):**
- `cleanPhone(raw: unknown): string | null`: keep only digits, `+ - ( ) .`, spaces and `x`/`ext`; collapse spaces; at most 30 chars; null unless it holds 7+ digits.
- `isTestAddress(email: string): boolean`
- `type Email = { subject: string; html: string; text: string }`
- `founderWelcomeEmail(i: { firstName: string | null; orgName: string | null; trialEndsAt: string; trialDurationDays: number; signInUrl: string; photoUrl: string }): Email`
- `signupHeadsUpEmail(i: { fullName: string | null; email: string; phone: string | null; orgName: string | null; trialTier: TrialTier | null; signedUpAt: Date }): Email`

- [ ] Tests: `cleanPhone("(269) 555-0100 ext 12")` keeps it; `cleanPhone("N/A")` → null; `cleanPhone(42)` → null; 40-char input capped at 30. `isTestAddress` true for `a@sample.local`, `a@example.com`, false for `a@ministry.org`. Founder email: subject `Welcome to Vantage, Sarah`; no name → `Welcome to Vantage` and `Hi there,`; names the organisation; "My Organization" or null → no organisation sentence; includes trial end date and sign-in URL in P.S.; contains `<img` with the photo URL; contains no `<a` styled as a button and none of the forbidden v1 colours; hostile input escaped in html; text version has no tags. Heads-up: subject `New signup: {org} ({name})`; `tel:` link only with a phone; size label Small/Medium/Large from `essentials/growth/pro`; hostile input escaped.
- [ ] Run `npx vitest run lib/signup-follow-up` → FAIL, implement, → PASS.
- [ ] Commit.

### Task 2: Sender and wiring

**Files:**
- Create: `frontend/lib/signup-follow-up/send.ts`, test `send.test.ts`
- Modify: `frontend/lib/auth.ts` (replace `sendWelcomeEmail` with `welcomeNewSignup`)
- Create: `frontend/public/email/enzo.jpg` (square crop of `Website/brand_assets/Enzo_Headshot.jpg`, 192×192)

**Interfaces:**
- `type SendMail = (m: { from: string; to: string; subject: string; html: string; text?: string; replyTo?: string }) => Promise<void>` (throws on a Resend error)
- `welcomeNewSignup(i: { email: string | null; fullName: string | null; phone: string | null; orgName: string | null; trialTier: TrialTier | null; trialEndsAt: string; signedUpAt: Date }, deps: { send: SendMail; env: { FOUNDER_EMAIL_FROM?: string; FEEDBACK_EMAIL_TO?: string; NEXT_PUBLIC_APP_URL?: string } }): Promise<void>`
- `resendSender(apiKey: string): SendMail`

- [ ] Tests (fake `send`): founder on → founder email to the signup from `FOUNDER_EMAIL_FROM`, heads-up to `FEEDBACK_EMAIL_TO` with `replyTo` the signup; founder off → legacy welcome subject "Welcome to Vantage — your free trial is active"; test address → no sends; no email → no welcome but heads-up still sent; one send throwing → the other still sent, no throw; `FEEDBACK_EMAIL_TO` unset → no heads-up. Photo URL is `{app url}/email/enzo.jpg`, app URL default `https://vantagedonorai.com`.
- [ ] In `auth.ts`, when `claim.created`, call `welcomeNewSignup` with `user_metadata.phone` through `cleanPhone`; skip entirely without `RESEND_API_KEY`.
- [ ] `npx vitest run lib/signup-follow-up lib/auth.test.ts` → PASS. Commit.

### Task 3: Phone field, privacy line, browser test, docs

**Files:**
- Modify: `frontend/components/signup-form.tsx` (field after Email, new-organisation only; label "Phone (optional)", help "If you'd like a hand getting set up."; `type="tel"`, `autoComplete="tel"`; sends `phone: cleanPhone(phone) ?? undefined`)
- Modify: `frontend/app/privacy/page.tsx` line 40: "…your name, email address, and password, and, if you give one, a phone number."
- Create: `frontend/e2e/signup-follow-up.e2e.ts` (local stack; signs up "Zz Signup" at a `.local` address with phone `(269) 555-0100`, checks `user_metadata.phone`; checks `/signup?next=/join...` has no phone field; checks `/email/enzo.jpg` serves an image signed out; removes its rows like `billing-interval.e2e.ts`)
- Modify: `CLAUDE.md` (env var `FOUNDER_EMAIL_FROM`; a line under Onboarding), `PROJECT_CONTEXT.md` checklist line.

- [ ] Run the browser test against a dev server on its own port. Screenshot the signup form, light mode (signed-out pages are light only).
- [ ] `npm run lint && npm run typecheck && npm test && npm run build` from `frontend/` → all pass. Commit.
