# Address fixes go to QuickBooks

2026-12-18. Full design. Decisions marked **Enzo** were made by him in conversation on 2026-12-18; everything else is Claude's call and open to correction.

## Why

Toni Minikus (AMI) sends the thank-you cards, so she is the one who notices a wrong donor address. She has no QuickBooks login. Someone at AMI told her to correct addresses in Vantage and that Vantage would pass them to QuickBooks. It does not, and she found out (email of 2026-12-10, in reply to the "new look" heads-up).

Two things are true today:

1. Vantage never changes an existing QuickBooks customer. The only write is a gift added in Vantage, sent as a sales receipt (`frontend/lib/quickbooks/writeback.ts`), behind `organizations.qb_writeback_enabled`. AMI has that off.
2. The sync copies the QuickBooks address over Vantage's. `frontend/lib/sync/run-sync.ts` builds a payload for every customer it pulls with `billing_address, city, state, zip, mailing_address, mailing_city, mailing_state, mailing_zip` and upserts it. The daily sync pulls only customers whose QuickBooks record changed since the last sync; a full re-import pulls all. So a correction made in Vantage survives until that customer is next touched in QuickBooks, then it is silently undone.

## Goals

- A person corrects an address in Vantage and QuickBooks has the same address moments later, with nobody else involved.
- A correction made in Vantage is never silently undone by the sync.
- AMI's owner can see every address Vantage changed in QuickBooks: who, when, old and new.
- Corrections Toni already made, and that still survive in Vantage, can be sent once.

Not goals: names, email or phone going to QuickBooks; a two-way merge; addresses from a spreadsheet import, the public API or Scout going to QuickBooks; creating a QuickBooks customer for a donor that has none; any change for v1 screens beyond what the shared save action gives them.

Would be a failure even if it works: an address in AMI's books changed by something nobody at AMI chose to switch on; a correction that looks sent but is not; any organisation with the switch off behaving differently from today.

## Decisions

- **Straight away, no approval step (Enzo).** Once the switch is on, any team member's address fix is sent when it is saved.
- **A one-time catch-up list is included (Enzo).**
- **Addresses only, both of them.** Vantage's address (`billing_address, city, state, zip`) goes to the customer's `BillAddr`; the mailing address (`mailing_*`) to `ShipAddr`.
- **Its own switch, off by default.** A new `organizations.qb_address_writeback_enabled`, separate from the gifts switch (AMI wants addresses on and gifts off). Owners and admins only. With it off, nothing in this document happens and the sync behaves exactly as today.
- **The Vantage edit wins.** QuickBooks refuses an update made with a stale version (error 5010). Vantage re-reads the customer and sends again, once.
- **A fix that has not been sent is protected.** The sync does not overwrite the address fields of a donor whose fix is waiting or has failed.
- **Proved in the QuickBooks sandbox before any production switch is touched.**

## Approaches

- **Send at the moment of saving, retried by the sync (chosen).** The same shape as gifts today: an inline best-effort push (`tryPushDonationInline`), a status on the row, and a sweep at the start of each sync (`pushPendingForOrg`). The person sees at once whether it went. A failed send never fails the save.
- **Send only during the daily sync.** Simpler, but a fix waits up to a day and the person never learns whether it worked. Toni's whole complaint is not knowing.
- **Approve-first queue.** Safer for the books, but puts an owner back in the middle of every correction. Enzo chose against it.
- **Two-way merge by timestamps.** QuickBooks gives one last-updated time per customer, not per field, so "which side changed the address last" cannot be answered. More machinery for a worse answer.

## How it behaves

### Switching it on

Connections → QuickBooks → Manage gains a second switch under the gifts one: "Send address fixes to QuickBooks". Owners and admins only (`canManage`, as for the gifts switch). Turning it on or off writes the audit log. v2 only; the v1 Integrations page is not changed.

### Saving an address

Entry points in this release: `updateDonor` in `frontend/app/actions/donors.ts` (the v1 and v2 edit windows both call it) and `PATCH /api/donors/[id]` (the phone app).

After the donor row is saved, if the switch is on, the organisation is connected, the donor has a `qb_customer_id`, and at least one of the eight address fields actually changed value:

1. Mark the donor's address as waiting (see Data). **The mark is written in the same database update as the address itself**, in both entry points, so a sync that lands between the two cannot undo the fix. This means each entry point reads the donor's address fields before it writes (the phone route does not today), to know whether anything changed.
2. Try to send it now. Read the customer from QuickBooks (for its `SyncToken` and current addresses), build the new address, send a sparse update. On 5010, read and send once more.
3. On success: clear the mark, write the audit log (`donor.address_sent_to_quickbooks`, with the old QuickBooks address and the new one, for whichever of the two addresses changed).
4. On any failure: leave the mark, record the reason. The save still succeeds.

`updateDonor` returns what happened so the v2 edit window can say it: "Saved and sent to QuickBooks." or "Saved. QuickBooks will get it on the next sync." With the switch off, or a donor with no QuickBooks customer, the toast stays "Saved". The phone route's response shape does not change.

Only the address that changed is sent: a fix to the mailing address does not touch `BillAddr`, and the other way round.

The phone route also re-pins the map when the address changed, as `updateDonor` already does, through the same shared step. Its response shape stays the same.

**A different QuickBooks company.** A donor's `qb_customer_id` only means something in the company it came from. The mark records the company (`qb_realm_id`) it was made for. A send whose company is no longer the connected one is not sent and its mark is cleared; the "move to another company" path on Connections clears every mark for the organisation.

### The sync

- **Push phase.** Before pulling, and when the switch is on, the sync sends every waiting or failed address fix that has been tried fewer than five times, oldest first, at most 100 a run. A push failure never blocks the pull. (Same rules as the gifts sweep.)
- **Pull phase.** For a donor whose fix is still waiting or failed after the push phase, the upsert leaves all eight address fields and the map pin alone. Everything else on the donor (name, email, phone) still updates.

**Trap for the builder:** the donor upsert is one bulk call. Do not "leave fields alone" by omitting keys from some rows of the same batch: with supabase-js, keys missing from some rows of a bulk upsert are sent as null. Upsert protected donors in a second batch whose rows have no address keys at all. (The existing code already mixes rows with and without `location_lat`/`location_lng` in one batch; check whether that is nulling pins today and report it, but fix it only if Enzo says so.)

### Seeing what is stuck

When any fix has failed five times, the QuickBooks row on Connections says so ("2 address fixes couldn't be sent") and Manage lists them: the person, the address, the reason in plain words. Each has two actions for owners and admins: **Try again** (resets the count and sends now) and **Keep QuickBooks' address** (reads that customer now, writes its address into Vantage, re-pins the map and clears the mark, so the two agree at once and the person does not reappear in the catch-up list). Nothing is discarded without that press.

### The one-time catch-up

Manage also has "Check for address differences" (owners and admins, switch on). It reads every customer from QuickBooks and every linked donor, and lists the donors whose Vantage address differs from the QuickBooks one, old beside new, billing and mailing separately. Because the sync keeps the two equal for everything it pulls, a difference is an address someone changed in Vantage that QuickBooks has not yet overwritten.

A customer whose QuickBooks record changed after the organisation's last sync is left off the list, because its difference may be a newer QuickBooks address that the next sync will bring in; the page says how many were left off and offers Sync now. (QuickBooks gives one last-updated time per customer, compared with `organizations.last_synced_at`.)

The owner ticks the right ones and presses Send. Each goes through the same send as a normal save (same audit entry, same failure handling), 50 at a time. Unticked rows are left exactly as they are. Nothing is stored: the list is worked out each time it is asked for. It stays available after the first use; "one-time" describes why it exists.

Corrections QuickBooks already overwrote cannot be found. Toni would need to make those again.

## The address shapes

QuickBooks holds an address as `Line1`–`Line5`, `City`, `CountrySubDivisionCode`, `PostalCode`, `Country`. On the way in, `stringifyBillAddr` (`frontend/lib/quickbooks-helpers.ts`) flattens it: `billing_address` becomes "street lines, city, state, zip, country" as one string, and `city`, `state`, `zip` are also stored on their own. So for a donor that came from QuickBooks the Address box in the edit window already holds the whole address, with city, state and zip repeated in their own boxes. A person fixing it may retype the whole string, or only the street.

On the way out, one pure, unit-tested function turns the Vantage fields into a QuickBooks address:

- **Street:** `billing_address`, minus a trailing city / state / zip / country, compared ignoring case, spacing and punctuation. The tail is recognised if it matches the donor's new `city`, `state`, `zip`, **or the values they held before this edit, or the customer's current QuickBooks values** (and its `Country`). This matters: the commonest fix is a new zip typed in the Zip box while the Address box still ends with the old one, and the old tail must not end up inside `Line1`. Unit-test exactly that case, for city, state and zip each. What is left goes to `Line1`. `Line2`–`Line5` are cleared. Enzo has been told a multi-line street becomes one line in QuickBooks.
- **City, state, zip:** from the donor's `city`, `state`, `zip`.
- **Country:** whatever the customer already has; Vantage has no country field.

What must hold, and is unit-tested: **round trip.** Take a Vantage address, turn it into the QuickBooks shape, flatten that back with `stringifyBillAddr` and `getCityStateZipFromBillAddr`, and the comparison below calls the two equal. Otherwise every sync would see a "difference" and the catch-up list would never empty.

**Comparing** (for "did it actually change", and for the catch-up list) uses one function: both sides reduced to street + city + state + zip, ignoring case, spacing and punctuation. An empty address on both sides is equal.

**To prove in the sandbox, not assume:** whether a sparse update that carries `BillAddr` replaces the whole address or merges line by line. The design needs "replaces" behaviour (old `Line2`–`Line5` gone); if it merges, send the lines explicitly empty. Also prove: an update to an inactive or merged customer fails cleanly, and `ShipAddr` behaves the same as `BillAddr`.

## Data

One migration (new timestamped file; rehearsal script in `supabase/rehearsals/`; applied to production by hand, after rehearsal on the local stack). **Schema change: needs Enzo's yes, given by approving this document.**

- `organizations.qb_address_writeback_enabled boolean not null default false`.
- On `donors`: `qb_address_status text` (null, `pending` or `failed`, by a check), `qb_address_error text`, `qb_address_attempts integer not null default 0`, `qb_address_changed_at timestamptz`, `qb_address_changed_by uuid` (references `auth.users`, on delete set null), which of the two addresses is waiting (`qb_address_parts text[]`, values `billing` / `mailing`), the company the mark was made for (`qb_address_realm_id text`), and the city, state and zip as they were before the edit, for each waiting address (`qb_address_before jsonb`), so a retry strips the same tail the first attempt would have. A partial index on `(org_id)` where `qb_address_status is not null`.

Everything degrades when the migration is missing: the switch is not shown, nothing is sent, the sync is unchanged.

Regenerate `frontend/types/database.ts` and re-append its hand-written tail (procedure in `CLAUDE.md`).

## Where the code goes

- `frontend/lib/quickbooks/address-writeback.ts`: the pure mapping and comparison, the send for one donor, the inline attempt, the sweep. Never throws to its callers.
- `frontend/lib/quickbooks/request.ts`: an update helper beside `qbCreate` (same endpoint; body carries `Id`, `SyncToken`, `sparse: true`).
- `frontend/lib/sync/run-sync.ts`: the push-phase call and the protected second batch. Read the whole donor section first; change nothing else in it.
- `frontend/app/actions/donors.ts` and `frontend/app/api/donors/[id]/route.ts`: call one shared "address changed" function after a successful save.
- `frontend/app/actions/connections.ts` and `components/v2/connections/`: the switch, the stuck list, the catch-up list. Every sentence in `frontend/lib/connections/` beside the existing ones.
- Every query scoped by the session's organisation; ids checked as UUIDs in the organisation; owner/admin checks on the server.

## Constraints

- AMI is the one paying customer and these are its accounting records. Nothing reaches AMI's QuickBooks until the sandbox proof is done and Enzo says to switch AMI on. AMI's owner (Daniel Bacchiocchi) should know before that switch is flipped; that conversation is Enzo's.
- The save must never fail or noticeably slow because of QuickBooks. The inline attempt is two requests; give it a short timeout and fall back to "waiting".
- The sync runs inside Vercel's 60 seconds. The sweep's cap of 100 a run and the catch-up read must respect that; the catch-up send goes 50 at a time from the browser.
- No AI model is involved. No donor name or address leaves for anywhere but the organisation's own QuickBooks.
- The phone app reads `PATCH /api/donors/[id]`'s response; keep its shape. Check `Mobile/docs/API_PARITY.md`.
- Light and dark, v2 tokens, design decisions for the three new pieces of Connections go through `ui-ux-pro-max` and `design-system/vantage/pages/connections.md`.

## Tests

- Unit: mapping, comparison, round trip, the "what changed" rule, the status rules, every sentence.
- Sandbox, end to end, scripted (alongside `scripts/seed-qb-sandbox.ts`): fix a billing address, see it in QuickBooks, sync, see no difference and no duplicate; the same for mailing; a stale version; an unreachable QuickBooks then a successful sweep; a customer changed in QuickBooks while a fix waits (the Vantage address stays).
- Browser (`e2e/`, local stack, QuickBooks answered by the test as `connections-v2.e2e.ts` does): the switch, both toasts, the stuck list's two actions, the catch-up list, a member seeing no controls, a second organisation untouched.
- This also closes the open item in `PROJECT_CONTEXT.md`: "QuickBooks write-back sandbox end-to-end test" has never been run for gifts either. This work does not turn the gifts switch on for anyone.

## Order of work

Three slices, each shippable and each behind the switch:

1. The switch, send on save, the sweep, the protected sync, the audit entry, both toasts. Sandbox proof. This alone answers Toni.
2. The stuck list on Connections.
3. The catch-up list.

## Left to the builder

Names of functions and columns beyond those above; the timeout value; how the stuck and catch-up lists are laid out within the Connections design rules; whether slices 2 and 3 share a pull request.
