"use client"

import * as React from "react"
import Link from "next/link"

import { updateProfile } from "@/app/actions/settings"
import { useAppShell } from "@/components/app-shell"
import { roleOf, settingsHref } from "@/lib/settings-v2/nav"
import { PAGE_LINE, ROLE_MEANING, ROLE_NAME, SAVED, SUPPORT_EMAIL } from "@/lib/settings-v2/words"
import { createBrowserSupabaseClient } from "@/lib/supabase/client"
import { cn } from "@/lib/utils"

import {
  BTN_PRIMARY,
  BTN_SECONDARY,
  ErrorLine,
  HELP,
  INPUT,
  LABEL,
  LINK_FOCUS,
  ListSkeleton,
  PAGE,
  PageHeader,
  PROSE,
  SavedLine,
  Section,
  useSavedLine,
} from "./shared"

/** Settings → Profile: your name, the email you sign in with, your role, and a new password. */
export function ProfileV2() {
  const { user, userLoading, role } = useAppShell()
  return (
    <div className={PAGE} data-testid="settings-profile">
      <PageHeader title="Profile" line={PAGE_LINE.profile} />
      {userLoading ? <ListSkeleton rows={3} label="Loading your profile" /> : <ProfileBody name={user.name} email={user.email} role={role} />}
    </div>
  )
}

function splitName(name: string): { first: string; last: string } {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  return { first: parts[0] ?? "", last: parts.slice(1).join(" ") }
}

function ProfileBody({ name, email, role: rawRole }: { name: string; email: string; role: string | null }) {
  const role = roleOf(rawRole)
  const initial = splitName(name)
  const [first, setFirst] = React.useState(initial.first)
  const [last, setLast] = React.useState(initial.last)
  const [saving, setSaving] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const saved = useSavedLine()

  const [linkState, setLinkState] = React.useState<"idle" | "sending" | "sent" | "failed">("idle")

  async function save(event: React.FormEvent) {
    event.preventDefault()
    if (!first.trim()) {
      setError("Add your first name.")
      return
    }
    setSaving(true)
    setError(null)
    saved.clear()
    try {
      await updateProfile({ first_name: first.trim(), last_name: last.trim(), avatar_url: "" })
      // So the menu and everything else that shows your name picks up the new one.
      await createBrowserSupabaseClient().auth.refreshSession()
      saved.show(SAVED)
    } catch {
      setError("Couldn't save that. Try again.")
    } finally {
      setSaving(false)
    }
  }

  async function sendLink() {
    if (!email) return
    setLinkState("sending")
    try {
      const { error: sendError } = await createBrowserSupabaseClient().auth.resetPasswordForEmail(email, {
        redirectTo: `${window.location.origin}/login`,
      })
      setLinkState(sendError ? "failed" : "sent")
    } catch {
      setLinkState("failed")
    }
  }

  return (
    <>
      <Section id="profile-name" title="Your name">
        <form onSubmit={save} className="flex max-w-[560px] flex-col gap-4" noValidate>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="profile-first" className={LABEL}>
                First name
              </label>
              <input
                id="profile-first"
                className={INPUT}
                value={first}
                autoComplete="given-name"
                maxLength={80}
                aria-invalid={error ? true : undefined}
                onChange={(e) => setFirst(e.target.value)}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="profile-last" className={LABEL}>
                Last name
              </label>
              <input
                id="profile-last"
                className={INPUT}
                value={last}
                autoComplete="family-name"
                maxLength={80}
                onChange={(e) => setLast(e.target.value)}
              />
            </div>
          </div>
          {error && <ErrorLine>{error}</ErrorLine>}
          <div className="flex flex-wrap items-center gap-4">
            <button type="submit" className={BTN_PRIMARY} disabled={saving}>
              {saving ? "Saving…" : "Save"}
            </button>
            <SavedLine text={saved.saved} />
          </div>
        </form>
      </Section>

      <Section id="profile-email" title="Email">
        <p className="m-0 font-semibold" data-testid="profile-email">
          {email}
        </p>
        <p className={cn(PROSE, "text-ink-2")}>
          To change the email you sign in with, write to{" "}
          <a className={cn(LINK_FOCUS, "font-semibold text-indigo-text underline-offset-4 hover:underline")} href={`mailto:${SUPPORT_EMAIL}`}>
            {SUPPORT_EMAIL}
          </a>
          .
        </p>
      </Section>

      <Section id="profile-role" title="Your role">
        <p className={PROSE} data-testid="profile-role">
          <span className="font-semibold">{ROLE_NAME[role]}</span> — {ROLE_MEANING[role]}
        </p>
        <p className={HELP}>
          Owners change roles on{" "}
          <Link href={settingsHref("team")} className={cn(LINK_FOCUS, "font-semibold text-indigo-text underline-offset-4 hover:underline")}>
            Team
          </Link>
          .
        </p>
      </Section>

      <Section id="profile-password" title="Password">
        {linkState === "sent" ? (
          <p role="status" className="m-0 font-semibold text-green">
            Check your email at {email}.
          </p>
        ) : (
          <div className="flex flex-col gap-2">
            <div>
              <button type="button" className={BTN_SECONDARY} disabled={!email || linkState === "sending"} onClick={sendLink}>
                {linkState === "sending" ? "Sending…" : "Send me a link to choose a new password"}
              </button>
            </div>
            {linkState === "failed" && <ErrorLine>Couldn&apos;t send the link. Try again.</ErrorLine>}
          </div>
        )}
      </Section>
    </>
  )
}
