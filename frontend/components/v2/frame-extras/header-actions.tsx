"use client"

import { MessageCircle } from "lucide-react"
import type { ReactNode } from "react"

import { cn } from "@/lib/utils"

import { useAppShell } from "@/components/app-shell"
import { useChatOverlay } from "@/components/chat/chat-provider"
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip"
import { ScoutLiveDot } from "@/components/v2/scout-dot"
import { useScoutIfMounted } from "@/components/v2/scout/scout-session"

const BUTTON_CLASS =
  "inline-flex h-11 min-w-11 cursor-pointer items-center justify-center gap-2 rounded-xl px-3 text-sm font-semibold text-ink-2 transition-colors duration-150 ease-out hover:bg-surface-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo motion-reduce:transition-none"

function HeaderButton({
  label,
  tip,
  onClick,
  testId,
  shortcuts,
  pressed,
  children,
}: {
  label: string
  tip: string
  onClick: () => void
  testId: string
  shortcuts?: string
  pressed?: boolean
  children: ReactNode
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          onClick={onClick}
          aria-label={label}
          aria-keyshortcuts={shortcuts}
          aria-pressed={pressed}
          data-testid={testId}
          className={cn(BUTTON_CLASS, pressed && "bg-indigo-soft text-indigo-text hover:bg-indigo-soft hover:text-indigo-text")}
        >
          {children}
          <span className="hidden lg:inline">{label}</span>
        </button>
      </TooltipTrigger>
      <TooltipContent side="bottom">{tip}</TooltipContent>
    </Tooltip>
  )
}

/** Ask Scout and Feedback, to the right of the capture bar. From 768px up; icon only below 1024px. */
export function HeaderActions() {
  const chat = useChatOverlay()
  const shell = useAppShell()
  const scout = useScoutIfMounted()
  return (
    <TooltipProvider delayDuration={300}>
      <div data-slot="header-actions" className="hidden shrink-0 items-center gap-1 md:flex">
        <HeaderButton
          label="Ask Scout"
          tip={chat.isOpen ? "Close Scout ⌘J" : "Ask Scout ⌘J"}
          onClick={chat.toggle}
          testId="header-ask-scout"
          shortcuts="Meta+J Control+J"
          pressed={chat.isOpen}
        >
          {/* Circles only while Scout is working with the panel closed (and no quick answer showing it). */}
          <ScoutLiveDot thinking={!!scout?.working && !chat.isOpen && !scout.quick} />
        </HeaderButton>
        <HeaderButton label="Feedback" tip="Feedback" onClick={shell.openFeedback} testId="header-feedback">
          <MessageCircle size={18} strokeWidth={1.75} aria-hidden="true" />
        </HeaderButton>
      </div>
    </TooltipProvider>
  )
}
