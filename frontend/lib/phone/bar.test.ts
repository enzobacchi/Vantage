import { describe, expect, it } from "vitest"

import { v2ActiveItem, V2_MENU, type V2MenuItem } from "@/lib/app-shell"

import { barItems, menuHref, moreGroups, PHONE_BAR_IDS, phoneBarCurrent } from "./bar"

type Menu = typeof V2_MENU

const flatten = (items: readonly V2MenuItem[]): V2MenuItem[] =>
  items.flatMap((item) => [item, ...flatten(item.children ?? [])])

const labels = (groups: V2MenuItem[][]) => groups.map((group) => group.map((item) => item.label))

describe("barItems", () => {
  it("is Home, Donors, Giving in bar order", () => {
    const items = barItems()
    expect(items.map((item) => item.id)).toEqual(["home", "donors", "giving"])
    expect(items.map((item) => item.label)).toEqual(["Home", "Donors", "Giving"])
    expect(PHONE_BAR_IDS).toEqual(["home", "donors", "giving"])
  })

  it("leaves out an id the menu does not have", () => {
    const menu: Menu = {
      main: [[{ id: "home", label: "Home", view: "dashboard" }], [{ id: "donors", label: "Donors", view: "donor-crm" }]],
      setup: [],
    }
    expect(barItems(menu).map((item) => item.id)).toEqual(["home", "donors"])
  })
})

describe("menuHref", () => {
  it.each([
    ["home", "/dashboard"],
    ["donors", "/dashboard?view=donor-crm"],
    ["giving", "/dashboard?view=donations"],
  ])("%s goes to %s", (id, href) => {
    const item = barItems().find((candidate) => candidate.id === id)!
    expect(menuHref(item)).toBe(href)
  })

  it("falls back to the dashboard", () => {
    expect(menuHref({ id: "x", label: "X" })).toBe("/dashboard")
  })
})

describe("moreGroups", () => {
  it("lists everything the bar does not, parents before children", () => {
    expect(labels(moreGroups())).toEqual([
      ["Tasks", "Major gifts", "Log a gift", "Grants", "Campaigns", "Mailings", "Reports"],
      ["Connections", "Settings"],
    ])
  })

  it("returns items without a children key", () => {
    for (const item of moreGroups().flat()) expect(item).not.toHaveProperty("children")
  })

  it("places a new top-level item in menu order and lights More for it", () => {
    const menu: Menu = {
      main: [
        [{ id: "home", label: "Home", view: "dashboard" }],
        [{ id: "grants", label: "Grants", href: "/dashboard/grants" }],
      ],
      setup: [{ id: "settings", label: "Settings", href: "/settings" }],
    }
    expect(labels(moreGroups(menu))).toEqual([["Grants"], ["Settings"]])
    expect(phoneBarCurrent("grants", menu)).toBe("more")
  })

  it("drops an empty group", () => {
    const menu: Menu = {
      main: [[{ id: "grants", label: "Grants", href: "/dashboard/grants" }]],
      setup: [],
    }
    expect(labels(moreGroups(menu))).toEqual([["Grants"]])
  })

  it("is empty when every item is on the bar", () => {
    const menu: Menu = {
      main: [
        [{ id: "home", label: "Home", view: "dashboard" }],
        [{ id: "donors", label: "Donors", view: "donor-crm" }],
        [{ id: "giving", label: "Giving", view: "donations" }],
      ],
      setup: [],
    }
    expect(moreGroups(menu)).toEqual([])
  })
})

describe("phoneBarCurrent", () => {
  const everyItem = flatten([...V2_MENU.main.flat(), ...V2_MENU.setup])

  it("lights the bar item or More for every menu address, never nothing", () => {
    for (const item of everyItem) {
      const [pathname, query = ""] = menuHref(item).split("?")
      const slot = phoneBarCurrent(v2ActiveItem(pathname, query))
      const onBar = (PHONE_BAR_IDS as readonly string[]).includes(item.id)
      expect(slot, item.id).toBe(onBar ? item.id : "more")
    }
  })

  it("lights More for exactly the items More lists", () => {
    const lit = everyItem.filter((item) => phoneBarCurrent(item.id) === "more").map((item) => item.id)
    expect(lit).toEqual(moreGroups().flat().map((item) => item.id))
  })

  it("is null for no id or an unknown one", () => {
    expect(phoneBarCurrent(null)).toBeNull()
    expect(phoneBarCurrent("something-unknown")).toBeNull()
  })

  it.each([
    ["/dashboard/routes", ""],
    ["/dashboard", "view=settings"],
    ["/chat", ""],
  ])("is null where the sidebar marks nothing: %s %s", (pathname, search) => {
    expect(phoneBarCurrent(v2ActiveItem(pathname, search))).toBeNull()
  })

  it.each([
    ["/dashboard", "view=donor-map"],
    ["/dashboard/donors/abc", ""],
  ])("lights Donors for %s %s", (pathname, search) => {
    expect(phoneBarCurrent(v2ActiveItem(pathname, search))).toBe("donors")
  })
})
