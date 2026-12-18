/** What a save says about QuickBooks: "sent", "waiting", or null when QuickBooks was not involved. */
export type AddressQuickBooks = "sent" | "waiting" | null

/** The toast after saving a donor in the v2 edit window. */
export function savedToast(quickbooks: AddressQuickBooks): string {
  if (quickbooks === "sent") return "Saved and sent to QuickBooks."
  if (quickbooks === "waiting") return "Saved. QuickBooks will get it on the next sync."
  return "Saved"
}
