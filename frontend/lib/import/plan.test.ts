import { describe, expect, it } from "vitest"

import { IMPORT_SOURCE, labelsOverLimit, MAX_NEW_LABELS, newLabels, planDonorBatch, planGiftBatch, settleGifts, type ExistingDonor, type StoredGift } from "./plan"
import type { DonorRow, GiftRow } from "./rows"

const TODAY = "2026-12-11"

function donor(over: Partial<ExistingDonor> & { id: string }): ExistingDonor {
  return {
    display_name: null,
    external_id: null,
    first_name: null,
    last_name: null,
    email: null,
    phone: null,
    billing_address: null,
    city: null,
    state: null,
    zip: null,
    donor_type: "individual",
    custom_fields: null,
    ...over,
  }
}

function gift(amount: number, date: string, memo: string | null = null) {
  return { amount, date, payment_method: null, memo }
}

describe("planDonorBatch", () => {
  it("makes one person from several rows and gives them every gift", () => {
    const rows: DonorRow[] = [
      { row: 2, display_name: "Ruth Alvarez", email: "ruth@example.org", gift: gift(50, "2024-01-05") },
      { row: 3, display_name: "Ruth Alvarez", email: "ruth@example.org", phone: "555-0100", gift: gift(75, "2024-02-05") },
      { row: 4, display_name: "ruth alvarez", email: "RUTH@example.org", gift: gift(100, "2024-03-05") },
    ]
    const plan = planDonorBatch(rows, [], 100, TODAY)
    expect(plan.creates).toHaveLength(1)
    expect(plan.creates[0].rows).toEqual([2, 3, 4])
    expect(plan.creates[0].fields).toMatchObject({
      display_name: "Ruth Alvarez",
      email: "ruth@example.org",
      phone: "555-0100",
      donor_type: "individual",
    })
    expect(plan.gifts.map((g) => [g.row, g.amount, g.person])).toEqual([
      [2, 50, { createKey: plan.creates[0].key }],
      [3, 75, { createKey: plan.creates[0].key }],
      [4, 100, { createKey: plan.creates[0].key }],
    ])
    expect(plan.problems).toEqual([])
  })

  it("treats rows with the same ID as one person even when the name is spelled differently", () => {
    const rows: DonorRow[] = [
      { row: 2, display_name: "Ruth Alvarez", external_id: "A-1" },
      { row: 3, display_name: "Ruth M. Alvarez", external_id: "a-1" },
    ]
    const plan = planDonorBatch(rows, [], 100, TODAY)
    expect(plan.creates).toHaveLength(1)
    expect(plan.creates[0].fields.external_id).toBe("A-1")
  })

  it("keeps two people apart when they share a name but have different IDs", () => {
    const rows: DonorRow[] = [
      { row: 2, display_name: "John Smith", external_id: "A-1" },
      { row: 3, display_name: "John Smith", external_id: "A-2" },
    ]
    expect(planDonorBatch(rows, [], 100, TODAY).creates).toHaveLength(2)
  })

  it("does not hand one person's ID to a namesake already in Vantage with another ID", () => {
    const existing = [donor({ id: "d1", display_name: "John Smith", external_id: "A-1" })]
    const plan = planDonorBatch([{ row: 2, display_name: "John Smith", external_id: "A-2" }], existing, 100, TODAY)
    expect(plan.creates).toHaveLength(1)
    expect(plan.updates).toEqual([])
    expect(plan.matched).toEqual([])
  })

  it("finds someone already in Vantage by ID first, then by name and email", () => {
    const existing = [
      donor({ id: "d1", display_name: "Ruth Alvarez", external_id: "A-1", email: "old@example.org" }),
      donor({ id: "d2", display_name: "Sam Okafor", email: "sam@example.org" }),
    ]
    const rows: DonorRow[] = [
      { row: 2, display_name: "Ruth A.", external_id: "A-1", gift: gift(50, "2024-01-05") },
      { row: 3, display_name: "sam okafor", email: "Sam@Example.org", gift: gift(20, "2024-01-06") },
    ]
    const plan = planDonorBatch(rows, existing, 100, TODAY)
    expect(plan.creates).toEqual([])
    expect(plan.matched.sort()).toEqual(["d1", "d2"])
    expect(plan.gifts.map((g) => g.person)).toEqual([{ donorId: "d1" }, { donorId: "d2" }])
  })

  it("records a file's ID on a person matched by name and email who had none", () => {
    const existing = [donor({ id: "d1", display_name: "Ruth Alvarez", email: "ruth@example.org" })]
    const plan = planDonorBatch(
      [{ row: 2, display_name: "Ruth Alvarez", email: "ruth@example.org", external_id: "A-1" }],
      existing,
      100,
      TODAY
    )
    expect(plan.updates).toEqual([{ donorId: "d1", rows: [2], changes: { external_id: "A-1" } }])
  })

  it("never blanks what is on file: an update writes only the cells the file fills in", () => {
    const existing = [
      donor({
        id: "d1",
        display_name: "Ruth Alvarez",
        external_id: "A-1",
        email: "ruth@example.org",
        phone: "555-0100",
        billing_address: "1 Main St",
        city: "Bismarck",
        state: "ND",
        zip: "58501",
        donor_type: "church",
      }),
    ]
    const plan = planDonorBatch(
      [{ row: 2, display_name: "Ruth Alvarez", external_id: "A-1", gift: gift(50, "2024-01-05") }],
      existing,
      100,
      TODAY
    )
    expect(plan.updates).toEqual([])
    expect(plan.matched).toEqual(["d1"])
    expect(plan.gifts).toHaveLength(1)
  })

  it("updates only what differs", () => {
    const existing = [donor({ id: "d1", display_name: "Ruth Alvarez", external_id: "A-1", phone: "555-0100", city: "Fargo" })]
    const plan = planDonorBatch(
      [{ row: 2, display_name: "Ruth Alvarez-Pope", external_id: "A-1", phone: "555-0100", city: "Bismarck", donor_type: "Organization" }],
      existing,
      100,
      TODAY
    )
    expect(plan.updates).toEqual([
      { donorId: "d1", rows: [2], changes: { display_name: "Ruth Alvarez-Pope", city: "Bismarck", donor_type: "corporate" } },
    ])
  })

  it("adds the organisation's own fields to those on file without dropping the others", () => {
    const existing = [donor({ id: "d1", display_name: "Ruth Alvarez", custom_fields: { church: "Grace", spouse: "Paul" } })]
    const plan = planDonorBatch(
      [{ row: 2, display_name: "Ruth Alvarez", custom_fields: { spouse: "Paul", pastor: "Kelly" } }],
      existing,
      100,
      TODAY
    )
    expect(plan.updates).toEqual([
      { donorId: "d1", rows: [2], changes: { custom_fields: { church: "Grace", spouse: "Paul", pastor: "Kelly" } } },
    ])
  })

  it("stops adding new people at the plan's limit, leaves their gifts out, and still serves people already here", () => {
    const existing = [donor({ id: "d1", display_name: "Ruth Alvarez" })]
    const rows: DonorRow[] = [
      { row: 2, display_name: "New One", gift: gift(10, "2024-01-01") },
      { row: 3, display_name: "New Two", gift: gift(10, "2024-01-01") },
      { row: 4, display_name: "New Two", gift: gift(15, "2024-02-01") },
      { row: 5, display_name: "Ruth Alvarez", gift: gift(10, "2024-01-01") },
    ]
    const plan = planDonorBatch(rows, existing, 1, TODAY)
    expect(plan.creates.map((c) => c.fields.display_name)).toEqual(["New One"])
    expect(plan.peopleOverLimit).toBe(1)
    expect(plan.gifts.map((g) => g.row)).toEqual([2, 5])
    expect(plan.problems.map((p) => [p.row, p.kind, p.effect])).toEqual([
      [3, "limit", "row"],
      [4, "limit", "row"],
    ])
  })

  it("checks every gift again, never trusting what the browser sent", () => {
    const rows = [
      { row: 2, display_name: "Ruth Alvarez", gift: { amount: Number.NaN, date: "2024-01-05", payment_method: null, memo: null } },
      { row: 3, display_name: "Sam Okafor", gift: { amount: 50, date: "1/5/2024", payment_method: null, memo: null } },
      { row: 4, display_name: "   " },
    ] as DonorRow[]
    const plan = planDonorBatch(rows, [], 100, TODAY)
    expect(plan.creates.map((c) => c.fields.display_name)).toEqual(["Ruth Alvarez", "Sam Okafor"])
    expect(plan.gifts).toEqual([])
    expect(plan.problems.map((p) => [p.row, p.kind, p.effect])).toEqual([
      [2, "amount", "gift"],
      [3, "date", "gift"],
      [4, "no_name", "row"],
    ])
  })

  it("reads the payment method and gives the address to place on the map", () => {
    const plan = planDonorBatch(
      [
        {
          row: 2,
          display_name: "Ruth Alvarez",
          billing_address: "1 Main St",
          city: "Bismarck",
          state: "ND",
          zip: "58501",
          gift: { amount: 50, date: "2024-01-05", payment_method: "Credit Card", memo: " Spring " },
        },
      ],
      [],
      100,
      TODAY
    )
    expect(plan.creates[0].address).toBe("1 Main St, Bismarck, ND, 58501")
    expect(plan.gifts[0]).toMatchObject({ method: "credit_card", memo: "Spring" })
  })

  it("asks for a new place on the map only when an update changes the address", () => {
    const existing = [donor({ id: "d1", display_name: "Ruth Alvarez", billing_address: "1 Main St", city: "Fargo", state: "ND" })]
    const same = planDonorBatch([{ row: 2, display_name: "Ruth Alvarez", billing_address: "1 Main St" }], existing, 100, TODAY)
    expect(same.updates).toEqual([])
    const moved = planDonorBatch([{ row: 2, display_name: "Ruth Alvarez", city: "Bismarck" }], existing, 100, TODAY)
    expect(moved.updates).toEqual([
      { donorId: "d1", rows: [2], changes: { city: "Bismarck" }, address: "1 Main St, Bismarck, ND" },
    ])
  })
})

describe("planGiftBatch", () => {
  const donors = [
    { id: "d1", display_name: "Ruth Alvarez", email: "ruth@example.org", external_id: "A-1" },
    { id: "d2", display_name: "Sam Okafor", email: "family@example.org", external_id: null },
    { id: "d3", display_name: "Ada Okafor", email: "family@example.org", external_id: null },
    { id: "d4", display_name: "John Smith", email: "john1@example.org", external_id: null },
    { id: "d5", display_name: "John Smith", email: "john2@example.org", external_id: null },
  ]

  function row(over: Partial<GiftRow>): GiftRow {
    return { row: 2, amount: 50, date: "2024-01-05", ...over }
  }

  it("finds the person by ID, whatever the capitals", () => {
    const plan = planGiftBatch([row({ external_id: "a-1" })], donors, TODAY)
    expect(plan.gifts.map((g) => g.donorId)).toEqual(["d1"])
  })

  it("finds the person by an email only one person has", () => {
    const plan = planGiftBatch([row({ email: "RUTH@example.org" })], donors, TODAY)
    expect(plan.gifts.map((g) => g.donorId)).toEqual(["d1"])
  })

  it("uses the name to choose between people who share an email", () => {
    const plan = planGiftBatch([row({ email: "family@example.org", display_name: "Ada Okafor" })], donors, TODAY)
    expect(plan.gifts.map((g) => g.donorId)).toEqual(["d3"])
  })

  it("finds the person by name alone when exactly one person has it", () => {
    const plan = planGiftBatch([row({ display_name: "ruth alvarez" })], donors, TODAY)
    expect(plan.gifts.map((g) => g.donorId)).toEqual(["d1"])
  })

  it("leaves a gift out rather than guess between two people with the same name", () => {
    const plan = planGiftBatch([row({ display_name: "John Smith" })], donors, TODAY)
    expect(plan.gifts).toEqual([])
    expect(plan.problems).toEqual([
      {
        row: 2,
        kind: "ambiguous",
        effect: "row",
        message: 'More than one person is named "John Smith". Add their email or ID to the row.',
      },
    ])
  })

  it("leaves a gift out when a shared email is all there is", () => {
    const plan = planGiftBatch([row({ email: "family@example.org" })], donors, TODAY)
    expect(plan.problems.map((p) => [p.kind, p.message])).toEqual([
      ["ambiguous", "More than one person uses family@example.org. Add their name or ID to the row."],
    ])
  })

  it("leaves a gift out when nobody matches, and never makes a new person", () => {
    const plan = planGiftBatch([row({ external_id: "Z-9", display_name: "Nobody Here" })], donors, TODAY)
    expect(plan.gifts).toEqual([])
    expect(plan.problems).toEqual([
      {
        row: 2,
        kind: "no_match",
        effect: "row",
        message: 'No one in Vantage matches "Z-9". Bring the person in first, or fix the row.',
      },
    ])
  })

  it("does not give a gift to a namesake who has a different ID", () => {
    const plan = planGiftBatch([row({ external_id: "Z-9", display_name: "Ruth Alvarez" })], donors, TODAY)
    expect(plan.gifts).toEqual([])
    expect(plan.problems.map((p) => p.kind)).toEqual(["no_match"])
  })

  it("checks amount and date again, reads the method and keeps the labels' names", () => {
    const plan = planGiftBatch(
      [
        row({ row: 2, external_id: "A-1", amount: -5 }),
        row({ row: 3, external_id: "A-1", date: "2024-13-01" }),
        row({ row: 4, external_id: "A-1", payment_method: "Visa", memo: "  ", fund: " General ", campaign: "Spring", category: "" }),
      ],
      donors,
      TODAY
    )
    expect(plan.problems.map((p) => [p.row, p.kind])).toEqual([
      [2, "amount"],
      [3, "date"],
    ])
    expect(plan.gifts).toEqual([
      { row: 4, donorId: "d1", amount: 50, date: "2024-01-05", method: "credit_card", memo: null, who: "a-1||", earlier: 0, fund: "General", campaign: "Spring", category: null },
    ])
  })
})

describe("settleGifts", () => {
  function planned(row: number, donorId: string, amount: number, date: string, memo: string | null = null) {
    return { row, donorId, amount, date, memo }
  }
  function stored(donor_id: string, amount: number | string, date: string, memo: string | null, source = "csv_import"): StoredGift {
    return { donor_id, amount, date, memo, source }
  }

  it("adds everything when nothing is stored", () => {
    const gifts = [planned(2, "d1", 50, "2024-01-05"), planned(3, "d1", 50, "2024-02-05")]
    expect(settleGifts(gifts, [])).toEqual({ add: gifts, already: [] })
  })

  it("adds nothing when the same file is brought in twice", () => {
    const gifts = [planned(2, "d1", 50, "2024-01-05", "Spring"), planned(3, "d1", 75.5, "2024-02-05")]
    const before = [stored("d1", "50.00", "2024-01-05", "Spring"), stored("d1", 75.5, "2024-02-05", null)]
    expect(settleGifts(gifts, before)).toEqual({ add: [], already: [2, 3] })
  })

  it("keeps two real gifts of the same amount on the same day, and adds only the missing one on a second run", () => {
    const gifts = [planned(2, "d1", 20, "2024-01-05"), planned(3, "d1", 20, "2024-01-05")]
    expect(settleGifts(gifts, []).add).toHaveLength(2)
    const half = settleGifts(gifts, [stored("d1", 20, "2024-01-05", null)])
    expect(half.already).toEqual([2])
    expect(half.add.map((g) => g.row)).toEqual([3])
  })

  it("does not count gifts that came from somewhere other than a spreadsheet, or belong to someone else", () => {
    const gifts = [planned(2, "d1", 50, "2024-01-05")]
    const before = [stored("d1", 50, "2024-01-05", null, "quickbooks"), stored("d2", 50, "2024-01-05", null)]
    expect(settleGifts(gifts, before).add).toHaveLength(1)
  })

  it("numbers a note the same person already has, because the database keeps one gift per person per note", () => {
    const gifts = [
      planned(2, "d1", 50, "2024-01-05", "Monthly gift"),
      planned(3, "d1", 50, "2024-02-05", "Monthly gift"),
      planned(4, "d1", 50, "2024-03-05", "Monthly gift"),
      planned(5, "d2", 50, "2024-03-05", "Monthly gift"),
    ]
    expect(settleGifts(gifts, []).add.map((g) => [g.row, g.memo])).toEqual([
      [2, "Monthly gift"],
      [3, "Monthly gift (2)"],
      [4, "Monthly gift (3)"],
      [5, "Monthly gift"],
    ])
  })

  it("numbers past notes stored earlier, from any source", () => {
    const before = [
      stored("d1", 10, "2023-01-05", "Monthly gift", "manual"),
      stored("d1", 10, "2023-02-05", "Monthly gift (2)"),
    ]
    const result = settleGifts([planned(2, "d1", 50, "2024-01-05", "Monthly gift")], before)
    expect(result.add.map((g) => g.memo)).toEqual(["Monthly gift (3)"])
  })

  it("leaves gifts without a note alone", () => {
    const gifts = [planned(2, "d1", 50, "2024-01-05"), planned(3, "d1", 60, "2024-01-06")]
    expect(settleGifts(gifts, []).add.map((g) => g.memo)).toEqual([null, null])
  })
})

describe("newLabels", () => {
  const options = [
    { id: "o1", type: "fund" as const, name: "General" },
    { id: "o2", type: "campaign" as const, name: "Spring" },
  ]

  it("lists each label the organisation does not have yet, once, as first spelled", () => {
    const gifts = [
      { fund: "general", campaign: "Year-end 2023", category: null },
      { fund: "Building", campaign: "year-end 2023", category: "Unrestricted" },
      { fund: "building", campaign: "Spring", category: null },
    ]
    expect(newLabels(gifts, options)).toEqual([
      { type: "campaign", name: "Year-end 2023" },
      { type: "fund", name: "Building" },
      { type: "category", name: "Unrestricted" },
    ])
  })

  it("treats a fund and a campaign with the same name as two labels", () => {
    expect(newLabels([{ fund: "Spring", campaign: "Spring", category: null }], options)).toEqual([
      { type: "fund", name: "Spring" },
    ])
  })
})

describe("labelsOverLimit", () => {
  const funds = (n: number) => Array.from({ length: n }, (_, i) => ({ type: "fund" as const, name: `F${i}` }))

  it("allows up to the limit of each kind", () => {
    expect(labelsOverLimit([...funds(MAX_NEW_LABELS), { type: "campaign", name: "Spring" }])).toBeNull()
  })

  it("names the kind that has too many", () => {
    expect(labelsOverLimit(funds(MAX_NEW_LABELS + 1))).toBe("fund")
  })
})

describe("settleGifts: one file sent in several batches", () => {
  const D = "11111111-1111-4111-8111-111111111111"
  const gift = (row: number, earlier: number | undefined, who = "a-1||ada") => ({
    row,
    donorId: D,
    amount: 50,
    date: "2026-03-01",
    memo: null,
    who,
    ...(earlier === undefined ? {} : { earlier }),
  })
  const storedGift = { donor_id: D, amount: 50, date: "2026-03-01", memo: null, source: IMPORT_SOURCE }

  it("adds a second identical gift whose twin went in with an earlier batch", () => {
    // Batch 1 saved row 2. Row 3 is the same person, day and amount: a real second gift.
    const second = settleGifts([gift(3, 1)], [storedGift])
    expect(second.add.map((g) => g.row)).toEqual([3])
    expect(second.already).toEqual([])
  })

  it("still adds nothing when that later batch is sent again", () => {
    const again = settleGifts([gift(3, 1)], [storedGift, storedGift])
    expect(again.add).toEqual([])
    expect(again.already).toEqual([3])
  })

  it("adds nothing when the whole file is brought in a second time, batch by batch", () => {
    expect(settleGifts([gift(2, 0)], [storedGift, storedGift]).already).toEqual([2])
    expect(settleGifts([gift(3, 1)], [storedGift, storedGift]).already).toEqual([3])
  })

  it("finishes a batch that was half saved before it failed", () => {
    // Rows 3 and 4 follow row 2 from an earlier batch; row 3 was saved, then the request died.
    const retry = settleGifts([gift(3, 1), gift(4, 2)], [storedGift, storedGift])
    expect(retry.already).toEqual([3])
    expect(retry.add.map((g) => g.row)).toEqual([4])
  })

  it("adds every gift when the earlier ones are not in Vantage after all", () => {
    expect(settleGifts([gift(3, 1)], []).add.map((g) => g.row)).toEqual([3])
  })

  it("counts earlier rows once per way the file names the person", () => {
    // The same person named by ID on some rows and by name alone on others: two rows went before.
    const batch = [gift(5, 1, "a-1||"), gift(6, 1, "||ada")]
    expect(settleGifts(batch, [storedGift, storedGift]).add.map((g) => g.row)).toEqual([5, 6])
    expect(settleGifts(batch, [storedGift, storedGift, storedGift, storedGift]).already).toEqual([5, 6])
  })
})

describe("earlier rows are carried from the file to the gifts", () => {
  const ada = { id: "11111111-1111-4111-8111-111111111111", display_name: "Ada Lovelace", email: null, external_id: "A-1" }

  it("gift history keeps the count and names the person as the row does", () => {
    const { gifts } = planGiftBatch(
      [
        { row: 2, amount: 50, date: "2026-03-01", external_id: "A-1", earlier: 0 },
        { row: 3, amount: 50, date: "2026-03-01", external_id: "a-1", earlier: 1 },
      ],
      [ada],
      "2026-12-11"
    )
    expect(gifts.map((g) => g.earlier)).toEqual([0, 1])
    expect(gifts[0].who).toBe(gifts[1].who)
  })

  it("reads a count that is not a whole number from zero up as none", () => {
    const rows = [-1, 1.5, Number.NaN, "2" as unknown as number].map((earlier, i) => ({
      row: i + 2,
      amount: 50,
      date: "2026-03-01",
      external_id: "A-1",
      earlier,
    }))
    expect(planGiftBatch(rows, [ada], "2026-12-11").gifts.map((g) => g.earlier)).toEqual([0, 0, 0, 0])
  })

  it("a donors file keeps the count too", () => {
    const plan = planDonorBatch(
      [
        { row: 2, display_name: "Ada Lovelace", external_id: "A-1", gift: { amount: 50, date: "2026-03-01", payment_method: null, memo: null, earlier: 0 } },
        { row: 3, display_name: "Ada Lovelace", external_id: "A-1", gift: { amount: 50, date: "2026-03-01", payment_method: null, memo: null, earlier: 1 } },
      ],
      [],
      10,
      "2026-12-11"
    )
    expect(plan.gifts.map((g) => g.earlier)).toEqual([0, 1])
    expect(plan.gifts[0].who).toBe(plan.gifts[1].who)
  })
})
