import { config } from "dotenv"

// Per-worktree settings for the browser tests; the defaults are the single-checkout setup.
//   E2E_ORG_NAME  the sample organisation to test against (seed it with the same variable)
//   E2E_BASE_URL  where the app under test is served (the port picks the dev server's port)
// Read from the shell or frontend/.env.local (loaded here, since this file is imported before
// playwright.config.ts gets to load it). The shell wins.
config({ path: ".env.local", quiet: true })

export const SAMPLE_ORG_NAME = process.env.E2E_ORG_NAME || "Sample Outreach (Local)"
export const BASE_URL = process.env.E2E_BASE_URL || "http://localhost:3000"
