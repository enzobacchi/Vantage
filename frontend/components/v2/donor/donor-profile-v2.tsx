"use client"

import * as React from "react"
import Link from "next/link"

import { getDonorProfileV2, type DonorProfileV2Data } from "@/app/actions/donor-profile"
import { useQuickLog } from "@/components/touchpoints/quick-log"
import { ComingUp } from "@/components/v2/donor/coming-up"
import { GivingCard } from "@/components/v2/donor/giving-card"
import { MoreAbout } from "@/components/v2/donor/more-about"
import { ProfileHeader, type ProfileBack } from "@/components/v2/donor/profile-header"
import { ProfileSkeleton } from "@/components/v2/donor/profile-skeleton"
import { ReachCard } from "@/components/v2/donor/reach-card"
import { ThingsToRemember } from "@/components/v2/donor/things-to-remember"
import { TimelineSection } from "@/components/v2/donor/timeline-section"
import { WhereThingsStand } from "@/components/v2/donor/where-things-stand"
import { BTN_SECONDARY, BTN_TEXT } from "@/components/v2/home/home-utils"
import { viewHref } from "@/lib/app-shell"

type Failure = "not_found" | "error"

const CENTRED = "mx-auto flex w-full max-w-[1208px] flex-col items-center gap-4 px-4 py-16 text-center md:px-10"

/** The Experience v2 donor profile. */
export function DonorProfileV2({ donorId, backTo = "donors" }: { donorId: string; backTo?: ProfileBack }) {
  const quickLog = useQuickLog()
  const [data, setData] = React.useState<DonorProfileV2Data | null>(null)
  const [failure, setFailure] = React.useState<Failure | null>(null)
  const requestId = React.useRef(0)

  const load = React.useCallback(
    async (silent: boolean) => {
      const id = ++requestId.current
      try {
        const result = await getDonorProfileV2({
          donorId,
          timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        })
        if (id !== requestId.current) return
        if (result.ok) {
          setData(result.data)
          setFailure(null)
        } else if (result.reason === "not_found") {
          // Also after a quiet reload: a donor deleted or merged elsewhere must not stay on screen.
          setData(null)
          setFailure("not_found")
        } else if (!silent) {
          setFailure("error")
        }
      } catch {
        if (id === requestId.current && !silent) setFailure("error")
      }
    },
    [donorId]
  )

  const retry = React.useCallback(() => {
    setFailure(null)
    setData(null)
    void Promise.resolve().then(() => load(false))
  }, [load])

  const reload = React.useCallback(() => {
    void load(true)
  }, [load])

  React.useEffect(() => {
    void Promise.resolve().then(() => load(false))
    const counter = requestId
    return () => {
      counter.current++
    }
  }, [load])

  const seenVersion = React.useRef(quickLog.version)
  React.useEffect(() => {
    if (quickLog.version === seenVersion.current) return
    seenVersion.current = quickLog.version
    reload()
  }, [quickLog.version, reload])

  if (failure && !data) {
    return (
      <div data-testid="profile-v2" className={CENTRED}>
        {failure === "not_found" ? (
          <>
            <p className="m-0 text-lg">We couldn&apos;t find this donor.</p>
            <Link prefetch={false} href={viewHref("donor-crm")} className={BTN_TEXT}>
              All donors
            </Link>
          </>
        ) : (
          <>
            <p className="m-0 text-lg">Couldn&apos;t load this donor.</p>
            <button type="button" onClick={retry} className={BTN_SECONDARY}>
              Try again
            </button>
          </>
        )}
      </div>
    )
  }
  if (!data) return <ProfileSkeleton />

  return (
    <div
      data-testid="profile-v2"
      className="mx-auto flex w-full max-w-[1208px] flex-col gap-10 px-4 py-6 text-ink sm:px-6 md:px-10 md:py-10"
    >
      <ProfileHeader
        donor={data.donor}
        headerLine={data.headerLine}
        canLog={data.features.quickLog}
        backTo={backTo}
      />
      <div className="flex flex-wrap items-stretch gap-6">
        <div className="min-w-0 flex-[999_1_560px]">
          <WhereThingsStand
            donor={data.donor}
            standing={data.standing}
            meterChoice={data.meterChoice}
            onRetry={reload}
            onChanged={reload}
          />
        </div>
        <div className="min-w-0 flex-[1_1_340px]">
          <ThingsToRemember donorId={data.donor.id} notes={data.notes} onRetry={reload} onChanged={reload} />
        </div>
      </div>
      <div className="flex flex-wrap items-start gap-10">
        <div className="flex min-w-0 flex-[999_1_560px] flex-col gap-10">
          <ComingUp donorId={data.donor.id} followUps={data.followUps} form={data.followUpForm} onRetry={reload} onChanged={reload} />
          <TimelineSection
            timeline={data.timeline}
            meterOn={data.features.meter}
            canLog={data.features.quickLog}
            onRetry={reload}
          />
        </div>
        <div className="flex min-w-0 flex-[1_1_340px] flex-col gap-6">
          <GivingCard giving={data.giving} onRetry={reload} />
          <ReachCard donor={data.donor} assignees={data.assignees} onChanged={reload} />
        </div>
      </div>
      <MoreAbout donor={data.donor} onChanged={reload} />
    </div>
  )
}
