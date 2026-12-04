/** Postgres / PostgREST codes that mean the database change behind the Campaigns page is missing. */
const SETUP_CODES = new Set(["42703", "42883", "PGRST202", "PGRST204"])

export function isSetupError(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false
  const code = (error as { code?: unknown }).code
  return typeof code === "string" && SETUP_CODES.has(code)
}
