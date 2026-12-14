"use client"

import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { toast } from "sonner"

import { createMailingV2, deleteMailingDraftV2, getMailingsV2 } from "@/app/actions/mailings"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { BTN_PRIMARY, BTN_SECONDARY, BTN_TEXT, LINK_FOCUS } from "@/components/v2/home/home-utils"
import { SectionError } from "@/components/v2/home/section-error"
import { MailingsListSkeleton } from "@/components/v2/mailings/mailings-skeleton"
import { SenderDetails } from "@/components/v2/mailings/sender-details"
import {
  BTN_DANGER,
  BTN_DANGER_TEXT,
  rememberContinue,
  NOT_SET_UP,
  NotFound,
  PAGE_TITLE,
  SECTION_TITLE,
  browserTimeZone,
} from "@/components/v2/mailings/shared"
import { StatementsTab } from "@/components/v2/mailings/statements-tab"
import { TemplatesTab } from "@/components/v2/mailings/templates-tab"
import { TabBar, panelDomId, tabDomId, takeTabFromAddress } from "@/components/v2/tab-bar"
import { listStatus, mailingDate } from "@/lib/mailings/format"
import { MAILINGS_TABS, mailingsTabOf, type MailingsTab } from "@/lib/mailings/tabs"
import type { MailingSummary, MailingsHomeData, SenderSettings } from "@/lib/mailings/types"

type Failure = "not_found" | "not_set_up" | "error"

/** Names the screen in the tabs' element ids: `mailings-tab-templates`, `mailings-panel-templates`. */
const TABS = "mailings"

const ROW = "flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-border py-3"

/** The v2 Mailings screen: write a group email, find drafts, see what is still sending, and what was sent. */
export function MailingsV2() {
  const router = useRouter()
  const [data, setData] = React.useState<MailingsHomeData | null>(null)
  const [failure, setFailure] = React.useState<Failure | null>(null)
  const [creating, setCreating] = React.useState(false)
  const [detailsOpen, setDetailsOpen] = React.useState(false)
  const [deleting, setDeleting] = React.useState<MailingSummary | null>(null)
  const requestId = React.useRef(0)
  const [tab, setTab] = React.useState<MailingsTab>("emails")
  /** Tabs that have been shown: a tab's content is loaded the first time it is opened, then kept. */
  const [opened, setOpened] = React.useState<ReadonlySet<MailingsTab>>(() => new Set<MailingsTab>(["emails"]))

  const chooseTab = React.useCallback((next: MailingsTab) => {
    setTab(next)
    setOpened((seen) => (seen.has(next) ? seen : new Set(seen).add(next)))
  }, [])

  // A tab named in the address ("?tab=templates": Manage templates; "?tab=statements": the old
  // Settings address for year-end statements) is opened once and then taken out of the address.
  React.useEffect(() => {
    const named = takeTabFromAddress(mailingsTabOf)
    if (named !== null) void Promise.resolve().then(() => chooseTab(named))
  }, [chooseTab])

  const load = React.useCallback(async () => {
    const id = ++requestId.current
    try {
      const result = await getMailingsV2()
      if (id !== requestId.current) return
      if (result.ok) {
        setData(result.data)
        setFailure(null)
      } else if (result.reason === "unauthorized" || result.reason === "disabled") {
        setFailure("not_found")
      } else {
        setFailure("error")
      }
    } catch {
      if (id === requestId.current) setFailure("error")
    }
  }, [])

  React.useEffect(() => {
    void Promise.resolve().then(load)
    const counter = requestId
    return () => {
      counter.current++
    }
  }, [load])

  const retry = React.useCallback(() => {
    setFailure(null)
    setData(null)
    void Promise.resolve().then(load)
  }, [load])

  async function write() {
    setCreating(true)
    try {
      const result = await createMailingV2()
      if (result.ok) {
        router.push(`/dashboard/mailings/${result.id}`)
        return
      }
      if (result.reason === "not_set_up") setFailure("not_set_up")
      else toast.error(result.message ?? "Couldn't start a new email. Try again.")
    } catch {
      toast.error("Couldn't start a new email. Try again.")
    }
    setCreating(false)
  }

  if (failure === "not_found") return <NotFound message="We couldn't find this page." backLabel="Go to Home" />

  const writeButton = (
    <button type="button" onClick={() => void write()} disabled={creating} className={BTN_PRIMARY} data-testid="write-mailing">
      {creating ? "Starting…" : "Write a group email"}
    </button>
  )

  // Group emails: what the header's button is and what the tab holds, by the state it is in.
  let action: React.ReactNode = null
  let emails: React.ReactNode
  if (failure === "not_set_up" || (data && !data.configured)) {
    emails = <p className="m-0 text-lg">{NOT_SET_UP}</p>
  } else if (!data) {
    emails = failure === "error" ? <SectionError onRetry={retry} /> : <MailingsListSkeleton />
  } else if (data.sender === null) {
    action = writeButton
    emails = (
      <section aria-labelledby="sender-heading" className="flex max-w-[560px] flex-col gap-4">
        <h2 id="sender-heading" className={SECTION_TITLE}>
          Sending details
        </h2>
        {data.canSend ? (
          <SenderDetails
            sender={null}
            orgName={data.orgName}
            onSaved={(sender: SenderSettings) => setData((prev) => (prev ? { ...prev, sender } : prev))}
          />
        ) : (
          <p className="m-0 text-ink-2">An owner or admin needs to fill in the sending details first.</p>
        )}
      </section>
    )
  } else {
    const empty = data.drafts.length === 0 && data.active.length === 0 && data.sent.length === 0
    action = empty ? null : writeButton
    emails = (
      <>
        {empty && (
          <section className="flex flex-col items-start gap-4">
            <div className="flex flex-col gap-1">
              <p className="m-0 text-xl leading-7 font-bold">No group emails yet.</p>
              <p className="m-0 max-w-[58ch] text-ink-2">Write the first one. Nothing is sent until you press send.</p>
            </div>
            {writeButton}
          </section>
        )}

        {data.canSend && (
          <div className="-my-4">
            <button type="button" className={BTN_TEXT} onClick={() => setDetailsOpen(true)} data-testid="sending-details">
              Sending details
            </button>
          </div>
        )}

        {data.active.length > 0 && (
          <section aria-labelledby="still-sending" className="flex flex-col gap-3">
            <h2 id="still-sending" className={SECTION_TITLE}>
              Still sending
            </h2>
            <ul className="m-0 flex list-none flex-col border-b border-border p-0">
              {data.active.map((m) => (
                <li key={m.id} className={ROW}>
                  <div className="flex min-w-0 flex-col">
                    <span className="font-semibold break-words">{m.subject.trim() || "No subject yet"}</span>
                    <span className="text-ink-2 tabular-nums">{listStatus(m)}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {data.canSend && (
                      <Link
                        prefetch={false}
                        href={`/dashboard/mailings/${m.id}`}
                        className={BTN_SECONDARY}
                        onClick={() => rememberContinue(m.id)}
                      >
                        Continue
                      </Link>
                    )}
                    <Link prefetch={false} href={`/dashboard/mailings/${m.id}`} className={BTN_TEXT}>
                      Open
                    </Link>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}

        {data.drafts.length > 0 && (
          <section aria-labelledby="drafts-heading" className="flex flex-col gap-3">
            <h2 id="drafts-heading" className={SECTION_TITLE}>
              Drafts
            </h2>
            <ul className="m-0 flex list-none flex-col border-b border-border p-0" data-testid="mailing-drafts">
              {data.drafts.map((m) => (
                <li key={m.id} className={ROW}>
                  <Link
                    prefetch={false}
                    href={`/dashboard/mailings/${m.id}`}
                    className={`${LINK_FOCUS} flex min-h-11 min-w-0 flex-1 flex-col justify-center`}
                  >
                    <span className="font-semibold break-words">{m.subject.trim() || "No subject yet"}</span>
                    <span className="text-ink-2">
                      {m.audienceLabel || "No one chosen yet"} · Edited{" "}
                      {mailingDate(m.updatedAt, new Date().toISOString(), browserTimeZone())}
                    </span>
                  </Link>
                  <button type="button" className={BTN_DANGER_TEXT} onClick={() => setDeleting(m)}>
                    Delete
                    <span className="sr-only"> {m.subject.trim() || "draft with no subject"}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}

        {data.sent.length > 0 && (
          <section aria-labelledby="sent-heading" className="flex flex-col gap-3">
            <h2 id="sent-heading" className={SECTION_TITLE}>
              Sent
            </h2>
            <ul className="m-0 flex list-none flex-col border-b border-border p-0" data-testid="mailing-sent">
              {data.sent.map((m) => {
                const when = m.finishedAt ?? m.queuedAt ?? m.updatedAt
                return (
                  <li key={m.id} className="border-t border-border">
                    <Link
                      prefetch={false}
                      href={`/dashboard/mailings/${m.id}`}
                      className={`${LINK_FOCUS} flex min-h-11 flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3`}
                    >
                      <span className="min-w-0 font-semibold break-words">{m.subject.trim() || "No subject"}</span>
                      <span className="text-ink-2 tabular-nums">
                        {listStatus(m)} · {mailingDate(when, new Date().toISOString(), browserTimeZone())}
                        {m.sentByName ? ` · ${m.sentByName}` : ""}
                      </span>
                    </Link>
                  </li>
                )
              })}
            </ul>
          </section>
        )}

        {failure === "error" && <SectionError onRetry={retry} />}

        <Dialog open={detailsOpen} onOpenChange={setDetailsOpen}>
          <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-lg">
            <DialogHeader>
              <DialogTitle className="text-xl leading-7 font-bold">Sending details</DialogTitle>
              <DialogDescription className="sr-only">
                The name donors see, the postal address and the giving-page link for group emails.
              </DialogDescription>
            </DialogHeader>
            <SenderDetails
              sender={data.sender}
              orgName={data.orgName}
              onCancel={() => setDetailsOpen(false)}
              onSaved={(sender) => {
                setData((prev) => (prev ? { ...prev, sender } : prev))
                setDetailsOpen(false)
              }}
            />
          </DialogContent>
        </Dialog>

        <DeleteDraftDialog
          draft={deleting}
          onClose={() => setDeleting(null)}
          onDeleted={() => {
            setDeleting(null)
            toast.success("Draft deleted")
            void load()
          }}
        />
      </>
    )
  }

  return (
    <Shell>
      <Heading action={tab === "emails" ? action : null} />
      <TabBar label="Mailings" prefix={TABS} tabs={MAILINGS_TABS} current={tab} onChange={chooseTab} />
      {/* Every panel always exists, so each tab's aria-controls points at something; the other tabs load on first open. */}
      <div role="tabpanel" id={panelDomId(TABS, "emails")} aria-labelledby={tabDomId(TABS, "emails")} hidden={tab !== "emails"} className="min-w-0">
        <div className="flex flex-col gap-10">{emails}</div>
      </div>
      <div
        role="tabpanel"
        id={panelDomId(TABS, "statements")}
        aria-labelledby={tabDomId(TABS, "statements")}
        hidden={tab !== "statements"}
        className="min-w-0"
      >
        {opened.has("statements") && <StatementsTab onOpenEmails={() => chooseTab("emails")} />}
      </div>
      <div
        role="tabpanel"
        id={panelDomId(TABS, "templates")}
        aria-labelledby={tabDomId(TABS, "templates")}
        hidden={tab !== "templates"}
        className="min-w-0"
      >
        {opened.has("templates") && <TemplatesTab />}
      </div>
    </Shell>
  )
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div
      data-testid="mailings-v2"
      className="mx-auto flex w-full max-w-[1208px] flex-col gap-10 px-4 py-6 text-ink sm:px-6 md:px-10 md:py-10"
    >
      {children}
    </div>
  )
}

function Heading({ action }: { action?: React.ReactNode }) {
  return (
    <header className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
      <div className="flex min-w-0 flex-col gap-1">
        <h1 className={PAGE_TITLE}>Mailings</h1>
        <p className="m-0 text-ink-2">Nothing leaves Vantage until you have read it and pressed send.</p>
      </div>
      {action}
    </header>
  )
}

function DeleteDraftDialog({
  draft,
  onClose,
  onDeleted,
}: {
  draft: MailingSummary | null
  onClose: () => void
  onDeleted: () => void
}) {
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState(false)

  async function confirm() {
    if (!draft) return
    setBusy(true)
    setError(false)
    try {
      const result = await deleteMailingDraftV2({ id: draft.id })
      // A draft that is already gone is as good as deleted.
      if (result.ok || result.reason === "not_found") onDeleted()
      else setError(true)
    } catch {
      setError(true)
    } finally {
      setBusy(false)
    }
  }

  function close() {
    if (busy) return
    setError(false)
    onClose()
  }

  const name = draft?.subject.trim() ? `"${draft.subject.trim()}"` : "This draft"
  return (
    <Dialog open={draft !== null} onOpenChange={(open) => !open && close()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-xl leading-7 font-bold">Delete this draft?</DialogTitle>
          <DialogDescription className="text-base text-ink-2">
            {name} will be deleted. It has not been sent, and it cannot be brought back.
          </DialogDescription>
        </DialogHeader>
        {error && (
          <p role="alert" className="m-0 text-base text-red">
            Couldn&apos;t delete that. Try again.
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className={BTN_TEXT} onClick={close} disabled={busy}>
            Cancel
          </button>
          <button type="button" className={BTN_DANGER} onClick={() => void confirm()} disabled={busy}>
            {busy ? "Deleting…" : "Delete draft"}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
