import type { ShellUi } from "@/lib/app-shell"

import { isFeatureEnabled, type ResolvedFeatures } from "./index"

/** The look for features already loaded (`getSessionContext().features`). Pure. */
export function shellUiOf(features: ResolvedFeatures): ShellUi {
  return features.experience_v2 ? "v2" : "v1"
}

/**
 * Which look the signed-in app wears for one org. Pass an org id derived from
 * the signed-in user (`getCurrentUserOrg()`), never one supplied by the client.
 * Any failure means "v1": the shipped interface is always the safe fallback.
 * Code that already has `getSessionContext()` uses `shellUiOf(ctx.features)`.
 */
export async function getShellUi(orgId: string): Promise<ShellUi> {
  try {
    return (await isFeatureEnabled(orgId, "experience_v2")) ? "v2" : "v1"
  } catch {
    return "v1"
  }
}
