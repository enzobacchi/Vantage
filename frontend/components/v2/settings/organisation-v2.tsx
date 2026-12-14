"use client"

import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { toast } from "sonner"

import { deleteOrganization, getOrganization, type OrganizationProfile } from "@/app/actions/settings"
import { saveOrganizationV2 } from "@/app/actions/settings-v2"
import { useAppShell } from "@/components/app-shell"
import { roleOf } from "@/lib/settings-v2/nav"
import { einProblem, ORG_NAME_MAX, orgNameProblem, PAGE_LINE, SAVED, TAX_WORDING_MAX, WHO_CAN } from "@/lib/settings-v2/words"
import { createBrowserSupabaseClient } from "@/lib/supabase/client"
import { cn } from "@/lib/utils"

import {
  BTN_DANGER,
  BTN_DANGER_TEXT,
  BTN_PRIMARY,
  BTN_SECONDARY,
  BTN_TEXT,
  ErrorLine,
  HELP,
  initialsOf,
  INPUT,
  LABEL,
  LINK_FOCUS,
  ListSkeleton,
  PAGE,
  PageHeader,
  PANEL,
  PROSE,
  SavedLine,
  Section,
  TEXTAREA,
  useInPlacePanel,
  useSavedLine,
  WhoCanLine,
} from "./shared"

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const

const LOAD_FAILED = "Couldn't load your organisation. Try again."
const SAVE_FAILED = "Couldn't save that. Try again."
const LOGO_TYPES = ["image/png", "image/jpeg", "image/webp"]
const LOGO_MAX_BYTES = 2 * 1024 * 1024
const TAX_WORDING_PLACEHOLDER =
  "No goods or services were provided in exchange for this contribution. Tax ID is provided for your records."
const DELETE_WARNING =
  "This will permanently delete {name} and all of its data: donors, donations, reports, tags, and everything else. Any subscription is cancelled, and team members who don't belong to another organisation lose their login. There is no way to recover this data, so export anything you need first."

/** The address as stored, without the `?v=` we add so a new picture shows at once. */
function bareUrl(url: string): string {
  return url.replace(/\?v=\d+$/, "")
}

function withVersion(url: string): string {
  return `${url}?v=${Date.now()}`
}

/** Settings → Organisation: logo, name, fiscal year, year-end statement details, and deleting it. */
export function OrganisationV2() {
  const { role: rawRole } = useAppShell()
  const owner = roleOf(rawRole) === "owner"
  const [org, setOrg] = React.useState<OrganizationProfile | null>(null)
  const [status, setStatus] = React.useState<"loading" | "failed" | "ready">("loading")
  const [attempt, setAttempt] = React.useState(0)

  React.useEffect(() => {
    let live = true
    getOrganization()
      .then((result) => {
        if (!live) return
        setOrg(result)
        setStatus(result ? "ready" : "failed")
      })
      .catch(() => {
        if (live) setStatus("failed")
      })
    return () => {
      live = false
    }
  }, [attempt])

  function retry() {
    setStatus("loading")
    setAttempt((n) => n + 1)
  }

  return (
    <div className={PAGE} data-testid="settings-organisation">
      <PageHeader title="Organisation" line={PAGE_LINE.organization} />
      {status === "loading" && <ListSkeleton rows={4} label="Loading your organisation" />}
      {status === "failed" && (
        <div className="flex flex-col items-start gap-3">
          <ErrorLine>{LOAD_FAILED}</ErrorLine>
          <button type="button" className={BTN_SECONDARY} onClick={retry}>
            Try again
          </button>
        </div>
      )}
      {status === "ready" && org && (owner ? <OwnerBody org={org} /> : <ReadOnlyBody org={org} />)}
    </div>
  )
}

function LogoSquare({ url, name }: { url: string; name: string }) {
  return url ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={url} alt="Logo" className="size-16 shrink-0 rounded-xl border border-border bg-background object-contain" />
  ) : (
    <span
      aria-hidden
      className="inline-flex size-16 shrink-0 items-center justify-center rounded-xl bg-indigo-soft text-xl font-semibold text-indigo-text"
    >
      {initialsOf(name, "")}
    </span>
  )
}

function ReadOnlyBody({ org }: { org: OrganizationProfile }) {
  const name = org.name ?? ""
  const month = MONTHS[(org.fiscal_year_start_month || 1) - 1] ?? MONTHS[0]
  const rows: { label: string; value: string }[] = [
    { label: "Name", value: name || "Not set" },
    { label: "Fiscal year starts in", value: month },
    { label: "Tax ID", value: org.tax_id?.trim() || "Not set" },
    { label: "Tax wording", value: org.legal_501c3_wording?.trim() || "Not set" },
  ]
  return (
    <>
      <WhoCanLine>{WHO_CAN.owners}</WhoCanLine>
      <LogoSquare url={org.logo_url ?? ""} name={name} />
      <dl className="m-0 flex max-w-[560px] flex-col">
        {rows.map((row) => (
          <div key={row.label} className="flex flex-col gap-1 border-t border-border py-4 first:border-t-0 first:pt-0">
            <dt className={LABEL}>{row.label}</dt>
            <dd className={cn(PROSE, "whitespace-pre-wrap")}>{row.value}</dd>
          </div>
        ))}
      </dl>
    </>
  )
}

type FieldError = { field: "name" | "tax" | "form"; text: string }

function OwnerBody({ org }: { org: OrganizationProfile }) {
  const router = useRouter()
  const [storedName, setStoredName] = React.useState(org.name ?? "")
  const [name, setName] = React.useState(org.name ?? "")
  const [month, setMonth] = React.useState(org.fiscal_year_start_month || 1)
  const [taxId, setTaxId] = React.useState(org.tax_id ?? "")
  const [wording, setWording] = React.useState(org.legal_501c3_wording ?? "")
  const [saving, setSaving] = React.useState(false)
  const [error, setError] = React.useState<FieldError | null>(null)
  const saved = useSavedLine()

  const [logoUrl, setLogoUrl] = React.useState(org.logo_url ?? "")
  const [logoBusy, setLogoBusy] = React.useState(false)
  const [logoError, setLogoError] = React.useState<string | null>(null)
  const [undoUrl, setUndoUrl] = React.useState<string | null>(null)
  const logoSaved = useSavedLine()
  const fileInput = React.useRef<HTMLInputElement | null>(null)

  async function save(event: React.FormEvent) {
    event.preventDefault()
    const nameProblem = orgNameProblem(name)
    if (nameProblem) return setError({ field: "name", text: nameProblem })
    const taxProblem = einProblem(taxId)
    if (taxProblem) return setError({ field: "tax", text: taxProblem })
    setSaving(true)
    setError(null)
    saved.clear()
    try {
      const result = await saveOrganizationV2({
        name: name.trim(),
        fiscal_year_start_month: month,
        tax_id: taxId.trim(),
        legal_501c3_wording: wording.trim(),
      })
      if (result.ok) {
        setName(name.trim())
        setStoredName(name.trim())
        saved.show(SAVED)
        router.refresh()
      } else {
        setError({ field: result.error.includes("name") ? "name" : result.error.includes("tax ID") ? "tax" : "form", text: result.error })
      }
    } catch {
      setError({ field: "form", text: SAVE_FAILED })
    } finally {
      setSaving(false)
    }
  }

  async function upload(event: React.ChangeEvent<HTMLInputElement>) {
    const input = event.target
    const file = input.files?.[0]
    input.value = ""
    if (!file) return
    setLogoError(null)
    if (!LOGO_TYPES.includes(file.type)) return setLogoError("Use a PNG, JPEG or WebP picture.")
    if (file.size > LOGO_MAX_BYTES) return setLogoError("That picture is over 2 MB. Choose a smaller one.")
    setLogoBusy(true)
    logoSaved.clear()
    setUndoUrl(null)
    try {
      const body = new FormData()
      body.append("file", file)
      const res = await fetch("/api/organization/logo", { method: "POST", body })
      const data = (await res.json().catch(() => ({}))) as { url?: string }
      if (!res.ok || !data.url) throw new Error("upload failed")
      setLogoUrl(withVersion(bareUrl(data.url)))
      logoSaved.show("Logo saved.")
      router.refresh()
    } catch {
      setLogoError("Couldn't upload the logo. Try again.")
    } finally {
      setLogoBusy(false)
    }
  }

  async function removeLogo() {
    const previous = bareUrl(logoUrl)
    setLogoBusy(true)
    setLogoError(null)
    logoSaved.clear()
    try {
      const result = await saveOrganizationV2({ logo_url: "" })
      if (!result.ok) throw new Error(result.error)
      setLogoUrl("")
      setUndoUrl(previous)
      logoSaved.show("Logo removed.", true)
      router.refresh()
    } catch {
      setLogoError("Couldn't remove the logo. Try again.")
    } finally {
      setLogoBusy(false)
    }
  }

  async function undoRemove() {
    if (!undoUrl) return
    setLogoBusy(true)
    setLogoError(null)
    try {
      const result = await saveOrganizationV2({ logo_url: undoUrl })
      if (!result.ok) throw new Error(result.error)
      setLogoUrl(withVersion(undoUrl))
      setUndoUrl(null)
      logoSaved.show("Logo saved.")
      router.refresh()
    } catch {
      setLogoError("Couldn't put the logo back. Try again.")
    } finally {
      setLogoBusy(false)
    }
  }

  const nameError = error?.field === "name" ? error.text : null
  const taxError = error?.field === "tax" ? error.text : null

  return (
    <>
      <Section id="org-logo">
        <div className="flex flex-wrap items-center gap-4">
          <LogoSquare url={logoUrl} name={name || storedName} />
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileInput}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="hidden"
              tabIndex={-1}
              aria-label="Logo file"
              onChange={upload}
            />
            <button type="button" className={BTN_SECONDARY} disabled={logoBusy} onClick={() => fileInput.current?.click()}>
              {logoBusy ? "Working…" : "Upload a logo"}
            </button>
            {logoUrl && (
              <button type="button" className={BTN_TEXT} disabled={logoBusy} onClick={removeLogo}>
                Remove
              </button>
            )}
          </div>
        </div>
        <p className={HELP}>PNG, JPEG or WebP, up to 2 MB. It saves as soon as you choose it.</p>
        {logoError && <ErrorLine>{logoError}</ErrorLine>}
        <SavedLine text={logoSaved.saved}>
          {undoUrl && (
            <button type="button" className={BTN_TEXT} disabled={logoBusy} onClick={undoRemove}>
              Undo
            </button>
          )}
        </SavedLine>
      </Section>

      <form onSubmit={save} className="flex max-w-[560px] flex-col gap-6" noValidate>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="org-name" className={LABEL}>
            Name
          </label>
          <input
            id="org-name"
            className={cn(INPUT, "text-base")}
            value={name}
            maxLength={ORG_NAME_MAX}
            required
            autoComplete="organization"
            aria-invalid={nameError ? true : undefined}
            aria-describedby={nameError ? "org-name-error" : undefined}
            onChange={(e) => setName(e.target.value)}
          />
          {nameError && <ErrorLine id="org-name-error">{nameError}</ErrorLine>}
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="org-fiscal" className={LABEL}>
            Fiscal year starts in
          </label>
          <select
            id="org-fiscal"
            className={cn(INPUT, "text-base sm:max-w-[260px]")}
            value={month}
            aria-describedby="org-fiscal-help"
            onChange={(e) => setMonth(Number(e.target.value))}
          >
            {MONTHS.map((label, i) => (
              <option key={label} value={i + 1}>
                {label}
              </option>
            ))}
          </select>
          <p id="org-fiscal-help" className={HELP}>
            Giving totals and &lsquo;this year&rsquo; on Home follow this.
          </p>
        </div>

        <Section id="org-statements" title="On your year-end statements">
          <p className={HELP}>Kept for your year-end statements.</p>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="org-tax-id" className={LABEL}>
              Tax ID
            </label>
            <input
              id="org-tax-id"
              className={cn(INPUT, "text-base sm:max-w-[260px]")}
              value={taxId}
              placeholder="12-3456789"
              autoComplete="off"
              aria-invalid={taxError ? true : undefined}
              aria-describedby={taxError ? "org-tax-error" : undefined}
              onChange={(e) => setTaxId(e.target.value)}
            />
            {taxError && <ErrorLine id="org-tax-error">{taxError}</ErrorLine>}
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="org-wording" className={LABEL}>
              Tax wording
            </label>
            <textarea
              id="org-wording"
              className={cn(TEXTAREA, "text-base")}
              value={wording}
              maxLength={TAX_WORDING_MAX}
              rows={4}
              placeholder={TAX_WORDING_PLACEHOLDER}
              onChange={(e) => setWording(e.target.value)}
            />
          </div>
        </Section>

        {error?.field === "form" && <ErrorLine>{error.text}</ErrorLine>}
        <div className="flex flex-wrap items-center gap-4">
          <button type="submit" className={BTN_PRIMARY} disabled={saving}>
            {saving ? "Saving…" : "Save"}
          </button>
          <SavedLine text={saved.saved} />
        </div>
      </form>

      <DeleteSection storedName={storedName} />
    </>
  )
}

function DeleteSection({ storedName }: { storedName: string }) {
  const router = useRouter()
  const [open, setOpen] = React.useState(false)
  const [typed, setTyped] = React.useState("")
  const [deleting, setDeleting] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)

  const onClose = React.useCallback(() => {
    setOpen(false)
    setTyped("")
    setError(null)
  }, [])
  const { attach: panelAttach, close: panelClose, onKeyDown: panelKeyDown } = useInPlacePanel(open, onClose)
  const matches = typed.trim() !== "" && typed.trim() === storedName.trim()

  async function remove() {
    if (!matches || deleting) return
    setDeleting(true)
    setError(null)
    try {
      const result = await deleteOrganization()
      if (result.error) {
        setError(result.error)
        setDeleting(false)
        return
      }
      if (result.warning) toast.warning("Organisation deleted", { description: result.warning })
      else toast.success("Organisation deleted")
      await createBrowserSupabaseClient().auth.signOut()
      router.push("/login")
      router.refresh()
    } catch {
      setError("Couldn't delete the organisation. Try again.")
      setDeleting(false)
    }
  }

  return (
    <section className="flex flex-col items-start gap-4 border-t border-border pt-6">
      <button type="button" className={BTN_DANGER_TEXT} aria-expanded={open} onClick={() => setOpen(true)}>
        Delete this organisation
      </button>
      {open && (
        <div ref={panelAttach} onKeyDown={panelKeyDown} role="group" aria-label="Delete this organisation" className={cn(PANEL, "w-full max-w-[560px]")}>
          <p className={PROSE}>{DELETE_WARNING.replace("{name}", storedName.trim() || "this organisation")}</p>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="org-delete-confirm" className={LABEL}>
              Type the organisation&apos;s name to confirm
            </label>
            <input
              id="org-delete-confirm"
              className={cn(INPUT, "text-base")}
              value={typed}
              autoComplete="off"
              disabled={deleting}
              onChange={(e) => setTyped(e.target.value)}
            />
          </div>
          <Link href="/settings?tab=integrations" className={cn(LINK_FOCUS, "w-fit font-semibold text-indigo-text underline-offset-4 hover:underline")}>
            Export your data first
          </Link>
          {error && <ErrorLine>{error}</ErrorLine>}
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" className={BTN_DANGER} disabled={!matches || deleting} onClick={remove}>
              {deleting ? "Deleting…" : "Delete everything"}
            </button>
            <button type="button" className={BTN_SECONDARY} disabled={deleting} onClick={panelClose}>
              Cancel
            </button>
          </div>
        </div>
      )}
    </section>
  )
}
