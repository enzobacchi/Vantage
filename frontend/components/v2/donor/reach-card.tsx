"use client"

import * as React from "react"
import { Mail, MapPin, Phone } from "lucide-react"

import { EditDonorDialog } from "@/components/v2/donor/edit-donor-dialog"
import { BTN_TEXT, LINK_FOCUS } from "@/components/v2/home/home-utils"
import type { OrgAssignee } from "@/app/actions/team"
import type { ProfileDonor } from "@/lib/donor-profile/types"
import { telHref } from "@/lib/phone/contact-links"
import { cn } from "@/lib/utils"

const filled = (v: string | null | undefined): v is string => typeof v === "string" && v.trim() !== ""

interface Address {
  street: string | null
  place: string | null
  /** Trimmed, lower-cased, for comparing two addresses. */
  key: string
}

function address(street: string | null, city: string | null, state: string | null, zip: string | null): Address | null {
  const s = filled(street) ? street.trim() : null
  const cityState = [city, state].filter(filled).map((p) => p.trim()).join(", ")
  const place = [cityState, filled(zip) ? zip.trim() : ""].filter(Boolean).join(" ") || null
  if (!s && !place) return null
  const key = [street, city, state, zip].filter(filled).map((p) => p.trim()).join(" ").toLowerCase()
  return { street: s, place, key }
}

const LINK = cn(LINK_FOCUS, "inline-flex min-h-11 items-center text-ink hover:underline")

function Row({ icon: Icon, children }: { icon: React.ElementType; children: React.ReactNode }) {
  return (
    <li className="flex items-start gap-3">
      <span className="flex h-11 items-center">
        <Icon aria-hidden="true" className="size-[18px] shrink-0 text-ink-2" strokeWidth={1.75} />
      </span>
      <div className="min-w-0 flex-1">{children}</div>
    </li>
  )
}

function AddressLines({ a }: { a: Address }) {
  return (
    <p className="m-0 py-2.5 text-ink">
      {a.street && <span className="block break-words">{a.street}</span>}
      {a.place && <span className="block break-words">{a.place}</span>}
    </p>
  )
}

interface ReachCardProps {
  donor: ProfileDonor
  assignees: OrgAssignee[]
  onChanged: () => void
}

export function ReachCard({ donor, assignees, onChanged }: ReachCardProps) {
  const [editOpen, setEditOpen] = React.useState(false)
  const main = address(donor.billingAddress, donor.city, donor.state, donor.zip)
  const mailing = address(donor.mailingAddress, donor.mailingCity, donor.mailingState, donor.mailingZip)
  const showMailing = mailing !== null && (main === null || mailing.key !== main.key)
  const phone = filled(donor.phone) ? donor.phone.trim() : null
  const call = telHref(phone)
  const email = filled(donor.email) ? donor.email.trim() : null
  const any = phone || email || main || showMailing

  return (
    <section data-testid="reach-card" className="rounded-[20px] border border-border p-6 md:p-7">
      <div className="mb-2 flex items-center justify-between gap-3">
        <h2 className="m-0 text-xl leading-7 font-bold tracking-[-0.01em]">{`Reach ${donor.shortName}`}</h2>
        <button type="button" data-testid="reach-edit" className={BTN_TEXT} onClick={() => setEditOpen(true)}>
          Edit
        </button>
      </div>
      {any ? (
        <ul className="m-0 flex list-none flex-col p-0">
          {phone && (
            <Row icon={Phone}>
              <span className="sr-only">Phone</span>
              {call ? (
                <a href={call} className={LINK}>
                  {phone}
                </a>
              ) : (
                // Not a plain number (an extension, a note): shown as typed, with nothing to press.
                <span data-testid="reach-phone-text" className="break-words text-ink">
                  {phone}
                </span>
              )}
            </Row>
          )}
          {email && (
            <Row icon={Mail}>
              <span className="sr-only">Mail</span>
              <a href={`mailto:${email}`} className={cn(LINK, "break-all")}>
                {email}
              </a>
            </Row>
          )}
          {main && (
            <Row icon={MapPin}>
              <span className="sr-only">Address</span>
              <AddressLines a={main} />
            </Row>
          )}
          {showMailing && mailing && (
            <Row icon={MapPin}>
              <p className="m-0 pt-2.5 text-sm leading-5 text-ink-2">Mailing address</p>
              <AddressLines a={mailing} />
            </Row>
          )}
        </ul>
      ) : (
        <p className="m-0 text-ink-2">No contact details yet.</p>
      )}
      <EditDonorDialog
        donor={donor}
        assignees={assignees}
        open={editOpen}
        onOpenChange={setEditOpen}
        onSaved={onChanged}
      />
    </section>
  )
}
