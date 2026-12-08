/**
 * Features that can be switched on per organisation (design-partner rollout).
 *
 * Rollout path for a feature:
 *   1. add it here with `onForEveryone: false`  → off for everyone
 *   2. switch it on for named partner orgs      → rows in `org_features`
 *   3. set `onForEveryone: true`                → on for everyone
 *   4. delete the entry and its checks          → it is just part of the product
 *
 * `onForNewOrgs: true` switches a feature on for every organisation made from
 * now on (a row written when the organisation is made, see
 * `startNewOrgFeatures`), without touching organisations that already exist.
 *
 * Global, environment-level switches (email, transcription) stay in
 * `lib/features.ts`; this file is only for per-organisation rollout.
 */
export const ORG_FEATURES = {
  touchpoint_meter: {
    label: "Touchpoint meter",
    description: "Per-donor meter that fills with touchpoints and shows who is ready for an ask.",
    onForEveryone: false,
    onForNewOrgs: true,
  },
  quick_log: {
    label: "Quick log",
    description: "Log a touchpoint in a couple of taps, or by typing or speaking a sentence.",
    onForEveryone: false,
    onForNewOrgs: true,
  },
  giving_pacing: {
    label: "Giving pacing",
    description: "Year-over-year pacing and key giving metrics on Home.",
    onForEveryone: false,
    onForNewOrgs: true,
  },
  experience_v2: {
    label: "Experience v2",
    description: "The new look, menu and capture bar.",
    onForEveryone: false,
    onForNewOrgs: true,
  },
  capture_voice: {
    label: "Voice in Capture",
    description: "Speak a note into Capture (v2 only). The recording goes to OpenAI to be written down.",
    onForEveryone: false,
    onForNewOrgs: true,
  },
} as const satisfies Record<
  string,
  { label: string; description: string; onForEveryone: boolean; onForNewOrgs: boolean }
>

export type OrgFeatureKey = keyof typeof ORG_FEATURES

export const ORG_FEATURE_KEYS = Object.keys(ORG_FEATURES) as OrgFeatureKey[]

export function isOrgFeatureKey(key: string): key is OrgFeatureKey {
  return Object.prototype.hasOwnProperty.call(ORG_FEATURES, key)
}
