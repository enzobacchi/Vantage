# CLAUDE.md

Context file for Claude Code (claude.ai/code) and Cursor when working in this repository. This is the **single source of truth for how the code works** — `.cursorrules` and `AGENTS.md` just point here. Update this file in the same change set as any architecture shift.

## Start Here

**Always read PROJECT_CONTEXT.md first before taking any action, and update the task checklist as items are completed.**

`PROJECT_CONTEXT.md` (repo root) owns three things this file deliberately does not: the stack summary, the **Slop-Free Zones** (code where a casual change causes silent data loss, cross-tenant leakage, or unrecoverable state), and the active task checklist. This file is the reference manual — architecture, conventions, commands, key files, env vars. When the two disagree about **work state**, `PROJECT_CONTEXT.md` wins. When they disagree about **how the code works**, this file wins and `PROJECT_CONTEXT.md` should be corrected to point here rather than restating it.

## Product

**Vantage** is an AI-powered donor CRM for small-to-midsize nonprofits and ministries. It replaces manual data entry with intelligent automation and integrates directly with accounting software (QuickBooks today; other accounting integrations are roadmap — see `PROJECT_CONTEXT.md`).

**Target user**: Faith-based organizations and small nonprofits with 1–5 staff managing donors, receipts, and bookkeeping — typically under 5,000 donors.

## Commands

All root-level scripts proxy to `/frontend`:

```bash
npm run dev      # Start dev server (port 3000)
npm run build    # Production build (also runs TypeScript type-check)
npm run lint     # ESLint check
npm test         # Vitest — unit tests colocated in lib/ as *.test.ts (node env only; no jsdom, so component tests aren't runnable as configured)
```

Browser tests (`frontend/e2e/*.e2e.ts`, Playwright driving your installed Chrome) cover the everyday paths against the seeded sample organisation on the **local stack only**: `supabase start` (repo root), then from `frontend/` `npx tsx scripts/seed-sample-org.ts` once and `npm run test:e2e`. They need the local stack's `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` (from `frontend/.env.local`, or exported from `supabase status -o env`), and refuse to run against anything else. They sign in as the sample organisation's owner: with the login form when `SEED_OWNER_EMAIL`/`SEED_OWNER_PASSWORD` are that owner's, otherwise with a one-time link. To test another organisation on another port (one per worktree, see Experience v2 → "Several slices at once"), set `E2E_ORG_NAME` and `E2E_BASE_URL` (`frontend/e2e/env.ts`). They are not in CI yet. Speed baseline: `docs/perf-baseline-2026-11.md`.

For a change that must not move a pixel (colour clean-up, shell refactors), `e2e/visual-parity.e2e.ts` compares full-page screenshots in light and dark with zero tolerance. It is opt-in: `PARITY=1 npx playwright test visual-parity --update-snapshots` on the commit before the change, then the same command without the flag after it (if the change needs a state the file does not photograph yet, add it to the file first and record the baseline with the app code still untouched). Snapshots stay in `e2e/.parity/` (git-ignored); don't run the other suites between the two runs, since they add data (`e2e/shell-navigation.e2e.ts`, which clicks every sidebar, header, account-menu and search-box destination, writes nothing and is safe to run in between).

For a change to a layout or to the frame around the page, `e2e/hydration-ids.e2e.ts` loads the signed-in frame over and over, in v1 and v2, and fails on any React hydration warning. It is opt-in and slow (about 30 minutes): `HYDRATION=1 npx playwright test e2e/hydration-ids`, or `LOADS=10` for a quicker pass. It adds no data but switches `experience_v2` on and off for the sample organisation, so run it on its own.

Run a single test from `frontend/` (don't forward paths through the root proxy script): `npx vitest run lib/subscription.test.ts`, or `npx vitest` for watch mode. Standalone typecheck: `npm run typecheck` from `frontend/`.

CI (`.github/workflows/ci.yml`) gates every PR and pushes to `main` on lint + typecheck + tests + build. The CI build uses placeholder env vars (fake Supabase anon key), so build-time code must tolerate missing real env. Match lint+typecheck+test+build locally before pushing.

Dev scripts (run via `npx tsx` from `frontend/`): `scripts/seed-qb-sandbox.ts` seeds a QuickBooks sandbox with nonprofit data; `scripts/test-ai-report-queries.ts` is an AI report-builder eval against the live chat model (needs `ANTHROPIC_API_KEY`); `scripts/set-org-feature.ts` turns a per-organisation switch on or off with an audit-log entry (local database unless `--production`).

## Architecture

**Single Next.js 16 application** in `/frontend` (App Router, React 19). There is no separate backend service.

- **Server Actions** (`frontend/app/actions/`) — all mutations. ~28 action files (list the directory for the current set) covering auth, audit, crm, dashboard, donations, donors, email-rate-limit, feedback, folders, import, legal, lists, notifications, onboarding(+progress), pipeline, pledges, receipt-templates, reports, search, settings, tags, team, plus api-keys, custom-fields, dashboard-preferences, report-shares, year-end-receipts.
- **API Routes** (`frontend/app/api/`) — reads, streaming, OAuth, webhooks. Major route groups: chat, dashboard (metrics + smart-actions), donors (list, detail, insights, score, search, map, states, geocode), donations (list, options, recent, trend), email (send + bulk-send), interactions, tags, reports, pipeline, organization, quickbooks (auth, callback, status), stripe (checkout, confirm, portal, status, webhook), cron (sync, digest, trial-reminders — schedules declared in `frontend/vercel.json`), sync, export, tasks, feedback, account, auth, billing, gmail, notifications, push-token, receipts, routes, team, transcribe.
- **Public/mobile API** (`frontend/app/api/v1/`) — the versioned external API namespace (Bearer/API-key auth). See `docs/api-v1.md`, `frontend/lib/api-v1.ts`, `frontend/lib/api-auth.ts`. API keys are SHA-256 hashed in the `api_keys` table, scope- and plan-gated, rate-limited.
- **No client state management** — server-driven via Server Components and Actions. Client state uses `useState` only.
- **App shell** — `frontend/app/dashboard/dashboard-shell.tsx` is the frame around every signed-in screen except `/chat` (the dashboard and settings layouts each mount it). It renders the page through `PageSlot`, a component that adds no HTML: keep `children` inside it, never as the direct child of a DOM element, or React 19.2 intermittently fails hydration ("Hydration failed") when the page is still loading as the browser hydrates. A layout that returns a client component wraps it in `LayoutRoot` (`frontend/components/layout-root.tsx`, a keyed fragment that adds no HTML; the dashboard, settings, chat and donors layouts do). Without it, when that component's code reaches the browser a moment after React has started, the React bundled with Next 16.0 re-runs the component and forgets its place among its siblings, and every generated id below it (Radix menus, dialogs, collapsibles) differs from the server's: "A tree hydrated but some attributes…" in dev, and in production triggers whose `aria-controls` / `aria-labelledby` point at nothing. The React bundled with Next 16.4.6 keeps that place on a re-run (read from its source, not tested here): after that upgrade, remove `LayoutRoot` only once the hydration check below passes without it. `frontend/components/app-shell.tsx` holds, once, the signed-in user, the organisation and the account actions (My Profile, Notifications, Help & Feedback, Log out) with the two windows they open: a menu reads `useAppShell()` and renders `AccountMenuContent` inside its own trigger, and never looks those up or mounts its own profile or feedback window. Moving between dashboard views goes through `useNav()` (`frontend/components/nav-context.tsx`); `setActiveView` and `openDonor` work from any page, using the addresses and rules in `frontend/lib/app-shell.ts` (unit-tested). The older settings screen at `/dashboard?view=settings` still opens from its address, but nothing navigates to it. In the search box (`frontend/components/command-menu.tsx`, Cmd+K) the typed text belongs to `CommandInput`; the dialog's own `value` is the highlighted entry, and binding the search to it is what once made donor search look up "Dashboard". A donor opened from another page travels as `?donorId=` and the donor list removes it with `window.history.replaceState` (a `router.replace` issued as the page arrives was dropped about one time in three). In v2 a donor picked in the search box opens the profile page directly.

### Multi-Tenant Org Scoping

**Every data query must be scoped by `org_id`.** This is the most critical architectural invariant.

- `frontend/lib/auth.ts` exports `getCurrentUserOrg()`, `getCurrentUserOrgWithRole()`, and `requireUserOrg()` (throws instead of returning null — preferred for new code).
- Call one of these at the top of **every** server action and API route before touching the database.
- The admin Supabase client **bypasses RLS** — org scoping must be enforced in application code.
- Auth supports both cookie-based (web) and Bearer token (mobile) authentication.
- Use scoped query builders in `frontend/lib/supabase/scoped.ts` which pre-filter by `org_id`.

### Mobile parity

A sibling Expo app lives at `/Users/enzobacchiocchi/Developer/Vantage/Mobile` (it has its own `CLAUDE.md`) and shares this Supabase backend. When you modify an API route under `frontend/app/api/`, check `Mobile/docs/API_PARITY.md` — if the route is marked `consumed`, the mobile client reads that shape and may break. Update the mobile call site (typically in `Mobile/lib/` or `Mobile/app/**`) in the same change set when the contract shifts.

### Key Domain Concepts

- **Donor Lifecycle**: Computed status — `New` (≤6mo), `Active`, `Lapsed` (>12mo), `Lost` (>24mo). Calculated by `frontend/lib/donor-lifecycle.ts`, not a free-form field.
- **Donor Health Score**: Deterministic 0–100 score computed by `frontend/lib/donor-score.ts` (no LLM). Five weighted factors: recency (30%), frequency (25%), monetary trend (20%), engagement (15%), consistency (10%). Labels: Excellent/Good/Fair/At Risk/Cold. Includes trend analysis (rising/stable/declining/new/inactive) and suggested ask amounts.
- **Pledges**: Recurring or one-time giving commitments. Frequencies: `one_time`, `monthly`, `quarterly`, `annual`. Statuses: `active`, `fulfilled`, `cancelled`, `overdue`. Linked to donations via `pledge_id` FK. Progress tracked by `frontend/lib/pledge-helpers.ts`.
- **Interactions**: Touchpoints in the `interactions` table with one of five base types (email, call, meeting, note, task), direction (inbound/outbound) and status (pending/completed). Each row also carries `org_id` (set by a trigger from the donor), `created_by`, a finer `touchpoint_type` kind (text, coffee, visit…) and its `points`. **Every write goes through `logTouchpoint()` in `frontend/lib/meter/log-touchpoint.ts`** — never insert into `interactions` directly, or the kind and points are lost. Kinds and their points default from `DEFAULT_TOUCHPOINT_KINDS` (`lib/meter/rules.ts`) and can be overridden per org in `org_touchpoint_kinds`; bulk emails and receipts score 0. Full CRUD via `/api/interactions`.
- **Touchpoint meter** (per-org feature `touchpoint_meter`): each donor has a capacity; touchpoints fill the meter and a full meter means "ready to ask". Pure rules in `frontend/lib/meter/rules.ts`, database access in `lib/meter/service.ts`, actions in `app/actions/meter.ts`. The fill is **never stored** — it is `carried_points` plus the points of interactions *logged* (`created_at`) since `cycle_started_at`. Every donor has a meter implicitly: with no `donor_meters` row the capacity is the suggestion from giving history and every point counts (the SQL in `donor_meter_fills` must stay in step with `suggestCapacity`; a browser test compares them). Recording an ask (`record_meter_ask` RPC, optimistic on the cycle start) writes `meter_asks` and starts a new cycle; nothing resets the meter automatically — closing a pipeline opportunity only opens the record-ask dialog. UI: `components/donors/donor-meter-card.tsx`, `components/meter/` (mini meter, Ready to ask card on Home, record-ask dialog).
- **Giving pacing** (per-org feature `giving_pacing`): a Home card comparing this fiscal year with the two before it — running total, month by month, and five metrics compared against last fiscal year *to the same day*. Sums are done in the database (`giving_monthly_totals`, `giving_period_metrics`; service role only); `frontend/lib/pacing/pacing.ts` only arranges the monthly rows into fiscal years (UTC, via `lib/fiscal-year`), `lib/pacing/service.ts` loads, `app/actions/pacing.ts` gates on the feature, UI in `components/pacing/`. Home's feature cards render nothing until the action confirms the feature is on.
- **Quick log** (per-org feature `quick_log`): one dialog mounted in the dashboard shell (`components/touchpoints/quick-log.tsx`, `useQuickLog()`), actions in `app/actions/touchpoints.ts`, with a 10-minute undo.
- **Reports**: Dynamic — store filter criteria as JSON in `saved_reports`, not result snapshots. The criteria schema and query execution live in `frontend/lib/reports/` (`filter-schema.ts`, `run-filter-query.ts`).
- **Opportunities**: Fundraising pipeline with stages: identified → qualified → solicited → committed → closed_won/lost.
- **Donation Options**: Org-scoped categories, campaigns, and funds in `org_donation_options`.
- **Tags**: Org-scoped tags assignable to donors, with bulk tag operations.
- **Smart Actions**: AI-generated dashboard recommendations (thank_donor, at_risk, re_engage, pipeline, task_overdue, follow_up, milestone) with priority levels. Served by `/api/dashboard/smart-actions`.

### AI / Intelligence Layer

- **Donor AI Briefing**: `GET /api/donors/[id]/insights` returns a pre-visit briefing `{ summary, givingHistory, lastConversation, talkingPoints[] }` via OpenAI. Prompt + parsing live in `frontend/lib/donor-briefing.ts` (`lastConversation` is forced to `null` when the donor has no interactions). PII is redacted before LLM calls (`frontend/lib/pii-redaction.ts`) and unredacted in the response. UI: `components/donors/donor-briefing-card.tsx`, shown at the top of the donor profile, in the CRM side sheet, in the chat donor popup, and from the map popup's "AI Briefing" button (opens a sheet over the map, `autoGenerate`).
- **Chat Agent — "Scout, the Vantage Agent"**: Claude Haiku 4.5 via Vercel AI SDK + `@ai-sdk/anthropic`. Opens as a centred floating window (`ChatOverlay` in `components/chat/chat-overlay.tsx`, Radix Dialog) from the bottom chat bar or Cmd+J; full-page mode at `/chat`. Persisted to `chat_history`. Tools live in `frontend/lib/chat/tools.ts` (read it for the current set; `get_ready_to_ask` is only built when the org has `touchpoint_meter`, passed in by the chat route) — read tools plus the write tools `create_donor`, `create_donation`, `log_interaction`, `create_task`, and `create_custom_report`. PII redaction in `frontend/lib/chat/pii-redactor.ts` (+ `pii-helpers.ts`): `ChatPIIRedactor.wrapTools()` redacts only the model's copy of each tool result (`toModelOutput`) — names, street address/zip, custom fields, campaign/fund/category names — and unredacts placeholders in tool inputs; the client still gets raw outputs for cards. The chat route must pass the same wrapped tools to `convertToModelMessages` so replayed history is redacted. Before redacting any text, the route calls `registerReplayedToolOutputs` so values seen only in replayed tool outputs are known; `toModelOutput` also re-hides values restored into that call's arguments, and replayed tool `errorText` is redacted in `redactReplayedText`. Every write tool except `create_custom_report` uses a **two-phase confirm gate**: first call returns `{ requires_confirmation: true, preview }`; the write only happens on a second call with `confirm: true`, and only for the exact change previewed in the user's previous chat request, once. The server enforces it (`lib/chat/confirm-gate.ts`): each preview stores a hash in `chat_pending_writes`, made approvable by `gate.finalize()` when that request finishes; the chat route's `openConfirmGate` takes that user's finished rows at the start of each request and passes the gate to `buildTools`, whose write tools `consume` it before inserting. Stored server-side because mobile and reloaded web chat replay history as text only. The prompt (`lib/chat/system-prompt.ts`) drives the preview-then-ask flow. The chat client sends the browser `timeZone`, so the system prompt's "today"/weekday list is the user's local date. Previews render as one `ChatActionCard` (`components/chat/chat-action-card.tsx`) with Confirm/Cancel that send a reply. Tasks are `interactions` rows with `type: "task"`, `status: "pending"`; tool-written dates are stored at noon UTC. The mobile app consumes the same stream — its tool handling (`Mobile/lib/chat/stream.ts`) and `Mobile/components/chat/ToolPill.tsx` labels must stay in sync with `tools.ts`.
- **Smart Actions**: Dashboard recommendations served by `/api/dashboard/smart-actions`. No web component renders them today (the mobile app consumes the route).
- **Weekly Digest**: AI-summarized weekly digest emails via `frontend/lib/digest-ai.ts` + `/api/cron/digest`.
- **Semantic Search**: pgvector embeddings stored on `donors` table via Supabase `match_donors` RPC. Not yet exposed in UI.
- Always redact PII before sending any donor data to LLMs. Never auto-execute AI suggestions — always require human approval.

### Database

Supabase (PostgreSQL + pgvector). `/supabase/migrations/` starts from `20261125000000_baseline.sql`, a schema-only dump of production (plus the function-grant revokes `pg_dump` omits); new migrations go after it. The pre-baseline files live in `/supabase/migrations_archive/` for reference only and are never applied. **Production's migration history has not been reconciled with the baseline yet, so never run `supabase db push` — migrations are still applied to production by hand**; read `PROJECT_CONTEXT.md` → Slop-Free Zones before adding or applying one.

Local database: `supabase start` from the repo root builds a full copy from the baseline (project id `vantage`, API on port 55321, Postgres on 55322 — offset so it can run beside other local Supabase projects); `supabase db reset --local` rebuilds it. Rehearse every migration there before production. It has no data and no `org-logos` storage bucket.

Key tables: `organizations`, `organization_members`, `donors`, `donations`, `donor_notes`, `interactions`, `opportunities`, `pledges`, `saved_reports`, `report_folders`, `report_shares`, `saved_lists`, `org_donation_options`, `receipt_templates`, `tags`, `donor_tags`, `chat_history`, `subscriptions`, `subscription_usage`, `audit_logs`, `notification_preferences`, `donor_merge_history`, `api_keys`, `custom_field_definitions`, `dashboard_preferences`, `email_send_log`, `gmail_credentials`, `push_tokens`, `stripe_webhook_events`, `chat_pending_writes`, `org_features`, `org_touchpoint_kinds`, `donor_meters`, `meter_asks`, `org_major_gift_rules`.

Major gifts (migration `20261204000000_major_gifts`, service role only): `major_gift_amount_donors(org, measure, amount)` returns the donors who meet the amount rule; `donor_last_touchpoints(org, donor ids)` returns each donor's last personal touchpoint; `opportunities.closed_at` is kept by the trigger `opportunities_set_closed_at`.

Giving trends (migration `20261205000000_giving_trends`, service role only, read-only): `giving_new_donor_count(org, start, end)`, `giving_monthly_giver_count(org, as_of)` (gave in each of the three finished calendar months), `giving_totals_by_fund(org, start, end)` and `giving_totals_by_method(org, start, end)`.

Atomic RPCs (July 2026 hardening): `increment_usage` (usage metering, called from `lib/subscription.ts`; migration `20260704000000_atomic_usage_increment`) and `try_consume_email_quota` (email send/bulk-send quota; migration `20260705000000_audit_hardening`). Use these — do not read-modify-write usage counters.

RLS is enabled but the admin client bypasses it — **always scope queries manually by `org_id`**.

Generated TypeScript types: `frontend/types/database.ts` — regenerate via the Supabase MCP tool `mcp__supabase__generate_typescript_types` (project: `Vantage`) after any schema change, then re-append the hand-written tail block of aliases and string-literal unions (`Interaction`, `Donation`, `OrgDonationOption`, `PaymentMethod`, `DonorType`, `ReceiptTemplateCategory`, `SubscriptionPlan`, `SubscriptionStatus`, `UsageMetric`, `Subscription`, `SubscriptionUsage`, `AuditLog`, `NotificationPreferences`, `DonorMergeHistory`) — the generator can't reproduce the narrow unions because the underlying DB columns are typed `text`, not Postgres enums.

### Authentication

Supabase Auth with dual auth paths: cookie-based (web) and Bearer token (mobile).

`getCurrentUserOrg()` looks up the user's `organization_members` row and returns `{ userId, orgId }`. If no membership exists, it auto-creates an org and links the user as owner. When a user belongs to multiple orgs, it prefers the shared org over a solo auto-created one.

Roles: `owner`, `admin`, `member` — checked via `getCurrentUserOrgWithRole()`.

Because a user with no membership gets a fresh org on next sign-in, anything that removes a membership for good (org deletion, removing a team member) must also delete that user's login when they belong to no other org — use `removeOrphanedLogins()` in `frontend/lib/org-teardown.ts`. Removing a member goes through `removeOrgMember()` in `frontend/lib/team-members.ts`, which already does this.

### Integrations

- **QuickBooks**: Full OAuth 2.0 flow + sync (customers → donors, sales receipts/invoices → donations). The sync engine is `frontend/lib/sync/run-sync.ts` (behind `/api/sync` and `/api/cron/sync`); OAuth client, request wrapper, write-back, and token crypto live in `frontend/lib/quickbooks/`; data-parsing helpers in `frontend/lib/quickbooks-helpers.ts`. Supports sandbox and production environments. Connecting/reconnecting is **owner/admin only**: `/api/quickbooks/auth` and the callback both check `mayBindQuickBooks()` (`frontend/lib/quickbooks/connect-permission.ts`) before any token write, and `/api/quickbooks/status` returns `canManage` so the UI hides the control for members. The signed-out "Sign in with QuickBooks" callback only writes tokens for an unknown realm or an unclaimed (zero-member) org (`maySignedOutBindRealm()`).
- **Stripe**: Subscription billing — checkout sessions, billing portal, webhook handling. Client in `frontend/lib/stripe.ts`. Stripe → `subscriptions` row mapping lives in `frontend/lib/stripe-subscription-sync.ts`, shared by the webhook and `POST /api/stripe/confirm` (Settings → Billing calls it on return from Checkout, so an upgrade never depends solely on webhook delivery). Usage tracking via `subscription_usage` table with limits on AI insights, email sends, and donor count.
- **Resend**: Transactional and bulk email. Single send at `POST /api/email/send`, bulk send at `POST /api/email/bulk-send` (rate-limited to 10/hour). Templates in `frontend/lib/email-templates.ts`: password reset, new donation, milestone, team activity, system alert, weekly digest.
- **Gmail**: OAuth send-as-user integration (`frontend/lib/gmail/`, routes under `/api/gmail/`). Tokens stored encrypted in `gmail_credentials`; config via `GOOGLE_OAUTH_*` env vars.
- **Mapbox**: Donor geospatial visualization. Geocoding + interactive map with status/giving filters.
- **OpenAI**: Donor insight generation, semantic search embeddings, weekly digest AI summaries.
- **Anthropic**: Claude Haiku 4.5 powers the chat agent via `@ai-sdk/anthropic`.
- **Voice transcription**: `/api/transcribe` (mobile-first), feature-flagged via `TRANSCRIBE_ENABLED` / `NEXT_PUBLIC_TRANSCRIBE_ENABLED`.
- **Push notifications**: `/api/push-token` + `push_tokens` table (mobile clients register Expo push tokens).

### Security & Hardening (July 2026 audit — see `docs/AUDIT-2026-07.md`)

- **Rate limiting**: `frontend/lib/rate-limit.ts` — Upstash Redis REST (`UPSTASH_REDIS_REST_URL/_TOKEN`) with in-memory fallback when unset.
- **Secrets at rest**: `frontend/lib/encryption.ts` — AES-256-GCM (key: `ENCRYPTION_KEY`) for QuickBooks and Gmail OAuth tokens.
- **Request parsing**: mutation routes parse bodies through `readJsonObject()` in `frontend/lib/http.ts` — use it for any new mutation route instead of raw `req.json()`.
- **Usage metering**: always via the atomic RPCs above, never direct counter updates.
- **Feature flags**: server+public env pairs (e.g. `EMAIL_ENABLED`/`NEXT_PUBLIC_EMAIL_ENABLED`) resolved in `frontend/lib/features.ts`.
- **Per-organisation feature switches** (design-partner rollout): registry and `isFeatureEnabled(orgId, key)` in `frontend/lib/org-features/`, backed by the `org_features` table. Rollout path: off for everyone → on for named orgs → `onForEveryone: true` → delete the entry. Always pass an org id derived from the signed-in user; every flip goes through `setOrgFeature`, which writes the audit log.
- Cron routes authenticate with `CRON_SECRET`.
- **Integration health checks**: `frontend/lib/health-checks.ts` — validates the Stripe key, Resend key, and every org's QuickBooks connection (reconnect flag + stale-sync detection); runs daily piggybacked on `/api/cron/sync` (Hobby cron cap) and emails `FEEDBACK_EMAIL_TO` when something is broken.

### Onboarding

Multi-step onboarding wizard (`frontend/components/onboarding-wizard.tsx`) with welcome, import, QuickBooks, and email steps. Onboarding checklist (`frontend/components/onboarding-checklist.tsx`) tracks 4 milestones: donors added, QB connected, emails sent, templates configured. Completion stored on `organizations.onboarding_completed_at`.

## UI Conventions

These describe the **shipped (v1) interface**. A new look and navigation, "Experience v2", was approved on 2026-11-30; **only the parts listed under "What is built" there exist, behind a per-organisation switch that is off by default** — see "Experience v2" below before starting any design work.

- **Shadcn UI** exclusively — no other component libraries.
- **One copy of Radix for layered pieces.** `components/ui/sheet.tsx`, `dialog.tsx`, `alert-dialog.tsx`, the chat window and the menus, popovers and selects import the `@radix-ui/react-*` packages, never the `radix-ui` bundle (which carries its own copy). Two copies keep two stacks of focus traps and layers: a window opened over a sheet then loses typing, a click in it closes the sheet, and the page can stay unclickable. `e2e/sheet-dialog.e2e.ts` checks it.
- **Lucide React** icons only, at **1.5px stroke width**.
- **Both light and dark mode** — always implement design changes for both modes. Use theme-aware tokens (`bg-background`, `bg-card`, `text-foreground`, `text-muted-foreground`, `border-border`) instead of hardcoded colors. Test that new UI looks correct in both themes.
- Light-mode specifics when hardcoded values are needed: `bg-white` / `bg-zinc-50/50` backgrounds, `text-zinc-950` headings, `text-zinc-500` metadata, `border-zinc-200` borders.
- **Accent color**: Green-to-cyan gradient (`#007A3F` → `#21E0D6`) matching the Vantage logo icon (`public/vantage-icon.png`, wordmarks `public/vantage-wordmark-{dark,light}.png`). **Reserved for AI features and standout product features only** — do not use on standard CRUD buttons (e.g. Create Report, Save). Apply via `bg-gradient-to-r from-ai-start to-ai-end text-on-ai hover:opacity-90 border-0` (keep Tailwind's gradient classes; a hand-written `linear-gradient` blends differently). For gradient borders, use a `p-[1px]` wrapper with the gradient background and `bg-card` inner div. Secondary AI tints use the `ai-*` scale (below).
- **Named colours** (`frontend/app/globals.css`, values pinned by `lib/theme/tokens.test.ts`): never type the two gradient hex values in a component. `ai-start` / `ai-end` / `on-ai` are the gradient and the text on it; `map-route` is the route line and numbered stops on the map; `--series-1…8` are Scout's chart colours (use `CHART_SERIES` from `lib/theme/colors.ts`); `--pacing-*` are the giving pacing lines. Charts and SVG take `var(--name)`; an API that needs a literal (Mapbox paint) reads it with `cssColor()`. Emails are rendered outside the app's CSS and still carry the literal hex. The shipped v1 design system (the Claude design artifact, not `MASTER.md`, which is v2) uses other names for the same colours: brand-green = `ai-start`/`map-route`, brand-cyan = `ai-end`, on-brand = `on-ai`, insight-teal = `ai-*`.
- **Status colours are role scales, not palette classes.** Write `text-success-600 dark:text-success-400`, never `text-emerald-600 …`. Each role keeps Tailwind's step numbers and today holds that palette's exact value, so opacity suffixes (`/10`) work as before: `success-*` (emerald: connected, synced, done, up), `ready-*` (emerald: a full meter and "Ready to ask"; separate from success because v2 makes it marigold), `warning-*` (amber: needs attention, reconnect, near a limit), `danger-*` (red: failed, overdue, down; shadcn's `destructive` is separate and unchanged), `info-*` (blue: neutral highlight, active pledge), `ai-*` (teal: the secondary AI tint). **Only the steps in use are defined**: a class whose step is missing paints nothing, so add the step to `:root` and `@theme inline` in `globals.css` first (the token test fails if a used step is undeclared or a declared one is unused). This is a v1 bridge that is deleted with v1; v2 screens use the `MASTER.md` tokens.
- **Kept as is** (raw palette classes on purpose; do not "tidy" them, and do not unify near-duplicates such as green vs emerald — each goes with the slice that redesigns its screen): health score colours and trend arrows (`lib/donor-score.ts`, `donor-health-score.tsx`, the trend arrows in `chat-health-score-card.tsx`); tag colours (`donor-tags-card.tsx`, `donor-filters.tsx`); audit-log action pills; map pin ranges (the class names are saved in users' browsers); daily-insight icons; neutral zinc/slate/gray; the green "synced" icons in `donations-view.tsx` and the green alert in `login-form.tsx`; rose in `chat-compare-card.tsx`; amber and red that are not a status (trophy, pinned note, recording dot); `global-error.tsx`; `components/ui/*`. Emails and the PDF export are outside the app's CSS.
- **Lint guard** (`frontend/eslint.config.mjs`, `colourGuard`): the two gradient hex values and the emerald/amber/red/blue/teal palette classes are errors in string and template literals. The kept files above are exempted by name in `KEPT_COLOURS`, each only for the families it uses; add to that list rather than disabling the rule inline.
- **Scout** (the Vantage Agent) has its own mascot mark, `ScoutAvatar` (`components/chat/scout-avatar.tsx`): a telescope on the gradient disc, used inside the chat window. Entry points (chat bar, header button) keep the Vantage logo.
- `shadow-sm` only. `hover:bg-accent` for interactive elements. Honor `prefers-reduced-motion` for any new animation.
- User feedback via **Sonner `toast`** — never `alert()`.
- A short-lived "Evergreen" rebrand (forest/spring palette, Summit logo) was abandoned in Oct 2026 — don't reintroduce `brand-*` tokens or the Summit mark. A backup of that work lives outside the repo in `Vantage/backups/evergreen-rebrand-2026-10-29/`.

### Experience v2 (partly built, behind `experience_v2`)

- **Sources**: product intent in `PRODUCT.md`; the visual system (tokens, type, components, voice, checklist) in `design-system/vantage/MASTER.md`; reference designs at https://claude.ai/artifact/EhvnX588Kd83rZKtm3RM5r (page "Round 2 — blank page"). Build order and status live in `PROJECT_CONTEXT.md` → Roadmap.
- **Every design decision or change goes through the `ui-ux-pro-max` skill** (owner's rule), and is designed from the user's job rather than from the current screen. Read `design-system/vantage/MASTER.md` first, then any `design-system/vantage/pages/<page>.md` override.
- **v1 and v2 do not mix.** v2 work sits behind a per-organisation switch (key `experience_v2` in `frontend/lib/org-features/`), read only from the signed-in user's organisation on the server. With the switch off, a screen must look exactly as it does today. Do not apply v2 tokens, fonts or the v2 menu to v1 screens, and do not use the v1 gradient in v2.
- **What is built** (one line per screen; a slice adds its own line here and rewords nothing else):
  - the frame: colours, type, menu and capture bar around the existing screens
  - Home
  - donor profile
  - donors list
  - Major gifts
  - Giving (All gifts and Trends)

  Every screen not on that list is still a v1 layout wearing v2 colours, and a menu item with no screen yet is hidden.
  - *Switch*: `getShellUi(orgId)` (`frontend/lib/org-features/shell-ui.ts`) answers `"v1"` or `"v2"`, and `"v1"` on any failure. It is read in the dashboard, settings, chat and donors layouts and nowhere in the browser.
  - *Scope*: `UiScope` (`frontend/components/v2/ui-scope.tsx`) puts `data-ui="v2"` on a wrapper and, once in the browser, on `<html>`, so dialogs, menus and toasts follow. Style v2 with that attribute, never with a class on `<body>`.
  - *Tokens*: the v2 block at the end of `frontend/app/globals.css` holds the `MASTER.md` tokens and points the shadcn tokens, the gradient pair (`--ai-start` / `--ai-end`, both indigo) and the `ready-*` steps (marigold) at them; that is how unedited screens pick up v2. It must stay after the v1 `:root`, `.dark` and `@theme inline` blocks: `lib/theme/tokens.test.ts` reads v1 from the first ones and pins every v2 value.
  - *Fonts*: `frontend/app/fonts.ts`. `--font-ui` is Geist in v1 and Plus Jakarta Sans in v2; `font-scout` is Lora. Neither is preloaded, so a v1 organisation downloads nothing new.
  - *Frame*: `DashboardShell` takes `ui` (also on `useAppShell()`) and picks `components/v2/app-sidebar-v2.tsx` and `app-header-v2.tsx` over the v1 sidebar and header. The menu and its current-item rule are `V2_MENU` and `v2ActiveItem` in `frontend/lib/app-shell.ts` (unit-tested). The v1 bottom chat bar is not rendered in v2; Scout's window and Cmd+J are unchanged.
  - *Capture bar* (`components/v2/capture-bar.tsx`): a button that opens the one search window (`command-menu.tsx`). In v2 that window adds "Ask Scout" and "Log a touchpoint" rows, and Enter on a sentence that matches no donor sends it to Scout, which previews before saving as before. No new write path.
  - *Tests*: `e2e/experience-v2.e2e.ts` turns the switch on for the sample organisation and off again, and saves review screenshots to `e2e/.v2-review/` (git-ignored). `e2e/global-setup.ts` turns it off before every run and the smoke test's "everything on" leaves it out, so every other suite runs as v1.
- **v2 Home** (`design-system/vantage/pages/home.md`): `app/dashboard/page.tsx` renders `components/v2/home/home-v2.tsx` (via `next/dynamic`) when `useAppShell().ui === "v2"`, otherwise `DashboardView`. Two v1 files are touched: that page, and the frame `app/dashboard/dashboard-shell.tsx`, which gained the `PageSlot` wrapper (see App shell above) and renders the same HTML as before. Logic is in `frontend/lib/home/`: `needs-you.ts` (pure: the four reasons, caps, every Scout sentence, the headline), `week.ts` (pure: day and week boundaries in the browser's time zone, touchpoints grouped by person), `derive.ts` (pure helpers between rows and rules), `service.ts` (all database reads), `types.ts`. `app/actions/home.ts` holds `getHomeV2({ timeZone })`, which takes the org from the session only, refuses unless `experience_v2` is on, and loads each section separately so one failure shows an error in that section only. It also holds three Home-only writes: `markThanked` (marks only gifts not yet acknowledged; returns the ids and timestamp it wrote), `undoMarkThanked` (clears only those ids, only if the timestamp still matches and is under ten minutes old) and `setTaskDone` (sets the status explicitly, never toggles). Logging a touchpoint from Home uses the quick log, so it goes through `logTouchpoint()`. No AI model is called: Scout's lines are sentences filled in from database numbers. Shared pieces for later v2 screens: `components/v2/scout-line.tsx`, `meter-pill.tsx`, `chip.tsx`. Test: `e2e/home-v2.e2e.ts`, helpers in `e2e/v2-helpers.ts`. What must stay true: the headline number equals the rows shown; every query is filtered by the session's `org_id` and reads every row (`fetchAllRows` / `fetchAllByIds`); nothing is shown that is not real (Giving inbox counts, the year-end campaign card, drafted thank-yous, sentence capture preview, menu badges and the phone bottom bar are left out until their features exist). **The v1 setup checklist is not on the v2 Home: add it before `experience_v2` is turned on for a brand-new organisation.** The customise menu, AI daily insights and top-donors widget are not carried over.
- **v2 donor profile** (`design-system/vantage/pages/donor-profile.md`): the default export of `app/dashboard/donors/[id]/page.tsx` switches on `useAppShell().ui`: `"v2"` loads `components/v2/donor/donor-profile-v2.tsx` (via `next/dynamic`, keyed by donor id), otherwise `DonorProfileV1`, which is the old page unchanged. Logic is in `frontend/lib/donor-profile/`: `giving.ts`, `timeline.ts`, `summary.ts`, `format.ts` (pure, unit-tested) and `service.ts` (all database reads, every one filtered by organisation and donor, complete lists via `fetchAllRows`). `app/actions/donor-profile.ts` holds the one loader, `getDonorProfileV2({ donorId, timeZone })`: org from the session only, refuses unless `experience_v2` is on, confirms the donor is in the org before reading anything else, and loads each section separately so one failure shows in that section only. No schema, API route or write action was added: the screen writes through existing actions (quick log and `logTouchpoint()`, the record-ask dialog, notes, follow-ups, contact edit, meter capacity). No AI model writes the page; the opening sentence is filled in from database numbers and set with `ScoutLine` size `summary`. A donor deleted or merged elsewhere shows "We couldn't find this donor" on the next refresh. Test: `e2e/donor-profile-v2.e2e.ts` (local stack only; saves review screenshots to `e2e/.v2-review/`).
- **v2 donors list** (`design-system/vantage/pages/donors.md`): `app/dashboard/page.tsx` makes the `donor-crm` view a `DonorsView` that renders `components/v2/donors/donors-list-v2.tsx` (via `next/dynamic`, with `DonorsSkeleton` while it loads) when `useAppShell().ui === "v2"`, otherwise `DonorCRMView` unchanged. Logic is in `frontend/lib/donors-list/`: pure, unit-tested modules (the "Where they stand" rule in `stand.ts`, suggestions in `chips.ts`, word matching and tag/owner suggestions in `show-me.ts`, `sort.ts`, `query.ts`, `slipping.ts`, `format.ts`, Scout's one preview line in `preview.ts`, `csv.ts`, remembered state in `list-state.ts`) and `service.ts` (all database reads, every query filtered by the session's organisation, tags and notes scoped through the donor, complete lists via `fetchAllRows`). `app/actions/donors-list.ts` holds `getDonorsListV2` (a light index of the whole organisation, loaded once per visit, plus first-gift dates from `report_acquisition_rate`, "stopped monthly giving" ids from Home's exported rules and meter fills from `listMeterFills`), `getDonorsPageV2` ("given this year" for the 50 rows on screen), `getTagMembersV2`, `getDonorPreviewV2`, `getDonorDetailsV2` (export and email fields for ticked rows) and `addPersonV2` (a thin wrapper over `createDonor` that returns a plain result so the donor-limit message reaches the screen). Each takes the org from the session only, refuses unless `experience_v2` is on, checks ids as UUIDs (fifty at most) and confirms them in the organisation first. Searching, suggestions, sorting and paging run in the browser on the loaded index, so typing makes no requests. No AI model is called: "Show me" matches words against names, towns, tags and team members, and Scout's preview line is filled in from database numbers. "Where they stand" (New, No gifts yet, Slipping away, Gone quiet, Giving) is its own rule, not the v1 lifecycle in `lib/donor-lifecycle.ts`, which reports and Scout's chat still use; there is no health score on this list. No schema, API route or new write path: bulk actions (add tag, remove tag, assign, export, send email, merge, delete) reuse the existing org-scoped actions, logging a touchpoint uses the quick log and so `logTouchpoint()`, and `/api/donors` (used by the mobile app) is untouched. The CSV export has v1's columns and order, except that text cells a spreadsheet would run as a formula (starting with `=`, `+`, `-`, `@`, tab or carriage return) get a leading single quote; v1's export is unchanged. Layout (owner's decision, 2026-12-03): the preview sits beside the list only from 1600px wide (`BESIDE_QUERY`), where the whole table fits; below that the table takes the full width and the preview opens as a sheet. With less room than its minimum width the table scrolls sideways inside its own box, which is `relative` on purpose (the screen-reader-only labels inside are absolutely positioned and otherwise make the whole page scroll sideways). A donor id from the address or from `openDonor` is selected only if `isDonorId` accepts it (it ends up in the Open profile link), and the Write mail link is built by `mailtoHref`, which refuses an address a mail program could read as more than one recipient (both in `lib/donors-list/format.ts`). What must stay true: every read is filtered by the session's organisation; the header count equals the organisation's donors; the "Slipping away" suggestion and label come from the same rule so they cannot disagree; nothing is shown that is not real (the List/Map toggle, sentences understood by AI, menu badges and "select all that match" are left out until their features exist). Test: `e2e/donors-list-v2.e2e.ts` (local stack only; inserts and removes its own people named "Zz5 ...", a temporary second organisation for the scoping test, and saves review screenshots to `e2e/.v2-review/`).
- **v2 Major gifts** (`design-system/vantage/pages/major-gifts.md`): the default export of `app/dashboard/pipeline/page.tsx` switches on `useAppShell().ui`: `"v2"` loads `components/v2/major-gifts/major-gifts-v2.tsx` (via `next/dynamic`, `MajorGiftsSkeleton` while it loads), otherwise `PipelineV1`, which is the drag board unchanged. The screen answers who is ready to be asked, who is close, who is out of touch, and which asks are in motion; an ask is a row opened in a small window (stage is a choice there), not a card that is dragged. Logic is in `frontend/lib/major-gifts/`: pure, unit-tested modules (`rules.ts`: the defaults, who is on the page, the groups, order and caps; `asks.ts`: stage names and totals, received this fiscal year; `scout.ts`: every sentence; `readiness.ts`: when the meter filled) and `service.ts` (all database reads, every one filtered by the session's organisation; `opportunities` is filtered by `organization_id`, the rest by `org_id`; complete lists via `fetchAllRows` / `fetchAllByIds`). `app/actions/major-gifts.ts` holds `getMajorGiftsV2({ timeZone })`, `saveMajorGiftRulesV2` (owner or admin only, written to the audit log) and `addAskV2` / `updateAskV2` / `deleteAskV2`, thin checked wrappers over the existing pipeline actions that return plain results. Each takes the org from the session only, refuses unless `experience_v2` is on, and confirms any ask or donor id is in the organisation first. Who is on the page is three rules added together, each a per-organisation setting in `org_major_gift_rules` (no row means the defaults: people being worked on, people someone looks after on; givers over an amount off until an amount is set), changed in the page's "Who's on this list" window. The amount rule is summed in the database from the gifts themselves (`major_gift_amount_donors`, not the cached lifetime total); "Out of touch" (no personal touchpoint in 60 days, by the day it happened) reads `donor_last_touchpoints`. It is this page's own label: "Gone quiet" on the donors list means no gift in two years. "Received this year" is the organisation's fiscal year and counts an ask by `opportunities.closed_at`, which a trigger fills when an ask enters a closed stage and clears when it reopens (older closed asks fall back to their expected date, then their created date). No AI model is called. No new write path for touchpoints or the meter: Reach out opens the quick log (so `logTouchpoint()`), Record an ask opens the existing record-ask window, and the list never calls `getMeterForDonor` (which creates a record). Layout: two columns from 1280px; a row lays itself out by the width of its own list (a container query), one line from 672px and two below. The ask and rules windows are opened from state, so they hand focus back to the button that opened them with `useReturnFocus()` (`components/v2/return-focus.ts`); Radix only does that for a `DialogTrigger`. What must stay true: every read and write is filtered by the session's organisation; a person who meets several rules is listed once; Scout's summary states no number that is not on the page; nothing is shown that is not real (the menu badge, an owner on each ask, a setting for the 60 days and drafted asks are left out until their features exist). The screen works if the migration is missing (defaults, no amount rule, fallback dates). Test: `e2e/major-gifts-v2.e2e.ts` (local stack only; inserts and removes its own people named "Zz6 ...", a teammate and a temporary second organisation, and saves review screenshots to `e2e/.v2-review/`).
- **v2 Giving** (`design-system/vantage/pages/giving.md`): `app/dashboard/page.tsx` makes the `donations` view a `GivingView` that renders `components/v2/giving/giving-v2.tsx` (via `next/dynamic`, `GivingSkeleton` while it loads) when `useAppShell().ui === "v2"`, otherwise `DonationsView` unchanged. Two tabs from one list (All gifts, Trends; the giving inbox will be a third), each loaded on first open; `?tab=trends` opens Trends once and is then removed from the address. Logic is in `frontend/lib/giving/`: pure, unit-tested modules (`query.ts`: the gifts query, whitelisted and with search text escaped for PostgREST; `quickbooks-state.ts`: the four QuickBooks states and their words; `methods.ts`: all fourteen payment methods and their seven groups; `period.ts`: the year list and "as of" day in the viewer's time zone and fiscal year; `trends.ts`: finished-month gaps, the current-month note, key numbers, breakdowns; `scout.ts`: every sentence; `chart-geometry.ts`: both charts, drawn by hand as SVG, with hover and arrow-key tips; `list-state.ts`, `format.ts`) and `service.ts` (all database reads, every one filtered by the session's organisation). `app/actions/giving.ts` holds `getGivingShellV2`, `getGiftsPageV2` (searched, filtered, sorted and paged on the server, 50 at a time, with an exact count), `getGivingTrendsV2` (each section loaded separately; the running total and four key numbers come from `loadGivingPacing` with an "as of" day, so "This year" equals Home's pacing card), and the writes `changeGiftsV2` and `retryGiftQuickBooksV2` (thin checked wrappers over `app/actions/donations.ts`; a retry is refused unless the push failed, so a gift that came from QuickBooks is never sent back) and `markGiftsThankedV2` / `undoGiftsThankedV2` / `clearGiftsThankedV2` (guarded writes of their own on Home's pattern, filtered by the gift's `org_id`: mark touches only gifts not yet thanked, Undo clears only what it wrote, within ten minutes). Each takes the org from the session only, refuses unless `experience_v2` is on, checks ids as UUIDs (fifty at most) and confirms them in the organisation first. Trends shows for every v2 organisation; `giving_pacing` still decides only the Home card. Month claims use finished months only. The details panel is a Radix Dialog from `@radix-ui/react-dialog` drawn as a sheet, not `components/ui/sheet.tsx` (which comes from the `radix-ui` package, a second copy of Radix): a window opened from the panel must be on the same copy and rendered inside it, or the two copies fight over focus and leave the page unclickable. The panel is not modal, so a toast's Undo can be pressed while it is open. No AI model is called. No schema change, API route or new write path for gifts: `/api/donations` (mobile) and the v1 list are untouched. "Add a gift by hand" opens today's entry page until release 2. The screen works without the migration (the two extra key numbers and both breakdown cards are left out). What must stay true: every read and write is filtered by the session's organisation; "Showing x of y" equals the database's count for the filters; nothing is shown that is not real (the Arrived tab, Share this view, campaign goals, a filtered total and menu badges are left out until they exist). Test: `e2e/giving-v2.e2e.ts` (local stack only; inserts and removes its own gifts and people named "Zz7 ...", a temporary second organisation, and saves review screenshots to `e2e/.v2-review/`).
- **Turning it on for an organisation**: from `frontend/`, `npx tsx scripts/set-org-feature.ts --org "<name or id>" --key experience_v2 --on --actor <user email>` (writes the audit log through `setOrgFeature`). It refuses a database that is not local unless `--production` is passed, and production needs the owner's go-ahead each time.
- **Several slices at once** (each slice in its own worktree, sharing one local Supabase stack): each worktree tests its own sample organisation on its own port, so two sessions never switch v2 on and off under each other. From `frontend/`, with the local stack's keys exported (`supabase status -o env`; `.env.local` is not in a worktree): `E2E_ORG_NAME="Sample Outreach (Giving)" npx tsx scripts/seed-sample-org.ts` once (same data as the default organisation, fresh ids, and its own new owner login, `owner-giving@sample.local`, with a random password that is never printed; `SEED_OWNER_*` are only for the default organisation), then `E2E_ORG_NAME="Sample Outreach (Giving)" E2E_BASE_URL=http://localhost:3101 npx playwright test e2e/<file>`. Playwright starts `next dev` on that port if nothing is there; the tests sign in with a one-time link. Pass `e2e/<file>`, not a bare word: the filter is a regular expression on the full path, and a worktree's folder name can match every suite. `E2E_*` can also go in `.env.local`; the shell wins. Suites that make their own temporary organisation or teammate (donor profile, donors list, Major gifts) use fixed names, so run each of those from one worktree at a time. Ports, organisation names and migration stamps per slice are assigned in the shared notes outside the repo (`.claude/v2-parallel/README.md` in the main checkout). The local database is shared: never `supabase db reset`, and apply only your own migration file.
- **How AI is marked changes**: in v1 the green-to-cyan gradient and the Sparkles icon mark AI; in v2 Scout's words are set in Lora with a marigold dot and there is no gradient or sparkle.
- New fonts are loaded with `next/font` only (self-hosted), so the CSP in `frontend/proxy.ts` does not change.
- The capture bar and any new touchpoint entry point write through `logTouchpoint()`; Scout's confirm gate is restyled only, never loosened.

## Coding Standards

- Strict TypeScript — never use `any`. DB types come from `frontend/types/database.ts`.
- PII redaction required before any LLM API call (`frontend/lib/pii-redaction.ts`, `frontend/lib/chat/pii-helpers.ts`).
- Donor lifecycle statuses are computed (New/Active/Lapsed/Lost) — never store them as free-form fields.
- Reports store filter criteria as JSON, not result snapshots.
- New mutation API routes: parse bodies with `readJsonObject()` (`frontend/lib/http.ts`) and scope by org before any query.
- Any sum/count over rows (donations, donors) must read every row via `fetchAllRows()` (`frontend/lib/supabase/fetch-all.ts`) — PostgREST silently caps a plain `.select()` at 1000 rows. Prefer a SQL aggregate/RPC when you only need the total.

## Key Files

| Path | Purpose |
|------|---------|
| `frontend/lib/auth.ts` | Org-scoping helpers (call before every DB query) |
| `frontend/lib/supabase/scoped.ts` | Pre-filtered query builders by org_id |
| `frontend/lib/supabase/admin.ts` | Admin Supabase client (bypasses RLS) |
| `frontend/lib/supabase/server.ts` | Server Supabase client (cookie + Bearer token) |
| `frontend/lib/pii-redaction.ts` | Redact/unredact PII for LLM calls |
| `frontend/lib/donor-lifecycle.ts` | Donor lifecycle status computation |
| `frontend/lib/donor-score.ts` | Donor health score (0–100, deterministic) |
| `frontend/lib/pledge-helpers.ts` | Pledge formatting and progress calculation |
| `frontend/lib/quickbooks-helpers.ts` | QB data parsing and API helpers |
| `frontend/lib/sync/run-sync.ts` | QuickBooks sync engine (largest lib module) |
| `frontend/lib/quickbooks/` | QB OAuth client, request wrapper, write-back, token crypto |
| `frontend/lib/reports/` | Saved-report filter schema + query execution |
| `frontend/lib/cron-auth.ts` | `CRON_SECRET` enforcement for `/api/cron/*` |
| `frontend/lib/email-templates.ts` | Email HTML templates (receipts, digest, alerts) |
| `frontend/lib/stripe.ts` | Stripe client |
| `frontend/lib/org-teardown.ts` | Org deletion (cancel Stripe → donations → donors → org row) and removal of logins left with no org |
| `frontend/lib/team-members.ts` | Removing a team member: role guards (owner/admin/last owner/self), per-org personal cleanup, orphaned-login removal. Used by `removeMember` and `DELETE /api/team/members/[id]` |
| `frontend/lib/subscription.ts` | Subscription limits and usage checking (atomic `increment_usage` RPC) |
| `frontend/lib/http.ts` | `readJsonObject()` — hardened JSON body parsing for mutation routes |
| `frontend/lib/rate-limit.ts` | Global rate limiting (Upstash Redis, in-memory fallback) |
| `frontend/lib/encryption.ts` | AES-256-GCM encryption for stored OAuth tokens |
| `frontend/lib/api-v1.ts` + `frontend/lib/api-auth.ts` | Public v1 API helpers + API-key auth |
| `frontend/lib/features.ts` | Feature-flag resolution (server + public env pairs) |
| `frontend/lib/format.ts` | Currency formatting |
| `frontend/lib/digest-ai.ts` | AI-generated weekly digest summaries |
| `frontend/lib/chat/` | Chat agent tools, system prompt, PII helpers |
| `frontend/components/app-shell.tsx` + `frontend/lib/app-shell.ts` | Shared app frame: user, organisation, account menu and its windows; screen addresses and navigation rules |
| `frontend/components/chat/` | Chat overlay, bar, provider, and result cards |
| `frontend/lib/home/` | v2 Home logic: Needs-you rules and Scout sentences, week grouping, database reads |
| `frontend/app/actions/home.ts` | v2 Home loader (`getHomeV2`) and its three small writes |
| `frontend/components/v2/` | v2 frame and shared v2 pieces (`home/` is the Home screen, `donor/` the donor profile, `donors/` the donors list, `major-gifts/` Major gifts, `giving/` Giving) |
| `frontend/lib/donor-profile/` | v2 donor profile logic: giving bars, timeline, Scout summary, database reads |
| `frontend/app/actions/donor-profile.ts` | v2 donor profile loader (`getDonorProfileV2`) |
| `frontend/lib/donors-list/` | v2 donors list logic: where-they-stand rule, suggestions, word matching, sorting, CSV, database reads |
| `frontend/app/actions/donors-list.ts` | v2 donors list loaders (`getDonorsListV2`, `getDonorsPageV2`, `getDonorPreviewV2` and others) and `addPersonV2` |
| `frontend/lib/major-gifts/` | v2 Major gifts logic: who is on the page, groups, ask stages and totals, Scout sentences, database reads |
| `frontend/app/actions/major-gifts.ts` | v2 Major gifts loader (`getMajorGiftsV2`), the list rules (`saveMajorGiftRulesV2`) and the ask wrappers |
| `frontend/lib/giving/` | v2 Giving logic: gifts query, QuickBooks states, payment-method groups, periods, trends, Scout sentences, chart geometry, database reads |
| `frontend/app/actions/giving.ts` | v2 Giving loaders (`getGivingShellV2`, `getGiftsPageV2`, `getGivingTrendsV2`) and the checked gift writes |
| `frontend/components/donors/` | Donor detail cards (insights, notes, tags, pledges, health score) |
| `frontend/components/email/` | Email compose dialog with bulk send |
| `frontend/components/onboarding-wizard.tsx` | Multi-step onboarding flow |
| `frontend/components/onboarding-checklist.tsx` | Onboarding milestone tracker |
| `frontend/components/views/` | Top-level view components (CRM, map, reports, donations, tasks, dashboard, settings) |
| `frontend/app/settings/` | Settings pages with sidebar nav (profile, org, team, billing, donation options, email templates, notifications, integrations, year-end receipts, audit log) |
| `frontend/types/database.ts` | Generated TypeScript types for DB schema |
| `frontend/app/actions/` | All server actions (mutations) |
| `frontend/app/api/` | All API routes (reads, streaming, OAuth, webhooks, cron) |
| `supabase/migrations/` | Database migrations |

## Environment Variables

In `frontend/.env.local`:

```
NEXT_PUBLIC_SUPABASE_URL      # Supabase project URL
NEXT_PUBLIC_SUPABASE_ANON_KEY # Supabase anonymous key (public)
NEXT_PUBLIC_MAPBOX_TOKEN      # Mapbox GL JS token
NEXT_PUBLIC_APP_URL           # App URL (for redirects)
SUPABASE_SERVICE_ROLE_KEY     # Admin key — NEVER expose as NEXT_PUBLIC_*
QB_CLIENT_ID                  # QuickBooks OAuth client ID
QB_CLIENT_SECRET              # QuickBooks OAuth client secret
QB_REDIRECT_URI               # QuickBooks OAuth redirect URI
QB_ENVIRONMENT                # "sandbox" or "production"
RESEND_API_KEY                # Resend email API key
OPENAI_API_KEY                # OpenAI API key
ANTHROPIC_API_KEY             # Anthropic API key (chat agent)
STRIPE_SECRET_KEY             # Stripe secret key
STRIPE_WEBHOOK_SECRET         # Stripe webhook signing secret
STRIPE_PRICE_{ESSENTIALS,GROWTH,PRO,ENTERPRISE}_{MONTHLY,ANNUAL}  # Price IDs per tier/interval
NEXT_PUBLIC_EMAIL_ENABLED     # "true" to show donor email UI; default "false"
EMAIL_ENABLED                 # Server-side mirror of email flag (for API gate)
TRANSCRIBE_ENABLED            # Voice transcription flag (+ NEXT_PUBLIC_TRANSCRIBE_ENABLED mirror)
CRON_SECRET                   # Auth for /api/cron/* routes
ENCRYPTION_KEY                # AES-256-GCM key for QB/Gmail tokens (lib/encryption.ts)
GOOGLE_OAUTH_CLIENT_ID        # Gmail integration OAuth
GOOGLE_OAUTH_CLIENT_SECRET    # Gmail integration OAuth
GOOGLE_OAUTH_REDIRECT_URI     # Gmail integration OAuth
UPSTASH_REDIS_REST_URL        # Rate limiting (optional; in-memory fallback if unset)
UPSTASH_REDIS_REST_TOKEN      # Rate limiting
FEEDBACK_EMAIL_TO             # Destination for in-app feedback
DEBUG_PII_REDACTION           # "true" logs PII-redaction diagnostics in the donor insights route (debug only)
```

Note: some map code reads `NEXT_PUBLIC_MAPBOX_ACCESS_TOKEN` as well as `NEXT_PUBLIC_MAPBOX_TOKEN` — set both to the same value until unified.

## Deployment

Vercel. The root `package.json` proxies all scripts to `/frontend`. Single Vercel project pointing at the repo root.

Two gotchas:

- `/` redirects to `https://vantagedonorai.com/` in production only (`VERCEL_ENV === "production"`, in `frontend/next.config.mjs` and `app/page.tsx`); locally and on previews it opens `/dashboard` on the same host, so a preview link signs you in to the preview, not production.
- Security headers/CSP live in `frontend/proxy.ts` middleware (with a second header layer in `frontend/vercel.json`) — deliberately not in `next.config.mjs`; don't add CSP there or the two sources get intersected. The two layers currently **disagree** on Permissions-Policy and HSTS; see `PROJECT_CONTEXT.md` Tier 1.

## MCP Servers

MCP servers are configured in `.mcp.json` (Shadcn, GitHub, Supabase, Vercel; Gmail via claude.ai connector). Discover available tools at runtime rather than trusting a hand-written list here. Two standing rules:

- After any schema change, regenerate `frontend/types/database.ts` via the Supabase MCP `generate_typescript_types` (project: `Vantage`), then re-append the hand-written union-type tail block (see Database section).
- Prefer MCP tools over manual CLI/browser workflows for GitHub, Supabase, and Vercel operations.
