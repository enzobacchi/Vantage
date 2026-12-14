"use client"

import Link from "next/link"
import { useEffect, useRef, useState, useCallback } from "react"
import { Mail } from "lucide-react"
import { toast } from "sonner"

import { listReceiptTemplates, type ReceiptTemplate } from "@/app/actions/receipt-templates"
import { applyEmailTemplate } from "@/app/(app)/settings/settings-email-templates"
import { getEmailRateLimit, type EmailRateLimit } from "@/app/actions/email-rate-limit"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Badge } from "@/components/ui/badge"
import { blankDate, checkBlanks } from "@/lib/email/blanks"
import { TEMPLATES_WORDS, insertAt } from "@/lib/templates/rules"

export type EmailRecipient = {
  donorId: string
  donorEmail: string | null
  donorName: string | null
}

type EmailComposeDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  onSent?: () => void
  /**
   * Where "Manage templates" leads. Passed by the v2 screens only: with it the window also says
   * that blanks are filled in when the email is sent. Without it (v1) neither is shown.
   */
  manageTemplatesHref?: string
} & (
  | { mode: "single"; recipient: EmailRecipient }
  | { mode: "bulk"; recipients: EmailRecipient[] }
)

type GmailStatus =
  | { state: "loading" }
  | { state: "connected"; email: string }
  | { state: "not_connected" }
  | { state: "needs_reauth" }

const VARIABLE_HINTS = ["{{donor_name}}", "{{org_name}}", "{{date}}"] as const

/** The sender's time zone, so "today" in {{date}} is their today. */
const timeZone = (): string | undefined => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone
  } catch {
    return undefined
  }
}

export function EmailComposeDialog(props: EmailComposeDialogProps) {
  const { open, onOpenChange, onSent, manageTemplatesHref } = props

  const [templates, setTemplates] = useState<ReceiptTemplate[]>([])
  const [rateLimit, setRateLimit] = useState<EmailRateLimit | null>(null)
  const [gmail, setGmail] = useState<GmailStatus>({ state: "loading" })
  const [subject, setSubject] = useState("")
  const [body, setBody] = useState("")
  const [sending, setSending] = useState(false)
  /** "This email has a blank Vantage doesn't know: {{donor_nam}}.", shown under the message. */
  const [blankError, setBlankError] = useState<string | null>(null)
  /** False until the message has been typed in: a blank then goes at the end, not at a cursor nobody placed. */
  const bodyTouched = useRef(false)

  const isBulk = props.mode === "bulk"
  const recipients = isBulk ? props.recipients : [props.recipient]
  const withEmail = recipients.filter((r) => r.donorEmail)
  const withoutEmail = recipients.length - withEmail.length

  const loadData = useCallback(async () => {
    const [tpl, rl] = await Promise.all([
      listReceiptTemplates(),
      getEmailRateLimit(),
    ])
    setTemplates(tpl)
    setRateLimit(rl)

    try {
      const res = await fetch("/api/gmail/status")
      const data = (await res.json()) as { connected?: boolean; email?: string; needsReauth?: boolean }
      if (data.connected && data.email && !data.needsReauth) {
        setGmail({ state: "connected", email: data.email })
      } else if (data.needsReauth) {
        setGmail({ state: "needs_reauth" })
      } else {
        setGmail({ state: "not_connected" })
      }
    } catch {
      setGmail({ state: "not_connected" })
    }
  }, [])

  useEffect(() => {
    if (open) {
      setSubject("")
      setBody("")
      setBlankError(null)
      bodyTouched.current = false
      setGmail({ state: "loading" })
      loadData()
    }
  }, [open, loadData])

  function handleTemplateSelect(templateId: string) {
    const template = templates.find((t) => t.id === templateId)
    if (!template) return
    const applied = applyEmailTemplate(template, {
      donor_name: isBulk ? "{{donor_name}}" : (props.recipient.donorName ?? ""),
      org_name: "{{org_name}}",
      // Written out as the server writes it when it fills the blank ("December 11, 2026").
      date: blankDate(new Date(), timeZone()),
    })
    setSubject(applied.subject)
    setBody(applied.body)
    setBlankError(null)
  }

  /** Puts a blank in at the cursor (or over the selection) of the message. */
  function insertVariable(variable: string) {
    const el = document.getElementById("email-body") as HTMLTextAreaElement | null
    const touched = bodyTouched.current
    const next = insertAt(body, variable, touched ? (el?.selectionStart ?? null) : null, touched ? (el?.selectionEnd ?? null) : null)
    setBody(next.text)
    setBlankError(null)
    bodyTouched.current = true
    requestAnimationFrame(() => {
      el?.focus()
      el?.setSelectionRange(next.cursor, next.cursor)
    })
  }

  async function handleSend() {
    if (!subject.trim() || !body.trim()) {
      toast.error("Subject and message are required.")
      return
    }
    if (withEmail.length === 0) {
      toast.error("No recipients have email addresses.")
      return
    }
    // A blank Vantage does not know (a typo) is caught here; the server refuses it too.
    const blanks = checkBlanks(subject, body)
    if (!blanks.ok) {
      setBlankError(blanks.sentence)
      return
    }
    if (rateLimit && withEmail.length > rateLimit.remaining) {
      toast.error(
        `You can only send ${rateLimit.remaining} more email${rateLimit.remaining === 1 ? "" : "s"} this hour (${rateLimit.limit}/hr limit).`
      )
      return
    }

    setSending(true)
    try {
      if (isBulk) {
        const res = await fetch("/api/email/bulk-send", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            recipients: withEmail.map((r) => ({
              donorId: r.donorId,
              donorEmail: r.donorEmail,
              donorName: r.donorName,
            })),
            subject: subject.trim(),
            message: body.trim(),
            timeZone: timeZone(),
          }),
        })
        const data = await res.json()
        if (res.status === 412 && (data.code === "gmail_not_connected" || data.code === "gmail_needs_reauth")) {
          setGmail({ state: data.code === "gmail_needs_reauth" ? "needs_reauth" : "not_connected" })
          return
        }
        if (res.status === 400 && data.code === "unknown_blank" && typeof data.error === "string") {
          setBlankError(data.error)
          return
        }
        if (!res.ok) {
          toast.error(data.error ?? "Failed to send emails.")
          return
        }
        const failedCount = Array.isArray(data.failed) ? data.failed.length : (data.failed ?? 0)
        const skippedMsg = data.skipped > 0 ? `, ${data.skipped} skipped (no email)` : ""
        const failedMsg = failedCount > 0 ? `, ${failedCount} failed` : ""
        toast.success(`Sent to ${data.sent} donor${data.sent === 1 ? "" : "s"}${skippedMsg}${failedMsg}`)
        if (failedCount > 0 && Array.isArray(data.failed)) {
          for (const f of data.failed.slice(0, 3)) {
            toast.error(`Failed: ${f.donorEmail}`, { description: f.error })
          }
        }
      } else {
        const recipient = props.recipient
        if (!recipient.donorEmail) {
          toast.error("This donor has no email address.")
          return
        }
        const res = await fetch("/api/email/send", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            donorId: recipient.donorId,
            donorEmail: recipient.donorEmail,
            subject: subject.trim(),
            message: body.trim(),
            timeZone: timeZone(),
          }),
        })
        const data = await res.json()
        if (res.status === 412 && (data.code === "gmail_not_connected" || data.code === "gmail_needs_reauth")) {
          setGmail({ state: data.code === "gmail_needs_reauth" ? "needs_reauth" : "not_connected" })
          return
        }
        if (res.status === 400 && data.code === "unknown_blank" && typeof data.error === "string") {
          setBlankError(data.error)
          return
        }
        if (!res.ok) {
          toast.error(data.error ?? "Failed to send email.")
          return
        }
        toast.success("Email sent successfully.")
      }
      onOpenChange(false)
      onSent?.()
    } catch {
      toast.error("An unexpected error occurred.")
    } finally {
      setSending(false)
    }
  }

  const showConnectCta =
    gmail.state === "not_connected" || gmail.state === "needs_reauth"

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Mail className="size-4" strokeWidth={1.5} />
            {isBulk ? `Send Email to ${recipients.length} Donor${recipients.length === 1 ? "" : "s"}` : "Send Email"}
          </DialogTitle>
        </DialogHeader>

        {gmail.state === "loading" ? (
          <div className="py-12 text-center text-sm text-muted-foreground">
            Checking Gmail connection…
          </div>
        ) : showConnectCta ? (
          <div className="flex flex-col gap-4 py-4">
            <div className="rounded-lg border border-border bg-muted/30 p-5 text-center">
              <Mail className="mx-auto size-8 text-muted-foreground" strokeWidth={1.5} />
              <h3 className="mt-3 text-base font-medium">
                {gmail.state === "needs_reauth"
                  ? "Reconnect Gmail to keep sending"
                  : "Connect Gmail to send email as your ministry"}
              </h3>
              <p className="mt-1.5 text-sm text-muted-foreground">
                Vantage sends donor emails from your own Gmail so replies come back to you and recipients see your ministry as the sender.
              </p>
              <Button asChild className="mt-4">
                <Link href="/settings?tab=integrations">
                  {gmail.state === "needs_reauth" ? "Reconnect Gmail" : "Connect Gmail"}
                </Link>
              </Button>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => onOpenChange(false)}>
                Close
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <>
            <div className="flex flex-col gap-4">
              {/* Sending-as info */}
              {gmail.state === "connected" && (
                <p className="text-xs text-muted-foreground">
                  Sending from <span className="font-medium text-foreground">{gmail.email}</span>
                </p>
              )}

              {/* Recipient info */}
              <div>
                <Label className="text-xs text-muted-foreground">To</Label>
                {isBulk ? (
                  <div className="mt-1 flex flex-wrap gap-1.5">
                    <Badge variant="secondary">{withEmail.length} with email</Badge>
                    {withoutEmail > 0 && (
                      <Badge variant="outline" className="text-warning-600 dark:text-warning-400">
                        {withoutEmail} without email (will be skipped)
                      </Badge>
                    )}
                  </div>
                ) : (
                  <p className="mt-0.5 text-sm">
                    {props.recipient.donorName ?? "Unknown"}{" "}
                    {props.recipient.donorEmail ? (
                      <span className="text-muted-foreground">({props.recipient.donorEmail})</span>
                    ) : (
                      <span className="text-warning-600 dark:text-warning-400">(no email address)</span>
                    )}
                  </p>
                )}
              </div>

              {/* Template picker */}
              {(templates.length > 0 || manageTemplatesHref) && (
                <div>
                  <Label className="text-xs text-muted-foreground">Template</Label>
                  {templates.length > 0 && (
                    <Select onValueChange={handleTemplateSelect}>
                      <SelectTrigger className="mt-1">
                        <SelectValue placeholder="Choose a template..." />
                      </SelectTrigger>
                      <SelectContent>
                        {templates.map((t) => (
                          <SelectItem key={t.id} value={t.id}>
                            {t.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                  {manageTemplatesHref && (
                    <p className="mt-1.5 text-sm">
                      <Link
                        href={manageTemplatesHref}
                        prefetch={false}
                        data-testid="manage-templates"
                        onClick={() => onOpenChange(false)}
                        className="rounded-sm font-semibold text-indigo-text hover:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo"
                      >
                        {TEMPLATES_WORDS.manage}
                      </Link>
                    </p>
                  )}
                </div>
              )}

              {/* Subject */}
              <div>
                <Label htmlFor="email-subject">Subject</Label>
                <Input
                  id="email-subject"
                  value={subject}
                  onChange={(e) => {
                    setSubject(e.target.value)
                    setBlankError(null)
                  }}
                  placeholder="Email subject..."
                  className="mt-1"
                />
              </div>

              {/* Body */}
              <div>
                <Label htmlFor="email-body">Message</Label>
                <Textarea
                  id="email-body"
                  value={body}
                  onChange={(e) => {
                    setBody(e.target.value)
                    setBlankError(null)
                  }}
                  onFocus={() => {
                    bodyTouched.current = true
                  }}
                  placeholder="Write your message..."
                  rows={6}
                  className="mt-1"
                  aria-invalid={blankError ? true : undefined}
                  aria-describedby={blankError ? "email-blank-error" : undefined}
                />
                {blankError && (
                  <p id="email-blank-error" role="alert" data-testid="email-blank-error" className="mt-1.5 text-sm text-destructive">
                    {blankError}
                  </p>
                )}
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {VARIABLE_HINTS.map((v) => (
                    <button
                      key={v}
                      type="button"
                      onClick={() => insertVariable(v)}
                      className="rounded border border-border bg-muted px-1.5 py-0.5 text-xs text-muted-foreground hover:bg-accent hover:text-foreground transition-colors"
                    >
                      {v}
                    </button>
                  ))}
                </div>
                {manageTemplatesHref && (
                  <p className="mt-1.5 text-xs text-muted-foreground">{TEMPLATES_WORDS.filledWhenSent}</p>
                )}
              </div>

              {/* Rate limit info */}
              {rateLimit && (
                <p className="text-xs text-muted-foreground">
                  {rateLimit.remaining} of {rateLimit.limit} emails remaining this hour
                </p>
              )}
            </div>

            <DialogFooter>
              <Button variant="outline" onClick={() => onOpenChange(false)} disabled={sending}>
                Cancel
              </Button>
              <Button onClick={handleSend} disabled={sending || withEmail.length === 0}>
                {sending
                  ? "Sending..."
                  : isBulk
                    ? `Send to ${withEmail.length} Donor${withEmail.length === 1 ? "" : "s"}`
                    : "Send Email"}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}
