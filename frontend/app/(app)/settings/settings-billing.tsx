"use client"

import * as React from "react"
import {
  AlertCircle,
  AlertTriangle,
  Building2,
  CreditCard,
  Crown,
  Database,
  ExternalLink,
  FileText,
  Mail,
  MessageSquare,
  Sparkles,
} from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Progress } from "@/components/ui/progress"
import { Spinner } from "@/components/ui/spinner"
import { Switch } from "@/components/ui/switch"

import { SettingsDataExport } from "@/app/(app)/settings/settings-data-export"
import { useBilling, type UseBilling } from "@/components/billing/use-billing"
import { billingModel, type BillingModel, type PlanRow, type Usage } from "@/lib/billing/model"
import type { ChangePreview } from "@/lib/billing/service"
import {
  CARD_NOTE,
  MANAGED_BY_ADMINS,
  SUPPORT_EMAIL,
  cancelQuestion,
  cardLine,
  changeButtonLabel,
  formatCents,
  formatDay,
  invoiceStatusWord,
  creditLine,
  overLimitWarning,
  perInterval,
  previewSentence,
  usageLabel,
  usageNote,
} from "@/lib/billing/words"
import { ENTERPRISE_DONOR_LABEL, PLANS } from "@/lib/subscription"

/**
 * Settings → Billing for v1 organisations. The behaviour (and every word)
 * comes from `useBilling` and `lib/billing/`, shared with the v2 page; this
 * file only draws it with the v1 components.
 */
export function SettingsBilling() {
  const billing = useBilling()
  const { status, details } = billing
  const timeZone = React.useMemo(() => Intl.DateTimeFormat().resolvedOptions().timeZone, [])

  if (status.phase === "loading") {
    return (
      <div className="flex items-center justify-center py-16">
        <Spinner className="size-6" />
      </div>
    )
  }

  if (status.phase === "error") {
    return (
      <div className="rounded-xl border border-dashed border-border bg-muted/20 p-12 text-center">
        <AlertCircle className="mx-auto size-12 text-muted-foreground/50" strokeWidth={1.5} />
        <h3 className="mt-4 text-lg font-semibold">Unable to load billing</h3>
        <p className="mt-2 text-sm text-muted-foreground">Please try again later or contact support.</p>
        <Button variant="outline" className="mt-4" onClick={billing.retryStatus}>
          Try again
        </Button>
      </div>
    )
  }

  const stripeDetails = details.phase === "ready" ? details.value : null
  const model = billingModel({
    status: status.value,
    stripe: stripeDetails?.subscription ?? null,
    interval: billing.interval,
    now: new Date(),
    timeZone,
  })
  const scrollToPlans = () => document.getElementById("plan-comparison")?.scrollIntoView({ behavior: "smooth" })

  return (
    <div className="space-y-8">
      <div>
        <h3 className="text-lg font-medium">Billing</h3>
        <p className="text-[0.8rem] text-muted-foreground mt-0.5">
          Your plan, what it holds, your card and your invoices.
        </p>
      </div>

      {/* Locked: the app is gated to this page until a plan is running again. */}
      {model.view === "locked" && (
        <Card className="max-w-2xl border-warning-500/40 bg-warning-500/5 dark:border-warning-400/30 dark:bg-warning-400/10">
          <CardContent className="flex flex-col gap-4 p-6 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-warning-500/15 text-warning-600 dark:text-warning-400">
                <AlertTriangle className="size-5" strokeWidth={1.5} />
              </div>
              <div>
                <h4 className="text-base font-semibold text-warning-800 dark:text-warning-200">{model.summary}</h4>
                {!model.canManage && (
                  <p className="mt-0.5 text-sm text-warning-700/90 dark:text-warning-300/90">
                    Ask an owner or admin on your team to pick a plan.
                  </p>
                )}
              </div>
            </div>
            {model.canManage && (
              <Button className="shrink-0" onClick={scrollToPlans}>
                Choose a plan
              </Button>
            )}
          </CardContent>
        </Card>
      )}

      {/* While locked, the export card is the only way to take data out. */}
      {model.view === "locked" && <SettingsDataExport className="max-w-2xl" />}

      <CurrentPlanCard model={model} billing={billing} />

      {model.shows.plans && <PlanComparison model={model} billing={billing} />}

      {model.shows.invoices && details.phase === "ready" && (details.value.invoices.length > 0 || model.view === "subscribed") && (
        <InvoicesCard invoices={details.value.invoices} />
      )}
      {model.shows.invoices && details.phase === "error" && (
        <Card className="max-w-2xl">
          <CardContent className="flex items-center justify-between gap-4 p-6 text-sm text-muted-foreground">
            Couldn&apos;t load your card and invoices.
            <Button variant="outline" size="sm" onClick={billing.retryDetails}>
              Try again
            </Button>
          </CardContent>
        </Card>
      )}

      {model.shows.cancel && <CancelPlan model={model} billing={billing} />}
    </div>
  )
}

function CurrentPlanCard({ model, billing }: { model: BillingModel; billing: UseBilling }) {
  const stripeDetails = billing.details.phase === "ready" ? billing.details.value : null
  const [resumeError, setResumeError] = React.useState<string | null>(null)
  return (
    <Card className="max-w-2xl">
      <CardHeader>
        <div className="flex items-center justify-between gap-3">
          <CardTitle className="flex items-center gap-2">
            <Crown className="size-5" strokeWidth={1.5} />
            {model.planName}
          </CardTitle>
          <Badge variant={model.owesPayment ? "destructive" : "secondary"}>{model.statusLabel}</Badge>
        </div>
        <CardDescription>
          {model.view === "locked" ? null : model.summary}
          {!model.canManage && model.view !== "managed" && <span className="block mt-1">{MANAGED_BY_ADMINS}</span>}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <UsageMeter icon={<Database className="size-4 shrink-0" strokeWidth={1.5} />} kind="people" usage={model.people} />
        <UsageMeter icon={<MessageSquare className="size-4 shrink-0" strokeWidth={1.5} />} kind="scout" usage={model.scout} />
        {model.note && (
          <p className="text-sm text-muted-foreground">
            {model.note}{" "}
            <a className="font-medium underline underline-offset-2" href={`mailto:${SUPPORT_EMAIL}?subject=Vantage%20billing`}>
              {SUPPORT_EMAIL}
            </a>
          </p>
        )}
        {model.shows.payment && (
          <div className="flex flex-col gap-3 border-t pt-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="text-sm">
              <p className="flex items-center gap-2">
                <CreditCard className="size-4 shrink-0 text-muted-foreground" strokeWidth={1.5} />
                <span data-testid="billing-card">
                  {stripeDetails?.card ? cardLine(stripeDetails.card) : billing.details.phase === "loading" ? "…" : "No card on file."}
                </span>
              </p>
              {creditLine(stripeDetails?.creditCents) && (
                <p className="mt-1 text-muted-foreground">
                  {creditLine(stripeDetails?.creditCents)}
                </p>
              )}
              {model.canManage && <p className="mt-1 text-xs text-muted-foreground">{CARD_NOTE}</p>}
            </div>
            {model.canManage && (
              <Button
                variant={model.owesPayment ? "default" : "outline"}
                onClick={() => void billing.updateCard()}
                disabled={!!billing.busy}
                className="shrink-0 gap-2"
                data-testid="billing-update-card"
              >
                {billing.busy === "card" ? <Spinner className="size-4" /> : <ExternalLink className="size-4" strokeWidth={1.5} />}
                Update card
              </Button>
            )}
          </div>
        )}
      </CardContent>
      {model.cancelScheduled && model.view === "subscribed" && model.canManage && (
        <CardFooter className="flex flex-col items-start gap-2">
          <Button
            variant="outline"
            data-testid="billing-resume"
            disabled={!!billing.busy}
            onClick={async () => setResumeError(await billing.setCancel(false))}
          >
            {billing.busy === "resume" ? <Spinner className="size-4" /> : "Keep my plan"}
          </Button>
          {resumeError && <p className="text-sm text-destructive">{resumeError}</p>}
        </CardFooter>
      )}
    </Card>
  )
}

function PlanComparison({ model, billing }: { model: BillingModel; billing: UseBilling }) {
  const [changing, setChanging] = React.useState<PlanRow | null>(null)
  const choosing = model.view === "trial" || model.view === "locked"
  return (
    <div id="plan-comparison">
      <h4 className="text-base font-medium mb-4">{choosing ? "Choose a plan" : "Change plan"}</h4>
      <div className="mb-4 flex items-center gap-3">
        <span className={`text-sm ${billing.interval === "monthly" ? "font-medium" : "text-muted-foreground"}`}>Monthly</span>
        <Switch
          checked={billing.interval === "annual"}
          onCheckedChange={(checked) => billing.setInterval(checked ? "annual" : "monthly")}
          aria-label="Toggle annual billing"
        />
        <span className={`text-sm ${billing.interval === "annual" ? "font-medium" : "text-muted-foreground"}`}>Annual</span>
        <Badge variant="secondary" className="text-xs">
          2 months free
        </Badge>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {model.rows.map((row) => (
          <Card key={row.plan} className="flex flex-col" data-testid={`billing-plan-${row.plan}`}>
            <CardHeader>
              <div className="flex items-center justify-between">
                <CardTitle className="text-base">{row.name}</CardTitle>
                {row.plan === "growth" && (
                  <Badge variant="secondary" className="text-xs">
                    Popular
                  </Badge>
                )}
              </div>
              <CardDescription>{row.description}</CardDescription>
              <div className="pt-2">
                <span className="text-3xl font-bold">${row.price.toLocaleString("en-US")}</span>
                <span className="text-sm text-muted-foreground"> {perInterval(row.interval)}</span>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {row.interval === "annual"
                    ? `Instead of $${(PLANS[row.plan].monthlyPrice * 12).toLocaleString("en-US")} paid monthly`
                    : `or $${PLANS[row.plan].annualPrice.toLocaleString("en-US")} a year`}
                </p>
              </div>
            </CardHeader>
            <CardContent className="flex-1 space-y-4">
              <div className="space-y-2">
                <div className="flex items-center gap-2 text-sm font-medium">
                  <Database className="size-4 shrink-0 text-muted-foreground" strokeWidth={1.5} />
                  <span>{PLANS[row.plan].maxDonors.toLocaleString("en-US")} people</span>
                </div>
                <div className="flex items-center gap-2 text-sm font-medium">
                  <MessageSquare className="size-4 shrink-0 text-muted-foreground" strokeWidth={1.5} />
                  <span>{PLANS[row.plan].maxChatMessagesPerMonth.toLocaleString("en-US")} Scout messages a month</span>
                </div>
                <div className="flex items-center gap-2 text-sm font-medium">
                  <Sparkles className="size-4 shrink-0 text-muted-foreground" strokeWidth={1.5} />
                  <span>
                    {PLANS[row.plan].maxAiInsightsPerMonth === 0
                      ? "Unlimited AI insights"
                      : `${PLANS[row.plan].maxAiInsightsPerMonth} AI insights a month`}
                  </span>
                </div>
              </div>
              <p className="text-xs text-muted-foreground">
                All features included — QuickBooks sync, fundraising pipeline, interaction tracking, batch receipts, map view, AI chat &amp; insights, and more.
              </p>
            </CardContent>
            <CardFooter>
              <PlanButton row={row} billing={billing} onChange={() => setChanging(row)} />
            </CardFooter>
          </Card>
        ))}
      </div>

      <Card className="mt-4">
        <div className="flex flex-col gap-4 p-6 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-4">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-muted">
              <Building2 className="size-5" strokeWidth={1.5} />
            </div>
            <div>
              <h4 className="text-base font-semibold">Enterprise</h4>
              <p className="text-sm text-muted-foreground">
                {ENTERPRISE_DONOR_LABEL} and unlimited AI insights. Custom pricing for large-scale organizations.
              </p>
            </div>
          </div>
          <Button variant="outline" className="shrink-0 gap-2" asChild>
            <a href="mailto:sales@vantagedonorai.com?subject=Enterprise%20Plan%20Inquiry">
              <Mail className="size-4" strokeWidth={1.5} />
              Contact us
            </a>
          </Button>
        </div>
      </Card>

      {changing && (
        <ChangeDialog
          key={`${changing.plan}-${changing.interval}`}
          row={changing}
          billing={billing}
          people={model.people.used}
          onClose={() => setChanging(null)}
        />
      )}
    </div>
  )
}

function PlanButton({ row, billing, onChange }: { row: PlanRow; billing: UseBilling; onChange: () => void }) {
  if (row.action === "current") {
    return (
      <Button className="w-full" disabled variant="outline">
        Current plan
      </Button>
    )
  }
  if (row.action === "change" && row.kind) {
    return (
      <Button
        className="w-full"
        variant="outline"
        onClick={onChange}
        disabled={!!billing.busy}
        data-testid={`billing-switch-${row.plan}`}
      >
        {changeButtonLabel(row.kind, row.name)}
      </Button>
    )
  }
  if (row.action === "checkout") {
    return (
      <Button
        className="w-full"
        onClick={() => void billing.checkout({ plan: row.plan, interval: row.interval })}
        disabled={!!billing.busy}
        data-testid={`billing-choose-${row.plan}`}
      >
        {billing.busy === row.plan ? (
          <Spinner className="size-4" />
        ) : (
          <>
            <CreditCard className="mr-2 size-4" strokeWidth={1.5} />
            Subscribe
          </>
        )}
      </Button>
    )
  }
  return null
}

type Preview = { phase: "loading" } | { phase: "ready"; value: ChangePreview } | { phase: "error"; message: string }

/** Confirm a switch: what it costs today and after, then Switch. */
function ChangeDialog({
  row,
  billing,
  people,
  onClose,
}: {
  row: PlanRow
  billing: UseBilling
  people: number
  onClose: () => void
}) {
  const [preview, setPreview] = React.useState<Preview>({ phase: "loading" })
  const [error, setError] = React.useState<string | null>(null)
  const choice = React.useMemo(() => ({ plan: row.plan, interval: row.interval }), [row.plan, row.interval])
  const load = billing.preview
  const busy = billing.busy === row.plan
  const label = changeButtonLabel(row.kind ?? "upgrade", row.name)
  const warning = row.kind === "downgrade" ? overLimitWarning(people, PLANS[row.plan].maxDonors, row.name) : null

  const fetchPreview = React.useCallback(async () => {
    setPreview({ phase: "loading" })
    const result = await load(choice)
    setPreview(result.ok ? { phase: "ready", value: result.value } : { phase: "error", message: result.error })
  }, [load, choice])

  React.useEffect(() => {
    void Promise.resolve().then(fetchPreview)
  }, [fetchPreview])

  async function confirm() {
    if (preview.phase !== "ready") return
    const e = await billing.confirmChange(
      choice,
      preview.value.prorationDate,
      `You're on ${row.name}, billed ${row.interval === "annual" ? "yearly" : "monthly"}.`
    )
    if (!e) return onClose()
    // An old price is worked out again, then the reason is shown under the new one.
    if (e.expired) await fetchPreview()
    setError(e.message)
  }

  return (
    <AlertDialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <AlertDialogContent data-testid={`billing-change-${row.plan}`}>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {label}
            {row.kind === "to_annual" || row.kind === "to_monthly" ? "" : `, billed ${row.interval === "annual" ? "yearly" : "monthly"}`}?
          </AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="space-y-2">
              {preview.phase === "loading" && (
                <span className="flex items-center gap-2">
                  <Spinner className="size-4" /> Working out the price…
                </span>
              )}
              {preview.phase === "error" && <span className="block text-destructive">{preview.message}</span>}
              {preview.phase === "ready" && (
                <span className="block" data-testid="billing-change-sentence">
                  {previewSentence({
                    amountDueCents: preview.value.amountDueCents,
                    creditCents: preview.value.creditCents,
                    creditUsedCents: preview.value.creditUsedCents,
                    renewalCents: preview.value.renewalCents,
                    interval: row.interval,
                    renewsOn: preview.value.renewsOn ? new Date(preview.value.renewsOn) : null,
                    now: new Date(),
                  })}
                </span>
              )}
              {warning && <span className="block">{warning}</span>}
              {error && <span className="block text-destructive">{error}</span>}
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          {preview.phase === "error" ? (
            <Button onClick={() => void fetchPreview()}>Try again</Button>
          ) : (
            <Button onClick={() => void confirm()} disabled={busy || preview.phase !== "ready"}>
              {busy ? <Spinner className="size-4" /> : label}
            </Button>
          )}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

function InvoicesCard({ invoices }: { invoices: { id: string; createdAt: string; amountCents: number; status: string | null; hostedUrl: string | null; pdfUrl: string | null }[] }) {
  const now = new Date()
  return (
    <Card className="max-w-2xl">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <FileText className="size-4" strokeWidth={1.5} />
          Invoices
        </CardTitle>
      </CardHeader>
      <CardContent>
        {invoices.length === 0 ? (
          <p className="text-sm text-muted-foreground">No invoices yet.</p>
        ) : (
          <ul className="divide-y text-sm" data-testid="billing-invoice-list">
            {invoices.map((inv) => {
              const unpaid = inv.status === "open" || inv.status === "uncollectible"
              return (
                <li key={inv.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                  <span className="w-36">{formatDay(inv.createdAt, now)}</span>
                  <span className="w-20 font-medium tabular-nums">{formatCents(Math.abs(inv.amountCents))}</span>
                  <Badge variant={unpaid ? "destructive" : "secondary"}>{invoiceStatusWord(inv.status, inv.amountCents)}</Badge>
                  <span className="flex gap-3">
                    {inv.hostedUrl && (
                      <a className="underline underline-offset-2 hover:no-underline" href={inv.hostedUrl} target="_blank" rel="noopener noreferrer">
                        View
                      </a>
                    )}
                    {inv.pdfUrl && (
                      <a className="underline underline-offset-2 hover:no-underline" href={inv.pdfUrl} target="_blank" rel="noopener noreferrer">
                        PDF
                      </a>
                    )}
                  </span>
                </li>
              )
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}

function CancelPlan({ model, billing }: { model: BillingModel; billing: UseBilling }) {
  const [open, setOpen] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const busy = billing.busy === "cancel"
  return (
    <div className="max-w-2xl">
      <button
        type="button"
        data-testid="billing-cancel"
        className="text-sm font-medium text-destructive underline-offset-2 hover:underline"
        onClick={() => setOpen(true)}
      >
        Cancel plan
      </button>
      <AlertDialog open={open} onOpenChange={(o) => !busy && setOpen(o)}>
        <AlertDialogContent data-testid="billing-cancel-confirm">
          <AlertDialogHeader>
            <AlertDialogTitle>Cancel your plan?</AlertDialogTitle>
            <AlertDialogDescription>
              {cancelQuestion(model.currentPeriodEnd, new Date()).replace(/^Cancel your plan\? /, "")}
              {error && <span className="mt-2 block text-destructive">{error}</span>}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={busy} autoFocus>
              Keep my plan
            </Button>
            <Button
              variant="destructive"
              data-testid="billing-cancel-yes"
              disabled={busy}
              onClick={async () => {
                const e = await billing.setCancel(true)
                if (e) setError(e)
                else setOpen(false)
              }}
            >
              {busy ? <Spinner className="size-4" /> : "Cancel plan"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

function UsageMeter({ icon, kind, usage }: { icon: React.ReactNode; kind: "people" | "scout"; usage: Usage }) {
  const note = usageNote(kind, usage.level, usage.cap)
  return (
    <div className="space-y-1.5" data-testid={`billing-usage-${kind}`}>
      <div className="flex items-center justify-between text-sm">
        <span className="flex items-center gap-2 text-muted-foreground">
          {icon}
          {kind === "people" ? "People" : "Scout messages this month"}
        </span>
        <span className={usage.level === "full" ? "font-medium text-destructive" : ""}>
          {usageLabel(kind, usage.used, usage.cap).replace(/ (people|Scout messages this month)$/, "")}
          {usage.level === "unlimited" && <span className="ml-1 text-xs text-muted-foreground">(no limit)</span>}
        </span>
      </div>
      {usage.level !== "unlimited" && (
        <Progress
          value={usage.percent}
          className={`h-1.5 ${usage.level === "full" ? "[&>div]:bg-destructive" : usage.level === "near" ? "[&>div]:bg-warning-500" : ""}`}
        />
      )}
      {note && <p className="text-xs text-muted-foreground">{note}</p>}
    </div>
  )
}
