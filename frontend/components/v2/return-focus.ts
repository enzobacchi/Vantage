"use client"

import * as React from "react"

/**
 * Gives focus back to whatever opened a window when it closes.
 *
 * Radix returns focus to a `DialogTrigger`. A window opened from state has no trigger, and Radix then
 * drops focus on the page body, so a keyboard user loses their place. Spread the result onto
 * `DialogContent`: it notes the focused element as the window opens and returns to it on close, when
 * that element is still on the page.
 */
export function useReturnFocus() {
  const opener = React.useRef<HTMLElement | null>(null)
  return React.useMemo(
    () => ({
      onOpenAutoFocus: () => {
        const active = document.activeElement
        opener.current = active instanceof HTMLElement && active !== document.body ? active : null
      },
      onCloseAutoFocus: (event: Event) => {
        const el = opener.current
        opener.current = null
        if (!el?.isConnected) return
        event.preventDefault()
        el.focus()
      },
    }),
    []
  )
}
