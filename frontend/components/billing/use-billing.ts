"use client"

import * as React from "react"
import { useRouter, useSearchParams } from "next/navigation"
import { toast } from "sonner"

import type { SelfServePlan } from "@/lib/billing/price-map"
import type { BillingView, PlanChoice } from "@/lib/billing/rules"
import type { BillingDetails, ChangePreview } from "@/lib/billing/service"
import { initialBillingInterval, type BillingInterval } from "@/lib/subscription"
import type { SubscriptionPlan } from "@/types/database"

/**
 * Everything Settings → Billing does, for both the v1 and the v2 page: load
 * the plan and Stripe details, start a plan, preview and make a switch,
 * cancel or keep a plan, and open Stripe's card form. The two pages only
 * draw it.
 */

export type BillingStatus = {
  subscription: {
    planId: SubscriptionPlan
    planName: string
    status: string
    trialEndsAt: string | null
    currentPeriodEnd: string | null
    cancelAtPeriodEnd: boolean
  }
  limits: { maxDonors: number; maxAiInsightsPerMonth: number; maxChatMessagesPerMonth: number }
  usage: { donors: number; aiInsights: number; chatMessages: number }
  hasStripeCustomer: boolean
  preferredInterval?: BillingInterval | null
  billing: { view: BillingView; canManage: boolean; trialTier: SelfServePlan | null }
}

export type Loadable<T> = { phase: "loading" } | { phase: "error" } | { phase: "ready"; value: T }

type Result<T> = { ok: true; value: T } | { ok: false; error: string; code?: string }

async function postJson<T>(url: string, body?: unknown): Promise<Result<T>> {
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const json = (await res.json().catch(() => ({}))) as T & { error?: string; code?: string }
    if (!res.ok) return { ok: false, error: json.error ?? "Something went wrong. Please try again.", code: json.code }
    return { ok: true, value: json }
  } catch {
    return { ok: false, error: "Couldn't reach Vantage. Check your connection and try again." }
  }
}

export function useBilling() {
  const searchParams = useSearchParams()
  const router = useRouter()
  const [status, setStatus] = React.useState<Loadable<BillingStatus>>({ phase: "loading" })
  const [details, setDetails] = React.useState<Loadable<BillingDetails>>({ phase: "loading" })
  // Read once, as the page opens: the address changes later (back from Stripe).
  const [intervalFromAddress] = React.useState(() => searchParams.get("interval"))
  const [interval, setIntervalState] = React.useState<BillingInterval>(() => initialBillingInterval(intervalFromAddress, null))
  const intervalTouched = React.useRef(false)
  // A subscriber's own interval comes first, so their plan shows as current.
  const subscribedInterval = React.useRef<BillingInterval | null>(null)
  /** What is in flight: a plan key, "card", "cancel", "resume", or null. */
  const [busy, setBusy] = React.useState<string | null>(null)

  const loadStatus = React.useCallback(async () => {
    try {
      const res = await fetch("/api/stripe/status")
      if (!res.ok) throw new Error()
      const json = (await res.json()) as BillingStatus
      setStatus({ phase: "ready", value: json })
      if (!intervalTouched.current) {
        setIntervalState(subscribedInterval.current ?? initialBillingInterval(intervalFromAddress, json.preferredInterval))
      }
    } catch {
      setStatus((s) => (s.phase === "ready" ? s : { phase: "error" }))
    }
  }, [intervalFromAddress])

  const loadDetails = React.useCallback(async () => {
    try {
      const res = await fetch("/api/stripe/details")
      if (!res.ok) throw new Error()
      const value = (await res.json()) as BillingDetails
      setDetails({ phase: "ready", value })
      subscribedInterval.current = value.subscription?.interval ?? null
      if (!intervalTouched.current && subscribedInterval.current) setIntervalState(subscribedInterval.current)
    } catch {
      setDetails({ phase: "error" })
    }
  }, [])

  const reload = React.useCallback(async () => {
    await Promise.all([loadStatus(), loadDetails()])
  }, [loadStatus, loadDetails])

  const retryStatus = React.useCallback(() => {
    setStatus({ phase: "loading" })
    void loadStatus()
  }, [loadStatus])

  const retryDetails = React.useCallback(() => {
    setDetails({ phase: "loading" })
    void loadDetails()
  }, [loadDetails])

  React.useEffect(() => {
    void Promise.resolve().then(reload)
  }, [reload])

  // Back from Stripe: confirm a checkout directly with Stripe so the plan
  // updates now (without waiting on the webhook), or say the card was saved.
  const checkoutSessionId = searchParams.get("session_id")
  const cardUpdated = searchParams.get("card") === "updated"
  React.useEffect(() => {
    if (!checkoutSessionId && !cardUpdated) return
    let cancelled = false
    ;(async () => {
      if (checkoutSessionId) {
        const result = await postJson<{ status?: string }>("/api/stripe/confirm", { session_id: checkoutSessionId })
        if (cancelled) return
        const s = result.ok ? result.value.status : undefined
        if (s === "confirmed" || s === "already_synced") toast.success("Payment received. Your plan is active.")
        else if (s === "pending" || !result.ok) toast.message("Payment is processing. Your plan will update shortly.")
        else toast.error("We couldn't confirm your payment. If you were charged, email support@vantagedonorai.com.")
      } else {
        toast.success("Card updated.")
      }
      if (cancelled) return
      void reload()
      // Drop the return words so a reload doesn't repeat this.
      router.replace("/settings?tab=billing", { scroll: false })
    })()
    return () => {
      cancelled = true
    }
  }, [checkoutSessionId, cardUpdated, reload, router])

  const setInterval = React.useCallback((next: BillingInterval) => {
    intervalTouched.current = true
    setIntervalState(next)
  }, [])

  /** Start a paid plan through Stripe Checkout (trial or ended plan only). */
  const checkout = React.useCallback(async (choice: PlanChoice) => {
    setBusy(choice.plan)
    const result = await postJson<{ url?: string }>("/api/stripe/checkout", choice)
    if (result.ok && result.value.url) {
      window.location.href = result.value.url
      return
    }
    toast.error(result.ok ? "Could not start checkout." : result.error)
    setBusy(null)
  }, [])

  const preview = React.useCallback(async (choice: PlanChoice): Promise<Result<ChangePreview>> => {
    const result = await postJson<{ preview: ChangePreview }>("/api/stripe/change", choice)
    return result.ok ? { ok: true, value: result.value.preview } : result
  }, [])

  /**
   * Make a previewed switch. Returns null when done, or what to say in place;
   * `expired` means the price shown is out of date and should be worked out again.
   */
  const confirmChange = React.useCallback(
    async (
      choice: PlanChoice,
      prorationDate: number,
      doneMessage: string
    ): Promise<{ message: string; expired: boolean } | null> => {
      setBusy(choice.plan)
      const result = await postJson("/api/stripe/change", { ...choice, confirm: true, prorationDate })
      setBusy(null)
      if (!result.ok) return { message: result.error, expired: result.code === "preview_expired" }
      toast.success(doneMessage)
      await reload()
      return null
    },
    [reload]
  )

  const setCancel = React.useCallback(
    async (cancel: boolean): Promise<string | null> => {
      setBusy(cancel ? "cancel" : "resume")
      const result = await postJson("/api/stripe/cancel", { action: cancel ? "cancel" : "resume" })
      setBusy(null)
      if (!result.ok) return result.error
      toast.success(cancel ? "Your plan is set to end." : "Your plan will carry on.")
      await reload()
      return null
    },
    [reload]
  )

  /** Open Stripe's card form; it brings the person back here. */
  const updateCard = React.useCallback(async () => {
    setBusy("card")
    const result = await postJson<{ url?: string }>("/api/stripe/portal")
    if (result.ok && result.value.url) {
      window.location.href = result.value.url
      return
    }
    toast.error(result.ok ? "Could not open the card form." : result.error)
    setBusy(null)
  }, [])

  return {
    status,
    details,
    interval,
    setInterval,
    busy,
    reload,
    retryStatus,
    retryDetails,
    checkout,
    preview,
    confirmChange,
    setCancel,
    updateCard,
  }
}

export type UseBilling = ReturnType<typeof useBilling>
