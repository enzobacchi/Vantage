"use client"

import * as React from "react"

import { getNotificationPreferences, updateNotificationPreferences } from "@/app/actions/notifications"
import { useAppShell } from "@/components/app-shell"
import {
  NOTIFICATION_SWITCHES,
  notificationsLine,
  SWITCH_FAILED,
  type NotificationKey,
} from "@/lib/settings-v2/words"

import { BTN_SECONDARY, ErrorLine, ListSkeleton, PAGE, PageHeader, Section, SwitchRow } from "./shared"

type Prefs = Record<NotificationKey, boolean>

function prefsOf(row: Record<string, unknown>): Prefs {
  const out = {} as Prefs
  for (const s of NOTIFICATION_SWITCHES) out[s.key] = row[s.key] !== false
  return out
}

/**
 * Settings → Notifications: five switches for the emails Vantage sends you. Each saves on its own;
 * on failure it goes back and says so under itself. The three in-app switches are gone (their
 * columns stay, nothing reads them). Emails about tasks given to you always send and are not listed.
 */
export function NotificationsV2() {
  const { user } = useAppShell()
  const [prefs, setPrefs] = React.useState<Prefs | null>(null)
  const [loadFailed, setLoadFailed] = React.useState(false)
  const [busy, setBusy] = React.useState<NotificationKey | null>(null)
  // Per switch, so trying another switch never hides the line under one that did not save.
  const [failed, setFailed] = React.useState<ReadonlySet<NotificationKey>>(() => new Set())

  const [attempt, setAttempt] = React.useState(0)

  React.useEffect(() => {
    let live = true
    getNotificationPreferences()
      .then((row) => {
        if (!live) return
        setPrefs(prefsOf(row as unknown as Record<string, unknown>))
        setLoadFailed(false)
      })
      .catch(() => live && setLoadFailed(true))
    return () => {
      live = false
    }
  }, [attempt])

  async function change(key: NotificationKey, next: boolean) {
    if (!prefs) return
    setFailed((current) => {
      const rest = new Set(current)
      rest.delete(key)
      return rest
    })
    setBusy(key)
    setPrefs({ ...prefs, [key]: next })
    try {
      await updateNotificationPreferences({ [key]: next })
    } catch {
      setPrefs((current) => (current ? { ...current, [key]: !next } : current))
      setFailed((current) => new Set(current).add(key))
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className={PAGE} data-testid="settings-notifications">
      <PageHeader title="Notifications" line={notificationsLine(user.email)} />
      <Section id="notifications-emails">
        {loadFailed ? (
          <div className="flex flex-col items-start gap-3">
            <ErrorLine>Couldn&apos;t load your choices. Try again.</ErrorLine>
            <button type="button" className={BTN_SECONDARY} onClick={() => {
                setLoadFailed(false)
                setAttempt((n) => n + 1)
              }}>
              Try again
            </button>
          </div>
        ) : !prefs ? (
          <ListSkeleton rows={5} label="Loading your choices" />
        ) : (
          <div className="max-w-[720px]">
            {NOTIFICATION_SWITCHES.map((s) => (
              <SwitchRow
                key={s.key}
                id={`notify-${s.key}`}
                name={s.name}
                line={s.line}
                checked={prefs[s.key]}
                disabled={busy === s.key}
                error={failed.has(s.key) ? SWITCH_FAILED : null}
                onChange={(next) => void change(s.key, next)}
              />
            ))}
          </div>
        )}
      </Section>
    </div>
  )
}
