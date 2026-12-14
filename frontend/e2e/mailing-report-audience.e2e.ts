import { expect, test } from "@playwright/test"

import { listRunnableReports, loadCandidates } from "@/lib/mailings/service"
import { buildFilterCriteria, compile } from "@/lib/reports-v2/criteria"
import { runCriteria } from "@/lib/reports-v2/service"
import type { FieldTest } from "@/lib/reports-v2/fields"
import { DEFAULT_EXPORT_COLUMNS, type Clock, type Condition, type Criteria } from "@/lib/reports-v2/types"

import { admin, assertLocalStack } from "./v2-helpers"

/**
 * Group email to a saved report must reach exactly the people the report
 * shows. Local stack only; opens no page (it calls the two loaders the screens
 * call), so it needs no dev server of its own.
 *
 * Everything lives in its own organisation, "Zz23 Report Audience", with one
 * teammate login (zz23.sarah@example.test), and is removed afterwards, also
 * after a failure; a crashed earlier run is cleaned up at the start.
 *
 *   Ana    looked after by Sarah   $500 last year
 *   Ben    nobody                  $500 last year
 *   Cara   looked after by Sarah   $20 last year
 *   Dev    nobody                  $50 the year before last
 *
 * A second organisation, "Zz23 Other Organisation", holds one person and one
 * report for the scoping test.
 *
 * The field cases add the organisation's own fields, named "Zz25 ..." (slice 1b),
 * inside the same organisation, and answers on the same four people:
 *
 *          Zz25 Notes   Zz25 Pledge   Zz25 Joined   Zz25 Church
 *   Ana    "prayer"     "$1,250"      "3/1/2024"    "Grace"
 *   Ben    -            "500"         "2023-06-15"  " hope "
 *   Cara   {} (no answers at all)
 *   Dev    "  "         -             -             "Calvary"
 */

const PREFIX = "Zz23"
const ORG = `${PREFIX} Report Audience`
const OTHER_ORG = `${PREFIX} Other Organisation`
const SARAH_EMAIL = "zz23.sarah@example.test"
const TODAY = new Date().toISOString().slice(0, 10)
const YEAR = Number(TODAY.slice(0, 4))
const CLOCK: Clock = { today: TODAY, fiscalYearStartMonth: 1 }

let orgId = ""
let sarahId = ""
const people: Record<string, string> = {}

async function must<T>(label: string, q: PromiseLike<{ data: T; error: { message: string } | null }>): Promise<T> {
  const { data, error } = await q
  if (error) throw new Error(`${label}: ${error.message}`)
  return data
}

async function cleanup() {
  assertLocalStack()
  const orgs = (await must("organizations", admin.from("organizations").select("id").in("name", [ORG, OTHER_ORG]))) as Array<{ id: string }>
  for (const { id } of orgs) {
    await must("saved_reports", admin.from("saved_reports").delete().eq("organization_id", id))
    await must("custom_field_definitions", admin.from("custom_field_definitions").delete().eq("org_id", id))
    await must("donations", admin.from("donations").delete().eq("org_id", id))
    await must("donors", admin.from("donors").delete().eq("org_id", id))
    await must("organization_members", admin.from("organization_members").delete().eq("organization_id", id))
    await must("organizations", admin.from("organizations").delete().eq("id", id))
  }
  const { data } = await admin.auth.admin.listUsers({ perPage: 1000 })
  for (const u of data?.users ?? []) if (u.email === SARAH_EMAIL) await admin.auth.admin.deleteUser(u.id)
}

async function person(name: string, assignedTo: string | null, gift: { amount: number; date: string }) {
  const donor = (await must(
    "donors",
    admin
      .from("donors")
      .insert({
        org_id: orgId,
        donor_type: "individual",
        display_name: `${PREFIX} ${name}`,
        first_name: name,
        email: `zz23.${name.toLowerCase()}@example.test`,
        assigned_to: assignedTo,
      })
      .select("id")
      .single(),
  )) as { id: string }
  people[name] = donor.id
  await must("donations", admin.from("donations").insert({ org_id: orgId, donor_id: donor.id, amount: gift.amount, date: gift.date }))
}

/** A report as the Reports screen saves it: conditions under `v2`, engine rows frozen as of `savedOn`. */
async function saveReport(title: string, criteria: Criteria, savedOn = TODAY, listColumns?: string[]): Promise<string> {
  const filterCriteria = buildFilterCriteria({
    criteria,
    compiled: compile(criteria, { ...CLOCK, today: savedOn }),
    rowCount: 0,
    summary: "",
    visibility: "shared",
    exportColumns: [...DEFAULT_EXPORT_COLUMNS],
    listColumns,
  })
  const row = (await must(
    "saved_reports",
    admin
      .from("saved_reports")
      .insert({
        organization_id: orgId,
        title: `${PREFIX} ${title}`,
        type: "CSV",
        query: "",
        content: null,
        created_by_user_id: sarahId,
        visibility: "shared",
        filter_criteria: filterCriteria,
      })
      .select("id")
      .single(),
  )) as { id: string }
  return row.id
}

const names = (ids: string[]) =>
  Object.entries(people)
    .filter(([, id]) => ids.includes(id))
    .map(([name]) => name)
    .sort()

/** Who the Reports screen lists for these conditions today. */
async function reportShows(criteria: Criteria): Promise<string[]> {
  const answer = await runCriteria(admin, orgId, { criteria, clock: CLOCK, touchpointMeter: false })
  return names(answer.rows.map((r) => r.id))
}

/** Who Mailings would email when that saved report is chosen as the group. */
async function mailingReaches(reportId: string, org = orgId): Promise<string[] | string> {
  const result = await loadCandidates(admin, org, { kind: "report", reportId }, {
    today: TODAY,
    timeZone: "UTC",
    viewerId: sarahId,
    meterOn: false,
  })
  return typeof result === "string" ? result : names(result.map((c) => c.donorId))
}

test.beforeAll(async () => {
  await cleanup()
  const org = (await must(
    "organizations",
    admin
      .from("organizations")
      .insert({ name: ORG, onboarding_completed_at: new Date().toISOString(), fiscal_year_start_month: 1 })
      .select("id")
      .single(),
  )) as { id: string }
  orgId = org.id
  const { data, error } = await admin.auth.admin.createUser({ email: SARAH_EMAIL, email_confirm: true })
  if (error || !data.user) throw new Error(`auth user: ${error?.message}`)
  sarahId = data.user.id
  await must("organization_members", admin.from("organization_members").insert({ user_id: sarahId, organization_id: orgId, role: "owner" }))

  await person("Ana", sarahId, { amount: 500, date: `${YEAR - 1}-06-15` })
  await person("Ben", null, { amount: 500, date: `${YEAR - 1}-06-15` })
  await person("Cara", sarahId, { amount: 20, date: `${YEAR - 1}-06-15` })
  await person("Dev", null, { amount: 50, date: `${YEAR - 2}-06-15` })
})

test.afterAll(cleanup)

test.describe("group email to a saved report reaches exactly the people the report shows", () => {
  test("people someone looks after who gave last year", async () => {
    const criteria: Criteria = {
      conditions: [
        { kind: "gave", period: { preset: "last_year" } },
        { kind: "owner", who: sarahId },
      ],
    }
    const id = await saveReport("Sarah's givers", criteria)
    expect(await reportShows(criteria)).toEqual(["Ana", "Cara"])
    expect(await mailingReaches(id)).toEqual(["Ana", "Cara"])
  })

  test("gave at least an amount in total last year", async () => {
    const criteria: Criteria = {
      conditions: [{ kind: "gave", period: { preset: "last_year" }, total: { op: "gte", amount: 100 } }],
    }
    const id = await saveReport("Gave 100 or more", criteria)
    expect(await reportShows(criteria)).toEqual(["Ana", "Ben"])
    expect(await mailingReaches(id)).toEqual(["Ana", "Ben"])
  })

  test("monthly givers who have stopped", async () => {
    const criteria: Criteria = {
      conditions: [{ kind: "gave", period: { preset: "last_year" } }, { kind: "monthly_missed" }],
    }
    const id = await saveReport("Stopped monthly", criteria)
    expect(await reportShows(criteria)).toEqual([])
    expect(await mailingReaches(id)).toEqual([])
  })

  test("'last year' means last year on the day of sending, not on the day the report was saved", async () => {
    const criteria: Criteria = { conditions: [{ kind: "gave", period: { preset: "last_year" } }] }
    const id = await saveReport("Gave last year (saved a year ago)", criteria, `${YEAR - 1}-06-01`)
    expect(await reportShows(criteria)).toEqual(["Ana", "Ben", "Cara"])
    expect(await mailingReaches(id)).toEqual(["Ana", "Ben", "Cara"])
  })

  test("a report Reports shows only as a fixed copy is not offered and is refused", async () => {
    // No `v2` conditions and not written by v1's builder or Scout: Reports shows the stored copy and never re-runs it.
    const row = (await must(
      "saved_reports",
      admin
        .from("saved_reports")
        .insert({
          organization_id: orgId,
          title: `${PREFIX} Fixed copy`,
          type: "CSV",
          query: "",
          content: "Name\nSomeone",
          created_by_user_id: sarahId,
          visibility: "shared",
          filter_criteria: { filters: [{ field: "state", operator: "is_exactly", value: "ND" }] },
        })
        .select("id")
        .single(),
    )) as { id: string }
    const live = await saveReport("Can be run again", { conditions: [{ kind: "gave", period: { preset: "last_year" } }] })
    const offered = await listRunnableReports(admin, orgId, sarahId)
    expect(offered.map((r) => r.id)).toContain(live)
    expect(offered.map((r) => r.id)).not.toContain(row.id)
    expect(await mailingReaches(row.id)).toBe("not_found")
  })

  test("a list from Donors is a group when it has conditions, and is not offered when it is everyone", async () => {
    const criteria: Criteria = { conditions: [{ kind: "gave", period: { preset: "last_year" } }] }
    const narrowed = await saveReport("List: gave last year", criteria, TODAY, ["email", "phone"])
    const everyone = await saveReport("List: everyone, with phone", { conditions: [] }, TODAY, ["email", "phone"])

    // Donors and Reports read the everyone list as everyone.
    expect(await reportShows({ conditions: [] })).toEqual(["Ana", "Ben", "Cara", "Dev"])

    const offered = (await listRunnableReports(admin, orgId, sarahId)).map((r) => r.id)
    expect(offered).toContain(narrowed)
    expect(offered).not.toContain(everyone)
    expect(await mailingReaches(narrowed)).toEqual(["Ana", "Ben", "Cara"])
    // A list's name never stands for the whole organisation: Mailings has its own "everyone" group.
    expect(await mailingReaches(everyone)).toBe("not_found")
  })

  test("another organisation's report is refused, and its people never join the group", async () => {
    const other = (await must(
      "organizations",
      admin
        .from("organizations")
        .insert({ name: OTHER_ORG, onboarding_completed_at: new Date().toISOString(), fiscal_year_start_month: 1 })
        .select("id")
        .single(),
    )) as { id: string }
    const donor = (await must(
      "donors",
      admin
        .from("donors")
        .insert({ org_id: other.id, donor_type: "individual", display_name: `${PREFIX} Outsider`, email: "zz23.outsider@example.test" })
        .select("id")
        .single(),
    )) as { id: string }
    await must("donations", admin.from("donations").insert({ org_id: other.id, donor_id: donor.id, amount: 900, date: `${YEAR - 1}-06-15` }))

    const criteria: Criteria = { conditions: [{ kind: "gave", period: { preset: "last_year" } }] }
    const mine = await saveReport("Everyone who gave last year", criteria)
    const theirs = (await must(
      "saved_reports",
      admin
        .from("saved_reports")
        .insert({
          organization_id: other.id,
          title: `${PREFIX} Theirs`,
          type: "CSV",
          query: "",
          content: null,
          created_by_user_id: null,
          visibility: "shared",
          filter_criteria: buildFilterCriteria({
            criteria,
            compiled: compile(criteria, CLOCK),
            rowCount: 0,
            summary: "",
            visibility: "shared",
            exportColumns: [...DEFAULT_EXPORT_COLUMNS],
          }),
        })
        .select("id")
        .single(),
    )) as { id: string }

    expect(await mailingReaches(theirs.id)).toBe("not_found")
    const reached = await loadCandidates(admin, orgId, { kind: "report", reportId: mine }, { today: TODAY, timeZone: "UTC", viewerId: sarahId, meterOn: false })
    expect(Array.isArray(reached) && reached.map((c) => c.donorId)).not.toContain(donor.id)
    expect(await mailingReaches(mine)).toEqual(["Ana", "Ben", "Cara"])
  })
})

type FieldKey = "notes" | "pledge" | "joined" | "church"
const FIELD_DEFS: Record<FieldKey, { key: string; label: string; type: string; options: string[] | null }> = {
  notes: { key: "zz25_notes", label: "Zz25 Notes", type: "text", options: null },
  pledge: { key: "zz25_pledge", label: "Zz25 Pledge", type: "number", options: null },
  joined: { key: "zz25_joined", label: "Zz25 Joined", type: "date", options: null },
  church: { key: "zz25_church", label: "Zz25 Church", type: "select", options: ["Grace", "Hope", "Calvary"] },
}
const ANSWERS: Record<string, Record<string, string>> = {
  Ana: { zz25_notes: "prayer", zz25_pledge: "$1,250", zz25_joined: "3/1/2024", zz25_church: "Grace" },
  Ben: { zz25_pledge: "500", zz25_joined: "2023-06-15", zz25_church: " hope " },
  Cara: {},
  Dev: { zz25_notes: "  ", zz25_church: "Calvary" },
}
const fields: Partial<Record<FieldKey, string>> = {}

async function insertFieldDef(def: { key: string; label: string; type: string; options: string[] | null }, order: number): Promise<string> {
  const row = (await must(
    "custom_field_definitions",
    admin
      .from("custom_field_definitions")
      .insert({ org_id: orgId, key: def.key, label: def.label, field_type: def.type, options: def.options, sort_order: order })
      .select("id")
      .single(),
  )) as { id: string }
  return row.id
}

function onField(key: FieldKey, t: FieldTest): Criteria {
  const fieldId = fields[key]
  if (!fieldId) throw new Error(`Field ${key} was not created`)
  return { conditions: [{ kind: "field", fieldId, test: t } as Condition] }
}

test.describe("group email to a saved report with a field condition reaches exactly the people Reports shows", () => {
  test.beforeAll(async () => {
    assertLocalStack()
    for (const [i, key] of (Object.keys(FIELD_DEFS) as FieldKey[]).entries()) fields[key] = await insertFieldDef(FIELD_DEFS[key], i)
    for (const [name, answers] of Object.entries(ANSWERS)) {
      await must("donors", admin.from("donors").update({ custom_fields: answers }).eq("id", people[name]).eq("org_id", orgId))
    }
  })

  const cases: Array<{ title: string; field: FieldKey; test: FieldTest; expected: string[] }> = [
    { title: "text contains", field: "notes", test: { type: "text", op: "contains", text: "PRAYER" }, expected: ["Ana"] },
    { title: "text is empty", field: "notes", test: { type: "any", op: "empty" }, expected: ["Ben", "Cara", "Dev"] },
    { title: "number at least", field: "pledge", test: { type: "number", op: "gte", value: 500 }, expected: ["Ana", "Ben"] },
    { title: "number between", field: "pledge", test: { type: "number", op: "between", value: 100, value2: 600 }, expected: ["Ben"] },
    { title: "date on or after", field: "joined", test: { type: "date", op: "on_or_after", date: "2024-01-01" }, expected: ["Ana"] },
    { title: "date is filled in", field: "joined", test: { type: "any", op: "filled" }, expected: ["Ana", "Ben"] },
    { title: "choice one of", field: "church", test: { type: "choice", op: "one_of", choices: ["Grace", "Hope"] }, expected: ["Ana", "Ben"] },
    { title: "choice not one of (people with no answer included)", field: "church", test: { type: "choice", op: "not_one_of", choices: ["Grace"] }, expected: ["Ben", "Cara", "Dev"] },
    { title: "choice is empty", field: "church", test: { type: "any", op: "empty" }, expected: ["Cara"] },
  ]

  for (const c of cases) {
    test(`field rule: ${c.title}`, async () => {
      const criteria = onField(c.field, c.test)
      const id = await saveReport(`Field ${c.title}`, criteria, TODAY, ["email"])
      expect(await reportShows(criteria)).toEqual(c.expected)
      expect(await mailingReaches(id)).toEqual(c.expected)
      expect((await listRunnableReports(admin, orgId, sarahId)).map((r) => r.id)).toContain(id)
    })
  }

  test("a report whose field is deleted reaches no one", async () => {
    const doomed = await insertFieldDef({ key: "zz25_doomed", label: "Zz25 Doomed", type: "text", options: null }, 9)
    await must("donors", admin.from("donors").update({ custom_fields: { ...ANSWERS.Ana, zz25_doomed: "yes" } }).eq("id", people.Ana).eq("org_id", orgId))
    const criteria: Criteria = { conditions: [{ kind: "field", fieldId: doomed, test: { type: "any", op: "filled" } } as Condition] }
    const id = await saveReport("Field that will be deleted", criteria, TODAY, ["email"])
    expect(await reportShows(criteria)).toEqual(["Ana"])
    expect(await mailingReaches(id)).toEqual(["Ana"])

    await must("custom_field_definitions", admin.from("custom_field_definitions").delete().eq("id", doomed).eq("org_id", orgId))
    // Never run without its condition: no one, and never everyone.
    expect(await reportShows(criteria)).toEqual([])
    expect(await mailingReaches(id)).toEqual([])
  })
})
