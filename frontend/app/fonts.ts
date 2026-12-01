import { Lora, Plus_Jakarta_Sans } from "next/font/google"

/**
 * Experience v2 typefaces (design-system/vantage/MASTER.md). Only used through the v2 scope in globals.css.
 * No `weight`: each loads as one variable file. No preload: v1 organisations never download them.
 */
export const jakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  variable: "--font-jakarta",
  display: "swap",
  preload: false,
})

export const lora = Lora({
  subsets: ["latin"],
  style: ["normal", "italic"],
  variable: "--font-lora",
  display: "swap",
  preload: false,
})
