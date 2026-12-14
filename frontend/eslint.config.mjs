import nextCoreWebVitals from "eslint-config-next/core-web-vitals";
import nextTypescript from "eslint-config-next/typescript";

// Colour guard. Status colours and the AI gradient have names in
// app/globals.css (CLAUDE.md → "Named colours"), so a theme can change them in
// one place. Typing the palette class or the hex again would quietly undo that.
const NAMED_FAMILIES = ["emerald", "amber", "red", "blue", "teal"];
const GRADIENT_HEX = ["007A3F", "21E0D6"];

/**
 * `no-restricted-syntax` options that ban the gradient hex values and the
 * palette families that now have role names, in string and template literals.
 * `allow` lists families a file may still use; `allowHex` lets it keep the hex.
 */
function colourGuard({ allow = [], allowHex = false } = {}) {
  const families = NAMED_FAMILIES.filter((family) => !allow.includes(family));
  const patterns = [];
  if (!allowHex) {
    patterns.push({
      regex: `#(?:${GRADIENT_HEX.join("|")})`,
      flags: "i",
      message:
        "Use the named gradient colours (ai-start, ai-end, map-route) instead of the hex value. See CLAUDE.md → Named colours.",
    });
  }
  if (families.length > 0) {
    patterns.push({
      regex: `\\b(?:${families.join("|")})-(?:50|[1-9]00|950)\\b`,
      flags: "",
      message:
        "Use a named colour (success-*, ready-*, warning-*, danger-*, info-*, ai-*) instead of the Tailwind palette class. See CLAUDE.md → Named colours.",
    });
  }
  return [
    "error",
    ...patterns.flatMap(({ regex, flags, message }) => [
      { selector: `Literal[value=/${regex}/${flags}]`, message },
      { selector: `TemplateElement[value.raw=/${regex}/${flags}]`, message },
    ]),
  ];
}

// Kept as is until the screen that owns them is redesigned (CLAUDE.md lists
// why). Each file keeps only the families it uses today.
const KEPT_COLOURS = [
  // Health score colours and trend arrows.
  { files: ["lib/donor-score.ts", "components/donors/donor-health-score.tsx"], allow: ["emerald", "blue", "amber", "red"] },
  { files: ["components/chat/chat-health-score-card.tsx"], allow: ["emerald", "blue", "red"] },
  // Tag colours.
  { files: ["components/donors/donor-tags-card.tsx", "components/donors/donor-filters.tsx"], allow: ["red", "blue"] },
  // Audit-log action pills.
  { files: ["app/(app)/settings/settings-audit-log.tsx"], allow: ["emerald", "blue", "red", "amber"] },
  // Map pin ranges (saved in users' browsers).
  { files: ["components/views/donor-map-view.tsx"], allow: ["blue", "red"] },
  // Daily-insight icons.
  { files: ["components/daily-insights.tsx"], allow: ["emerald", "amber", "blue"] },
  // Amber and red that are not a status: trophy, pinned note, recording dot.
  { files: ["components/top-donors-widget.tsx", "components/donors/donor-notes-card.tsx"], allow: ["amber"] },
  { files: ["components/donations/voice-recorder.tsx"], allow: ["red"] },
  // Emails are rendered outside the app's CSS and carry the literal hex.
  { files: ["lib/email-templates.ts", "app/actions/team.ts", "app/api/team/invitations/route.ts"], allowHex: true },
  // The test that pins the named colours to their shipped values.
  { files: ["lib/theme/tokens.test.ts"], allowHex: true },
];

const config = [
  { ignores: [".next/**", "node_modules/**", "next-env.d.ts"] },
  ...nextCoreWebVitals,
  ...nextTypescript,
  {
    rules: {
      // Existing codebase predates lint enforcement; keep the gate on real
      // problems, not stylistic churn. Tighten incrementally in Phase 6.
      "@typescript-eslint/no-explicit-any": "off",
      "@typescript-eslint/no-unused-vars": [
        "warn",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
      "react/no-unescaped-entities": "off",
      // React-compiler-era rules: 70+ pre-existing hits that need careful,
      // behavior-aware fixes — tracked for Phase 6, warn until then.
      "react-hooks/set-state-in-effect": "warn",
      "react-hooks/refs": "warn",
      "react-hooks/immutability": "warn",
      "react-hooks/purity": "warn",
      "@typescript-eslint/no-this-alias": "warn",
      "no-restricted-syntax": colourGuard(),
    },
  },
  ...KEPT_COLOURS.map(({ files, ...options }) => ({
    files,
    rules: { "no-restricted-syntax": colourGuard(options) },
  })),
  // shadcn/ui primitives and the last-resort error page stay as shipped.
  {
    files: ["components/ui/**", "app/global-error.tsx"],
    rules: { "no-restricted-syntax": "off" },
  },
];

export default config;
