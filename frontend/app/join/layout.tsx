import { SignedOutShell } from "@/components/v2/signed-out/signed-out-shell"

export default function JoinLayout({ children }: { children: React.ReactNode }) {
  return <SignedOutShell>{children}</SignedOutShell>
}
