import { redirect } from "next/navigation"

import { getSessionContext } from "@/lib/auth"
import { shellUiOf } from "@/lib/org-features/shell-ui"
import { LayoutRoot } from "@/components/layout-root"
import { UiScope } from "@/components/v2/ui-scope"
import { ChatProvider } from "@/components/chat/chat-provider"

export default async function ChatRouteLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const userOrg = await getSessionContext()
  if (!userOrg) {
    redirect("/login?next=/chat")
  }
  const ui = shellUiOf(userOrg.features)
  // v2 has no full-page chat: Scout is the panel beside the page.
  if (ui === "v2") redirect("/dashboard?scout=open")
  return (
    <LayoutRoot>
      <UiScope ui={ui}>
        <ChatProvider>{children}</ChatProvider>
      </UiScope>
    </LayoutRoot>
  )
}
