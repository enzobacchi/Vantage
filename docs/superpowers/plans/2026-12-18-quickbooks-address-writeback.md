# Address fixes go to QuickBooks — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An address fixed in Vantage reaches the QuickBooks customer straight away, and the sync never silently undoes it, behind a per-organisation switch that is off by default.

**Architecture:** Same shape as gift write-back: the save marks the donor's address as waiting *in the same update* as the address, then tries an inline send (read customer, sparse update, one retry on a stale version); the sync sends what is still waiting before it pulls, and leaves the address of any donor still waiting alone. Every rule about address shapes is one pure module; the send takes its QuickBooks calls as an argument so success, stale-version and failure paths are unit-tested without QuickBooks.

**Tech Stack:** Next.js 16 server actions and routes, supabase-js (admin client, untyped), QuickBooks Online v3 REST, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-18-quickbooks-address-writeback-design.md` (approved by Enzo 2026-12-18, including the database change).

**Scope of this plan:** slice 1 in full (tasks 1–8). Slices 2 (stuck list) and 3 (catch-up list) are outlined at the end and get their own plan once slice 1 is proved in the sandbox.

## Global Constraints

- Switch: `organizations.qb_address_writeback_enabled boolean not null default false`; owners and admins only; turning it on or off writes the audit log. v2 Connections only; v1 Integrations page unchanged.
- With the switch off (or the migration missing) nothing new happens and the sync behaves exactly as today.
- Addresses only: `billing_address, city, state, zip` → `BillAddr`; `mailing_address, mailing_city, mailing_state, mailing_zip` → `ShipAddr`. Only the address that changed is sent.
- Entry points: `updateDonor` (`frontend/app/actions/donors.ts`) and `PATCH /api/donors/[id]`. Not import, public API, Scout.
- Stale version (QuickBooks error 5010): re-read and send once more.
- Sweep: waiting or failed, attempts < 5, oldest first, at most 100 a run; failure never blocks the pull.
- A mark records `qb_address_realm_id`; a send whose realm is not the connected one is not sent and its mark is cleared.
- Audit action `donor.address_sent_to_quickbooks` with old and new QuickBooks address per sent part.
- Toasts (v2 edit window): "Saved and sent to QuickBooks." / "Saved. QuickBooks will get it on the next sync." / otherwise "Saved".
- Inline attempt has a short timeout (4 s for the whole attempt); on timeout the fix stays waiting.
- Phone route response shape unchanged (`{ ok: true }`); it gains the map re-pin `updateDonor` already does.
- Every query scoped by the session's organisation. No AI model. No address leaves for anywhere but the organisation's own QuickBooks (and Mapbox for the pin, as today).
- Nothing touches AMI's QuickBooks: AMI's switch is not flipped by this work.

## Review Focus

1. **Old tail left in the street.** The Address box holds "12 Oak St, Fargo, ND, 58102, USA" and only the Zip box is changed to 58103 → `Line1` must be "12 Oak St", not "12 Oak St, Fargo, ND, 58102". Pinned in Task 2 for city, state and zip.
2. **Round trip never settles.** A Vantage address mapped to QuickBooks and flattened back by `stringifyBillAddr` must compare equal, or every sync shows a difference. Pinned in Task 2.
3. **A second edit during a send.** The inline send clears the mark only if `qb_address_changed_at` is still the one it read; a newer edit stays waiting. Pinned in Task 3.
4. **Mixed bulk upsert nulls fields.** Protected donors go in their own batch with no address or pin keys at all; never omit keys from some rows of a shared batch. Pinned in Task 5.
5. **Switch off but marks left.** A mark whose Vantage address already equals QuickBooks' is cleared without sending; an organisation that turns the switch off is not protected from the sync. Pinned in Task 3.

---

### Task 1: Migration, rehearsal, types

**Files:**
- Create: `supabase/migrations/20261224000000_qb_address_writeback.sql`
- Create: `supabase/rehearsals/20261224000000_qb_address_writeback.sql`
- Modify: `frontend/types/database.ts` (organizations and donors Row/Insert/Update)

- [ ] Migration (additive, re-runnable): `organizations.qb_address_writeback_enabled boolean not null default false`; on `donors`: `qb_address_status text` with check `in ('pending','failed')`, `qb_address_error text`, `qb_address_attempts integer not null default 0`, `qb_address_changed_at timestamptz`, `qb_address_changed_by uuid references auth.users on delete set null`, `qb_address_parts text[]` with check `<@ array['billing','mailing']`, `qb_address_realm_id text`, `qb_address_before jsonb`; partial index `donors_qb_address_waiting_idx on donors(org_id) where qb_address_status is not null`. `lock_timeout 5s`. Comments on each column.
- [ ] Rehearsal: in a transaction, runs the migration twice, checks defaults, both checks refuse bad values, index exists; rolls back.
- [ ] Apply to the local stack (`psql` the one file, port 55322), run the rehearsal. Expected: no errors, `ROLLBACK`.
- [ ] Hand-add the columns to `types/database.ts` exactly as the generator would (production is not migrated yet).
- [ ] Commit.

### Task 2: Address rules (pure)

**Files:**
- Create: `frontend/lib/quickbooks/address-rules.ts`
- Test: `frontend/lib/quickbooks/address-rules.test.ts`

**Interfaces — Produces:**
```ts
export type AddressPart = "billing" | "mailing"
export type VantageAddress = { street: string | null; city: string | null; state: string | null; zip: string | null }
export type DonorAddressRow = { billing_address, city, state, zip, mailing_address, mailing_city, mailing_state, mailing_zip: string | null }
export type CityStateZip = { city: string | null; state: string | null; zip: string | null }
export const ADDRESS_FIELDS: readonly (keyof DonorAddressRow)[]  // the eight
export function partOf(row: DonorAddressRow, part: AddressPart): VantageAddress
export function changedParts(before: DonorAddressRow, after: DonorAddressRow): AddressPart[]   // via addressesEqual
export function addressesEqual(a: VantageAddress, b: VantageAddress): boolean
export function qbToVantage(addr: QBBillAddr | null | undefined): VantageAddress  // stringifyBillAddr + getCityStateZipFromBillAddr
export function vantageToQb(next: VantageAddress, tails: CityStateZip[], current: QBBillAddr | null | undefined): QBBillAddr
export function mergeMark(existing: Mark | null, parts: AddressPart[], before: DonorAddressRow, now: string, userId: string, realmId: string): Mark
export type Mark = { parts: AddressPart[]; before: Partial<Record<AddressPart, CityStateZip>>; changedAt: string; changedBy: string; realmId: string }
```

- `addressesEqual`: reduce each side to `street|city|state|zip`, where `street` has any trailing city/state/zip/country tail removed (same stripping as `vantageToQb` with its own city/state/zip), lower case, punctuation and runs of space removed; empty equals empty.
- `vantageToQb`: `Line1` = street minus a trailing run of tokens each matching (ignoring case, spacing, punctuation) one of the new city/state/zip, any of `tails`, or `current.Country`; tokens are the comma-separated pieces, and a "ST 12345" piece also matches as state+zip. `Line2`–`Line5` set to `""`; `City`, `CountrySubDivisionCode`, `PostalCode` from `next` (`""` when null); `Country` = `current?.Country` (omitted when absent).
- `mergeMark`: union of parts; `before` keeps an existing entry for a part already waiting (the first edit's values) and adds the new part's city/state/zip from `before`.

- [ ] Tests (write first, see them fail): 
  - `vantageToQb` strips the old tail when only Zip changed: street `"12 Oak St, Fargo, ND, 58102, USA"`, next zip `58103`, tails `[{city:"Fargo",state:"ND",zip:"58102"}]`, current `{Country:"USA"}` → `Line1 "12 Oak St"`, `PostalCode "58103"`. Same for city only and state only.
  - Strips the new tail when the whole string was retyped: `"9 Elm Ave, Moorhead, MN 56560"` with next city/state/zip Moorhead/MN/56560 → `Line1 "9 Elm Ave"`.
  - Street with no tail kept whole; a street that merely contains the city word in the middle ("1 Fargo Rd, Fargo, ND") keeps "1 Fargo Rd".
  - Round trip: for each of the above, `addressesEqual(next, qbToVantage(vantageToQb(...)))` is true.
  - `addressesEqual` ignores case, commas, double spaces; empty/null both sides equal; differs on zip.
  - `changedParts` returns `["mailing"]` when only `mailing_zip` changed; `[]` when only case changed.
  - `mergeMark` keeps the first `before` for a part already waiting and adds the second part.
- [ ] Implement; run `npx vitest run lib/quickbooks/address-rules.test.ts` → PASS. Commit.

### Task 3: The send (one donor, inline, sweep)

**Files:**
- Modify: `frontend/lib/quickbooks/request.ts` — add `qbRead` and `qbSparseUpdate`
- Create: `frontend/lib/quickbooks/address-writeback.ts`
- Test: `frontend/lib/quickbooks/address-writeback.test.ts`

**Interfaces — Consumes:** Task 2. **Produces:**
```ts
// request.ts
export async function qbRead<T>(realmId, accessToken, entity: string, id: string): Promise<T>        // GET /v3/company/<realm>/<entity>/<id>
export async function qbSparseUpdate<T>(realmId, accessToken, entity: string, body: Record<string, unknown>): Promise<T>  // POST same endpoint as qbCreate, body carries Id, SyncToken, sparse: true
// address-writeback.ts
export type QbCustomer = { Id: string; SyncToken: string; BillAddr?: QBBillAddr; ShipAddr?: QBBillAddr }
export type CustomerApi = { read(id: string): Promise<QbCustomer>; update(body: Record<string, unknown>): Promise<QbCustomer> }
export type SendOutcome = { kind: "sent" } | { kind: "nothing" } | { kind: "failed"; reason: string }
export async function sendAddressFix(db: AdminClient, orgId: string, realmId: string, api: CustomerApi, donorId: string): Promise<SendOutcome>
export function customerApiFor(realmId: string, tokens: QBTokenManager): CustomerApi
export async function markForSave(db, orgId, donorId, userId, before: DonorAddressRow, after: DonorAddressRow): Promise<Record<string, unknown> | null>   // columns to add to the save's update, or null
export async function trySendInline(db, orgId, donorId, timeoutMs = 4000): Promise<"sent" | "waiting">
export async function sweepAddressFixes(db, orgId, realmId, tokens): Promise<{ sent: number; failed: number }>
export function isStaleVersion(e: unknown): boolean   // QBApiError whose body contains "5010"
export const MAX_ADDRESS_ATTEMPTS = 5
```

Rules for `sendAddressFix` (never throws):
1. Load the donor by id and org: the eight fields, `qb_customer_id`, all mark columns. No mark → `nothing`. No `qb_customer_id` → clear mark, `nothing`.
2. Mark's realm ≠ `realmId` → clear mark, `nothing`.
3. Increment attempts.
4. `api.read`; for each waiting part, if `addressesEqual(partOf(donor), qbToVantage(customer addr))` drop it; none left → clear mark, `nothing`.
5. Body: `{ Id, SyncToken, sparse: true, BillAddr?, ShipAddr? }` from `vantageToQb(partOf(donor, part), [before[part], qbCityStateZip], customer addr)`.
6. `api.update`; on `isStaleVersion` read again and update once more (step 4–5 recomputed).
7. Success: clear mark **only where `qb_address_changed_at` equals the one loaded** (`.eq`), audit `donor.address_sent_to_quickbooks` (user = `qb_address_changed_by`; skipped with a warning if null) with `{ parts, old: {billing?, mailing?}, new: {...} }` as flattened strings, `sent`.
8. Failure: `qb_address_status = 'failed'`, `qb_address_error` = plain reason (≤500 chars), same `changed_at` guard; `failed`.

`markForSave`: returns null unless the org's switch is on, it is connected (`qb_realm_id` and `qb_refresh_token`), the donor has `qb_customer_id`, and `changedParts` is non-empty. Otherwise returns the mark columns (`status 'pending'`, `error null`, `attempts 0`, `changed_at`, `changed_by`, `parts`, `realm_id`, `before`) merged with any existing mark (`mergeMark`). A missing column (migration absent) reads as switch off.

`trySendInline`: loads org (switch, realm, tokens), races `sendAddressFix` with the timeout; `"sent"` only for `sent`.

- [ ] Tests with a fake `db` (records updates) and fake `CustomerApi`: sent path clears the mark and audits; 5010 then success sends twice and succeeds; 5010 twice fails; realm mismatch clears without calling `read`; Vantage already equal to QuickBooks clears without `update`; a mark whose `changed_at` changed meanwhile is not cleared (the guard is in the update filter); only the changed part's key is in the body.
- [ ] Implement; run tests → PASS. Commit.

### Task 4: Wire the two save paths

**Files:**
- Create: `frontend/lib/donors/address-save.ts` — `ADDRESS_SELECT`, `rowFrom(updates, existing)`, and `repinIfMoved(db, donorId, before, after)` (moves `geocodeAndSaveDonor` + `buildAddressForGeocode` comparison out of `donors.ts`).
- Modify: `frontend/app/actions/donors.ts` — `updateDonor` returns `Promise<{ quickbooks: "sent" | "waiting" | null }>`.
- Modify: `frontend/app/api/donors/[id]/route.ts` — PATCH reads the donor first (404 if not in the org), adds the mark to the update, re-pins, tries inline; response stays `{ ok: true }`.
- Modify: `frontend/components/v2/donor/edit-donor-dialog.tsx` — toast from the result.
- Test: `frontend/lib/donors/address-save.test.ts` (`rowFrom` keeps existing values for keys not in the update).

- [ ] When any of the eight fields is in the update: read `ADDRESS_SELECT` (eight fields + `qb_customer_id` + mark columns) before writing, compute `after = rowFrom(updates, existing)`, add `markForSave(...)` to the same `update`. After the save: `repinIfMoved` (billing only, as today), then `trySendInline` if a mark was written.
- [ ] Toast words from `lib/quickbooks/address-words.ts`: `addressSavedToast(result)`. Unit-test all three.
- [ ] `npm run typecheck`; commit.

### Task 5: The sync

**Files:**
- Modify: `frontend/lib/sync/run-sync.ts` (push phase; existing-donor load; upsert split)
- Create/Test: `splitProtected(rows, protectedIds)` in `frontend/lib/quickbooks/address-rules.ts`, tested there.

- [ ] Push phase: after the gifts sweep, `if (org.qb_address_writeback_enabled)` → `sweepAddressFixes` in its own try/catch.
- [ ] When the switch is on, read `qb_customer_id` of donors with `qb_address_status is not null` (after the push phase) into `protectedIds`; when off, empty.
- [ ] `splitProtected(finalUpsertBatch, protectedIds)` → `{ normal, protected }`; protected rows have the eight address keys and `location_lat`/`location_lng` removed from **every** row of that batch. Upsert `normal` as today, then `protected` as a second call (same `onConflict`). Test: no protected row carries any of those ten keys; normal rows unchanged.
- [ ] Do not change anything else in the donor section. Report (do not fix) whether the mixed `location_lat` batch nulls pins.
- [ ] Commit.

### Task 6: The switch on Connections

**Files:**
- Modify: `frontend/app/actions/settings.ts` — `getQBAddressWritebackEnabled(): Promise<boolean | null>` (null = migration missing) and `setQBAddressWritebackEnabled(enabled)` (owner/admin, audit `quickbooks.address_writeback_on` / `_off`).
- Modify: `frontend/components/v2/connections/use-quickbooks.ts` — `addressWriteback: { available, enabled, saving, toggle }`.
- Modify: `frontend/components/v2/connections/quickbooks-manage.tsx` — second switch under the gifts one, shown only when `available` and `canManage` (members see neither control, as for gifts today? — follow whatever the gifts switch does).
- Modify: `design-system/vantage/pages/connections.md` — the row's words.

Copy (ui-ux-pro-max pass on the two lines): label "Send address fixes to QuickBooks"; help "When someone on your team corrects an address in Vantage, the customer's address in QuickBooks is changed to match."

- [ ] Implement; commit.

### Task 7: Browser test

**Files:** Create `frontend/e2e/qb-address-v2.e2e.ts` (rows named "Zz27 …").

- [ ] Connect the test org by writing fake `qb_realm_id` / tokens (restore every column after, as `connections-v2.e2e.ts` does). Owner sees the switch and turning it on writes the column and an audit row; a member sees no switch.
- [ ] With the switch on, editing a linked donor's zip shows "Saved. QuickBooks will get it on the next sync." (the fake tokens fail) and the donor row has `qb_address_status = 'failed'` with the edit saved; editing the phone only shows "Saved" and writes no mark; a donor with no `qb_customer_id` shows "Saved".
- [ ] A second organisation's donor is untouched.
- [ ] Run on its own port; commit.

### Task 8: Sandbox proof, docs, review

- [ ] `frontend/scripts/prove-qb-address-writeback.ts` (sandbox only, refuses otherwise, like `seed-qb-sandbox.ts`): for a seeded sandbox customer, fix billing, check QuickBooks, sync, check no difference and no duplicate; same for mailing; a stale SyncToken; a customer changed in QuickBooks while a fix waits; records whether a sparse `BillAddr` replaces or merges `Line2`–`Line5`, and inactive-customer behaviour.
- [ ] `CLAUDE.md` (Integrations → QuickBooks) and `PROJECT_CONTEXT.md` lines; whole-branch review by a fresh reviewer; lint, typecheck, unit tests, build.

---

## Later slices (own plan each)

- **Slice 2, stuck list:** count on the QuickBooks row, list in Manage with Try again (reset attempts, send now) and Keep QuickBooks' address (read customer, write into Vantage, re-pin, clear mark).
- **Slice 3, catch-up list:** read every customer and linked donor, list differences (skipping customers changed since `last_synced_at`), tick and Send 50 at a time through `markForSave` + `sendAddressFix`.
