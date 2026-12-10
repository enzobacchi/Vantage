"use client"

import * as React from "react"
import { MoreHorizontal } from "lucide-react"

import { getTeamV2, type TeamMemberV2, type TeamV2 as TeamResult } from "@/app/actions/settings-v2"
import { createInvitation, removeMember, revokeInvitation, sendInviteEmail, updateMemberRole } from "@/app/actions/team"
import { useAppShell } from "@/components/app-shell"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { BTN_ICON } from "@/components/v2/mailings/shared"
import { isManager, type SettingsRole } from "@/lib/settings-v2/nav"
import { ROLE_MEANING, ROLE_NAME, WHO_CAN, inviteLine, joinedLine, teamLine } from "@/lib/settings-v2/words"
import { cn } from "@/lib/utils"

import {
  BTN_DANGER,
  BTN_PRIMARY,
  BTN_SECONDARY,
  BTN_TEXT,
  ErrorLine,
  HELP,
  INPUT,
  Initials,
  LABEL,
  ListSkeleton,
  PAGE,
  PANEL,
  PageHeader,
  PROSE,
  ROW,
  SavedLine,
  Section,
  WhoCanLine,
  useInPlacePanel,
  useSavedLine,
} from "./shared"

const LOAD_FAILED = "Couldn't load your team. Try again."
const EMAIL_FAILED = "The invite was made, but the email didn't send. Cancel it below and invite them again."
const OWNER_WARNING = "They will be able to delete the organisation."
const SOMETHING_WENT_WRONG = "Something went wrong. Try again."
const REMOVE_EXPLAINED =
  "will lose access to this organisation right away. Their people become unassigned, API keys they made stop working, and their Gmail connection is removed from Vantage. If they don't belong to another organisation, their login is deleted too. Their past activity, notes and gifts stay. You can invite them again later."

type GmailState = "connected" | "reauth" | "none"
type Loaded = { data: Extract<TeamResult, { ok: true }>; gmail: Map<string, GmailState> | null }
type Load = { status: "loading" } | { status: "failed" } | ({ status: "ready" } & Loaded)

const ASSIGNABLE: SettingsRole[] = ["owner", "admin", "member"]

async function fetchAll(manager: boolean | null): Promise<Load> {
  try {
    const data = await getTeamV2()
    if (!data.ok) return { status: "failed" }
    let gmail: Map<string, GmailState> | null = null
    if (isManager(data.me.role) && manager !== false) {
      try {
        const res = await fetch("/api/gmail/team-status")
        if (res.ok) {
          const body = (await res.json()) as { members: { userId: string; gmailConnected: boolean; needsReauth: boolean }[] }
          gmail = new Map(
            body.members.map((m) => [m.userId, !m.gmailConnected ? "none" : m.needsReauth ? "reauth" : "connected"] as const)
          )
        }
      } catch {
        gmail = null
      }
    }
    return { status: "ready", data, gmail }
  } catch {
    return { status: "failed" }
  }
}

const GMAIL_TEXT: Record<GmailState, string> = {
  connected: "Gmail connected",
  reauth: "Gmail needs reconnecting",
  none: "No Gmail",
}

type Open = { kind: "role" | "remove"; id: string } | null

/** Settings → Team: who can use Vantage, invites, roles and removing people. */
export function TeamV2() {
  const { user, org } = useAppShell()
  const [load, setLoad] = React.useState<Load>({ status: "loading" })
  const [inviteOpen, setInviteOpen] = React.useState(false)
  const [open, setOpen] = React.useState<Open>(null)
  const [notice, setNotice] = React.useState<{ tone: "error" | "info"; text: string } | null>(null)
  const saved = useSavedLine()

  React.useEffect(() => {
    let live = true
    void fetchAll(null).then((next) => live && setLoad(next))
    return () => {
      live = false
    }
  }, [])

  const reload = React.useCallback(async () => {
    const next = await fetchAll(null)
    // Keep what is on screen if a refresh fails; the action itself already succeeded.
    setLoad((prev) => (next.status === "ready" || prev.status !== "ready" ? next : prev))
  }, [])

  function retry() {
    setLoad({ status: "loading" })
    void reload()
  }

  const ready = load.status === "ready" ? load : null
  const manager = ready ? isManager(ready.data.me.role) : false

  return (
    <div className={PAGE} data-testid="settings-team">
      <PageHeader title="Team" line={teamLine(org?.name ?? null)}>
        {manager && !inviteOpen && (
          <button
            id="team-invite-button"
            type="button"
            className={BTN_PRIMARY}
            onClick={() => {
              setOpen(null)
              setNotice(null)
              setInviteOpen(true)
            }}
          >
            Invite someone
          </button>
        )}
      </PageHeader>

      {load.status === "loading" && <ListSkeleton rows={4} label="Loading your team" />}

      {load.status === "failed" && (
        <div className="flex flex-col items-start gap-3">
          <ErrorLine>{LOAD_FAILED}</ErrorLine>
          <button type="button" className={BTN_SECONDARY} onClick={retry}>
            Try again
          </button>
        </div>
      )}

      {ready && (
        <>
          {!manager && <WhoCanLine>{WHO_CAN.invite}</WhoCanLine>}

          {manager && inviteOpen && (
            <InvitePanel
              inviterName={user.name}
              onClose={() => {
                setInviteOpen(false)
                // The button was hidden while the panel was open; give it focus back once it returns.
                requestAnimationFrame(() => document.getElementById("team-invite-button")?.focus())
              }}
              onDone={(email, emailFailed) => {
                setInviteOpen(false)
                if (emailFailed) {
                  saved.clear()
                  setNotice({ tone: "error", text: EMAIL_FAILED })
                } else {
                  setNotice(null)
                  saved.show(`Invite sent to ${email}.`)
                }
                void reload()
              }}
            />
          )}

          <SavedLine text={saved.saved} />
          {notice &&
            (notice.tone === "error" ? (
              <ErrorLine>{notice.text}</ErrorLine>
            ) : (
              <p role="status" className={cn(PROSE, "font-semibold")}>
                {notice.text}
              </p>
            ))}

          <Section id="team-people" title="People">
            <ul className="m-0 flex list-none flex-col p-0">
              {ready.data.members.map((member) => (
                <PersonRow
                  key={member.id}
                  member={member}
                  me={ready.data.me}
                  gmail={manager ? (ready.gmail?.get(member.userId) ?? (ready.gmail ? "none" : null)) : null}
                  open={open?.id === member.id ? open.kind : null}
                  soleOwner={member.role === "owner" && ready.data.members.filter((m) => m.role === "owner").length <= 1}
                  onOpen={(kind) => {
                    setInviteOpen(false)
                    setNotice(null)
                    saved.clear()
                    setOpen({ kind, id: member.id })
                  }}
                  onClose={() => setOpen(null)}
                  onChanged={(text, warning) => {
                    setOpen(null)
                    if (warning) {
                      saved.clear()
                      setNotice({ tone: "info", text: `${text} ${warning}` })
                    } else saved.show(text)
                    void reload()
                  }}
                />
              ))}
            </ul>
          </Section>

          {manager && ready.data.invites.length > 0 && (
            <Section id="team-waiting" title="Waiting to join">
              <ul className="m-0 flex list-none flex-col p-0">
                {ready.data.invites.map((invite) => (
                  <InviteRow
                    key={invite.id}
                    invite={invite}
                    onCancelled={() => {
                      setNotice(null)
                      saved.show("Invite cancelled.")
                      void reload()
                    }}
                    onError={(text) => {
                      saved.clear()
                      setNotice({ tone: "error", text })
                    }}
                  />
                ))}
              </ul>
            </Section>
          )}

          <Section id="team-roles" title="What each role can do">
            <ul className="m-0 flex list-none flex-col p-0">
              {ASSIGNABLE.map((role) => (
                <li key={role} className={ROW}>
                  <p className="m-0 font-semibold">{ROLE_NAME[role]}</p>
                  <p className={cn(HELP, "max-w-[62ch]")}>{ROLE_MEANING[role]}</p>
                </li>
              ))}
            </ul>
          </Section>
        </>
      )}
    </div>
  )
}

function RoleRadio({
  name,
  role,
  checked,
  onChange,
}: {
  name: string
  role: SettingsRole
  checked: boolean
  onChange: () => void
}) {
  return (
    <label className="flex min-h-11 cursor-pointer items-start gap-3 py-2">
      <input
        type="radio"
        name={name}
        value={role}
        checked={checked}
        onChange={onChange}
        className="mt-0.5 size-5 shrink-0 cursor-pointer accent-indigo focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo"
      />
      <span className="flex flex-col">
        <span className="font-semibold">{ROLE_NAME[role]}</span>
        <span className={HELP}>{ROLE_MEANING[role]}</span>
      </span>
    </label>
  )
}

function InvitePanel({
  inviterName,
  onClose,
  onDone,
}: {
  inviterName: string
  onClose: () => void
  onDone: (email: string, emailFailed: boolean) => void
}) {
  const { attach: panelAttach, close: panelClose, onKeyDown: panelKeyDown } = useInPlacePanel(true, onClose)
  const [email, setEmail] = React.useState("")
  const [role, setRole] = React.useState<"member" | "admin">("member")
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)

  async function send(event: React.FormEvent) {
    event.preventDefault()
    const address = email.trim()
    if (!address) {
      setError("Add their email.")
      return
    }
    setBusy(true)
    setError(null)
    try {
      const made = await createInvitation(address, role)
      if (made.error || !made.token) {
        setError(made.error ?? SOMETHING_WENT_WRONG)
        return
      }
      const sent = await sendInviteEmail(made.token, inviterName.trim() || undefined)
      onDone(address, Boolean(sent.error))
    } catch {
      setError(SOMETHING_WENT_WRONG)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div ref={panelAttach} onKeyDown={panelKeyDown} className={PANEL} data-testid="team-invite-panel">
      <form onSubmit={send} className="flex flex-col gap-4" noValidate>
        <div className="flex flex-col gap-2">
          <label htmlFor="invite-email" className={LABEL}>
            Email
          </label>
          <input
            id="invite-email"
            type="email"
            autoComplete="off"
            className={cn(INPUT, "max-w-md")}
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? "invite-error" : undefined}
          />
        </div>
        <fieldset className="m-0 flex min-w-0 flex-col border-0 p-0">
          <legend className={cn(LABEL, "mb-1 p-0")}>Role</legend>
          <RoleRadio name="invite-role" role="member" checked={role === "member"} onChange={() => setRole("member")} />
          <RoleRadio name="invite-role" role="admin" checked={role === "admin"} onChange={() => setRole("admin")} />
        </fieldset>
        {error && <ErrorLine id="invite-error">{error}</ErrorLine>}
        <div className="flex flex-wrap gap-3">
          <button type="submit" className={BTN_PRIMARY} disabled={busy}>
            {busy ? "Sending…" : "Send invite"}
          </button>
          <button type="button" className={BTN_SECONDARY} disabled={busy} onClick={panelClose}>
            Cancel
          </button>
        </div>
      </form>
    </div>
  )
}

function PersonRow({
  member,
  me,
  gmail,
  open,
  soleOwner,
  onOpen,
  onClose,
  onChanged,
}: {
  member: TeamMemberV2
  me: { userId: string; role: SettingsRole }
  gmail: GmailState | null
  open: "role" | "remove" | null
  soleOwner: boolean
  onOpen: (kind: "role" | "remove") => void
  onClose: () => void
  onChanged: (text: string, warning?: string) => void
}) {
  const isMe = member.userId === me.userId
  const canChangeRole = me.role === "owner" && !isMe
  // Mirrors lib/team-members.ts; the server enforces it.
  const canRemove = !isMe && (me.role === "owner" || (me.role === "admin" && member.role === "member"))
  const label = member.name || member.email
  const triggerId = `team-menu-${member.id}`
  const openedPanel = React.useRef(false)

  const closePanel = React.useCallback(() => {
    onClose()
    requestAnimationFrame(() => document.getElementById(triggerId)?.focus())
  }, [onClose, triggerId])

  return (
    <li className={ROW}>
      <div className="flex items-start gap-4">
        <Initials name={member.name} email={member.email} />
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="font-semibold">
            {label}
            {isMe && <span className="font-normal text-ink-2"> (you)</span>}
          </span>
          {member.name && <span className="break-words text-ink-2">{member.email}</span>}
          <span className="text-sm leading-5 text-ink-2">
            {ROLE_NAME[member.role]} · {joinedLine(member.joinedAt)}
          </span>
          {gmail && <span className="text-sm leading-5 text-ink-2">{GMAIL_TEXT[gmail]}</span>}
        </div>
        {(canChangeRole || canRemove) && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button id={triggerId} type="button" className={BTN_ICON} aria-label={`Actions for ${label}`}>
                <MoreHorizontal aria-hidden="true" className="size-[18px]" strokeWidth={1.75} />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="end"
              className="min-w-44"
              onCloseAutoFocus={(event) => {
                // The panel that just opened takes focus itself.
                if (openedPanel.current) {
                  event.preventDefault()
                  openedPanel.current = false
                }
              }}
            >
              {canChangeRole && (
                <DropdownMenuItem
                  className="min-h-11 text-base"
                  onSelect={() => {
                    openedPanel.current = true
                    onOpen("role")
                  }}
                >
                  Change role
                </DropdownMenuItem>
              )}
              {canRemove && (
                <DropdownMenuItem
                  className="min-h-11 text-base text-red"
                  onSelect={() => {
                    openedPanel.current = true
                    onOpen("remove")
                  }}
                >
                  Remove
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>

      {open === "role" && (
        <RolePanel member={member} label={label} soleOwner={soleOwner} onClose={closePanel} onChanged={onChanged} />
      )}
      {open === "remove" && <RemovePanel member={member} label={label} onClose={closePanel} onChanged={onChanged} />}
    </li>
  )
}

function RolePanel({
  member,
  label,
  soleOwner,
  onClose,
  onChanged,
}: {
  member: TeamMemberV2
  label: string
  soleOwner: boolean
  onClose: () => void
  onChanged: (text: string) => void
}) {
  const { attach: panelAttach, close: panelClose, onKeyDown: panelKeyDown } = useInPlacePanel(true, onClose)
  const [role, setRole] = React.useState<SettingsRole>(member.role)
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)

  if (soleOwner) {
    return (
      <div ref={panelAttach} onKeyDown={panelKeyDown} className={cn(PANEL, "mt-4")}>
        <p className={PROSE}>{label} is the only owner, so their role can&apos;t change.</p>
        <div>
          <button type="button" data-autofocus className={BTN_SECONDARY} onClick={panelClose}>
            Close
          </button>
        </div>
      </div>
    )
  }

  async function save() {
    if (role === member.role) {
      panelClose()
      return
    }
    setBusy(true)
    setError(null)
    try {
      const result = await updateMemberRole(member.id, role)
      if (result.error) setError(result.error)
      else onChanged("Role changed.")
    } catch {
      setError(SOMETHING_WENT_WRONG)
    } finally {
      setBusy(false)
    }
  }

  const group = `role-${member.id}`
  return (
    <div ref={panelAttach} onKeyDown={panelKeyDown} className={cn(PANEL, "mt-4")}>
      <fieldset className="m-0 flex min-w-0 flex-col border-0 p-0">
        <legend className="sr-only">Role for {label}</legend>
        {ASSIGNABLE.map((r) => (
          <RoleRadio key={r} name={group} role={r} checked={role === r} onChange={() => setRole(r)} />
        ))}
      </fieldset>
      {role === "owner" && role !== member.role && <p className={PROSE}>{OWNER_WARNING}</p>}
      {error && <ErrorLine>{error}</ErrorLine>}
      <div className="flex flex-wrap gap-3">
        <button type="button" className={BTN_SECONDARY} disabled={busy} onClick={save}>
          {busy ? "Saving…" : "Save role"}
        </button>
        <button type="button" className={BTN_SECONDARY} disabled={busy} onClick={panelClose}>
          Cancel
        </button>
      </div>
    </div>
  )
}

function RemovePanel({
  member,
  label,
  onClose,
  onChanged,
}: {
  member: TeamMemberV2
  label: string
  onClose: () => void
  onChanged: (text: string, warning?: string) => void
}) {
  const { attach: panelAttach, close: panelClose, onKeyDown: panelKeyDown } = useInPlacePanel(true, onClose)
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)

  async function remove() {
    setBusy(true)
    setError(null)
    try {
      const result = await removeMember(member.id)
      if (result.error) setError(result.error)
      else onChanged(`${label} was removed.`, result.warning)
    } catch {
      setError(SOMETHING_WENT_WRONG)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div ref={panelAttach} onKeyDown={panelKeyDown} className={cn(PANEL, "mt-4")}>
      <p className={PROSE}>
        <strong>{member.email || label}</strong> {REMOVE_EXPLAINED}
      </p>
      {error && <ErrorLine>{error}</ErrorLine>}
      <div className="flex flex-wrap gap-3">
        <button type="button" data-autofocus className={BTN_SECONDARY} disabled={busy} onClick={panelClose}>
          Cancel
        </button>
        <button type="button" className={BTN_DANGER} disabled={busy} onClick={remove}>
          {busy ? "Removing…" : `Remove ${label}`}
        </button>
      </div>
    </div>
  )
}

function InviteRow({
  invite,
  onCancelled,
  onError,
}: {
  invite: { id: string; email: string; role: SettingsRole; createdAt: string; expiresAt: string }
  onCancelled: () => void
  onError: (text: string) => void
}) {
  const [busy, setBusy] = React.useState(false)
  async function cancel() {
    setBusy(true)
    try {
      const result = await revokeInvitation(invite.id)
      if (result.error) onError(result.error)
      else onCancelled()
    } catch {
      onError(SOMETHING_WENT_WRONG)
    } finally {
      setBusy(false)
    }
  }
  return (
    <li className={cn(ROW, "flex flex-wrap items-center justify-between gap-x-4 gap-y-2")}>
      <div className="flex min-w-0 flex-col gap-1">
        <span className="break-words font-semibold">{invite.email}</span>
        <span className="text-sm leading-5 text-ink-2">
          {ROLE_NAME[invite.role]} · {inviteLine(invite.createdAt, invite.expiresAt, new Date())}
        </span>
      </div>
      <button type="button" className={BTN_TEXT} disabled={busy} onClick={cancel}>
        Cancel invite<span className="sr-only"> for {invite.email}</span>
      </button>
    </li>
  )
}
