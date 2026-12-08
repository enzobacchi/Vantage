import { AuthFrame } from "@/components/v2/signed-out/auth-frame"

export default function AuthLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return <AuthFrame>{children}</AuthFrame>
}
