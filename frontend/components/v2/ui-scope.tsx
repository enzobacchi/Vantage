"use client"

import * as React from "react"

import type { ShellUi } from "@/lib/app-shell"

/**
 * Scopes Experience v2 to the signed-in app. With "v1" it renders nothing of
 * its own. With "v2" it wraps the children in a `display: contents` element
 * carrying `data-ui="v2"` and marks <html> too, so portals (dialogs, menus,
 * toasts) follow; the mark is removed when the scope unmounts.
 */
export function UiScope({ ui, children }: { ui: ShellUi; children: React.ReactNode }) {
  React.useLayoutEffect(() => {
    if (ui !== "v2") return
    const root = document.documentElement
    root.dataset.ui = "v2"
    return () => {
      delete root.dataset.ui
    }
  }, [ui])

  if (ui === "v1") return <>{children}</>
  return (
    <div data-ui="v2" className="contents">
      {children}
    </div>
  )
}
