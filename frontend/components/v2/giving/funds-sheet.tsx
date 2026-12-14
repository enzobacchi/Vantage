"use client"

import * as React from "react"
import Link from "next/link"

import { addGivingOptionV2 } from "@/app/actions/giving"
import {
  deleteGivingOptionV2,
  getGivingOptionsV2,
  renameGivingOptionV2,
  reorderGivingOptionsV2,
  type ChangeOptionV2Result,
} from "@/app/actions/giving-options"
import { BTN_SECONDARY, ErrorLine, LINK_FOCUS, ListSkeleton, WhoCanLine } from "@/components/v2/settings/shared"
import { LabelList, type LabelAction } from "@/components/v2/setup/label-list"
import { SetupSheet } from "@/components/v2/setup/setup-sheet"
import {
  deleteButton,
  deleteLine,
  existsLine,
  giftsLine,
  movedOrder,
  nameTaken,
  OPTION_NAME_MAX,
  OPTIONS_WORDS as W,
  type ManagedKind,
  type ManagedOption,
  type ManagedOptions,
} from "@/lib/giving/options"

/**
 * "Funds and categories" (`design-system/vantage/pages/settings.md` → Release 3b): the two lists
 * every fund and category picker shows, in their order. Anyone can add; owners and admins rename,
 * move and delete (the server checks; a member gets the lists as text).
 */
export function FundsSheet({
  open,
  onClose,
  onChanged,
}: {
  open: boolean
  onClose: () => void
  /** A label was added, renamed, moved or deleted: the page reads its pickers again. */
  onChanged: () => void
}) {
  return (
    <SetupSheet open={open} onClose={onClose} testId="funds-sheet" title={W.title} description={W.about}>
      <FundsBody onChanged={onChanged} />
    </SetupSheet>
  )
}

function FundsBody({ onChanged }: { onChanged: () => void }) {
  const [data, setData] = React.useState<ManagedOptions | null>(null)
  const [failed, setFailed] = React.useState(false)
  const request = React.useRef(0)

  const load = React.useCallback(async (): Promise<void> => {
    const id = ++request.current
    const result = await getGivingOptionsV2().catch(() => null)
    if (id !== request.current) return
    if (result?.ok) {
      setData(result.data)
      setFailed(false)
    } else setFailed(true)
  }, [])

  React.useEffect(() => {
    void Promise.resolve().then(load)
  }, [load])

  /** After a change that worked, or one that showed the list is out of date. */
  const refresh = React.useCallback(async () => {
    await load()
    onChanged()
  }, [load, onChanged])

  /** The sentence for a refusal; a list that is out of date is read again first. */
  const explain = React.useCallback(
    async (result: ChangeOptionV2Result, kind: ManagedKind, name: string): Promise<string | null> => {
      if (result.ok) return null
      switch (result.reason) {
        case "exists":
          return existsLine(kind, name)
        case "forbidden":
          return W.forbidden
        case "invalid":
          return name.length > OPTION_NAME_MAX ? W.tooLong : W.empty
        case "not_found":
          await refresh()
          return W.gone
        case "stale":
          await refresh()
          return W.changed
        case "not_set_up":
          return W.notSetUp
        default:
          return W.failed
      }
    },
    [refresh]
  )

  if (failed && !data) {
    return (
      <div className="flex flex-col items-start gap-3">
        <ErrorLine>{W.loadFailed}</ErrorLine>
        <button
          type="button"
          className={BTN_SECONDARY}
          onClick={() => {
            setFailed(false)
            void load()
          }}
        >
          {W.tryAgain}
        </button>
      </div>
    )
  }
  if (!data) return <ListSkeleton rows={5} label="Loading your funds and categories" />

  const list = (kind: ManagedKind): ManagedOption[] => (kind === "fund" ? data.funds : data.categories)

  const move = (kind: ManagedKind, direction: "up" | "down"): LabelAction<ManagedOption> => ({
    key: direction,
    label: direction === "up" ? W.moveUp : W.moveDown,
    hidden: (_item, index) => (direction === "up" ? index === 0 : index === list(kind).length - 1),
    run: async (item) => {
      const ids = movedOrder(list(kind).map((o) => o.id), item.id, direction)
      if (!ids) return {}
      const result = await reorderGivingOptionsV2({ kind, ids })
      if (!result.ok) return { error: (await explain(result, kind, item.name)) ?? W.failed }
      await refresh()
      const place = ids.indexOf(item.id) + 1
      return { said: `${item.name} is now ${place} of ${ids.length}.` }
    },
  })

  const section = (kind: ManagedKind) => (
    <LabelList<ManagedOption>
      kind={kind}
      title={kind === "fund" ? W.funds : W.categories}
      items={list(kind)}
      canManage={data.canManage}
      emptyLine={kind === "fund" ? W.noFunds : W.noCategories}
      nameMax={OPTION_NAME_MAX}
      renderCount={(item) => giftsLine(item.gifts)}
      words={W}
      extraActions={[move(kind, "up"), move(kind, "down")]}
      onRename={async (item, name) => {
        if (nameTaken(list(kind), name, item.id)) return existsLine(kind, name)
        const result = await renameGivingOptionV2({ id: item.id, name })
        const failure = await explain(result, kind, name)
        if (!failure) await refresh()
        return failure
      }}
      deleteLines={(item) => [
        deleteLine(kind, item.name, item.gifts),
        ...(kind === "fund" && data.quickBooksConnected ? [W.quickBooksLine] : []),
      ]}
      deleteLabel={(item) => deleteButton(item.name)}
      onDelete={async (item) => {
        const result = await deleteGivingOptionV2({ id: item.id })
        // Gone already is what was wanted.
        if (!result.ok && result.reason !== "not_found") return explain(result, kind, item.name)
        await refresh()
        return null
      }}
      add={{
        label: kind === "fund" ? W.addFund : W.addCategory,
        onAdd: async (name) => {
          if (nameTaken(list(kind), name)) return existsLine(kind, name)
          const result = await addGivingOptionV2({ type: kind, name })
          if (!result.ok) {
            if (result.reason === "exists") return existsLine(kind, name)
            return result.reason === "invalid" ? W.tooLong : W.failed
          }
          await refresh()
          return null
        },
      }}
    />
  )

  return (
    <>
      {!data.canManage && <WhoCanLine>{W.membersLine}</WhoCanLine>}
      {section("fund")}
      {section("category")}
      <p className="m-0 border-t border-border pt-4 text-ink-2">
        {W.campaignsLine}{" "}
        <Link href="/dashboard/campaigns" className={`${LINK_FOCUS} font-semibold text-indigo-text`}>
          {W.campaignsLink}
        </Link>
      </p>
    </>
  )
}
