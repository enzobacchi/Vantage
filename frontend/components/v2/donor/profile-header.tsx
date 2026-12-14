"use client"

import * as React from "react"
import Link from "next/link"
import { ChevronLeft, Mail, MessageSquare, Phone, Plus } from "lucide-react"

import { EmailComposeDialog } from "@/components/email/email-compose-dialog"
import { useQuickLog } from "@/components/touchpoints/quick-log"
import { BTN_PRIMARY, BTN_SECONDARY, LINK_FOCUS } from "@/components/v2/home/home-utils"
import { viewHref } from "@/lib/app-shell"
import { emailEnabled } from "@/lib/features"
import type { ProfileDonor } from "@/lib/donor-profile/types"
import { smsHref, telHref } from "@/lib/phone/contact-links"
import { TEMPLATES_HREF } from "@/lib/templates/rules"
import { cn } from "@/lib/utils"

/** Under 768px Call, Text and Write share one row in equal widths, with Log a touchpoint full width below. */
export type ProfileBack = "donors" | "map"

const PHONE_SHARE = "max-md:min-w-0 max-md:flex-1 max-md:basis-0 max-md:px-3"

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
  backTo = "donors",
}: {
  donor: ProfileDonor
  headerLine: string | null
  canLog: boolean
  /** Where the back link goes: the donors map when the profile was opened from it, else the donors list. */
  backTo?: ProfileBack
}) {
  const quickLog = useQuickLog()
  const [composeOpen, setComposeOpen] = React.useState(false)
  // Only a plain phone number gets a Call or Text button; anything else is shown as text on the Reach card.
  const call = telHref(donor.phone)
  const text = smsHref(donor.phone)
  const email = donor.email?.trim() ?? ""

  return (
    <header className="flex flex-col gap-2">
      <Link
        prefetch={false}
        data-testid="profile-back"
        href={viewHref(backTo === "map" ? "donor-map" : "donor-crm")}
        className={`${LINK_FOCUS} -ml-1 inline-flex h-11 w-fit items-center gap-1 px-1 text-ink-2 hover:text-ink`}
      >
        <ChevronLeft aria-hidden="true" size={18} strokeWidth={1.75} />
        {backTo === "map" ? "Back to map" : "All donors"}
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
        <div className="flex flex-wrap items-center gap-3 max-md:w-full md:ml-auto md:justify-end">
          {call && (
            <a data-testid="profile-call" href={call} className={cn(BTN_SECONDARY, PHONE_SHARE)}>
              <Phone aria-hidden="true" size={18} strokeWidth={1.75} />
              Call
            </a>
          )}
          {text && (
            <a data-testid="profile-text" href={text} className={cn(BTN_SECONDARY, PHONE_SHARE, "md:hidden")}>
              <MessageSquare aria-hidden="true" size={18} strokeWidth={1.75} />
              Text
            </a>
          )}
          {email &&
            (emailEnabled ? (
              <button
                type="button"
                data-testid="profile-write"
                onClick={() => setComposeOpen(true)}
                className={cn(BTN_SECONDARY, PHONE_SHARE)}
              >
                <Mail aria-hidden="true" size={18} strokeWidth={1.75} />
                Write
              </button>
            ) : (
              <a data-testid="profile-write" href={`mailto:${email}`} className={cn(BTN_SECONDARY, PHONE_SHARE)}>
                <Mail aria-hidden="true" size={18} strokeWidth={1.75} />
                Write
              </a>
            ))}
          {canLog && quickLog.enabled && (
            <button
              type="button"
              data-testid="profile-log"
              onClick={() => quickLog.open({ id: donor.id, name: donor.name })}
              className={cn(BTN_PRIMARY, "max-md:basis-full")}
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
          manageTemplatesHref={TEMPLATES_HREF}
        />
      )}
    </header>
  )
}
