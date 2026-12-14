import type { SessionContext } from "@/lib/auth"
import { captureVoiceOn } from "@/lib/capture/test-stand-in"

/**
 * What the frame around every signed-in screen shows from the start, worked out by the layout
 * from the one session lookup it already does. The frame used to ask for each with a server call
 * on mount, and the browser sends server calls one at a time, so every screen's own loader
 * waited behind them (speed release 2, step 2). Server-only. Plain data, passed as props.
 */
export type ShellSession = {
  org: { name: string | null; logo_url: string | null }
  /** `quick_log` is on: show "Log a touchpoint". The kinds load when the window first opens. */
  quickLog: { enabled: boolean }
  /** Capture may offer the microphone (the browser still checks it can record). */
  captureVoice: boolean
  /** The signed-in person's role here (owner, admin or member), for what the frame shows them. */
  role: string
}

export function shellSessionOf(ctx: SessionContext, testHeader: string | null): ShellSession {
  return {
    org: { name: ctx.orgName, logo_url: ctx.orgLogoUrl },
    quickLog: { enabled: ctx.features.quick_log },
    captureVoice: captureVoiceOn(ctx.features, testHeader),
    role: ctx.role,
  }
}
