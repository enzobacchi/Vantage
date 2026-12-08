import Link from "next/link"

import {
  PRIMARY_BUTTON,
  SignedOutShell,
  SignedOutTitle,
} from "@/components/v2/signed-out/signed-out-shell"

export default function NotFound() {
  return (
    <SignedOutShell>
      <SignedOutTitle title="We couldn't find that page">It may have moved, or the link may be old.</SignedOutTitle>
      <Link href="/dashboard" className={PRIMARY_BUTTON}>
        Go to Vantage
      </Link>
    </SignedOutShell>
  )
}
