"use client"

import * as React from "react"
import { Search, X } from "lucide-react"
import { toast } from "sonner"

import { searchDonors, type SearchDonorResult } from "@/app/actions/search"
import {
  getQuickLogConfig,
  quickLogTouchpoint,
  undoQuickLog,
  type QuickLogKindOption,
} from "@/app/actions/touchpoints"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Spinner } from "@/components/ui/spinner"
import { Textarea } from "@/components/ui/textarea"
import { V2_WINDOW_FIT } from "@/components/v2/phone/window-fit"
import { formatCurrency } from "@/lib/format"
import { cn } from "@/lib/utils"

type PresetDonor = { id: string; name: string }

type QuickLogContextValue = {
  /** False until the config has loaded, and for organisations without the feature. */
  enabled: boolean
  /** Open the dialog, optionally with the donor already chosen. */
  open: (donor?: PresetDonor) => void
  /** Increments after every log or undo, so screens showing touchpoints can refresh. */
  version: number
  /** Tell screens that show touchpoints that something else logged or undid some, e.g. a capture save. */
  changed: () => void
}

const QuickLogContext = React.createContext<QuickLogContextValue>({
  enabled: false,
  open: () => {},
  version: 0,
  changed: () => {},
})

export function useQuickLog(): QuickLogContextValue {
  return React.useContext(QuickLogContext)
}

/**
 * Mounts the quick-log dialog once for the whole app shell and exposes
 * `useQuickLog()`. Renders nothing extra for organisations without the
 * `quick_log` feature. Whether it is on comes from the layout (`enabled`), so
 * "Log a touchpoint" shows on first paint; the kinds are fetched the first
 * time the window opens, not on page load, so no server call waits ahead of
 * the screen's own loader. `quickLogTouchpoint` still checks the feature.
 */
export function QuickLogProvider({
  children,
  enabled,
}: {
  children: React.ReactNode
  enabled: boolean
}) {
  const [config, setConfig] = React.useState<KindsState>({ status: "idle" })
  const [dialog, setDialog] = React.useState<{ open: boolean; donor: PresetDonor | null; session: number }>({
    open: false,
    donor: null,
    session: 0,
  })
  const [version, setVersion] = React.useState(0)

  const needKinds = enabled && dialog.open && config.status === "idle"
  React.useEffect(() => {
    if (!needKinds) return
    let cancelled = false
    getQuickLogConfig()
      .then((c) => {
        if (cancelled) return
        setConfig(c.enabled ? { status: "ready", kinds: c.kinds, showPoints: c.showPoints } : { status: "failed" })
      })
      .catch(() => {
        if (!cancelled) setConfig({ status: "failed" })
      })
    return () => {
      cancelled = true
    }
  }, [needKinds])

  const open = React.useCallback((donor?: PresetDonor) => {
    setDialog((d) => ({ open: true, donor: donor ?? null, session: d.session + 1 }))
    // A failed load is tried again each time the window opens.
    setConfig((c) => (c.status === "failed" ? { status: "idle" } : c))
  }, [])
  const bump = React.useCallback(() => setVersion((v) => v + 1), [])
  const close = React.useCallback(() => setDialog((d) => ({ ...d, open: false })), [])

  const value = React.useMemo(
    () => ({ enabled, open, version, changed: bump }),
    [enabled, open, version, bump]
  )

  return (
    <QuickLogContext.Provider value={value}>
      {children}
      {enabled && (
        <Dialog
          open={dialog.open}
          onOpenChange={(next) => setDialog((d) => ({ ...d, open: next }))}
        >
          <DialogContent className={`sm:max-w-md ${V2_WINDOW_FIT}`}>
            {dialog.open &&
              (config.status === "ready" ? (
                <QuickLogForm
                  key={dialog.session}
                  kinds={config.kinds}
                  showPoints={config.showPoints}
                  presetDonor={dialog.donor}
                  onClose={close}
                  onChanged={bump}
                />
              ) : (
                <QuickLogLoading
                  failed={config.status === "failed"}
                  onRetry={() => setConfig({ status: "idle" })}
                  onClose={close}
                />
              ))}
          </DialogContent>
        </Dialog>
      )}
    </QuickLogContext.Provider>
  )
}

type KindsState =
  | { status: "idle" }
  | { status: "failed" }
  | { status: "ready"; kinds: QuickLogKindOption[]; showPoints: boolean }

/** The window while the kinds load (the first open only), or if they could not be loaded. */
function QuickLogLoading({
  failed,
  onRetry,
  onClose,
}: {
  failed: boolean
  onRetry: () => void
  onClose: () => void
}) {
  return (
    <>
      <DialogHeader>
        <DialogTitle>Log a touchpoint</DialogTitle>
        <DialogDescription>Pick what happened. A note is optional.</DialogDescription>
      </DialogHeader>
      {failed ? (
        <p role="alert" className="py-6 text-sm text-muted-foreground">
          Couldn&apos;t load this.
        </p>
      ) : (
        <div className="flex justify-center py-8" aria-busy="true" aria-live="polite">
          <Spinner />
          <span className="sr-only">Loading</span>
        </div>
      )}
      <DialogFooter>
        <Button variant="outline" onClick={onClose}>
          Cancel
        </Button>
        {failed && <Button onClick={onRetry}>Try again</Button>}
      </DialogFooter>
    </>
  )
}

function DonorPicker({ onPick }: { onPick: (donor: PresetDonor) => void }) {
  const [query, setQuery] = React.useState("")
  const [results, setResults] = React.useState<SearchDonorResult[]>([])
  const [loading, setLoading] = React.useState(false)

  React.useEffect(() => {
    const q = query.trim()
    if (!q) return
    let cancelled = false
    const timer = setTimeout(() => {
      setLoading(true)
      searchDonors(q)
        .then((r) => {
          if (!cancelled) setResults(r.slice(0, 6))
        })
        .catch(() => {
          if (!cancelled) setResults([])
        })
        .finally(() => {
          if (!cancelled) setLoading(false)
        })
    }, 200)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [query])

  const shown = query.trim() ? results : []

  return (
    <div className="space-y-2">
      <Label htmlFor="quick-log-donor">Donor</Label>
      <div className="relative">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          id="quick-log-donor"
          autoFocus
          autoComplete="off"
          placeholder="Search by name or email"
          className="pl-8"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        {loading && <Spinner className="absolute right-2.5 top-1/2 size-4 -translate-y-1/2" />}
      </div>
      {shown.length > 0 && (
        <ul className="max-h-48 overflow-y-auto rounded-md border" aria-label="Matching donors">
          {shown.map((d) => (
            <li key={d.id}>
              <button
                type="button"
                className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-muted focus-visible:bg-muted focus-visible:outline-none"
                onClick={() => onPick({ id: d.id, name: d.display_name ?? "Unnamed donor" })}
              >
                <span className="min-w-0 truncate">{d.display_name ?? "Unnamed donor"}</span>
                {/* Lifetime giving tells apart donors who share a name. */}
                <span className="shrink-0 tabular-nums text-xs text-muted-foreground">
                  {formatCurrency(d.total_lifetime_value)} lifetime
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {query.trim() && !loading && shown.length === 0 && (
        <p className="text-sm text-muted-foreground">No donors match &ldquo;{query.trim()}&rdquo;.</p>
      )}
    </div>
  )
}

function QuickLogForm({
  kinds,
  showPoints,
  presetDonor,
  onClose,
  onChanged,
}: {
  kinds: QuickLogKindOption[]
  showPoints: boolean
  presetDonor: PresetDonor | null
  onClose: () => void
  onChanged: () => void
}) {
  const [donor, setDonor] = React.useState<PresetDonor | null>(presetDonor)
  const [kind, setKind] = React.useState<string | null>(null)
  const [note, setNote] = React.useState("")
  const [saving, setSaving] = React.useState(false)

  const canSave = !!donor && !!kind && !saving

  const save = async () => {
    if (!donor || !kind) return
    setSaving(true)
    const result = await quickLogTouchpoint({ donorId: donor.id, kind, note })
    setSaving(false)
    if (!result.ok) {
      toast.error(result.error)
      return
    }
    onChanged()
    onClose()

    const title = showPoints && result.points > 0 ? `${result.kindLabel} logged · +${result.points}` : `${result.kindLabel} logged`
    const meterText = result.meter
      ? ` · ${result.meter.fill} / ${result.meter.capacity}${result.meter.ready ? " · Ready to ask" : ""}`
      : ""
    toast.success(title, {
      description: `${result.donorName}${meterText}`,
      duration: 8000, // long enough to reach Undo
      action: {
        label: "Undo",
        onClick: async () => {
          const undone = await undoQuickLog(result.interactionId)
          if (!undone.ok) {
            toast.error(undone.error)
            return
          }
          toast("Touchpoint removed")
          onChanged()
        },
      },
    })
  }

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault()
        void save()
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && canSave) {
          e.preventDefault()
          void save()
        }
      }}
    >
      <DialogHeader>
        <DialogTitle>Log a touchpoint</DialogTitle>
        <DialogDescription>Pick what happened. A note is optional.</DialogDescription>
      </DialogHeader>

      {donor ? (
        <div className="flex items-center justify-between gap-2 rounded-md border bg-muted/40 px-3 py-2">
          <span className="min-w-0 truncate text-sm font-medium">{donor.name}</span>
          {!presetDonor && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-6 shrink-0"
              aria-label="Choose a different donor"
              onClick={() => setDonor(null)}
            >
              <X className="size-3.5" />
            </Button>
          )}
        </div>
      ) : (
        <DonorPicker onPick={setDonor} />
      )}

      <div className="space-y-2">
        <Label id="quick-log-kind-label">What was it?</Label>
        <div role="radiogroup" aria-labelledby="quick-log-kind-label" className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {kinds.map((k) => (
            <button
              key={k.key}
              type="button"
              role="radio"
              aria-checked={kind === k.key}
              onClick={() => setKind(k.key)}
              className={cn(
                "flex min-h-11 items-center justify-between gap-2 rounded-md border px-3 py-2 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                kind === k.key
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border hover:bg-muted"
              )}
            >
              <span className="font-medium">{k.label}</span>
              {showPoints && k.points > 0 && (
                <span className={cn("tabular-nums text-xs", kind === k.key ? "opacity-80" : "text-muted-foreground")}>
                  +{k.points}
                </span>
              )}
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="quick-log-note">Note (optional)</Label>
        <Textarea
          id="quick-log-note"
          rows={2}
          placeholder="Anything worth remembering"
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </div>

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
          Cancel
        </Button>
        <Button type="submit" disabled={!canSave}>
          {saving ? "Saving…" : "Log touchpoint"}
        </Button>
      </DialogFooter>
    </form>
  )
}
