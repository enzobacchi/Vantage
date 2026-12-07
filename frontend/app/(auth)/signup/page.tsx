import { Suspense } from "react"
import { SignedOutSkeleton } from "@/components/v2/signed-out/signed-out-shell"
import { SignupForm } from "@/components/signup-form"

export default function SignupPage() {
  return (
    <Suspense fallback={<SignedOutSkeleton />}>
      <SignupForm />
    </Suspense>
  )
}
