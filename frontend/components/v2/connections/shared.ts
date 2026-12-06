import { BTN_TEXT } from "@/components/v2/home/home-utils"

/** Something fetched in the browser: still loading, failed, or here. */
export type Loadable<T> = { phase: "loading" } | { phase: "error" } | { phase: "ready"; value: T }

/** The one filled button the page may show, chosen once in `connections-v2.tsx`. */
export type PrimaryAction = "reconnect-quickbooks" | "connect-quickbooks" | null

export type PanelId = "quickbooks" | "gmail"

/** A text button in the error colour (Disconnect). */
export const BTN_TEXT_RED = BTN_TEXT.replace("text-indigo-text", "text-red")

export const QB_AUTH_HREF = "/api/quickbooks/auth"
export const GMAIL_AUTH_HREF = "/api/gmail/auth"
export const BILLING_HREF = "/settings?tab=billing"
/** The same address v1 uses for "Contact us" at the top plan. */
export const CONTACT_HREF = "mailto:efbacchiocchi@gmail.com?subject=Vantage%20Enterprise%20inquiry"
