"use server";

/**
 * Bringing in a spreadsheet. The browser sends a file's rows a batch at a time; each call here
 * is one batch. Every decision (who is new, what changes, which gifts are added, which were
 * brought in before) is made by the pure rules in `lib/import/plan.ts`; this file only reads
 * what those rules need, and writes what they decide, always inside the session's organisation.
 *
 * A batch is safe to send again: people already here are found, and gifts already brought in
 * are left alone. That is what lets the screen retry a batch that failed.
 */

import { revalidatePath } from "next/cache";

import { getCurrentUserOrg } from "@/lib/auth";
import { geocodeAddress } from "@/lib/geocode";
import {
  alreadyProblem,
  IMPORT_SOURCE,
  labelId,
  labelsOverLimit,
  MAX_NEW_LABELS,
  newLabels,
  planDonorBatch,
  planGiftBatch,
  settleGifts,
  type DonorForMatching,
  type ExistingDonor,
  type LabelOption,
  type LabelType,
  type StoredGift,
} from "@/lib/import/plan";
import type { DonorRow, GiftRow, RowProblem } from "@/lib/import/rows";
import type { ImportMethod } from "@/lib/import/values";
import { notSavedText, tooManyLabelsText } from "@/lib/import/words";
import { createAdminClient } from "@/lib/supabase/admin";
import { fetchAllByIds, fetchAllRows } from "@/lib/supabase/fetch-all";
import { effectiveDonorCap, getOrgSubscription, resolveTrialLimits } from "@/lib/subscription";

// ---------------------------------------------------------------------------
// Limits
// ---------------------------------------------------------------------------

// Most rows one call accepts. The browser sends fewer (see BATCH_ROWS in the wizard);
// this is the server's own ceiling on memory and time.
const MAX_ROWS_PER_CALL = 500;
// Rows per insert. On an error the chunk is retried row by row, so one bad row
// costs only itself.
const INSERT_CHUNK = 500;
// Mapbox requests in flight at once (free tier is ~600/min).
const GEOCODE_CONCURRENCY = 10;
// Stop placing people on the map after this long, so a batch always finishes.
// Anyone not placed can be placed later from the map ("Try placing them again").
const GEOCODE_BUDGET_MS = 15_000;
// Row-by-row writes in flight at once.
const WRITE_CONCURRENCY = 10;

type Admin = ReturnType<typeof createAdminClient>;

// ---------------------------------------------------------------------------
// Results
// ---------------------------------------------------------------------------

/**
 * A batch that was refused for a reason the person can act on. Returned, not thrown:
 * a production build replaces a thrown error's words with a generic message.
 */
export type ImportRefused = { ok: false; message: string };

export type DonorImportResult = ImportRefused | {
  ok: true;
  /** Ids, so the screen counts a person once however many batches their rows fall in. */
  createdIds: string[];
  updatedIds: string[];
  giftsAdded: number;
  /** Everything that did not come in whole, by spreadsheet row. Gifts brought in before are kind "already". */
  problems: RowProblem[];
  peopleOverLimit: number;
  planMaxDonors: number;
};

export type DonationImportResult = ImportRefused | {
  ok: true;
  giftsAdded: number;
  problems: RowProblem[];
  /** Funds, campaigns and categories this batch added to the organisation. */
  labelsAdded: Array<{ type: LabelType; name: string }>;
};

// ---------------------------------------------------------------------------
// Donors (optionally with one gift per row)
// ---------------------------------------------------------------------------

export async function importDonorsFromCSV(rows: DonorRow[]): Promise<DonorImportResult> {
  const org = await getCurrentUserOrg();
  if (!org) return SIGNED_OUT;
  const refused = checkBatch(rows);
  if (refused) return refused;

  const supabase = createAdminClient();
  const orgId = org.orgId;

  // QB write-back opt-in: imported gifts are marked pending and pushed by the
  // cron sweep (never inline: an import can be thousands of rows).
  const writebackEnabled = await isWritebackEnabled(supabase, orgId);

  // Everyone in the organisation, paged: someone missing from this list would be
  // created a second time.
  const existing = await fetchAllRows<ExistingDonor>((from, to) =>
    supabase
      .from("donors")
      .select(
        "id, display_name, external_id, first_name, last_name, email, phone, billing_address, city, state, zip, donor_type, custom_fields"
      )
      .eq("org_id", orgId)
      .order("id")
      .range(from, to)
  );

  const sub = await getOrgSubscription(orgId);
  const planMaxDonors = effectiveDonorCap(resolveTrialLimits(sub.planId, sub.trialTier).maxDonors);
  const slotsRemaining = Math.max(0, planMaxDonors - existing.length);

  const plan = planDonorBatch(rows, existing, slotsRemaining, serverToday());
  const problems: RowProblem[] = [...plan.problems];

  // --- Place new and moved addresses on the map ---
  const coordinates = await geocodeAll([
    ...plan.creates.map((c) => c.address),
    ...plan.updates.map((u) => u.address),
  ]);
  const placed = (address: string | undefined) => {
    const c = address ? coordinates.get(address) : null;
    return c ? { location_lat: c.lat, location_lng: c.lng } : {};
  };

  // A person whose address changed leaves their old pin even when the new address could not be
  // placed (the map's "Try placing them again" finds people with no pin).
  const moved = (address: string | undefined) =>
    address ? { location_lat: null, location_lng: null, ...placed(address) } : {};

  // --- New people ---
  const idByKey = new Map<string, string>();
  const createdIds: string[] = [];
  const newRows = plan.creates.map((c) => ({
    org_id: orgId,
    display_name: c.fields.display_name,
    // Left out, not null, when the file has none (the column has a one-per-ID rule).
    ...(c.fields.external_id ? { external_id: c.fields.external_id } : {}),
    ...(c.fields.custom_fields ? { custom_fields: c.fields.custom_fields } : {}),
    first_name: c.fields.first_name,
    last_name: c.fields.last_name,
    email: c.fields.email,
    phone: c.fields.phone,
    billing_address: c.fields.billing_address,
    city: c.fields.city,
    state: c.fields.state,
    zip: c.fields.zip,
    donor_type: c.fields.donor_type,
    ...placed(c.address),
  }));
  await insertEach(newRows, async (chunk) => {
    const { data, error } = await supabase.from("donors").insert(chunk).select("id");
    return { ids: ((data ?? []) as { id: string }[]).map((d) => d.id), error: error?.message ?? null };
  }, (i, id, error) => {
    const create = plan.creates[i];
    if (id) {
      idByKey.set(create.key, id);
      createdIds.push(id);
      return;
    }
    for (const row of create.rows) {
      problems.push({ row, kind: "failed", effect: "row", message: notSavedText("person", error ?? "unknown error") });
    }
  });

  // --- People already here: only what the file changes ---
  const updatedIds: string[] = [];
  const failedDonors = new Set<string>();
  await inPool(plan.updates, WRITE_CONCURRENCY, async (update) => {
    const { error } = await supabase
      .from("donors")
      .update({ ...update.changes, ...moved(update.address) })
      .eq("id", update.donorId)
      .eq("org_id", orgId);
    if (!error) {
      updatedIds.push(update.donorId);
      return;
    }
    failedDonors.add(update.donorId);
    for (const row of update.rows) {
      problems.push({ row, kind: "failed", effect: "row", message: notSavedText("person", error.message) });
    }
  });

  // --- Gifts ---
  const gifts: GiftToSave[] = [];
  for (const g of plan.gifts) {
    const donorId = "donorId" in g.person ? g.person.donorId : idByKey.get(g.person.createKey);
    // No id: the person could not be saved, and their rows are already reported.
    if (!donorId || failedDonors.has(donorId)) continue;
    gifts.push({ row: g.row, donorId, amount: g.amount, date: g.date, method: g.method, memo: g.memo, who: g.who, earlier: g.earlier });
  }
  const giftsAdded = await saveGifts(supabase, orgId, gifts, plan.matched, writebackEnabled, problems);

  revalidatePath("/dashboard");
  revalidatePath("/dashboard/donations");

  return {
    ok: true,
    createdIds,
    updatedIds,
    giftsAdded,
    problems,
    peopleOverLimit: plan.peopleOverLimit,
    planMaxDonors,
  };
}

// ---------------------------------------------------------------------------
// Gift history
// ---------------------------------------------------------------------------
//
// For organisations bringing their whole gift history from another system
// (Bloomerang, for one): a gift per row, given to someone ALREADY in Vantage.
// A row that matches no one is reported, never turned into a new person: a
// misspelled name should come back as a problem, not become a duplicate donor.

export async function importDonationsFromCSV(rows: GiftRow[]): Promise<DonationImportResult> {
  const org = await getCurrentUserOrg();
  if (!org) return SIGNED_OUT;
  const refused = checkBatch(rows);
  if (refused) return refused;

  const supabase = createAdminClient();
  const orgId = org.orgId;

  // Paged: someone missing from this list would have their gifts left out.
  const donors = await fetchAllRows<DonorForMatching>((from, to) =>
    supabase
      .from("donors")
      .select("id, display_name, email, external_id")
      .eq("org_id", orgId)
      .order("id")
      .range(from, to)
  );

  const plan = planGiftBatch(rows, donors, serverToday());
  const problems: RowProblem[] = [...plan.problems];

  // --- Funds, campaigns and categories: add the ones the file names that are not here yet ---
  let options = await loadLabels(supabase, orgId);
  const fresh = newLabels(plan.gifts, options);
  if (fresh.length > 0) {
    const tooMany = labelsOverLimit(fresh);
    if (tooMany) return { ok: false, message: tooManyLabelsText(tooMany, MAX_NEW_LABELS) };
    const lastOrder = new Map<LabelType, number>();
    for (const o of options) lastOrder.set(o.type, Math.max(lastOrder.get(o.type) ?? -1, o.sort_order));
    // One at a time: the table allows one label per name, and a single clash must not cost the others.
    for (const l of fresh) {
      const order = (lastOrder.get(l.type) ?? -1) + 1;
      lastOrder.set(l.type, order);
      const { error } = await supabase
        .from("org_donation_options")
        .insert({ org_id: orgId, type: l.type, name: l.name, sort_order: order });
      // 23505: someone added this name in the meantime, which is just as good.
      if (error && error.code !== "23505") throw new Error(error.message);
    }
    options = await loadLabels(supabase, orgId);
  }

  const writebackEnabled = await isWritebackEnabled(supabase, orgId);
  const gifts: GiftToSave[] = plan.gifts.map((g) => ({
    row: g.row,
    donorId: g.donorId,
    amount: g.amount,
    date: g.date,
    method: g.method,
    memo: g.memo,
    who: g.who,
    earlier: g.earlier,
    category_id: labelId(options, "category", g.category),
    campaign_id: labelId(options, "campaign", g.campaign),
    fund_id: labelId(options, "fund", g.fund),
  }));
  const giftsAdded = await saveGifts(
    supabase,
    orgId,
    gifts,
    gifts.map((g) => g.donorId),
    writebackEnabled,
    problems
  );

  revalidatePath("/dashboard");
  revalidatePath("/dashboard/donations");

  return { ok: true, giftsAdded, problems, labelsAdded: fresh };
}

/** The organisation's funds, campaigns and categories, so the review step can say which names in a file are new. */
export async function getImportLabels(): Promise<LabelOption[]> {
  const org = await getCurrentUserOrg();
  if (!org) throw new Error("Unauthorized");
  const options = await loadLabels(createAdminClient(), org.orgId);
  return options.map(({ id, type, name }) => ({ id, type, name }));
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

type GiftToSave = {
  row: number;
  donorId: string;
  amount: number;
  date: string;
  method: ImportMethod;
  memo: string | null;
  /** For `settleGifts`: how the row names the person, and identical gifts earlier in the file. */
  who: string;
  earlier: number;
  category_id?: string | null;
  campaign_id?: string | null;
  fund_id?: string | null;
};

const SIGNED_OUT: ImportRefused = { ok: false, message: "You're signed out. Sign in again, then try again." };

function checkBatch(rows: unknown): ImportRefused | null {
  if (!Array.isArray(rows) || rows.length === 0) return { ok: false, message: "There are no rows to bring in." };
  if (rows.length > MAX_ROWS_PER_CALL) {
    return { ok: false, message: `Too many rows in one request (${rows.length}; the most is ${MAX_ROWS_PER_CALL}).` };
  }
  return null;
}

/**
 * "Today" for the range check on dates, one day ahead of UTC: the browser already
 * checked each date against its own today, which can be a day ahead of the server's.
 */
function serverToday(): string {
  return new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/** Run `work` over `items`, at most `size` at a time. */
async function inPool<T>(items: readonly T[], size: number, work: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(size, items.length) }, async () => {
      while (next < items.length) await work(items[next++]);
    })
  );
}

/**
 * Insert rows in chunks. When a chunk is refused, its rows are tried one at a time,
 * so a single bad row costs only itself. `done` hears about every row: its id when
 * it was saved, otherwise the reason it was not.
 */
async function insertEach<R>(
  rows: readonly R[],
  insert: (chunk: R[]) => Promise<{ ids: string[]; error: string | null }>,
  done: (index: number, id: string | null, error: string | null) => void
): Promise<void> {
  for (let start = 0; start < rows.length; start += INSERT_CHUNK) {
    const chunk = rows.slice(start, start + INSERT_CHUNK);
    const whole = await insert(chunk);
    if (!whole.error && whole.ids.length === chunk.length) {
      whole.ids.forEach((id, j) => done(start + j, id, null));
      continue;
    }
    for (let j = 0; j < chunk.length; j++) {
      const one = await insert([chunk[j]]);
      const id = one.error ? null : (one.ids[0] ?? null);
      done(start + j, id, id ? null : (one.error ?? "not saved"));
    }
  }
}

/** Coordinates for each distinct address, until the time allowed runs out. A lookup that fails places no one and stops nothing. */
async function geocodeAll(
  addresses: ReadonlyArray<string | undefined>
): Promise<Map<string, { lat: number; lng: number } | null>> {
  const unique = [...new Set(addresses.filter((a): a is string => !!a))];
  const found = new Map<string, { lat: number; lng: number } | null>();
  const deadline = Date.now() + GEOCODE_BUDGET_MS;
  for (let i = 0; i < unique.length && Date.now() < deadline; i += GEOCODE_CONCURRENCY) {
    const batch = unique.slice(i, i + GEOCODE_CONCURRENCY);
    const coords = await Promise.all(batch.map((address) => geocodeAddress(address).catch(() => null)));
    batch.forEach((address, j) => found.set(address, coords[j] ?? null));
  }
  return found;
}

/** True when the org opted into QB write-back and has a live connection. */
async function isWritebackEnabled(supabase: Admin, orgId: string): Promise<boolean> {
  const { data } = await supabase
    .from("organizations")
    .select("qb_writeback_enabled, qb_realm_id, qb_refresh_token")
    .eq("id", orgId)
    .maybeSingle();
  return !!(data?.qb_writeback_enabled && data.qb_realm_id && data.qb_refresh_token);
}

async function loadLabels(supabase: Admin, orgId: string): Promise<Array<LabelOption & { sort_order: number }>> {
  return fetchAllRows<LabelOption & { sort_order: number }>((from, to) =>
    supabase
      .from("org_donation_options")
      .select("id, type, name, sort_order")
      .eq("org_id", orgId)
      .order("id")
      .range(from, to)
  );
}

/**
 * Save a batch's gifts: leave alone the ones brought in before, number repeated notes,
 * insert the rest, then bring each giver's totals up to date. Returns how many were added;
 * everything else is added to `problems`.
 *
 * `knownDonorIds` are the givers who were in Vantage before this batch: only they can have
 * gifts stored already.
 */
async function saveGifts(
  supabase: Admin,
  orgId: string,
  gifts: readonly GiftToSave[],
  knownDonorIds: readonly string[],
  writebackEnabled: boolean,
  problems: RowProblem[]
): Promise<number> {
  if (gifts.length === 0) return 0;

  const givers = new Set(gifts.map((g) => g.donorId));
  const stored = await fetchAllByIds<StoredGift>(
    knownDonorIds.filter((id) => givers.has(id)),
    (ids, from, to) =>
      supabase
        .from("donations")
        .select("donor_id, amount, date, memo, source")
        .eq("org_id", orgId)
        .in("donor_id", ids)
        .order("id")
        .range(from, to)
  );

  const { add, already } = settleGifts(gifts, stored);
  for (const row of already) problems.push(alreadyProblem(row));

  let added = 0;
  await insertEach(
    add.map((g) => ({
      org_id: orgId,
      donor_id: g.donorId,
      amount: g.amount,
      date: g.date,
      payment_method: g.method,
      memo: g.memo,
      ...(g.category_id !== undefined ? { category_id: g.category_id } : {}),
      ...(g.campaign_id !== undefined ? { campaign_id: g.campaign_id } : {}),
      ...(g.fund_id !== undefined ? { fund_id: g.fund_id } : {}),
      source: IMPORT_SOURCE,
      ...(writebackEnabled ? { qb_sync_status: "pending" } : {}),
    })),
    async (chunk) => {
      const { data, error } = await supabase.from("donations").insert(chunk).select("id");
      return { ids: ((data ?? []) as { id: string }[]).map((d) => d.id), error: error?.message ?? null };
    },
    (i, id, error) => {
      if (id) {
        added++;
        return;
      }
      problems.push({ row: add[i].row, kind: "failed", effect: "gift", message: notSavedText("gift", error ?? "unknown error") });
    }
  );

  // Every giver in the batch, not only those who gained a gift: if an earlier try saved the
  // gifts and then died before this step, the retry adds nothing and still has to finish the job.
  await recalcDonorTotals(supabase, orgId, [...givers]);
  return added;
}

/**
 * Bring each donor's lifetime total, last gift date and last gift amount up to date
 * from their gifts: one paged read for all of them, then one write per donor.
 */
async function recalcDonorTotals(supabase: Admin, orgId: string, donorIds: string[]): Promise<void> {
  if (donorIds.length === 0) return;

  const donations = await fetchAllByIds<{ donor_id: string; amount: number | string | null; date: string | null }>(
    donorIds,
    (ids, from, to) =>
      supabase
        .from("donations")
        .select("donor_id,amount,date")
        .eq("org_id", orgId)
        .in("donor_id", ids)
        .order("date", { ascending: false })
        .order("id")
        .range(from, to)
  );

  const totals = new Map<string, { total: number; lastDate: string | null; lastAmount: number | null }>();
  for (const d of donations) {
    const cur = totals.get(d.donor_id) ?? { total: 0, lastDate: null, lastAmount: null };
    cur.total += Number(d.amount ?? 0);
    // Newest first, so the first row for a donor is their latest gift.
    if (cur.lastDate === null) {
      cur.lastDate = d.date;
      cur.lastAmount = d.amount == null ? null : Number(d.amount);
    }
    totals.set(d.donor_id, cur);
  }

  let failure: string | null = null;
  await inPool([...totals.entries()], WRITE_CONCURRENCY, async ([donorId, t]) => {
    const { error } = await supabase
      .from("donors")
      .update({
        total_lifetime_value: Math.round(t.total * 100) / 100,
        last_donation_date: t.lastDate,
        last_donation_amount: t.lastAmount,
      })
      .eq("id", donorId)
      .eq("org_id", orgId);
    if (error) failure = error.message;
  });
  // A total that could not be written fails the batch: the screen sends it again, which adds
  // no gift twice and brings every giver's totals up to date.
  if (failure) throw new Error(`Could not update giving totals: ${failure}`);
}
