import { describe, expect, it, vi } from "vitest"

vi.mock("@/lib/audit", () => ({ logAuditEvent: vi.fn() }))

import {
  failureReason,
  markForSave,
  sendAddressFix,
  type AddressStore,
  type CustomerApi,
  type DonorForSend,
  type QbCustomer,
} from "@/lib/quickbooks/address-writeback"
import { QBApiError } from "@/lib/quickbooks/request"
import type { Mark } from "@/lib/quickbooks/address-rules"

const ORG = "org-1"
const REALM = "realm-1"
const DONOR = "donor-1"
const AT = "2026-12-18T10:00:00.000Z"

function mark(over: Partial<Mark> = {}): Mark {
  return {
    parts: ["billing"],
    before: { billing: { city: "Fargo", state: "ND", zip: "58102" } },
    changedAt: AT,
    changedBy: "user-1",
    realmId: REALM,
    ...over,
  }
}

function donor(over: Partial<DonorForSend> = {}): DonorForSend {
  return {
    billing_address: "12 Oak St, Fargo, ND, 58102, USA",
    city: "Fargo",
    state: "ND",
    zip: "58103",
    mailing_address: "PO Box 1",
    mailing_city: "Fargo",
    mailing_state: "ND",
    mailing_zip: "58102",
    qb_customer_id: "77",
    qb_address_attempts: 0,
    mark: mark(),
    ...over,
  }
}

const CUSTOMER: QbCustomer = {
  Id: "77",
  SyncToken: "3",
  BillAddr: { Line1: "12 Oak St", City: "Fargo", CountrySubDivisionCode: "ND", PostalCode: "58102", Country: "USA" },
  ShipAddr: { Line1: "PO Box 1", City: "Fargo", CountrySubDivisionCode: "ND", PostalCode: "58102" },
}

function fakeStore(d: DonorForSend | null) {
  const calls: { op: string; args: unknown[] }[] = []
  const store: AddressStore = {
    loadDonor: async () => d,
    setAttempts: async (...args) => void calls.push({ op: "setAttempts", args }),
    clearMark: async (...args) => void calls.push({ op: "clearMark", args }),
    failMark: async (...args) => void calls.push({ op: "failMark", args }),
    audit: async (...args) => void calls.push({ op: "audit", args }),
  }
  return { store, calls }
}

function fakeApi(customers: QbCustomer[], updates: (Error | null)[] = [null]) {
  const reads: string[] = []
  const sent: Record<string, unknown>[] = []
  let r = 0
  let u = 0
  const api: CustomerApi = {
    read: async (id) => {
      reads.push(id)
      return customers[Math.min(r++, customers.length - 1)]!
    },
    update: async (body) => {
      sent.push(body)
      const err = updates[u++] ?? null
      if (err) throw err
      return { ...CUSTOMER, SyncToken: "9" }
    },
  }
  return { api, reads, sent }
}

const stale = () => new QBApiError("QuickBooks Customer create failed (400)", 400, '{"Fault":{"Error":[{"code":"5010"}]}}')

describe("sendAddressFix", () => {
  it("sends only the waiting part, clears the mark made at that moment and writes the audit log", async () => {
    const { store, calls } = fakeStore(donor())
    const { api, sent } = fakeApi([CUSTOMER])
    const out = await sendAddressFix(store, ORG, REALM, api, DONOR)
    expect(out).toEqual({ kind: "sent" })
    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatchObject({ Id: "77", SyncToken: "3", BillAddr: { Line1: "12 Oak St", PostalCode: "58103", Country: "USA" } })
    expect("ShipAddr" in sent[0]!).toBe(false)
    expect(calls.find((c) => c.op === "setAttempts")?.args).toEqual([ORG, DONOR, 1])
    expect(calls.find((c) => c.op === "clearMark")?.args).toEqual([ORG, DONOR, AT])
    const audit = calls.find((c) => c.op === "audit")?.args[0] as Record<string, unknown>
    expect(audit).toMatchObject({ orgId: ORG, userId: "user-1", donorId: DONOR, parts: ["billing"] })
    expect(audit.old).toEqual({ billing: "12 Oak St, Fargo, ND, 58102, USA" })
    expect(audit.next).toEqual({ billing: "12 Oak St, Fargo, ND, 58103, USA" })
  })

  it("re-reads and sends once more on a stale version, then succeeds", async () => {
    const { store, calls } = fakeStore(donor())
    const { api, reads, sent } = fakeApi([CUSTOMER, { ...CUSTOMER, SyncToken: "4" }], [stale(), null])
    expect(await sendAddressFix(store, ORG, REALM, api, DONOR)).toEqual({ kind: "sent" })
    expect(reads).toHaveLength(2)
    expect(sent.map((b) => b.SyncToken)).toEqual(["3", "4"])
    expect(calls.some((c) => c.op === "failMark")).toBe(false)
  })

  it("fails after a second stale version and keeps the mark", async () => {
    const { store, calls } = fakeStore(donor())
    const { api } = fakeApi([CUSTOMER], [stale(), stale()])
    const out = await sendAddressFix(store, ORG, REALM, api, DONOR)
    expect(out.kind).toBe("failed")
    expect(calls.some((c) => c.op === "clearMark")).toBe(false)
    expect(calls.find((c) => c.op === "failMark")?.args.slice(0, 3)).toEqual([ORG, DONOR, AT])
  })

  it("clears a mark made for another QuickBooks company without asking QuickBooks", async () => {
    const { store, calls } = fakeStore(donor({ mark: mark({ realmId: "realm-old" }) }))
    const { api, reads } = fakeApi([CUSTOMER])
    expect(await sendAddressFix(store, ORG, REALM, api, DONOR)).toEqual({ kind: "nothing" })
    expect(reads).toHaveLength(0)
    expect(calls.map((c) => c.op)).toEqual(["clearMark"])
  })

  it("clears the mark without sending when QuickBooks already has that address", async () => {
    const { store, calls } = fakeStore(donor({ zip: "58102" }))
    const { api, sent } = fakeApi([CUSTOMER])
    expect(await sendAddressFix(store, ORG, REALM, api, DONOR)).toEqual({ kind: "nothing" })
    expect(sent).toHaveLength(0)
    expect(calls.find((c) => c.op === "clearMark")?.args).toEqual([ORG, DONOR, AT])
    expect(calls.some((c) => c.op === "audit")).toBe(false)
  })

  it("writes the audit log when an earlier, cut-off try had already reached QuickBooks", async () => {
    const { store, calls } = fakeStore(donor({ zip: "58102", qb_address_attempts: 1 }))
    const { api, sent } = fakeApi([CUSTOMER])
    expect(await sendAddressFix(store, ORG, REALM, api, DONOR)).toEqual({ kind: "nothing" })
    expect(sent).toHaveLength(0)
    const audit = calls.find((c) => c.op === "audit")?.args[0] as Record<string, unknown>
    expect(audit).toMatchObject({ orgId: ORG, userId: "user-1", donorId: DONOR, parts: ["billing"] })
  })

  it("sends a fix of capitals that QuickBooks does not have yet", async () => {
    const { store } = fakeStore(donor({ billing_address: "12 OAK ST, Fargo, ND, 58102, USA", zip: "58102" }))
    const { api, sent } = fakeApi([CUSTOMER])
    expect((await sendAddressFix(store, ORG, REALM, api, DONOR)).kind).toBe("sent")
    expect((sent[0]!.BillAddr as Record<string, string>).Line1).toBe("12 OAK ST")
  })

  it("does nothing for a donor with no mark", async () => {
    const { store, calls } = fakeStore(donor({ mark: null }))
    const { api, reads } = fakeApi([CUSTOMER])
    expect(await sendAddressFix(store, ORG, REALM, api, DONOR)).toEqual({ kind: "nothing" })
    expect(reads).toHaveLength(0)
    expect(calls).toHaveLength(0)
  })

  it("records a plain reason when QuickBooks cannot be reached", async () => {
    const { store, calls } = fakeStore(donor())
    const api: CustomerApi = {
      read: async () => {
        throw new TypeError("fetch failed")
      },
      update: async () => CUSTOMER,
    }
    expect(await sendAddressFix(store, ORG, REALM, api, DONOR)).toEqual({ kind: "failed", reason: "Couldn't reach QuickBooks." })
    expect(calls.find((c) => c.op === "failMark")?.args[3]).toBe("Couldn't reach QuickBooks.")
  })
})

describe("failureReason", () => {
  it("reads QuickBooks' own message", () => {
    const e = new QBApiError("x", 400, '{"Fault":{"Error":[{"Message":"Object Not Found","Detail":"Something you\'re trying to use has been made inactive."}]}}')
    expect(failureReason(e)).toBe("QuickBooks refused the change: Object Not Found: Something you're trying to use has been made inactive.")
  })
  it("asks for a reconnect on 401", () => {
    expect(failureReason(new QBApiError("x", 401, ""))).toBe("QuickBooks needs reconnecting.")
  })
})

describe("markForSave", () => {
  const settings = { on: true, connected: true, realmId: REALM }
  const before = {
    billing_address: "12 Oak St",
    city: "Fargo",
    state: "ND",
    zip: "58102",
    mailing_address: null,
    mailing_city: null,
    mailing_state: null,
    mailing_zip: null,
  }
  const linked = { qb_customer_id: "77" }
  const now = new Date(AT)

  it("marks the changed part, pending and untried", () => {
    const cols = markForSave(settings, linked, before, { ...before, zip: "58103" }, "user-1", now)
    expect(cols).toMatchObject({
      qb_address_status: "pending",
      qb_address_attempts: 0,
      qb_address_parts: ["billing"],
      qb_address_realm_id: REALM,
      qb_address_changed_by: "user-1",
      qb_address_changed_at: AT,
      qb_address_before: { billing: { city: "Fargo", state: "ND", zip: "58102" } },
    })
  })

  it("marks nothing when the switch is off, not connected, the donor is not linked, or nothing changed", () => {
    const after = { ...before, zip: "58103" }
    expect(markForSave({ ...settings, on: false }, linked, before, after, "u", now)).toBeNull()
    expect(markForSave({ ...settings, connected: false }, linked, before, after, "u", now)).toBeNull()
    expect(markForSave(settings, { qb_customer_id: null }, before, after, "u", now)).toBeNull()
    expect(markForSave(settings, linked, before, { ...before, city: ` ${before.city} ` }, "u", now)).toBeNull()
  })
})
