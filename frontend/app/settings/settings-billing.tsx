"use client"

import * as React from "react"
import { useRouter, useSearchParams } from "next/navigation"
import {
  Building2,
  CreditCard,
  ExternalLink,
  Mail,
  Sparkles,
  Database,
  MessageSquare,
  Crown,
  AlertCircle,
  AlertTriangle,
} from "lucide-react"
import { toast } from "sonner"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Progress } from "@/components/ui/progress"
import { Spinner } from "@/components/ui/spinner"
import { Switch } from "@/components/ui/switch"

import { SettingsDataExport } from "@/app/settings/settings-data-export"
import {
  ENTERPRISE_DONOR_LABEL,
  PLANS,
  donorLimitLabel,
  initialBillingInterval,
  scoutLimitLabel,
  type BillingInterval,
} from "@/lib/subscription"
import type { SubscriptionPlan } from "@/types/database"

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 })

type SubStatus = {
  subscription: {
    planId: SubscriptionPlan
    planName: string
    status: string
    trialEndsAt: string | null
    currentPeriodEnd: string | null
    cancelAtPeriodEnd: boolean
  }
  limits: {
    maxDonors: number
    maxAiInsightsPerMonth: number
  }
  usage: {
    donors: number
    aiInsights: number
  }
  plan: {
    name: string
    description: string
    monthlyPrice: number
    features: string[]
  }
  hasStripeCustomer: boolean
  /** Monthly or yearly as the viewer picked on the website at signup, if they did. */
  preferredInterval?: BillingInterval | null
}

const STATUS_LABELS: Record<string, { label: string; variant: "default" | "secondary" | "destructive" | "outline" }> = {
  trialing: { label: "Trial", variant: "secondary" },
  active: { label: "Active", variant: "default" },
  past_due: { label: "Past Due", variant: "destructive" },
  canceled: { label: "Canceled", variant: "destructive" },
  unpaid: { label: "Unpaid", variant: "destructive" },
}

const PLAN_ORDER: SubscriptionPlan[] = ["trial", "essentials", "growth", "pro", "enterprise"]

export function SettingsBilling() {
  const [data, setData] = React.useState<SubStatus | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [actionLoading, setActionLoading] = React.useState<string | null>(null)
  const searchParams = useSearchParams()
  const router = useRouter()
  // Starts on the address's ?interval= (the trial-ending email can link to
  // it); otherwise on the choice saved at signup once the status arrives.
  // Read once, as the page opens: the address changes later (back from
  // checkout) and must not re-run the status request.
  const [intervalFromAddress] = React.useState(() => searchParams.get("interval"))
  const [billingInterval, setBillingInterval] = React.useState<BillingInterval>(() =>
    initialBillingInterval(intervalFromAddress, null)
  )
  const intervalTouched = React.useRef(false)

  const fetchStatus = React.useCallback(async () => {
    try {
      const res = await fetch("/api/stripe/status")
      if (!res.ok) throw new Error("Failed to load billing status")
      const json = (await res.json()) as SubStatus
      setData(json)
      if (!intervalTouched.current) {
        setBillingInterval(initialBillingInterval(intervalFromAddress, json.preferredInterval))
      }
    } catch {
      toast.error("Could not load billing information")
    } finally {
      setLoading(false)
    }
  }, [intervalFromAddress])

  React.useEffect(() => {
    fetchStatus()
  }, [fetchStatus])

  // Back from Stripe checkout: confirm the payment with Stripe directly so the
  // plan updates now, without waiting on (or depending on) the webhook.
  const checkoutSessionId = searchParams.get("session_id")
  React.useEffect(() => {
    if (!checkoutSessionId) return
    let cancelled = false
    ;(async () => {
      try {
        const res = await fetch("/api/stripe/confirm", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ session_id: checkoutSessionId }),
        })
        const json = (await res.json().catch(() => ({}))) as { status?: string }
        if (cancelled) return
        if (json.status === "confirmed" || json.status === "already_synced") {
          toast.success("Payment successful — your plan is active.")
        } else if (json.status === "pending" || res.status >= 500) {
          toast.message("Payment is processing. Your plan will update shortly.")
        } else {
          toast.error("We couldn't confirm your payment. If you were charged, email support@vantagedonorai.com.")
        }
      } catch {
        if (!cancelled) toast.message("Payment received. Your plan will update shortly.")
      }
      if (cancelled) return
      fetchStatus()
      // Drop session_id so a reload doesn't re-run this and repeat the toast.
      router.replace("/settings?tab=billing", { scroll: false })
    })()
    return () => {
      cancelled = true
    }
  }, [checkoutSessionId, fetchStatus, router])

  async function handleCheckout(plan: SubscriptionPlan) {
    setActionLoading(plan)
    try {
      const res = await fetch("/api/stripe/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ plan, interval: billingInterval }),
      })
      const json = (await res.json()) as { url?: string; error?: string }
      if (json.url) {
        window.location.href = json.url
      } else {
        toast.error(json.error ?? "Could not start checkout")
      }
    } catch {
      toast.error("Could not start checkout")
    } finally {
      setActionLoading(null)
    }
  }

  async function handlePortal() {
    setActionLoading("portal")
    try {
      const res = await fetch("/api/stripe/portal", { method: "POST" })
      const json = (await res.json()) as { url?: string; error?: string }
      if (json.url) {
        window.location.href = json.url
      } else {
        toast.error(json.error ?? "Could not open billing portal")
      }
    } catch {
      toast.error("Could not open billing portal")
    } finally {
      setActionLoading(null)
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-16">
        <Spinner className="size-6" />
      </div>
    )
  }

  if (!data) {
    return (
      <div className="rounded-xl border border-dashed border-border bg-muted/20 p-12 text-center">
        <AlertCircle className="mx-auto size-12 text-muted-foreground/50" strokeWidth={1.5} />
        <h3 className="mt-4 text-lg font-semibold">Unable to load billing</h3>
        <p className="mt-2 text-sm text-muted-foreground">
          Please try again later or contact support.
        </p>
      </div>
    )
  }

  const { subscription: sub, limits, usage, hasStripeCustomer } = data
  const statusInfo = STATUS_LABELS[sub.status] ?? { label: sub.status, variant: "outline" as const }
  const currentPlanIdx = PLAN_ORDER.indexOf(sub.planId)
  const isTrialing = sub.status === "trialing"
  const isCanceled = sub.status === "canceled"
  const trialDaysLeft = sub.trialEndsAt
    ? Math.max(0, Math.ceil((new Date(sub.trialEndsAt).getTime() - Date.now()) / 86_400_000))
    : null

  // "Locked" = the app is gated (proxy redirects the user here): an expired
  // trial, or any non-active/non-trialing status (canceled, past_due, unpaid).
  const isTrialExpired =
    sub.status === "trialing" && !!sub.trialEndsAt && new Date(sub.trialEndsAt).getTime() < Date.now()
  const isInactive = sub.status !== "active" && sub.status !== "trialing"
  const isLocked = isTrialExpired || isInactive

  // Usage alert thresholds
  const donorPct = limits.maxDonors > 0 ? Math.round((usage.donors / limits.maxDonors) * 100) : 0
  const aiPct = limits.maxAiInsightsPerMonth > 0 ? Math.round((usage.aiInsights / limits.maxAiInsightsPerMonth) * 100) : 0
  const alerts: { type: "warning" | "critical"; message: string }[] = []
  if (donorPct >= 100) {
    alerts.push({ type: "critical", message: `You've reached your donor limit (${usage.donors.toLocaleString()}/${limits.maxDonors.toLocaleString()}). Upgrade to add more donors.` })
  } else if (donorPct >= 80) {
    alerts.push({ type: "warning", message: `You're using ${donorPct}% of your donor limit (${usage.donors.toLocaleString()}/${limits.maxDonors.toLocaleString()}). Consider upgrading soon.` })
  }
  if (limits.maxAiInsightsPerMonth > 0) {
    if (aiPct >= 100) {
      alerts.push({ type: "critical", message: `You've used all ${limits.maxAiInsightsPerMonth} AI insights this month. Upgrade for more.` })
    } else if (aiPct >= 80) {
      alerts.push({ type: "warning", message: `You've used ${usage.aiInsights} of ${limits.maxAiInsightsPerMonth} AI insights this month (${aiPct}%). ` })
    }
  }

  return (
    <div className="space-y-8">
      <div>
        <h3 className="text-lg font-medium">Billing</h3>
        <p className="text-[0.8rem] text-muted-foreground mt-0.5">
          Manage your subscription, plan limits, and payment methods.
        </p>
      </div>

      {/* Locked state — the app is gated to this page until they subscribe */}
      {isLocked && (
        <Card className="max-w-2xl border-warning-500/40 bg-warning-500/5 dark:border-warning-400/30 dark:bg-warning-400/10">
          <CardContent className="flex flex-col gap-4 p-6 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-warning-500/15 text-warning-600 dark:text-warning-400">
                <AlertTriangle className="size-5" strokeWidth={1.5} />
              </div>
              <div>
                <h4 className="text-base font-semibold text-warning-800 dark:text-warning-200">
                  {isTrialExpired ? "Your free trial has ended" : "Your subscription is inactive"}
                </h4>
                <p className="mt-0.5 text-sm text-warning-700/90 dark:text-warning-300/90">
                  Choose a plan below to restore access to your donors, reports, and AI
                  features. Your data is safe and waiting.
                </p>
              </div>
            </div>
            <Button
              className="shrink-0"
              onClick={() =>
                document
                  .getElementById("plan-comparison")
                  ?.scrollIntoView({ behavior: "smooth" })
              }
            >
              Choose a plan
            </Button>
          </CardContent>
        </Card>
      )}

      {/* While locked, the export card is the only way to take data out. */}
      {isLocked && <SettingsDataExport className="max-w-2xl" />}

      {/* Current plan card */}
      <Card className="max-w-2xl">
        <CardHeader>
          <div className="flex items-center justify-between">
            <CardTitle className="flex items-center gap-2">
              <Crown className="size-5" strokeWidth={1.5} />
              {sub.planName}
            </CardTitle>
            <Badge variant={statusInfo.variant}>{statusInfo.label}</Badge>
          </div>
          <CardDescription>
            {isTrialing && trialDaysLeft !== null && (
              <span>
                {trialDaysLeft === 0
                  ? "Your trial expires today. "
                  : `${trialDaysLeft} day${trialDaysLeft === 1 ? "" : "s"} left in your trial. `}
                Upgrade to keep using Vantage.
              </span>
            )}
            {sub.cancelAtPeriodEnd && sub.currentPeriodEnd && (
              <span>
                Your plan will be canceled on{" "}
                {new Date(sub.currentPeriodEnd).toLocaleDateString("en-US", {
                  month: "long",
                  day: "numeric",
                  year: "numeric",
                })}
                .
              </span>
            )}
            {!isTrialing && !isCanceled && !sub.cancelAtPeriodEnd && sub.currentPeriodEnd && (
              <span>
                Renews on{" "}
                {new Date(sub.currentPeriodEnd).toLocaleDateString("en-US", {
                  month: "long",
                  day: "numeric",
                  year: "numeric",
                })}
              </span>
            )}
            {isCanceled && <span>Your subscription has been canceled.</span>}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {/* Usage meters */}
          <UsageMeter
            icon={<Database className="size-4 shrink-0" strokeWidth={1.5} />}
            label="Donors"
            current={usage.donors}
            max={limits.maxDonors}
          />
          <UsageMeter
            icon={<Sparkles className="size-4 shrink-0" strokeWidth={1.5} />}
            label="AI insights this month"
            current={usage.aiInsights}
            max={limits.maxAiInsightsPerMonth}
          />
          {alerts.map((alert, i) => (
            <div
              key={i}
              className={`flex items-start gap-2 rounded-lg border px-3 py-2.5 text-sm ${
                alert.type === "critical"
                  ? "border-destructive/30 bg-destructive/5 text-destructive dark:border-destructive/40 dark:bg-destructive/10"
                  : "border-warning-500/30 bg-warning-500/5 text-warning-700 dark:border-warning-400/30 dark:bg-warning-500/10 dark:text-warning-400"
              }`}
            >
              {alert.type === "critical" ? (
                <AlertCircle className="mt-0.5 size-4 shrink-0" strokeWidth={1.5} />
              ) : (
                <AlertTriangle className="mt-0.5 size-4 shrink-0" strokeWidth={1.5} />
              )}
              <div className="flex-1">
                <span>{alert.message}</span>
                {sub.planId !== "pro" && sub.planId !== "enterprise" && (
                  <button
                    onClick={() => {
                      const el = document.getElementById("plan-comparison")
                      el?.scrollIntoView({ behavior: "smooth" })
                    }}
                    className="ml-1 font-medium underline underline-offset-2 hover:no-underline"
                  >
                    View plans
                  </button>
                )}
              </div>
            </div>
          ))}
        </CardContent>
        {hasStripeCustomer && (
          <CardFooter>
            <Button
              variant="outline"
              onClick={handlePortal}
              disabled={actionLoading === "portal"}
              className="gap-2"
            >
              {actionLoading === "portal" ? (
                <Spinner className="size-4" />
              ) : (
                <ExternalLink className="size-4" strokeWidth={1.5} />
              )}
              Manage payment & invoices
            </Button>
          </CardFooter>
        )}
      </Card>

      {/* Plan comparison */}
      <div id="plan-comparison">
        <h4 className="text-base font-medium mb-4">
          {isTrialing || isCanceled ? "Choose a plan" : "Change plan"}
        </h4>
        <div className="mb-4 flex items-center gap-3">
          <span className={`text-sm ${billingInterval === "monthly" ? "font-medium" : "text-muted-foreground"}`}>
            Monthly
          </span>
          <Switch
            checked={billingInterval === "annual"}
            onCheckedChange={(checked) => {
              intervalTouched.current = true
              setBillingInterval(checked ? "annual" : "monthly")
            }}
            aria-label="Toggle annual billing"
          />
          <span className={`text-sm ${billingInterval === "annual" ? "font-medium" : "text-muted-foreground"}`}>
            Annual
          </span>
          <Badge variant="secondary" className="text-xs">2 months free</Badge>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {(["essentials", "growth", "pro"] as const).map((planKey) => {
            const plan = PLANS[planKey]
            const planIdx = PLAN_ORDER.indexOf(planKey)
            const isCurrent = sub.planId === planKey && !isCanceled
            const isDowngrade = planIdx < currentPlanIdx && !isCanceled && !isTrialing

            return (
              <Card
                key={planKey}
                className={`flex flex-col ${
                  planKey === "growth"
                    ? "border-success-500/50 dark:border-success-400/30"
                    : ""
                }`}
              >
                <CardHeader>
                  <div className="flex items-center justify-between">
                    <CardTitle className="text-base">{plan.name}</CardTitle>
                    {planKey === "growth" && (
                      <Badge variant="secondary" className="text-xs">
                        Popular
                      </Badge>
                    )}
                  </div>
                  <CardDescription>{plan.description}</CardDescription>
                  <div className="pt-2">
                    <span className="text-3xl font-bold">
                      {usd.format(billingInterval === "annual" ? plan.annualPrice : plan.monthlyPrice)}
                    </span>
                    <span className="text-sm text-muted-foreground">
                      {billingInterval === "annual" ? " a year" : " a month"}
                    </span>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {billingInterval === "annual"
                        ? `Instead of ${usd.format(plan.monthlyPrice * 12)} paid monthly`
                        : `or ${usd.format(plan.annualPrice)} a year`}
                    </p>
                  </div>
                </CardHeader>
                <CardContent className="flex-1 space-y-4">
                  {/* Plan limits — the key differentiators */}
                  <div className="space-y-2">
                    <div className="flex items-center gap-2 text-sm font-medium">
                      <Database className="size-4 shrink-0 text-success-500" strokeWidth={1.5} />
                      <span>{donorLimitLabel(plan.maxDonors)}</span>
                    </div>
                    <div className="flex items-center gap-2 text-sm font-medium">
                      <MessageSquare className="size-4 shrink-0 text-success-500" strokeWidth={1.5} />
                      <span>{scoutLimitLabel(plan.maxChatMessagesPerMonth)}</span>
                    </div>
                    <div className="flex items-center gap-2 text-sm font-medium">
                      <Sparkles className="size-4 shrink-0 text-success-500" strokeWidth={1.5} />
                      <span>
                        {plan.maxAiInsightsPerMonth === 0
                          ? "Unlimited AI insights"
                          : `${plan.maxAiInsightsPerMonth} AI insights / month`}
                      </span>
                    </div>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    All features included — QuickBooks sync, fundraising pipeline, interaction tracking, batch receipts, map view, AI chat &amp; insights, and more.
                  </p>
                </CardContent>
                <CardFooter>
                  {isCurrent ? (
                    <Button className="w-full" disabled variant="outline">
                      Current plan
                    </Button>
                  ) : isDowngrade ? (
                    <Button
                      className="w-full"
                      variant="outline"
                      onClick={handlePortal}
                      disabled={!!actionLoading}
                    >
                      Manage in portal
                    </Button>
                  ) : (
                    <Button
                      className="w-full"
                      onClick={() => handleCheckout(planKey)}
                      disabled={!!actionLoading}
                    >
                      {actionLoading === planKey ? (
                        <Spinner className="size-4" />
                      ) : (
                        <>
                          <CreditCard className="mr-2 size-4" strokeWidth={1.5} />
                          {isTrialing || isCanceled ? "Subscribe" : "Upgrade"}
                        </>
                      )}
                    </Button>
                  )}
                </CardFooter>
              </Card>
            )
          })}
        </div>

        {/* Enterprise banner */}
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
            {sub.planId === "enterprise" && !isCanceled ? (
              <Badge variant="secondary" className="shrink-0">Current plan</Badge>
            ) : (
              <Button variant="outline" className="shrink-0 gap-2" asChild>
                <a href="mailto:sales@vantagedonorai.com?subject=Enterprise%20Plan%20Inquiry">
                  <Mail className="size-4" strokeWidth={1.5} />
                  Contact us
                </a>
              </Button>
            )}
          </div>
        </Card>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Usage meter sub-component
// ---------------------------------------------------------------------------

function UsageMeter({
  icon,
  label,
  current,
  max,
}: {
  icon: React.ReactNode
  label: string
  current: number
  max: number
}) {
  const isUnlimited = max === 0
  const percentage = isUnlimited ? 0 : Math.min(100, Math.round((current / max) * 100))
  const isNearLimit = percentage >= 80
  const isAtLimit = percentage >= 100

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-sm">
        <span className="flex items-center gap-2 text-muted-foreground">
          {icon}
          {label}
        </span>
        <span className={isAtLimit ? "font-medium text-destructive" : ""}>
          {current.toLocaleString()}
          {isUnlimited ? "" : ` / ${max.toLocaleString()}`}
          {isUnlimited && (
            <span className="ml-1 text-xs text-muted-foreground">(unlimited)</span>
          )}
        </span>
      </div>
      {!isUnlimited && (
        <Progress
          value={percentage}
          className={`h-1.5 ${
            isAtLimit
              ? "[&>div]:bg-destructive"
              : isNearLimit
                ? "[&>div]:bg-warning-500"
                : ""
          }`}
        />
      )}
    </div>
  )
}
