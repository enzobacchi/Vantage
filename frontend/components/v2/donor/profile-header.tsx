"use client"

import * as React from "react"
import Link from "next/link"
import { ChevronLeft, Mail, Phone, Plus } from "lucide-react"

import { EmailComposeDialog } from "@/components/email/email-compose-dialog"
import { useQuickLog } from "@/components/touchpoints/quick-log"
import { BTN_PRIMARY, BTN_SECONDARY, LINK_FOCUS } from "@/components/v2/home/home-utils"
import { viewHref } from "@/lib/app-shell"
import { emailEnabled } from "@/lib/features"
import type { ProfileDonor } from "@/lib/donor-profile/types"

function initialsOf(donor: ProfileDonor): string {
  const first = donor.firstName?.trim() ?? ""
  const last = donor.lastName?.trim() ?? ""
  if (donor.donorType === "individual" && first && last) {
    return `${first.charAt(0)}${last.charAt(0)}`.toUpperCase()
  }
  const words = donor.name.trim().split(/\s+/).filter(Boolean)
  return words
    .slice(0, 2)
    .map((w) => w.charAt(0))
    .join("")
    .toUpperCase()
}

export function ProfileHeader({
  donor,
  headerLine,
  canLog,
}: {
  donor: ProfileDonor
  headerLine: string | null
  canLog: boolean
}) {
  const quickLog = useQuickLog()
  const [composeOpen, setComposeOpen] = React.useState(false)
  const phone = donor.phone?.trim() ?? ""
  const email = donor.email?.trim() ?? ""

  return (
    <header className="flex flex-col gap-2">
      <Link
        prefetch={false}
        href={viewHref("donor-crm")}
        className={`${LINK_FOCUS} -ml-1 inline-flex h-11 w-fit items-center gap-1 px-1 text-ink-2 hover:text-ink`}
      >
        <ChevronLeft aria-hidden="true" size={18} strokeWidth={1.75} />
        All donors
      </Link>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-4">
        <div
          aria-hidden="true"
          className="flex size-14 shrink-0 items-center justify-center rounded-full bg-indigo-soft text-xl font-semibold text-indigo-text sm:size-[72px] sm:text-2xl"
        >
          {initialsOf(donor)}
        </div>
        <div className="flex min-w-0 flex-[1_1_240px] flex-col gap-1">
          <h1
            data-testid="profile-name"
            className="m-0 break-words text-[28px]/[36px] font-bold text-ink md:text-[36px]/[44px]"
          >
            {donor.name}
          </h1>
          {headerLine !== null && (
            <p data-testid="profile-header-line" className="m-0 text-ink-2">
              {headerLine}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-3 sm:ml-auto sm:justify-end">
          {phone && (
            <a data-testid="profile-call" href={`tel:${phone}`} className={BTN_SECONDARY}>
              <Phone aria-hidden="true" size={18} strokeWidth={1.75} />
              Call
            </a>
          )}
          {email &&
            (emailEnabled ? (
              <button
                type="button"
                data-testid="profile-write"
                onClick={() => setComposeOpen(true)}
                className={BTN_SECONDARY}
              >
                <Mail aria-hidden="true" size={18} strokeWidth={1.75} />
                Write
              </button>
            ) : (
              <a data-testid="profile-write" href={`mailto:${email}`} className={BTN_SECONDARY}>
                <Mail aria-hidden="true" size={18} strokeWidth={1.75} />
                Write
              </a>
            ))}
          {canLog && quickLog.enabled && (
            <button
              type="button"
              data-testid="profile-log"
              onClick={() => quickLog.open({ id: donor.id, name: donor.name })}
              className={BTN_PRIMARY}
            >
              <Plus aria-hidden="true" size={18} strokeWidth={1.75} />
              Log a touchpoint
            </button>
          )}
        </div>
      </div>
      {emailEnabled && email && (
        <EmailComposeDialog
          open={composeOpen}
          onOpenChange={setComposeOpen}
          mode="single"
          recipient={{ donorId: donor.id, donorEmail: donor.email, donorName: donor.name }}
        />
      )}
    </header>
  )
}
