import { BTN_SECONDARY, BTN_TEXT } from "@/components/v2/home/home-utils"

/** A text button in the error colour (Cancel plan). */
export const BTN_TEXT_RED = BTN_TEXT.replace("text-indigo-text", "text-red")

/** The red outlined button v2 uses to confirm something that ends (as in tasks/delete-confirm.tsx). */
export const BTN_DANGER = BTN_SECONDARY.replace("border-border-strong", "border-red").replace("text-ink", "text-red")

export const SECTION = "flex flex-col gap-4"
export const H2 = "m-0 text-xl leading-7 font-bold"
export const ROW = "border-t border-border py-4 first:border-t-0 first:pt-0"
