import { loadTouchpointKinds } from "@/lib/meter/log-touchpoint"
import { listReadyToAsk } from "@/lib/meter/service"
import type { createAdminClient } from "@/lib/supabase/admin"
import { fetchAllByIds, fetchAllRows } from "@/lib/supabase/fetch-all"
import { dueDay } from "@/lib/tasks/due"
import { isForViewer } from "@/lib/tasks/owners"
import { isMissingOwnerColumn } from "@/lib/tasks/owners-service"

import {
  buildSlippingInputs,
  donationSourceLabel,
  flagThanks,
  paymentMethodLabel,
  pickThanks,
  slippingWindow,
  summariseRecentGifts,
  toDay,
  touchpointLabel,
  UNNAMED_DONOR,
  type GiftRow,
  type RecentGiftRow,
} from "./derive"
import { buildNeedsYou, detectSlipping } from "./needs-you"
import type { MovedState } from "./moved"
import type { SetupProgress } from "./setup"
import type {
  MeterReading,
  NeedsYou,
  ReadyCandidate,
  SlippingCandidate,
  TaskCandidate,
  ThanksCandidate,
} from "./types"
import {
  addDays,
  addMonths,
  groupTouchpointsByPerson,
  startOfLocalDayUtc,
  weekStart,
  type TouchpointRow,
  type WeekPanel,
} from "./week"

/**
 * Reads for the Experience v2 Home screen. Server-only.
 *
 * Callers pass an organisation derived from the signed-in user. The admin
 * client bypasses RLS, so every query here filters by that organisation
 * (interactions additionally through the donor join, like the Tasks screen).
 * Whether the feature is on is the caller's check (app/actions/home.ts).
 */

type Admin = ReturnType<typeof createAdminClient>

type PageResult<T> = PromiseLike<{ data: T[] | null; error: { message: string } | null }>

/** Ids per `.in()` request; keeps request URLs short. */
const ID_CHUNK = 100
/** Most "slipping away" candidates checked (highest lifetime value first), so a huge organisation cannot make Home slow. */
const SLIPPING_CANDIDATE_CEILING = 2000

const num = (v: unknown): number => {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

const nameOf = (displayName: string | null | undefined): string => displayName?.trim() || UNNAMED_DONOR

// ── Shared helpers ──────────────────────────────────────────────────────────

/** Gifts (amount > 0, dated) of the given donors in this organisation, optionally on/after `since`. */
export async function fetchGiftHistory(
  admin: Admin,
  orgId: string,
  donorIds: readonly string[],
  since?: string
): Promise<GiftRow[]> {
  if (donorIds.length === 0) return []
  const rows = await fetchAllByIds<{ id: string; donor_id: string | null; amount: unknown; date: string | null }>(
    donorIds,
    (ids, from, to) => {
      let query = admin
        .from("donations")
        .select("id, donor_id, amount, date")
        .eq("org_id", orgId)
        .in("donor_id", ids)
        .gt("amount", 0)
        .not("date", "is", null)
      if (since) query = query.gte("date", since)
      return query.order("id").range(from, to)
    },
    ID_CHUNK
  )
  return rows.flatMap((r) => {
    const date = toDay(r.date)
    return date ? [{ id: r.id, donorId: r.donor_id, amount: num(r.amount), date }] : []
  })
}

/** Display names of the given donors in this organisation. */
async function donorNames(admin: Admin, orgId: string, donorIds: readonly string[]): Promise<Record<string, string>> {
  if (donorIds.length === 0) return {}
  const rows = await fetchAllByIds<{ id: string; display_name: string | null }>(
    donorIds,
    (ids, from, to) =>
      admin.from("donors").select("id, display_name").eq("org_id", orgId).in("id", ids).order("id").range(from, to),
    ID_CHUNK
  )
  return Object.fromEntries(rows.map((r) => [r.id, nameOf(r.display_name)]))
}

// ── Needs you ───────────────────────────────────────────────────────────────

async function loadReady(
  admin: Admin,
  orgId: string
): Promise<{ ready: ReadyCandidate[]; meters: Record<string, MeterReading> }> {
  const rows = await listReadyToAsk(admin, orgId, {})
  const meters: Record<string, MeterReading> = Object.fromEntries(
    rows.map((r) => [r.donorId, { fill: r.fill, capacity: r.capacity }])
  )
  const readyRows = rows.filter((r) => r.ready)
  if (readyRows.length === 0) return { ready: [], meters }

  const amounts = await fetchAllByIds<{ id: string; last_donation_amount: unknown }>(
    readyRows.map((r) => r.donorId),
    (ids, from, to) =>
      admin
        .from("donors")
        .select("id, last_donation_amount")
        .eq("org_id", orgId)
        .in("id", ids)
        .order("id")
        .range(from, to),
    ID_CHUNK
  )
  const amountById = new Map(
    amounts.map((a) => [a.id, a.last_donation_amount == null ? null : num(a.last_donation_amount)])
  )

  const ready = readyRows.map((r) => ({
    donorId: r.donorId,
    name: r.name,
    fill: r.fill,
    capacity: r.capacity,
    lastGiftAmount: amountById.get(r.donorId) ?? null,
    lastGiftDate: toDay(r.lastDonationDate),
  }))
  return { ready, meters }
}

/**
 * Pending tasks due on or before the end of the user's local today. A task's
 * due day is the local calendar day of its `date` instant in the user's time
 * zone — the Tasks screen shows `date` the same way (toLocaleString in the
 * browser's zone), so a chat-written task at noon UTC lands on the same day.
 */
async function loadTasks(
  admin: Admin,
  orgId: string,
  today: string,
  timeZone: string,
  viewerId: string
): Promise<TaskCandidate[]> {
  const endOfToday = startOfLocalDayUtc(addDays(today, 1), timeZone).toISOString()
  type Row = {
    id: string
    donor_id: string
    date: string
    subject: string | null
    content: string | null
    assigned_to?: string | null
    donors: { display_name: string | null } | null
  }
  const readRows = (withOwner: boolean) =>
    fetchAllRows<Row>(
    (from, to) =>
      admin
        .from("interactions")
        .select(
          withOwner
            ? "id, donor_id, date, subject, content, assigned_to, donors!inner(display_name, org_id)"
            : "id, donor_id, date, subject, content, donors!inner(display_name, org_id)"
        )
        .eq("org_id", orgId)
        .eq("donors.org_id", orgId)
        .eq("type", "task")
        .eq("status", "pending")
        .not("date", "is", null)
        .lt("date", endOfToday)
        .order("date", { ascending: false })
        .order("id")
        .range(from, to) as unknown as PageResult<Row>
    )
  // Decided once for the whole read: without the owner column every follow-up has no owner.
  let rows: Row[]
  try {
    rows = await readRows(true)
  } catch (e) {
    if (!(e instanceof Error) || !isMissingOwnerColumn({ message: e.message })) throw e
    rows = await readRows(false)
  }

  // The due day comes from the one rule Tasks uses too (`lib/tasks/due.ts`).
  // Home shows the viewer's follow-ups and those with no owner.
  return rows.flatMap((r) => {
    if (!isForViewer(r.assigned_to ?? null, viewerId)) return []
    const day = dueDay(r.date, timeZone)
    if (day === null) return []
    return [
      {
        taskId: r.id,
        donorId: r.donor_id,
        name: nameOf(r.donors?.display_name),
        dueDate: day,
        // The Tasks screen's title: the subject, else the content.
        text: r.subject?.trim() || r.content?.trim() || null,
      },
    ]
  })
}

async function loadThanks(admin: Admin, orgId: string, today: string): Promise<ThanksCandidate[]> {
  const rows = await fetchAllRows<{ id: string; donor_id: string | null; amount: unknown; date: string | null }>(
    (from, to) =>
      admin
        .from("donations")
        .select("id, donor_id, amount, date")
        .eq("org_id", orgId)
        .gte("date", addDays(today, -13))
        .lte("date", today)
        .is("acknowledgment_sent_at", null)
        .gt("amount", 0)
        .not("donor_id", "is", null)
        .order("id")
        .range(from, to)
  )
  const windowGifts: GiftRow[] = rows.flatMap((r) => {
    const date = toDay(r.date)
    return date ? [{ id: r.id, donorId: r.donor_id, amount: num(r.amount), date }] : []
  })

  const picked = pickThanks(windowGifts)
  if (picked.length === 0) return []
  const donorIds = picked.map((p) => p.donorId)
  const [history, names] = await Promise.all([
    fetchGiftHistory(admin, orgId, donorIds),
    donorNames(admin, orgId, donorIds),
  ])
  // A donor missing from this organisation's donors is dropped, never shown.
  return flagThanks(
    picked.filter((p) => p.donorId in names),
    history,
    names
  )
}

async function loadSlipping(admin: Admin, orgId: string, today: string): Promise<SlippingCandidate[]> {
  const { monthly, annual } = slippingWindow(today)
  // Both ranges in one ordered query so the ceiling keeps the highest lifetime
  // values across the two. The bounds are "YYYY-MM-DD" strings computed here,
  // never browser input, so interpolating them into the filter is safe.
  const ranges =
    `and(last_donation_date.gte.${monthly.since},last_donation_date.lt.${monthly.before}),` +
    `and(last_donation_date.gt.${annual.after},last_donation_date.lte.${annual.through})`
  type Row = { id: string; display_name: string | null }
  const rows = await fetchAllRows<Row>((from, to) => {
    if (from >= SLIPPING_CANDIDATE_CEILING) return Promise.resolve({ data: [], error: null })
    return admin
      .from("donors")
      .select("id, display_name")
      .eq("org_id", orgId)
      .or(ranges)
      .order("total_lifetime_value", { ascending: false, nullsFirst: false })
      .order("id")
      .range(from, Math.min(to, SLIPPING_CANDIDATE_CEILING - 1))
  })

  const donors = rows.map((d) => ({
    donorId: d.id,
    name: nameOf(d.display_name),
  }))
  if (donors.length === 0) return []

  const gifts = await fetchGiftHistory(
    admin,
    orgId,
    donors.map((d) => d.donorId),
    addMonths(today, -36)
  )
  return buildSlippingInputs(donors, gifts).flatMap((input) => {
    const c = detectSlipping(input, today)
    return c ? [c] : []
  })
}

/**
 * Everyone who needs the user today. If any of the four lists fails to load
 * this throws: an undercounted list is never shown.
 */
export async function loadNeedsYou(
  admin: Admin,
  orgId: string,
  opts: { today: string; timeZone: string; meterEnabled: boolean; userId: string }
): Promise<NeedsYou> {
  const [readyResult, tasks, thanks, slipping] = await Promise.all([
    opts.meterEnabled ? loadReady(admin, orgId) : Promise.resolve({ ready: [], meters: {} }),
    loadTasks(admin, orgId, opts.today, opts.timeZone, opts.userId),
    loadThanks(admin, orgId, opts.today),
    loadSlipping(admin, orgId, opts.today),
  ])
  return buildNeedsYou({
    today: opts.today,
    ready: readyResult.ready,
    tasks,
    thanks,
    slipping,
    meters: readyResult.meters,
  })
}

// ── This week's touchpoints ─────────────────────────────────────────────────

export async function loadWeekTouchpoints(
  admin: Admin,
  orgId: string,
  opts: { today: string; timeZone: string; people: Record<string, string> }
): Promise<WeekPanel[]> {
  const since = startOfLocalDayUtc(weekStart(opts.today), opts.timeZone).toISOString()
  type Row = {
    id: string
    type: string
    touchpoint_type: string | null
    created_by: string | null
    created_at: string
    donors: { display_name: string | null } | null
  }
  const [rows, kinds] = await Promise.all([
    fetchAllRows<Row>(
      (from, to) =>
        admin
          .from("interactions")
          .select("id, type, touchpoint_type, created_by, created_at, donors!inner(display_name, org_id)")
          .eq("org_id", orgId)
          .eq("donors.org_id", orgId)
          .gte("created_at", since)
          .neq("type", "task")
          .not("created_by", "is", null)
          .order("created_at")
          .order("id")
          .range(from, to) as unknown as PageResult<Row>
    ),
    loadTouchpointKinds(admin, orgId),
  ])

  const touchpoints: TouchpointRow[] = rows.map((r) => ({
    createdBy: r.created_by,
    createdAt: r.created_at,
    kindLabel: touchpointLabel(kinds, r.touchpoint_type, r.type),
    donorName: r.donors?.display_name?.trim() || null,
  }))
  return groupTouchpointsByPerson(touchpoints, opts.people, { today: opts.today, timeZone: opts.timeZone })
}

// ── Recent gifts ────────────────────────────────────────────────────────────

export interface RecentGift {
  donationId: string
  donorId: string | null
  donorName: string | null
  amount: number
  date: string
  method: string | null
  source: string | null
  campaign: string | null
}

export interface RecentGifts {
  since: string
  count: number
  total: number
  top: RecentGift[]
}

/** Gifts dated in the last seven days (today included): count, total, and the three largest. */
export async function loadRecentGifts(admin: Admin, orgId: string, opts: { today: string }): Promise<RecentGifts> {
  const since = addDays(opts.today, -6)
  const rows = await fetchAllRows<{
    id: string
    donor_id: string | null
    amount: unknown
    date: string | null
    payment_method: string | null
    source: string | null
    campaign_id: string | null
  }>((from, to) =>
    admin
      .from("donations")
      .select("id, donor_id, amount, date, payment_method, source, campaign_id")
      .eq("org_id", orgId)
      .gte("date", since)
      .lte("date", opts.today)
      .gt("amount", 0)
      .order("id")
      .range(from, to)
  )
  const gifts: RecentGiftRow[] = rows.map((r) => ({
    id: r.id,
    donorId: r.donor_id,
    amount: num(r.amount),
    date: toDay(r.date) ?? opts.today,
    paymentMethod: r.payment_method,
    source: r.source,
    campaignId: r.campaign_id,
  }))
  const summary = summariseRecentGifts(gifts)

  const donorIds = [...new Set(summary.top.flatMap((g) => (g.donorId ? [g.donorId] : [])))]
  const campaignIds = [...new Set(summary.top.flatMap((g) => (g.campaignId ? [g.campaignId] : [])))]
  const [names, campaigns] = await Promise.all([
    donorNames(admin, orgId, donorIds),
    campaignNames(admin, orgId, campaignIds),
  ])

  return {
    since,
    count: summary.count,
    total: summary.total,
    top: summary.top.map((g) => ({
      donationId: g.id,
      donorId: g.donorId,
      donorName: g.donorId ? (names[g.donorId] ?? null) : null,
      amount: g.amount,
      date: g.date,
      method: paymentMethodLabel(g.paymentMethod),
      source: donationSourceLabel(g.source),
      campaign: g.campaignId ? (campaigns[g.campaignId] ?? null) : null,
    })),
  }
}

async function campaignNames(admin: Admin, orgId: string, ids: readonly string[]): Promise<Record<string, string>> {
  if (ids.length === 0) return {}
  const { data, error } = await admin
    .from("org_donation_options")
    .select("id, name")
    .eq("org_id", orgId)
    .eq("type", "campaign")
    .in("id", [...ids])
  if (error) throw new Error(error.message)
  return Object.fromEntries(((data ?? []) as Array<{ id: string; name: string }>).map((r) => [r.id, r.name]))
}

/**
 * What the "Getting set up" panel needs: whether the organisation has any person, a QuickBooks
 * connection and any touchpoint that is not a follow-up, and the viewer's role in it.
 * Existence checks only (one row each), every one filtered by the organisation. A failed read
 * throws, so a broken query hides the panel instead of showing it to an organisation that is set up.
 */
export async function loadSetupState(
  admin: Admin,
  orgId: string,
  userId: string
): Promise<{ progress: SetupProgress; role: string | null }> {
  const [donor, org, touchpoint, member] = await Promise.all([
    admin.from("donors").select("id").eq("org_id", orgId).limit(1),
    admin.from("organizations").select("qb_realm_id").eq("id", orgId).maybeSingle(),
    admin.from("interactions").select("id").eq("org_id", orgId).neq("type", "task").limit(1),
    admin.from("organization_members").select("role").eq("organization_id", orgId).eq("user_id", userId).limit(1),
  ])
  for (const [what, error] of [
    ["donors", donor.error],
    ["organization", org.error],
    ["touchpoints", touchpoint.error],
    ["membership", member.error],
  ] as const) {
    if (error) throw new Error(`setup ${what} failed: ${error.message}`)
  }
  const role = (member.data?.[0] as { role: string | null } | undefined)?.role ?? null
  return {
    progress: {
      hasPeople: (donor.data ?? []).length > 0,
      hasQuickBooks: (org.data as { qb_realm_id: string | null } | null)?.qb_realm_id != null,
      hasTouchpoint: (touchpoint.data ?? []).length > 0,
    },
    role,
  }
}

/**
 * When the organisation was made and when `experience_v2` was switched on for it, for Home's
 * "Where things moved" panel. No switch row (the default applies) reads as never moved.
 */
export async function loadMovedState(admin: Admin, orgId: string): Promise<MovedState> {
  const [org, feature] = await Promise.all([
    admin.from("organizations").select("created_at").eq("id", orgId).maybeSingle(),
    admin
      .from("org_features")
      .select("enabled, updated_at")
      .eq("org_id", orgId)
      .eq("feature_key", "experience_v2")
      .maybeSingle(),
  ])
  if (org.error) throw new Error(`moved organization failed: ${org.error.message}`)
  if (feature.error) throw new Error(`moved feature failed: ${feature.error.message}`)
  const row = feature.data as { enabled: boolean | null; updated_at: string | null } | null
  return {
    orgCreatedAt: (org.data as { created_at: string | null } | null)?.created_at ?? null,
    v2Since: row?.enabled ? row.updated_at : null,
  }
}
