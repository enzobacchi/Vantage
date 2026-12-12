"use client"

import * as React from "react"
import { toast } from "sonner"

import { deleteTemplateV2, getTemplatesV2 } from "@/app/actions/templates-v2"
import { BTN_PRIMARY, BTN_TEXT } from "@/components/v2/home/home-utils"
import { browserTimeZone } from "@/components/v2/mailings/shared"
import { TemplateSheet } from "@/components/v2/mailings/template-sheet"
import { ListSkeleton, WhoCanLine } from "@/components/v2/settings/shared"
import { DeletePanel, RowMenu } from "@/components/v2/setup/label-list"
import {
  TEMPLATES_WORDS as W,
  deleteButton,
  deleteLine,
  editedLine,
  type TemplateRow,
  type TemplatesData,
} from "@/lib/templates/rules"

const ADD_ID = "template-add"

function focusSoon(find: () => HTMLElement | null | undefined): void {
  // After a menu has put its own focus back and the list has redrawn.
  requestAnimationFrame(() => requestAnimationFrame(() => find()?.focus()))
}

const addButton = () => document.getElementById(ADD_ID)
const rowMenu = (id: string) => document.querySelector<HTMLElement>(`[data-template-row="${id}"] [data-row-menu]`)

/**
 * "Templates" on Mailings: the saved emails the Write window offers. Everyone on the team sees the
 * list and can add one; the "⋯" menu (Edit, Delete) is drawn for owners and admins only, and the
 * server checks the role again on every write.
 */
export function TemplatesTab() {
  const [data, setData] = React.useState<TemplatesData | null>(null)
  const [failed, setFailed] = React.useState(false)
  /** `n` gives the sheet a fresh start each time it opens. */
  const [sheet, setSheet] = React.useState<{ n: number; open: boolean; template: TemplateRow | null }>({
    n: 0,
    open: false,
    template: null,
  })
  const [deleting, setDeleting] = React.useState<string | null>(null)
  const requestId = React.useRef(0)

  const load = React.useCallback(async () => {
    const id = ++requestId.current
    try {
      const result = await getTemplatesV2()
      if (id !== requestId.current) return
      if (result.ok) {
        setData(result.data)
        setFailed(false)
      } else setFailed(true)
    } catch {
      if (id === requestId.current) setFailed(true)
    }
  }, [])

  React.useEffect(() => {
    void Promise.resolve().then(load)
    const counter = requestId
    return () => {
      counter.current++
    }
  }, [load])

  const retry = () => {
    setFailed(false)
    void load()
  }

  const openSheet = (template: TemplateRow | null) => {
    setDeleting(null)
    setSheet((s) => ({ n: s.n + 1, open: true, template }))
  }
  const closeSheet = (focus: () => HTMLElement | null | undefined) => {
    setSheet((s) => ({ ...s, open: false }))
    focusSoon(focus)
  }
  const backTo = (template: TemplateRow | null) => () => (template ? rowMenu(template.id) : null) ?? addButton()

  if (!data) {
    return failed ? (
      <div className="flex flex-wrap items-center gap-x-2" data-testid="templates-tab">
        <p role="alert" className="m-0 text-ink-2">
          {W.loadFailed}
        </p>
        <button type="button" onClick={retry} className={BTN_TEXT}>
          {W.tryAgain}
        </button>
      </div>
    ) : (
      <ListSkeleton rows={3} label={W.loading} />
    )
  }

  const { templates, canManage } = data
  const now = new Date().toISOString()
  const timeZone = browserTimeZone()
  const add = (
    <button type="button" id={ADD_ID} data-testid="template-add" onClick={() => openSheet(null)} className={BTN_PRIMARY}>
      {W.add}
    </button>
  )
  // Someone else may have removed the row whose confirm is open here.
  const confirming = deleting && templates.some((t) => t.id === deleting) ? deleting : null

  return (
    <div data-testid="templates-tab" className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
        <div className="flex min-w-0 flex-col gap-1">
          <p className="m-0 max-w-[62ch] text-ink-2">{W.about}</p>
          {!canManage && <WhoCanLine>{W.membersLine}</WhoCanLine>}
        </div>
        {templates.length > 0 && add}
      </div>

      {templates.length === 0 ? (
        <section className="flex flex-col items-start gap-4">
          <div className="flex flex-col gap-1">
            <p className="m-0 text-xl leading-7 font-bold">{W.none}</p>
            <p className="m-0 max-w-[58ch] text-ink-2">{W.noneHint}</p>
          </div>
          {add}
        </section>
      ) : (
        <ul aria-label={W.listLabel} data-testid="template-list" className="m-0 flex list-none flex-col border-b border-border p-0">
          {templates.map((t) => (
            <li key={t.id} data-template-row={t.id} data-testid="template-row" className="flex flex-col gap-3 border-t border-border py-3">
              {/* One line from 640px (name and subject, when it was edited, the menu); stacked below. */}
              <div className="grid min-h-11 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 sm:grid-cols-[minmax(0,1fr)_auto_auto]">
                <span data-testid="template-name" className="col-start-1 font-semibold break-words">
                  {t.name}
                </span>
                <span className="col-start-1 row-start-2 break-words text-ink-2">{t.subject}</span>
                <span className="col-start-1 row-start-3 text-ink-2 tabular-nums sm:col-start-2 sm:row-span-2 sm:row-start-1">
                  {editedLine(t.updatedAt, now, timeZone)}
                </span>
                {canManage && (
                  <div className="col-start-2 row-span-3 row-start-1 sm:col-start-3 sm:row-span-2">
                    <RowMenu
                      id={t.id}
                      name={t.name}
                      busy={false}
                      disabled={confirming !== null}
                      actions={[
                        { key: "edit", label: W.edit, onSelect: () => openSheet(t), opens: true },
                        {
                          key: "delete",
                          label: W.delete,
                          opens: true,
                          danger: true,
                          onSelect: () => {
                            setDeleting(t.id)
                            focusSoon(() => document.querySelector<HTMLElement>(`[data-template-row="${t.id}"] [data-autofocus]`))
                          },
                        },
                      ]}
                    />
                  </div>
                )}
              </div>
              {confirming === t.id && (
                <DeletePanel
                  kind="template"
                  lines={[deleteLine(t.name)]}
                  label={deleteButton(t.name)}
                  cancel={W.cancel}
                  onCancel={() => {
                    setDeleting(null)
                    focusSoon(() => rowMenu(t.id))
                  }}
                  onDelete={async () => {
                    try {
                      const result = await deleteTemplateV2({ id: t.id })
                      // Gone already is what was wanted.
                      if (result.ok || result.reason === "not_found") return null
                      return result.reason === "forbidden" ? W.forbidden : W.deleteFailed
                    } catch {
                      return W.deleteFailed
                    }
                  }}
                  onDeleted={() => {
                    setDeleting(null)
                    toast.success(W.deleted)
                    // After the list is read again: the last template going swaps the button for the empty state's.
                    void load().then(() => focusSoon(addButton))
                  }}
                />
              )}
            </li>
          ))}
        </ul>
      )}

      {failed && (
        <div className="flex flex-wrap items-center gap-x-2">
          <p role="alert" className="m-0 text-ink-2">
            {W.loadFailed}
          </p>
          <button type="button" onClick={retry} className={BTN_TEXT}>
            {W.tryAgain}
          </button>
        </div>
      )}

      <TemplateSheet
        key={sheet.n}
        open={sheet.open}
        template={sheet.template}
        existing={templates}
        onClose={() => closeSheet(backTo(sheet.template))}
        onSaved={() => {
          toast.success(W.saved)
          void load()
          closeSheet(backTo(sheet.template))
        }}
        onGone={() => {
          toast.error(W.gone)
          void load()
          closeSheet(addButton)
        }}
      />
    </div>
  )
}
