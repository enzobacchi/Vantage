import { V2_MENU, viewHref, type V2MenuItem } from "@/lib/app-shell"

type Menu = typeof V2_MENU

/** The three screens that sit on the phone bar, in bar order. */
export const PHONE_BAR_IDS = ["home", "donors", "giving"] as const
export type PhoneBarId = (typeof PHONE_BAR_IDS)[number]
export type PhoneBarSlot = PhoneBarId | "more"

const isBarId = (id: string): id is PhoneBarId => (PHONE_BAR_IDS as readonly string[]).includes(id)

/** Where a menu item goes. The same rule as the sidebar's. */
export function menuHref(item: V2MenuItem): string {
  return item.view ? viewHref(item.view) : (item.href ?? "/dashboard")
}

/** The bar's three links, in bar order, from the top-level items of the main menu. An id the menu lacks is left out. */
export function barItems(menu: Menu = V2_MENU): V2MenuItem[] {
  const top = menu.main.flat()
  return PHONE_BAR_IDS.flatMap((id) => top.filter((item) => item.id === id))
}

/** Each parent followed by its children, without the `children` key. */
function flatten(items: readonly V2MenuItem[]): V2MenuItem[] {
  return items.flatMap((item) => {
    const { id, label, view, href } = item
    const copy: V2MenuItem = { id, label }
    if (view !== undefined) copy.view = view
    if (href !== undefined) copy.href = href
    return [copy, ...flatten(item.children ?? [])]
  })
}

/**
 * What the More sheet lists, as groups to draw with a rule between them: the
 * main menu (without the bar's three items, whose children stay) and then the
 * setup items. Empty groups are dropped.
 */
export function moreGroups(menu: Menu = V2_MENU): V2MenuItem[][] {
  const main = flatten(menu.main.flat()).filter((item) => !isBarId(item.id))
  return [main, flatten(menu.setup)].filter((group) => group.length > 0)
}

/** Which bar item is lit for the id the sidebar rule returned: itself, "more" when the More sheet lists it, otherwise null. */
export function phoneBarCurrent(activeId: string | null, menu: Menu = V2_MENU): PhoneBarSlot | null {
  if (activeId === null) return null
  if (isBarId(activeId)) return activeId
  return moreGroups(menu).some((group) => group.some((item) => item.id === activeId)) ? "more" : null
}
