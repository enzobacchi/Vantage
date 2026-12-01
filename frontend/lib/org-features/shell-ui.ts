import type { ShellUi } from "@/lib/app-shell"

import { isFeatureEnabled } from "./index"

/**
 * Which look the signed-in app wears for one org. Pass an org id derived from
 * the signed-in user (`getCurrentUserOrg()`), never one supplied by the client.
 * Any failure means "v1": the shipped interface is always the safe fallback.
 */
export async function getShellUi(orgId: string): Promise<ShellUi> {
  try {
    return (await isFeatureEnabled(orgId, "experience_v2")) ? "v2" : "v1"
  } catch {
    return "v1"
  }
}
