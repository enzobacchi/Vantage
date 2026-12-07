"use client"

import * as React from "react"
import { toast } from "sonner"

import { getGrantsV2, type GrantsV2Data } from "@/app/actions/grants"
import { DueCard } from "@/components/v2/grants/due-card"
import { FinishedGrants } from "@/components/v2/grants/finished-grants"
import { GrantCard } from "@/components/v2/grants/grant-card"
import { GrantsDialogs, type DialogTarget } from "@/components/v2/grants/grants-dialogs"
import { GrantsSkeleton } from "@/components/v2/grants/grants-skeleton"
import { SectionFail, browserTimeZone } from "@/components/v2/grants/shared"
import { BTN_PRIMARY, BTN_SECONDARY, BTN_TEXT } from "@/components/v2/home/home-utils"
import { ScoutLine } from "@/components/v2/scout-line"
import { DUE_SOON_CAP } from "@/lib/grants/due"
import { headerLine, isFinished, progressOf } from "@/lib/grants/progress"
import { summaryLine } from "@/lib/grants/scout"
import type { DueItem, DueSoonItem, GrantView } from "@/lib/grants/types"

const STALE_MS = 60_000
const H1 = "m-0 text-[28px] leading-9 font-bold sm:text-4xl sm:leading-[44px]"
const H2 = "m-0 text-xl leading-7 font-bold"

/** The v2 Grants screen: what is due to funders, each grant's progress, and what has been sent and received. */
export function GrantsV2() {
  const [data, setData] = React.useState<GrantsV2Data | null>(null)
  const [failed, setFailed] = React.useState(false)
  const [target, setTarget] = React.useState<DialogTarget | null>(null)
  const [dialogOpen, setDialogOpen] = React.useState(false)
  /** Deadlines marked as sent on this visit: id -> the stored instant (Undo needs it). */
  const [marked, setMarked] = React.useState<Record<string, string>>({})
  const [dueAll, setDueAll] = React.useState(false)

  const requestId = React.useRef(0)
  const loadedAt = React.useRef<number | null>(null)

  const load = React.useCallback(async (silent: boolean) => {
    const id = ++requestId.current
    try {
      const result = await getGrantsV2({ timeZone: browserTimeZone() })
      if (id !== requestId.current) return
      if (result.ok) {
        setData(result.data)
        setFailed(false)
        loadedAt.current = Date.now()
      } else if (silent) toast.error("Couldn't load this. Try again.")
      else setFailed(true)
    } catch {
      if (id !== requestId.current) return
      if (silent) toast.error("Couldn't load this. Try again.")
      else setFailed(true)
    }
  }, [])

  React.useEffect(() => {
    void Promise.resolve().then(() => load(false))
    const counter = requestId
    return () => {
      counter.current++
    }
  }, [load])

  // A quiet reload after a save; the page stays as it is meanwhile.
  const refresh = React.useCallback(() => void load(true), [load])
  const retry = React.useCallback(() => {
    setFailed(false)
    setData(null)
    void Promise.resolve().then(() => load(false))
  }, [load])

  // When the tab is returned to after a minute away.
  React.useEffect(() => {
    function onVisible() {
      if (document.visibilityState === "visible" && loadedAt.current !== null && Date.now() - loadedAt.current > STALE_MS) {
        refresh()
      }
    }
    document.addEventListener("visibilitychange", onVisible)
    return () => document.removeEventListener("visibilitychange", onVisible)
  }, [refresh])

  const openDialog = React.useCallback((next: DialogTarget) => {
    setTarget(next)
    setDialogOpen(true)
  }, [])
  const closeDialog = React.useCallback(() => setDialogOpen(false), [])
  const saved = React.useCallback(() => {
    setDialogOpen(false)
    refresh()
  }, [refresh])
  const markDone = React.useCallback((itemId: string, at: string) => {
    setDialogOpen(false)
    setMarked((prev) => ({ ...prev, [itemId]: at }))
  }, [])
  const undone = React.useCallback(
    (itemId: string) => {
      setMarked((prev) => {
        const { [itemId]: _gone, ...rest } = prev
        return rest
      })
      refresh()
    },
    [refresh]
  )

  if (failed && !data) {
    return (
      <div
        data-testid="grants-page"
        className="mx-auto flex w-full max-w-[1208px] flex-col items-center gap-4 px-4 py-16 text-center md:px-10"
      >
        <p className="m-0 text-lg">Couldn&apos;t load this.</p>
        <button type="button" onClick={retry} className={BTN_SECONDARY}>
          Try again
        </button>
      </div>
    )
  }
  if (!data) return <GrantsSkeleton />

  const { today, timeZone, header, dueSoon, grants } = data
  const views = grants.ok ? grants.data : null
  const empty = !data.available || (views !== null && views.length === 0)
  const active = views ? views.filter((v) => !isFinished(v.grant, v.totals, today)) : []
  const finished = views ? views.filter((v) => isFinished(v.grant, v.totals, today)) : []
  const viewById = new Map((views ?? []).map((v) => [v.grant.id, v]))

  const line = header.ok ? headerLine(header.data.active) : null
  const summary =
    header.ok && dueSoon.ok
      ? summaryLine(
          {
            dueSoon: dueSoon.data.items,
            nextLater: dueSoon.data.nextLater,
            stillToCome: header.data.stillToCome,
            activeCount: header.data.active.length,
            unsentCount: header.data.unsentCount,
          },
          today
        )
      : null

  const addGrant = () => openDialog({ kind: "grant", view: null })
  const cardProps = {
    today,
    onChange: (view: GrantView) => openDialog({ kind: "grant", view }),
    onRecordPayment: (view: GrantView) => openDialog({ kind: "payment", view, payment: null }),
    onChangeDate: (_view: GrantView, item: DueItem) => openDialog({ kind: "date", item }),
    onChangeSent: (view: GrantView, item: DueItem) =>
      openDialog({ kind: "sent", mode: "change", item, grantKind: view.grant.kind }),
    onChangePayment: (view: GrantView, payment: GrantView["payments"][number]) =>
      openDialog({ kind: "payment", view, payment }),
    onChanged: refresh,
  }

  const dueItems = dueSoon.ok ? dueSoon.data.items : []
  const dueShown = dueAll ? dueItems : dueItems.slice(0, DUE_SOON_CAP)
  const renderDue = (item: DueSoonItem, index: number) => {
    const view = viewById.get(item.grantId)
    return (
      <DueCard
        key={item.id}
        item={item}
        today={today}
        timeZone={timeZone}
        primary={index === 0}
        grantItems={view ? view.items : null}
        stillToCome={view ? progressOf(view.grant.awardedAmount, view.totals.received).stillToCome : null}
        markedAt={marked[item.id] ?? null}
        onMarked={markDone}
        onAskSent={(due) => openDialog({ kind: "sent", mode: "mark", item: due, grantKind: due.kind })}
        onUndone={undone}
      />
    )
  }

  return (
    <div
      data-testid="grants-page"
      className="mx-auto flex w-full max-w-[1208px] flex-col gap-10 px-4 py-6 text-ink sm:px-6 md:px-10 md:py-10"
    >
      <header className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 id="grants-heading" className={H1}>
            Grants
          </h1>
          {!empty &&
            (header.ok ? (
              line && (
                <p data-testid="grants-header-line" className="m-0 text-ink-2 tabular-nums">
                  {line}
                </p>
              )
            ) : (
              <SectionFail section="header" onRetry={refresh} />
            ))}
        </div>
        {/* The one Add button: filled only when there are no grants yet. */}
        <div className="flex flex-col items-start gap-2 sm:items-end">
          <button
            type="button"
            data-testid="grants-add"
            data-primary={empty ? "true" : "false"}
            onClick={addGrant}
            disabled={!data.available}
            className={empty ? BTN_PRIMARY : BTN_SECONDARY}
          >
            Add a grant
          </button>
          {!data.available && (
            <p data-testid="grants-setup" className="m-0 text-ink-2">
              Grants are still being set up.
            </p>
          )}
        </div>
      </header>

      {empty ? (
        <section data-testid="grants-empty" className="flex flex-col gap-1">
          <p className="m-0 text-xl leading-7 font-bold">No grants yet.</p>
          <p className="m-0 max-w-[58ch] text-ink-2">Add one to keep its deadlines and payments in one place.</p>
        </section>
      ) : (
        <>
          {summary && (
            <ScoutLine dot size="summary" data-testid="grants-summary">
              {summary}
            </ScoutLine>
          )}

          <section data-testid="grants-due-soon" aria-labelledby="grants-due-heading" className="flex flex-col gap-4">
            <h2 id="grants-due-heading" className={H2}>
              Due soon
            </h2>
            {!dueSoon.ok ? (
              <SectionFail section="due" onRetry={refresh} />
            ) : dueItems.length === 0 ? (
              <p data-testid="grants-due-none" className="m-0 text-ink-2">
                Nothing is due in the next 30 days.
              </p>
            ) : (
              <>
                <div className="grid grid-cols-[repeat(auto-fill,minmax(min(320px,100%),1fr))] gap-4">
                  {dueShown.map(renderDue)}
                </div>
                {!dueAll && dueItems.length > DUE_SOON_CAP && (
                  <div>
                    <button type="button" data-testid="grants-due-show-all" className={BTN_TEXT} onClick={() => setDueAll(true)}>
                      Show all {dueItems.length}
                    </button>
                  </div>
                )}
              </>
            )}
          </section>

          <section data-testid="grants-list" aria-labelledby="grants-list-heading" className="flex flex-col gap-4">
            <h2 id="grants-list-heading" className={H2}>
              Your grants
            </h2>
            {!views ? (
              <SectionFail section="grants" onRetry={refresh} />
            ) : active.length === 0 ? (
              <p className="m-0 text-ink-2">No grants are running right now.</p>
            ) : (
              <div className="flex flex-col gap-4">
                {active.map((view) => (
                  <GrantCard key={view.grant.id} view={view} {...cardProps} />
                ))}
              </div>
            )}
          </section>

          {finished.length > 0 && <FinishedGrants views={finished} {...cardProps} />}
        </>
      )}

      <GrantsDialogs
        target={target}
        open={dialogOpen}
        today={today}
        timeZone={timeZone}
        canDelete={data.canDelete}
        onClose={closeDialog}
        onSaved={saved}
        onMarked={markDone}
      />
    </div>
  )
}
