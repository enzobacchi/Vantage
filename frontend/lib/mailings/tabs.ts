/**
 * The tabs of the Mailings screen, in the order they are shown. Pure.
 * Group emails is the page as it always was; the others are added beside it.
 */

export type MailingsTab = "emails" | "statements" | "templates"

export const MAILINGS_TABS: readonly { key: MailingsTab; label: string }[] = [
  { key: "emails", label: "Group emails" },
  { key: "statements", label: "Year-end statements" },
  { key: "templates", label: "Templates" },
]

/** The tab a word in the address means ("?tab=templates"), or null for anything else. */
export function mailingsTabOf(word: string | null | undefined): MailingsTab | null {
  return MAILINGS_TABS.find((t) => t.key === word)?.key ?? null
}

/** The address that opens Mailings on a tab. */
export const mailingsTabHref = (tab: MailingsTab): string =>
  tab === "emails" ? "/dashboard/mailings" : `/dashboard/mailings?tab=${tab}`
