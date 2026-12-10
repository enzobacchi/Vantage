"use client"

import * as React from "react"
import Link from "next/link"

import { createApiKey, revokeApiKey } from "@/app/actions/api-keys"
import { getApiKeysV2, type ApiKeysV2 as ApiKeysResult, type ApiKeyV2 } from "@/app/actions/settings-v2"
import { API_KEYS_MAX, keyMadeLine, lastUsedLine, PAGE_LINE } from "@/lib/settings-v2/words"
import { cn } from "@/lib/utils"

import {
  BTN_DANGER,
  BTN_DANGER_TEXT,
  BTN_PRIMARY,
  BTN_SECONDARY,
  ErrorLine,
  HELP,
  INPUT,
  LABEL,
  LINK_FOCUS,
  ListSkeleton,
  PAGE,
  PageHeader,
  PANEL,
  PROSE,
  ROW,
  SavedLine,
  Section,
  useInPlacePanel,
  useSavedLine,
} from "./shared"

const LOAD_FAILED = "Couldn't load your keys. Try again."
const CREATE_FAILED = "Couldn't create the key. Try again."
const REVOKE_FAILED = "Couldn't revoke the key. Try again."
const NO_ACCESS = "API keys come with the Growth plan and above."
const AT_LIMIT = `You have ${API_KEYS_MAX} keys. Revoke one to make another.`
const COPY_NOW = "Copy it now. You won't be able to see it again."
const REVOKE_WARNING = "Software using this key stops working straight away."

/** Settings → API keys (owners and admins): make a key, see the ones in use, revoke one. */
export function ApiKeysV2() {
  const [status, setStatus] = React.useState<"loading" | "failed" | "ready">("loading")
  const [access, setAccess] = React.useState(false)
  const [keys, setKeys] = React.useState<ApiKeyV2[]>([])
  const [attempt, setAttempt] = React.useState(0)
  const [now] = React.useState(() => new Date())
  const [panel, setPanel] = React.useState<"closed" | "form" | "created">("closed")
  const createButton = React.useRef<HTMLButtonElement | null>(null)
  const revoked = useSavedLine()

  const apply = React.useCallback((result: ApiKeysResult) => {
    if (!result.ok) return setStatus("failed")
    setAccess(result.access)
    setKeys(result.keys)
    setStatus("ready")
  }, [])

  React.useEffect(() => {
    let live = true
    getApiKeysV2()
      .then((result) => live && apply(result))
      .catch(() => live && setStatus("failed"))
    return () => {
      live = false
    }
  }, [attempt, apply])

  function retry() {
    setStatus("loading")
    setAttempt((n) => n + 1)
  }

  function reload() {
    getApiKeysV2().then(apply).catch(() => setStatus("failed"))
  }

  const full = keys.length >= API_KEYS_MAX
  const canCreate = status === "ready" && access

  return (
    <div className={PAGE} data-testid="settings-api-keys">
      <PageHeader
        title="API keys"
        line={
          <>
            {PAGE_LINE.apiKeys}{" "}
            <Link href="/docs/api" className={cn(LINK_FOCUS, "font-semibold text-indigo-text underline-offset-4 hover:underline")}>
              How the API works
            </Link>
          </>
        }
      >
        {canCreate &&
          panel === "closed" &&
          (full ? (
            <p className="m-0 text-ink-2">{AT_LIMIT}</p>
          ) : (
            <button ref={createButton} type="button" className={BTN_PRIMARY} onClick={() => setPanel("form")}>
              Create a key
            </button>
          ))}
      </PageHeader>

      {status === "loading" && <ListSkeleton rows={3} label="Loading your keys" />}
      {status === "failed" && (
        <div className="flex flex-col items-start gap-3">
          <ErrorLine>{LOAD_FAILED}</ErrorLine>
          <button type="button" className={BTN_SECONDARY} onClick={retry}>
            Try again
          </button>
        </div>
      )}
      {status === "ready" && !access && (
        <div className="flex flex-col items-start gap-3">
          <p className={PROSE}>{NO_ACCESS}</p>
          <Link href="/settings?tab=billing" className={BTN_SECONDARY}>
            See plans
          </Link>
        </div>
      )}
      {status === "ready" && access && (
        <>
          {panel !== "closed" && (
            <CreatePanel
              stage={panel}
              onCreated={() => setPanel("created")}
              onClose={(refresh) => {
                setPanel("closed")
                if (refresh) reload()
                requestAnimationFrame(() => createButton.current?.focus())
              }}
            />
          )}
          <Section id="api-keys-list">
            <SavedLine text={revoked.saved} />
            {keys.length === 0 ? (
              <p className={PROSE}>No keys yet.</p>
            ) : (
              <ul className="m-0 flex list-none flex-col p-0">
                {keys.map((key) => (
                  <KeyRow
                    key={key.id}
                    apiKey={key}
                    now={now}
                    onRevoked={() => {
                      setKeys((list) => list.filter((k) => k.id !== key.id))
                      revoked.show(`Revoked ${key.name}.`)
                      document.querySelector<HTMLElement>("[data-settings-title]")?.focus()
                    }}
                  />
                ))}
              </ul>
            )}
          </Section>
        </>
      )}
    </div>
  )
}

function CreatePanel({
  stage,
  onCreated,
  onClose,
}: {
  stage: "form" | "created"
  onCreated: () => void
  onClose: (refresh: boolean) => void
}) {
  const [name, setName] = React.useState("")
  const [creating, setCreating] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [plaintext, setPlaintext] = React.useState<string | null>(null)
  const [copied, setCopied] = React.useState(false)
  const [copyError, setCopyError] = React.useState(false)
  const copyButton = React.useRef<HTMLButtonElement | null>(null)

  const close = React.useCallback(() => onClose(stage === "created"), [onClose, stage])
  const { attach: panelAttach, close: panelClose, onKeyDown: panelKeyDown } = useInPlacePanel(true, close)

  React.useEffect(() => {
    if (plaintext) copyButton.current?.focus()
  }, [plaintext])

  async function create(event: React.FormEvent) {
    event.preventDefault()
    const trimmed = name.trim()
    if (!trimmed) return setError("Say what will use it.")
    setCreating(true)
    setError(null)
    try {
      const result = await createApiKey(trimmed)
      setPlaintext(result.plaintext)
      onCreated()
    } catch {
      setError(CREATE_FAILED)
    } finally {
      setCreating(false)
    }
  }

  async function copy() {
    if (!plaintext) return
    setCopyError(false)
    try {
      await navigator.clipboard.writeText(plaintext)
      setCopied(true)
    } catch {
      setCopyError(true)
    }
  }

  // The key is shown once, so Escape does not close it; only Done does.
  return (
    <div ref={panelAttach} onKeyDown={stage === "form" ? panelKeyDown : undefined} className={PANEL} role="group" aria-label="Create a key">
      {stage === "form" || !plaintext ? (
        <form onSubmit={create} className="flex max-w-[560px] flex-col gap-4" noValidate>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="api-key-name" className={LABEL}>
              What will use it?
            </label>
            <input
              id="api-key-name"
              className={cn(INPUT, "text-base")}
              value={name}
              maxLength={60}
              required
              autoComplete="off"
              aria-invalid={error === "Say what will use it." ? true : undefined}
              aria-describedby={error ? "api-key-error" : undefined}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          {error && <ErrorLine id="api-key-error">{error}</ErrorLine>}
          <div className="flex flex-wrap items-center gap-3">
            <button type="submit" className={BTN_PRIMARY} disabled={creating}>
              {creating ? "Creating…" : "Create"}
            </button>
            <button type="button" className={BTN_SECONDARY} disabled={creating} onClick={panelClose}>
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <div className="flex flex-col gap-4">
          <p className="m-0 break-all rounded-xl border border-border bg-background p-4 font-mono" data-testid="api-key-plaintext">
            {plaintext}
          </p>
          <p className={PROSE}>{COPY_NOW}</p>
          {copyError && <ErrorLine>Couldn&apos;t copy it. Select the key and copy it by hand.</ErrorLine>}
          <span role="status" className="sr-only">
            {copied ? "Copied to the clipboard." : ""}
          </span>
          <div className="flex flex-wrap items-center gap-3">
            <button ref={copyButton} type="button" className={BTN_SECONDARY} onClick={copy}>
              {copied ? "Copied" : "Copy"}
            </button>
            <button type="button" className={BTN_SECONDARY} onClick={panelClose}>
              Done
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

function KeyRow({ apiKey, now, onRevoked }: { apiKey: ApiKeyV2; now: Date; onRevoked: () => void }) {
  const [confirming, setConfirming] = React.useState(false)
  return (
    <li className={cn(ROW, "flex flex-col gap-3")}>
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2">
        <div className="flex min-w-0 flex-col gap-1">
          <p className="m-0 font-semibold">{apiKey.name}</p>
          <p className="m-0 text-ink-2">
            <span className="font-mono">{apiKey.prefix}…</span> · Read only
          </p>
          <p className={HELP}>
            {keyMadeLine(apiKey.createdAt, apiKey.createdByName, now)} · {lastUsedLine(apiKey.lastUsedAt, now)}
          </p>
        </div>
        <button type="button" className={BTN_DANGER_TEXT} aria-expanded={confirming} onClick={() => setConfirming(true)}>
          Revoke<span className="sr-only"> {apiKey.name}</span>
        </button>
      </div>
      {confirming && <RevokeConfirm apiKey={apiKey} onCancel={() => setConfirming(false)} onRevoked={onRevoked} />}
    </li>
  )
}

function RevokeConfirm({ apiKey, onCancel, onRevoked }: { apiKey: ApiKeyV2; onCancel: () => void; onRevoked: () => void }) {
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const { attach: panelAttach, close: panelClose, onKeyDown: panelKeyDown } = useInPlacePanel(true, onCancel)

  async function revoke() {
    setBusy(true)
    setError(null)
    try {
      await revokeApiKey(apiKey.id)
      onRevoked()
    } catch {
      setError(REVOKE_FAILED)
      setBusy(false)
    }
  }

  return (
    <div ref={panelAttach} onKeyDown={panelKeyDown} role="group" aria-label={`Revoke ${apiKey.name}`} className={PANEL}>
      <p className={PROSE}>{REVOKE_WARNING}</p>
      {error && <ErrorLine>{error}</ErrorLine>}
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" data-autofocus className={BTN_SECONDARY} disabled={busy} onClick={panelClose}>
          Cancel
        </button>
        <button type="button" className={BTN_DANGER} disabled={busy} onClick={revoke}>
          {busy ? "Revoking…" : `Revoke ${apiKey.name}`}
        </button>
      </div>
    </div>
  )
}
