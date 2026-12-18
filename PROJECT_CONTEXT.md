# PROJECT_CONTEXT.md

Entry point for every coding agent in this repo. Read this before acting, then use `CLAUDE.md` as the reference manual (architecture, conventions, commands, key files, env vars).

Update the checklist in section 3 as you complete items, in the same change set as the work — a stale checklist is worse than none. Keep this file under ~200 lines: risk posture and work state only, no architecture tutorials. When this file and `CLAUDE.md` disagree about **work state**, this file wins; about **how the code works**, `CLAUDE.md` wins and this file should be corrected to point there.

## 1. Stack

- **Framework**: Next.js App Router with `frontend/proxy.ts` as middleware (Next 16 naming), React, strict TypeScript. Single app in `frontend/`; the root `package.json` proxies all scripts.
- **UI**: Tailwind CSS-first — no `tailwind.config`, tokens live in `frontend/app/globals.css`. shadcn/ui (new-york) + Radix + Lucide.
- **Data**: Supabase Postgres + pgvector, Supabase Auth (cookie for web, Bearer token for mobile).
- **AI**: Vercel AI SDK — Anthropic for the chat agent, OpenAI for donor insights and embeddings.
- **Services**: Stripe (billing), Resend (email), Mapbox (geo), QuickBooks and Gmail (OAuth).
- **Test / CI / deploy**: Vitest (node environment only — no jsdom, so component tests are not runnable as configured), ESLint, GitHub Actions gating lint + test + build, deployed on Vercel.
- **Adjacent**: a sibling Expo app at `../Mobile` shares this backend. See `Mobile/docs/API_PARITY.md` before changing any API response shape.

Versions are deliberately not pinned here. Authoritative sources: `frontend/package.json` for versions, `CLAUDE.md` for architecture and conventions.

## 2. Slop-Free Zones

Code where a plausible-looking change causes silent data loss, cross-tenant leakage, unrecoverable state, or a broken legal promise. In these zones:

1. State which zone you are entering before you edit.
2. Get explicit human sign-off. No "while I'm here" cleanups, no drive-by refactors.
3. Read the whole unit, not the line you came for. Several of these are pairs that must change together.
4. **Nothing here is redundant because it looks redundant.** The defense-in-depth is intentional.

### Tier 1 — sign-off required; failures are silent or irreversible

#### Multi-tenant org scoping

- **Where**: `frontend/lib/auth.ts` (`requireUserOrg`, `getCurrentUserOrg`, `pickBestMembership`), `frontend/lib/first-organization.ts` (a new login's first org: made once, by a deterministic id), `frontend/lib/supabase/` (`admin.ts` is the service-role client and bypasses RLS), `frontend/proxy.ts`.
- **Why it bites**: RLS is deliberately deny-all with enforcement in application code — see the RLS-lockdown migration in `supabase/migrations/`. A dropped scope filter has **no second line of defense**; the query just succeeds across tenants and nothing errors.
- **Rules**: Scope every query by org. `frontend/lib/supabase/scoped.ts` is column-inconsistent — the donors builder filters on `org_id`, the others on `organization_id`; check which you are using rather than "fixing" the mismatch. `pickBestMembership` is written four times: in `lib/auth.ts`, as `pickGatingOrgId` in `proxy.ts` (the fallback), as the database function `gate_org_subscription` that the request gate calls first, and as `current_membership`, the one-trip lookup behind `getSessionContext()` (see `CLAUDE.md` → Multi-Tenant Org Scoping); change all four or none, or data access and plan gating will disagree.

#### Database migrations

- **Where**: `supabase/migrations/` (`YYYYMMDDHHMMSS_snake_case.sql`).
- **Why it bites**: **This folder is not a complete schema.** The core tenant and donor tables predate it and are created by no migration here — you cannot rebuild the database from this directory. Migrations are applied by hand or via the Supabase MCP straight at production; CI never applies them. Idempotency is uneven, and one already-applied file was later edited in place.
- **Rules**: Never edit an existing migration — always add a new timestamped file. Verify the live schema with `mcp__supabase__list_tables` before assuming any table or column exists. Treat "applied" as a production fact, not a repo fact.

#### Generated database types

- **Where**: `frontend/types/database.ts`.
- **Why it bites**: The file ends with a hand-written tail block of narrow union types. A naive full regeneration silently deletes it, and because the underlying columns are `text` rather than Postgres enums, **no type error surfaces** — the narrowing just evaporates.
- **Rules**: Regenerate, then re-append the tail block. Procedure is in `CLAUDE.md` under Database.

#### Stripe billing webhook

- **Where**: `frontend/app/api/stripe/webhook/route.ts`, `frontend/lib/stripe.ts`, `frontend/lib/subscription.ts`.
- **Why it bites**: Four guards, none optional. Signature verification runs on the **raw** body — parsing JSON first breaks it and lets anyone forge a subscription upgrade. Idempotency is an insert-first claim against `stripe_webhook_events`, with an intentional escape hatch when the table is missing. An out-of-order guard stops a delayed `updated` event resurrecting a canceled subscription. The plan-id allowlist blocks forged metadata. `lib/stripe.ts` pins the Stripe `apiVersion` because period dates are read off subscription items.
- **Rules**: Do not reorder, "simplify", or bypass any of the four. Pricing constants in `lib/subscription.ts` (the one area with real test coverage) and the public pricing page (`Website/vantage_shadcn/components/landing-v2/plans.ts`) must move in the same release.

#### Encryption at rest

- **Where**: `frontend/lib/encryption.ts`, `frontend/lib/quickbooks/token-crypto.ts`.
- **Why it bites**: AES-256-GCM with a three-segment `iv:authTag:ciphertext` format. Rotating the key or changing the algorithm, delimiter, or segment order makes **every stored QuickBooks and Gmail OAuth token permanently undecryptable**. There is no recovery without the original key.
- **Rules**: Treat the key and the ciphertext format as frozen. Note that `token-crypto.ts` writes plaintext with only a console warning when the key is unset, and its `looksEncrypted()` heuristic is coupled to that segment format — the two files must change together.

#### PII to LLM boundary

- **Where**: `frontend/lib/pii-redaction.ts` (insights path, untested), `frontend/lib/chat/` redactors (tested), the donor insights route, and `frontend/lib/capture/` (v2 Capture's own name spotting before its model call, tested). `frontend/app/api/capture/transcribe/route.ts` sends Capture recordings to OpenAI Whisper as spoken (names in the audio cannot be hidden); the words go back only to the speaker and are hidden before Claude like typed text.
- **Why it bites**: The insights route applies whole-payload redaction **on top of** per-field redaction. That is not duplication — it catches donor columns added later that nobody remembered to redact. `app/privacy/page.tsx` and `app/terms/page.tsx` promise users that PII is redacted before it reaches AI providers, so this is a legal commitment, not a nicety.
- **Rules**: Never send un-redacted donor data to any model. Never delete the whole-payload layer as redundant. Re-hydrate only on the way back out.

#### Chat write-confirm gate

- **Where**: `frontend/lib/chat/tools.ts` (`create_donor`, `create_donation`, `log_interaction`, `create_task` — all four go through the same `ConfirmGate`), `frontend/lib/chat/confirm-gate.ts` (server-side approval: `confirm: true` only writes a change previewed in the user's previous chat request, once; previews are remembered as hashes in `chat_pending_writes`), `frontend/app/api/chat/route.ts` (`openConfirmGate` takes the user's finished previews at the start of each request; `gate.finalize()` in `onFinish` makes this request's previews approvable), and `frontend/lib/chat/system-prompt.ts`.
- **Why it bites**: A two-phase human-approval gate stops the model writing donor and donation rows into a nonprofit's financial records unattended. It is enforced in three places and all must survive — the prompt drives preview-then-approve, the tool refuses `confirm: true` for anything it can't consume from the gate, and the route opens the gate only with previews from earlier requests. Don't move the approval check back to client-sent history: mobile and reloaded web chat drop tool parts.
- **Rules**: Never default `confirm` to true, never hoist an insert above its gate. In `create_donor` the duplicate-name check returns *before* the gate; treat check and gate as a single unit when editing either.

#### Public API v1 pipeline

- **Where**: `frontend/lib/api-v1.ts`, `frontend/lib/api-auth.ts`, `frontend/lib/cron-auth.ts`, `frontend/lib/rate-limit.ts`.
- **Why it bites**: The `withApiV1` middleware order (key auth, then scope, then plan, then rate limit, then handler) is load-bearing. The donor field allowlist must never become `select *` or the public API leaks embeddings, internal notes, and scoring.
- **Rules**: Preserve the pipeline order and the allowlist. `cron-auth.ts` compares secrets with `timingSafeEqual` — do not "simplify" it to `===`. The rate-limit in-memory fallback is per-instance, not a global limit.

#### Security headers and CSP

- **Where**: `frontend/proxy.ts` (intended single source, full CSP), `frontend/next.config.mjs` (deliberately empty), `frontend/vercel.json` (edge headers).
- **Why it bites**: Two CSP sources get intersected by the browser, silently breaking the richer allowlist — which is why `next.config.mjs` stays empty. `vercel.json` also sets Permissions-Policy and HSTS (they reach only the files the proxy skips: `_next/static`, images, favicon); the two must carry the same values, so change both together.
- **Rules**: Add CSP changes in `proxy.ts` only. Do not casually edit the CSRF-exempt or billing-exempt path lists in `proxy.ts` — removing the Stripe prefix locks a lapsed customer out of paying you.

### Tier 2 — silent-wrongness zones: no crash, no test, just wrong numbers

- `frontend/lib/donor-score.ts` — the factor weights must sum to 100 (the consumer assumes it), and the tuning constants are undocumented magic numbers. Deterministic and untested, so drift is invisible.
- `frontend/lib/donor-lifecycle.ts` — the thresholds are the product definition, not defaults. The status sort order puts Lapsed and Lost first **on purpose**, for re-engagement priority.
- Usage and email quotas — always the atomic `increment_usage` / `try_consume_email_quota` RPCs; group email queues only through `queue_mailing_within`, which checks the monthly limit under a per-organisation lock. A JS read-modify-write silently reopens the race and lets orgs exceed paid limits.
- Mobile-consumed API routes — anything marked `consumed` in `Mobile/docs/API_PARITY.md` has an out-of-repo consumer that breaks silently and cannot be hotfixed.

## 3. Task Checklist — Active Roadmap

Tick items as you complete them, in the same change set as the work. Add discovered work here rather than starting a new doc. Do not tick anything you have not verified.

### 3.1 Tier 1 — in-flight and blocked (roughly in this order)

- [x] Merge `main` into `audit/hardening-2026-07` (2026-11-25: fast-forwarded to `main`, uncommitted Scout/briefing work re-applied on top; legacy `gift_*` readers are gone). Chat conflicts resolved by keeping main's redactor and server-side gate and routing `log_interaction`/`create_task` through it.
- [x] Two migrations shared the `20260705000000` timestamp — moot since 2026-11-25: all pre-baseline files moved to `supabase/migrations_archive/` and `supabase/migrations/` now starts from a production baseline.
- [ ] Reconcile production's migration history with the baseline (`supabase migration repair`: mark the old versions reverted and the baseline applied). Records-only, but it is a production write — needs sign-off. Until then, never `supabase db push`.
- [ ] **Overdue** (was due ~Jul 19): drop the `gift_*` legacy tables, the donations payment-type column, and the July backup table; then regenerate `frontend/types/database.ts` and re-append the tail block. Blocked by the merge above.
- [x] Fix the `proxy.ts` / `frontend/vercel.json` header conflict (2026-12-06, slice 14 stage 2a): both now send `camera=(), microphone=(self), geolocation=(self)` and `max-age=31536000; includeSubDomains`.
- [ ] QuickBooks write-back sandbox end-to-end test (push, pull, no duplicate) before enabling the customer toggle. Keep write-back OFF during the Bloomerang history import — cron would push historical gifts into live books.
- [ ] QuickBooks address write-back (Toni, AMI; design `docs/superpowers/specs/2026-12-18-quickbooks-address-writeback-design.md`): slice 1 built on `feat/qb-address-writeback` (switch, send on save, sweep, protected sync, audit, toasts). Before AMI's switch is touched: production migration, the sandbox proof (`scripts/prove-qb-address-writeback.ts`), and Enzo's word after AMI's owner hears from him. Slices 2 (stuck list) and 3 (catch-up list) not built.
- [ ] Email the API v1 beta tester that the API is live, with `docs/api-v1.md`.
- [ ] Add archive banners to `frontend/PRODUCTION_READY.md` and `frontend/ENV_VERCEL.md` — both predate the current architecture and PRODUCTION_READY still tells you to run migrations from a `backend/` directory that no longer exists.

Open items from `docs/AUDIT-2026-07.md` (rationale stays in the audit doc):

- [ ] Unify the two PII redactors
- [ ] Refactor the oversized report-create route and trim its casts
- [ ] Drop the donation-options backup table once stable
- [ ] Verify and drop the unused-index advisories
- [ ] Adopt a shared `parseJson(schema)` helper on the remaining mutation routes
- [x] Add a total-row cap to import (2026-12-11: the server refuses more than 500 rows in one request and the screen sends a file in batches; see `CLAUDE.md` → Spreadsheet import)
- [ ] Remove `dangerouslySetInnerHTML` from the year-end-receipts settings component (v1 only since Settings release 3c: v2 organisations use Mailings → Year-end statements, which draws its preview in a sandboxed frame; goes away with v1)

User-action items from `AUDIT_REPORT.md` (superseded in scope by the July audit; these remain):

- [ ] Rotate the leaked Website `.env.local` credentials
- [ ] Create live-mode Stripe prices for all tiers and deactivate the old website payment links
- [ ] Enable Supabase Leaked Password Protection
- [ ] Run the manual end-to-end payment test
- [x] Add Stripe, Resend, and Mapbox to the privacy-policy subprocessor list

Data-exit and legal-promise gaps from the Nov 2026 pitch fact check (plan: one PR and one prod deploy each, in this order):

- [x] Privacy page names sub-processors; Terms and Privacy contacts moved to `@vantagedonorai.com`; Terms §10 retention reworded to match the code (no auto-purge exists — data is kept while locked and deleted on request)
- [x] Merge the chat PII redaction widening from `security/its-review-prep`, plus fixes for four residual leak paths (replayed text, echoed tool arguments, error text, the new user message)
- [x] Export: billing-exempt `/api/export` + `/api/account/export` in `proxy.ts`; "Export your data" card in web Settings; exports now page past PostgREST's 1,000-row cap (they were silently truncated)
- [x] Org deletion: cancel Stripe first, check every delete step, remove members' logins that have no other org (otherwise `lib/auth.ts` auto-creates a fresh trial org) — `lib/org-teardown.ts`. Found while testing: since the June RLS lockdown, every `organization_members` delete failed (trigger `clear_donor_assignments_on_member_removal` referenced `donors` unqualified under `search_path = ''`), breaking web org deletion and mobile account deletion. Fixed by migration `20261105000000_fix_clear_donor_assignments_search_path.sql`, **applied to production 2026-11-05**. End-to-end delete of a throwaway org verified.
- [x] Remove a team member (web Settings → Team + `DELETE /api/team/members/[id]` for mobile) — `lib/team-members.ts`. Owners remove anyone but themselves (never the last owner); admins remove members only. Also revokes org API keys they created, deletes their Gmail token, push tokens and notification prefs for the org, and their login if they have no other org. Accepted race: two owners removing each other at the same instant can leave zero owners (needs a DB guard; not built). Mobile `docs/API_PARITY.md` row still says `pending`: flip it to `built` when the Mobile repo is next touched.
- [x] Enterprise copy: "10,000+ donors (custom limits)" instead of "Unlimited" (code caps every plan at `ABSOLUTE_DONOR_CEILING`; `effectiveDonorCap()` in `lib/subscription.ts`). The billing donor meter now shows the real cap. Website FAQ + pricing card: separate vantage-website PR. Raising one org above 10,000 still needs a code change (no per-org override).
- [x] Server-side chat confirm gate (`lib/chat/confirm-gate.ts`), applied to `create_donor` and `create_donation` (owner decision 2026-11-05; extended to the rebrand's `log_interaction`/`create_task` in the 2026-11-25 merge). Approvals are stored server-side (`chat_pending_writes`, migration `20261106000000`), single-use, valid for one follow-up request and 30 minutes. Differs from the working-tree version, which read client-sent history (broken on mobile). Still open: the gate proves the user replied, not that they said yes; a Confirm button in chat would close that.
- [ ] TOTP MFA per `docs/plans/2026-11-mfa-totp.md` (auth + mobile; separate session)

Following up with new signups (Enzo, 2026-12-08: Riverside Farm Institute signed up on 2026-11-08, never added a donor, and nobody noticed). Design: `docs/superpowers/specs/2026-12-08-signup-follow-up-design.md`.

- [ ] Slice 1 (built 2026-12-08 on branch `feat/signup-follow-up`, PR open, not merged): a personal welcome note from Enzo replaces the automatic welcome at signup, Enzo gets a heads-up per signup, optional phone on the signup form. Off until `FOUNDER_EMAIL_FROM` is set in Vercel (the heads-up goes out as soon as it merges, to `FEEDBACK_EMAIL_TO`)
- [ ] Trial stages (built 2026-12-08 on branch `feat/trial-stages`, PR open, not merged; built on slice 1): notes from Enzo at about a week left, two days left and the day after the trial ends, a thank-you after the first payment (`lib/trial-emails/`; migration `20261219000000_trial_stage_emails`, to apply to production by hand after merge, before the next cron run), a new organisation's first page in v2 at once, and no v1 setup wizard on v2. Approved in the plan of 2026-12-08 after the new-user journey audit (https://claude.ai/artifact/1fDW53k9Qc7HLvPHwD7951)
- [ ] Slice 2 (built 2026-12-13 on branch `feat/stalled-trial-alert`, PR open, not merged): the daily trial-reminders run tells Enzo (`FEEDBACK_EMAIL_TO`) once per organisation about a free trial 3 or more days in, still running, with no donors (`lib/trial-emails/run.ts`; migration `20261223000000_stalled_trial_alert`, to apply to production by hand before merge)
- [ ] The pay-first signup (`/api/auth/link-stripe-checkout`) makes an organisation without either email
- [ ] Signing up after "Sign in with QuickBooks" (built 2026-12-08 on branch `feat/qb-signup-welcome`, PR #77): claiming the QuickBooks organisation renames it to the typed name, starts the trial at the picked size and sends the welcome once (`lib/pending-qb-org.ts`); `/auth/callback` claims it before the dashboard, so email confirmation no longer leaves the login in two organisations; a signed-in login with no organisation that connects QuickBooks gets its first one through `claimFirstOrganization`. The real QuickBooks sign-in is tried once on production after merge
- [ ] A list of trials and how far each got; making import itself easier

### 3.2 Roadmap (not built)

Verified absent from the codebase. Not current stack — do not describe these as existing.

- [ ] Smart ingestion: OCR check scanning and bank-statement parsing (nearest existing: CSV import, voice entry)
- [ ] AI thank-you letter generation (no thank-you template exists yet)
- [ ] Automated proactive task creation — **half-built**: recommendations exist, but nothing writes task or interaction rows. The missing half is creation plus a human-approval step; never auto-execute (see `CLAUDE.md`)
- [ ] Semantic search in the UI — backend is ready (donor embeddings and the match RPC), zero call sites
- [ ] Public API v1 write endpoints — already publicly announced as planned on the API docs page. Prerequisite: exempt `/api/v1` from Origin-CSRF
- [ ] Additional accounting integrations: Xero, FreshBooks, Sage
- [x] Design reference written: `design-system/vantage/MASTER.md` (replaces the planned `impeccable` `DESIGN.md` pass)

**Experience v2** (direction approved 2026-11-30; see `PRODUCT.md`, `design-system/vantage/MASTER.md`, and `CLAUDE.md` → Experience v2). Each item is one release behind the per-org switch `experience_v2`, with its own plan and owner go-ahead. Only ticked items are built:

- [x] Move hard-coded colours (the gradient, status palette classes) to named tokens, with no visible change (gradient, map and chart colours live since PR 24; status role scales and the lint guard in the follow-up release — see `CLAUDE.md` → UI Conventions for the names and the kept list)
- [x] Share the menu, account and feedback code that is duplicated between sidebar and header (`frontend/components/app-shell.tsx`; see `CLAUDE.md` → Architecture → App shell. Also made Notifications, the search box and Pipeline donor names navigate from every page, and made the search box find donors by typed name)
- [x] v2 tokens, fonts, menu and capture bar behind the switch (the frame only: existing screens keep their v1 layouts inside it; Campaigns, Grants and Mailings stay out of the menu until built; no menu badges, phone bottom bar, sentence or voice capture yet. See `CLAUDE.md` → Experience v2 for how it is scoped and how to turn it on for an organisation)
- [x] v2 Home (2026-12-02; see `CLAUDE.md` → Experience v2 and `design-system/vantage/pages/home.md`)
- [x] v2 Home: add the setup checklist before turning `experience_v2` on for a brand-new organisation (slice 16)
- [x] v2 donor profile (2026-12-03; merged and deployed that day, PR #34; see `CLAUDE.md` → Experience v2 and `design-system/vantage/pages/donor-profile.md`)
- [x] v2 donors list (2026-12-03; merged and deployed that day, PR #36; see `CLAUDE.md` → Experience v2 and `design-system/vantage/pages/donors.md`)
- [x] v2 Major gifts (2026-12-03, PR #39; ready to ask, getting close, out of touch, asks in motion, portfolios; replaces the drag board for v2 organisations only. Migration `20261204000000_major_gifts` was applied to production by hand on 2026-12-03, with no migration-history entry. See `CLAUDE.md` → Experience v2 and `design-system/vantage/pages/major-gifts.md`)

The rest was scoped against the design canvas on 2026-12-03 and split into slices planned side by side (rules for working on several at once: `CLAUDE.md` → Experience v2 → "Several slices at once"). One line per slice; tick your own line and leave the others as they are:

- [ ] Slice 7 — Giving: the v2 Giving screen with All gifts and Trends, and Log a gift (release 1, All gifts and Trends: 2026-12-04, PR #42; migration `20261205000000_giving_trends` was applied to production by hand on 2026-12-04, with no migration-history entry. Release 2, "Add a gift by hand": built 2026-12-09 on branch `feat/giving-add-gift`, not merged; a sheet on the Giving screen replaces the old entry page for v2 organisations, and "Log a gift" leaves the v2 menu. No migration. See `CLAUDE.md` → Experience v2 and `design-system/vantage/pages/giving.md`)
- [x] Slice 8 — Donors on a map: List / Map toggle on the donors list, Plan a trip, dots coloured by lifetime giving, Show me (2026-12-04, PR #41; replaces the v1 map and route planner for v2 organisations only; no schema change. See `CLAUDE.md` → Experience v2 and `design-system/vantage/pages/donor-map.md`)
- [x] Slice 9 — Campaigns: goals, dates and pace (2026-12-04; a page of its own with a menu item, for v2 organisations only. Migration `20261207000000_campaign_goals` adds an optional goal and dates to campaign labels; the production columns and functions were verified for PR #44. Replaces the earlier proposal in `docs/plans/2026-11-campaign-goal-view.md`. See `CLAUDE.md` → Experience v2 and `design-system/vantage/pages/campaigns.md`)
- [x] Slice 10 — Grants, release 1: grants, what is due, money received (migration `20261208000000_grants`; see `CLAUDE.md` → v2 Grants)
- [ ] Slice 10 — Grants, release 2: documents (file storage)
- [ ] Slice 11 — Mailings: group email first, then thank-yous Scout drafts for approval, then year-end statements (reordered 2026-12-04 around what SALT needs before it switches). Release 1, "Email a group" (pick people, write with simple blocks, preview, test, send through Resend, unsubscribe, history; no AI): built and merged 2026-12-04 (PR #45). Its migration `20261209000000_mailings` (four tables, eight functions, the `mailing-images` bucket) was applied to production on 2026-12-04; production still needs `MAILINGS_FROM_DOMAIN` and the mail domain's DNS records before anything can send. The free-trial allowance (50 people an email, 100 a month; PR #74) and the database's monthly check under a per-organisation lock (PR #78) were merged on 2026-12-08; migration `20261218000000_mailing_month_lock` (function `queue_mailing_within`) was **applied to production by hand** that day before #78 was merged, with no migration-history entry, then `NOTIFY pgrst, 'reload schema'` (its body was checked identical to the rehearsed copy; service role only). Production's `queue_mailing` differs from the repository's only in comments. Still to do: remove the app's fallback to `queue_mailing`, then drop that function; `requeue_failed_mailing` does not check the monthly limit. Not built: delivery results (bounces, complaints), Scout's thank-you queue (the first v2 screen that calls an AI model), year-end statements. See `CLAUDE.md` → Experience v2 and `design-system/vantage/pages/mailings.md`
- [x] Slice 12 — Reports: ask a question, saved and shared reports (2026-12-04; replaces Saved Reports for v2 organisations only; Scout reads only the typed question, names hidden first; no schema change. See `CLAUDE.md` → Experience v2 and `design-system/vantage/pages/reports-v2.md`)
- [x] Slice 13 — Connections screen, release 1 (2026-12-05; built locally behind `experience_v2`, not yet pushed or merged; the Integrations address in Settings becomes a page of its own for v2 organisations; no schema change. See `CLAUDE.md` → Experience v2 and `design-system/vantage/pages/connections.md`)
- [ ] Slice 13 — Connections release 2: own mail domain set-up on the Group email row
- [x] Slice 13 — Settings pages in v2, release 3a: one frame for the dashboard and Settings, the v2 Settings list and its pages (2026-12-10; built on branch `feat/settings-v2`, not merged: it waits until after AMI's move to v2 on 2026-12-14, since the shared frame touches v1. See `CLAUDE.md` → v2 Settings)
- [x] Slice 13 — Settings release 3b: funds and categories on Giving, fields and tags on Donors (2026-12-11; built on branch `feat/settings-3b`, stacked on `feat/settings-v2`, not merged. **Migration `20261220000000_donor_setup` must be applied to production by hand before the merge**; the app works without it but shows no gift or people counts and cannot reorder or merge. See `CLAUDE.md` → v2 donor set-up)
- [x] Slice 13 — Settings release 3c, part A: Templates on Mailings, and blanks always filled in Gmail sends (2026-12-11; built on branch `feat/settings-3c-templates`, stacked on `feat/settings-3b`, not merged. **Migration `20261221000000_template_limit` must be applied to production by hand before the merge**; the app works without it but an organisation cannot hold more than three templates. See `CLAUDE.md` → v2 Templates)
- [x] Slice 13 — Settings release 3c, part B: year-end statements on Mailings (2026-12-11; built on branch `feat/settings-3c-statements`, stacked on `feat/settings-3c-templates`, not merged. **Migration `20261222000000_statements` must be applied to production by hand before the merge**; without it the tab says it is being set up and group email is unaffected. Sends through Resend like group email, so production also needs `MAILINGS_FROM_DOMAIN` and the mail domain's DNS records. See `CLAUDE.md` → v2 Year-end statements)
- [x] Modular Vantage, slice 1a — lists on Donors: a Lists button on the v2 Donors screen; a list is a saved report that also keeps its columns, chosen from a fixed catalogue of ten parts (eight at most); make, change, save, copy, rename, share, delete and export a list (2026-12-14; built locally on `feat/donor-lists-catalogue` and `feat/donor-lists`, stacked on Settings 3b, not yet pushed or merged; no schema change, no new route, no AI model). See `CLAUDE.md` → Experience v2 → v2 lists on Donors and `design-system/vantage/pages/donor-lists.md`
- [x] Modular Vantage, slice 1b — your own fields on lists: custom fields as list columns on Donors and as conditions in the one conditions window, so also in Reports and Mailings groups (2026-12-14; built locally on `feat/list-fields`, not yet pushed or merged; no schema change, no new route, no AI model). See `CLAUDE.md` → Experience v2 → v2 your own fields on lists and `design-system/vantage/pages/donor-lists-fields.md`
- [ ] Modular Vantage, slice 2 — asking Scout for a list (`docs/superpowers/specs/2026-12-11-modular-vantage-design.md`)
- [x] Slice 14 — Sentence capture: one note becomes several touchpoints to review (built 2026-12-06 for v2 organisations only; no schema change; the review window opens from the capture bar and Cmd+K. A captured follow-up has no assignee: Tasks has no owner on a task, and Enzo dropped it for now on 2026-12-06. See `CLAUDE.md` → Experience v2 → v2 Capture and `design-system/vantage/pages/capture.md`)
- [x] Slice 14 — Voice capture (stage 2b: the microphone on the capture bar and in the capture window, behind the per-organisation switch `capture_voice`; off everywhere until switched on for an organisation)
- [x] Slice 14 — Scout in the app for v2 (2026-12-09; built locally on `feat/scout-in-app`, not yet committed or merged): a panel beside the page instead of a window, quick answers in the capture window, the thinking dot, fresh chats with "Earlier", Scout told the screen and the donor in view. No schema change (uses the existing `chat_conversations` / `chat_messages`). See `CLAUDE.md` → Experience v2 → v2 Scout in the app and `design-system/vantage/pages/scout.md`
- [x] Slice 15, release 1 — Phone layout: under 768px a bottom bar (Home, Donors, Capture, Giving, More) and a More sheet replace the sidebar and top bar for v2 organisations; phone-width fixes to Home, the donor profile (Call, Text, Write), the donors list, the Giving table and the two shared windows (built 2026-12-06; no schema change, nothing new behind a switch of its own. See `CLAUDE.md` → Experience v2 → v2 on a phone and `design-system/vantage/pages/phone.md`)
- [ ] Slice 15, release 2 — the same phone-width pass over Giving, Campaigns, Mailings, Reports, Connections, the map, Capture and Tasks; and a check on a real iPhone and Android phone (home indicator, keyboard, Home Screen app)
- [x] Slice 16 — v2 Tasks screen: follow-ups about a person and to-dos about no one in one list (Overdue · Today · Coming up), one due rule shared with Home, a "to-dos are due too" line on Home (2026-12-06, PR #53). Migration `20261214000000_org_todos` (table `org_todos`, service role only) **applied to production by hand** on 2026-12-06 before merge, with no migration-history entry.
- [x] Slice 17 — Choose who has a meter: per organisation "everyone" (default) or "only people we switch on", a switch on the v2 profile, a bulk Meter action on the v2 donors list, the window on Major gifts (2026-12-06, PR #49). Migration `20261215000000_meter_choice` was applied to production by hand on 2026-12-06, with no migration-history entry; every organisation's fills were checked unchanged. SALT was set to "only people we switch on" the same day: 663 of 3,000 keep a meter, nearly all because of touchpoints from the 2026-12-01 history import, so Eric may want to switch many off. See `CLAUDE.md` → Touchpoint meter and `design-system/vantage/pages/meter-toggle.md`
- [x] Slice 21 — the new look outside the signed-in frame: sign-in, sign-up, forgot and reset password, the invitation page, page-not-found and the last-resort error page, the wizard's AI mark for v2 organisations, and the emails Vantage sends (2026-12-07; built locally, not yet pushed or merged; **not** behind `experience_v2`: signed-out visitors have no organisation, so everyone gets it; signed-in v1 screens unchanged; no schema change). Still to do by hand, on Enzo's yes: paste `frontend/lib/email-templates/confirm-signup.html` into Supabase's confirm-sign-up template. See `CLAUDE.md` → Experience v2 → Signed-out pages and `design-system/vantage/pages/signed-out.md`
- [x] Slice 20 — small things: Ask Scout and Feedback buttons in the v2 top bar, the feedback email names its sender, the new tab icon for every organisation, and "Points per touchpoint" on Major gifts for owners and admins (2026-12-07; built locally, not yet pushed or merged; no schema change. See `CLAUDE.md` → Experience v2 → v2 frame extras and `design-system/vantage/pages/frame-extras.md`)
- [ ] Slice 19 — Task owners: release 1 built locally on 2026-12-07 behind `experience_v2` (an owner on follow-ups and to-dos, Mine, edit / re-date / reassign / delete, an email to the new owner, Home and the donor profile). PR #61. Migration `20261217000000_task_owners` was applied to production by hand on 2026-12-07, with no migration-history entry. Release 2 (an owner on captured follow-ups) not started. See `CLAUDE.md` → Experience v2 → v2 Tasks and `design-system/vantage/pages/tasks.md`

**To SALT's switch and launch** (order agreed 2026-12-06 after Eric's Dec 4 call; each line is one workstream with its own plan and owner go-ahead; tick your own line only):

- [x] Speed, release 1 (merged 2026-12-07 as PR #60, live in `pdx1`; migration `20261216000000_request_gate` applied to production by hand the same day; real load times on production not measured yet): a timing test for every v2 screen, servers next to the database (`pdx1`), the request gate down to one database question, no background link requests, the asked-for screen opened first, old-interface code loaded only when used. First load 2.7–6.6 s → 0.5–0.7 s measured locally with the servers next to the database (`docs/perf-baseline-2026-12-v2.md`). Sharing the sign-in lookup inside a render was taken out (hydration fault on Mailings) and moves to release 2
- [ ] Task owners: assign a follow-up or to-do to a teammate, "Mine", edit, re-date, delete (one of Eric's two conditions; needs an owner column on `interactions` tasks and `org_todos`)
- [ ] Visible Feedback and Ask Scout buttons in the v2 frame, the browser tab icon in the new mark, a "Points per touchpoint" window over `org_touchpoint_kinds`
- [ ] SALT go-live: own-domain sending and a first real group email, bounces and complaints recorded, the Bloomerang move (people, gift history, past touchpoints, unsubscribes) rehearsed locally, sample data removed from SALT's live organisation, contract. On 2026-12-06 that organisation still held only sample data
- [ ] Speed, release 2, one screen at a time: first data comes with the page, whole-table loops become database functions, visited screens are remembered. Step 1 (PR #63, live 2026-12-07): the request gate checks sign-in locally and remembers "let through" for five minutes; production first loads 3.6–5.6 s → 1.7–3.0 s. Step 2 (built 2026-12-07, not merged; migration `20261216000001_current_membership` local only): one database trip for the caller's organisation, role and switches in every server call (`getSessionContext`), and the frame sends no server call on page load (organisation, quick log and microphone come from the layout)
- [ ] New look outside the frame: sign-in, sign-up, reset, invite, error pages, emails
- [ ] Settings → Billing redesign (built 2026-12-08 on `feat/billing-page`, not merged): plan changes, cancel and invoices in Vantage with a priced confirm step, Stripe's page for the card only, owners and admins only, the double-billing hole closed (`design-system/vantage/pages/billing.md`). Before merge: a live Stripe portal configuration (card update and invoice history on, everything else off) and Stripe branding, both Enzo's; the phone app's "Manage subscription" button now opens the card form only and gives members a refusal
- [ ] Pricing from `founder/pricing-strategy.md` in `lib/subscription.ts`, billing, sign-up and Stripe, in the same release as the website's prices (code done on `feat/new-prices`: $59/$149/$249 a month, $590/$1,490/$2,490 a year, 1,000/5,000/10,000 donors, Scout 300/1,500/3,000; ticks when merged with the live Stripe prices); plan gating of features comes later; a recorded way to hold an agreed price (SALT, AMI)
- [ ] AMI to v2 (after SALT is live), then v2 for everyone and new sign-ups (group email's free-trial allowance, 50 people an email and 100 a month, is live since 2026-12-08; see `CLAUDE.md` → v2 Mailings)
  - [x] Ready for the move: "Where things moved" on Home for a moved organisation, a browser test that moves a full organisation (`e2e/move-to-v2.e2e.ts`), and the organisation-making request reads its real switches. The move itself needs `quick_log`, `touchpoint_meter` and `giving_pacing` switched on with `experience_v2`.

Not started, in this order:

- [ ] Giving inbox ("Arrived" tab): review and approve arrived gifts with suggested tags and duplicate checks (needs a schema change; sits on slice 7's Giving screen; waits until a design partner has gifts arriving, since on 2026-12-03 neither Demo Ministry nor SALT had QuickBooks connected)
- [ ] Gifts arriving directly from Stripe, Give Lively and Givebutter; Gmail emails kept as touchpoints
- [ ] Menu badges ("1 ready", "12 new")
- [ ] v2 in the mobile app
- [ ] Turn v2 on for everyone and for new sign-ups (owner's call), then remove v1

### 3.3 Accepted risks — do not "fix"

Reviewed during audit and intentionally kept. Re-raising these is noise; changing them breaks things.

- The `vector` extension living in the `public` schema
- The membership-lookup function being executable by anon/authenticated — required to back the RLS policies
- The narrow PII-redaction field set: city, state, and zip are intentionally passed through for geo features

### 3.4 Already built — do not re-add as roadmap

Older notes claim these are pending. They shipped.

- Donor health scoring
- The AI chat agent, at its full current tool set with the confirm gate — not the small early version
