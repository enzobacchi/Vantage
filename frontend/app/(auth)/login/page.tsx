import { Suspense } from "react"
import { SignedOutSkeleton } from "@/components/v2/signed-out/signed-out-shell"
import { LoginForm } from "@/components/login-form"

export const dynamic = "force-dynamic"

export default function LoginPage() {
  return (
    <Suspense fallback={<SignedOutSkeleton />}>
      <LoginForm />
    </Suspense>
  )
}
