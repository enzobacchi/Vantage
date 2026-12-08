"use client"

import { usePathname } from "next/navigation"

import { SignedOutShell } from "./signed-out-shell"

/** The (auth) pages' frame: the sign-up card is wider than the rest. */
export function AuthFrame({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()
  return <SignedOutShell wide={pathname === "/signup"}>{children}</SignedOutShell>
}
