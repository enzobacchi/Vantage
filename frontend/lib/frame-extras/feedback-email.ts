export type FeedbackEmailInput = {
  typeLabel: string
  message: string
  userId: string
  orgId: string
  senderName: string | null
  senderEmail: string | null
  orgName: string | null
  referer: string | null
}

const MAX_PATH = 200

/** Path of the page the feedback was sent from; never the host or the query (it can carry ids). */
export function pagePath(referer: string | null): string | null {
  if (!referer) return null
  let url: URL
  try {
    url = new URL(referer)
  } catch {
    return null
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null
  return url.pathname.slice(0, MAX_PATH)
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
}

function oneLine(value: string): string {
  return value.replace(/[\r\n]+/g, " ").trim()
}

function isSingleAddress(value: string): boolean {
  if (/[\s,;<>\r\n]/.test(value)) return false
  const parts = value.split("@")
  return parts.length === 2 && parts[0].length > 0 && parts[1].length > 0
}

function fromLine(input: FeedbackEmailInput): string {
  const name = input.senderName?.trim() || null
  const email = input.senderEmail?.trim() || null
  if (name && email) return `${name} <${email}>`
  return name ?? email ?? `User ${input.userId}`
}

function row(label: string, value: string): string {
  return `            <tr>
              <td style="padding: 0.5rem 0; font-weight: 600; color: #64748b;">${label}</td>
              <td style="padding: 0.5rem 0;">${escapeHtml(value)}</td>
            </tr>`
}

export function buildFeedbackEmail(input: FeedbackEmailInput): {
  subject: string
  html: string
  replyTo: string | undefined
} {
  const typeLabel = oneLine(input.typeLabel)
  const orgName = input.orgName ? oneLine(input.orgName) : ""
  const subject = orgName
    ? `[Vantage Feedback] ${typeLabel} — ${orgName}`
    : `[Vantage Feedback] ${typeLabel}`

  const page = pagePath(input.referer)
  const rows = [
    row("Feedback Type", input.typeLabel),
    row("From", fromLine(input)),
    row("Organisation", orgName || `Organisation ${input.orgId}`),
    ...(page ? [row("Page", page)] : []),
  ].join("\n")
  const message = escapeHtml(input.message).replace(/\r?\n/g, "<br>")

  const html = `
        <div style="font-family: sans-serif; max-width: 560px; line-height: 1.5;">
          <h2 style="margin-bottom: 1rem;">New Feedback: ${escapeHtml(input.typeLabel)}</h2>
          <table style="width: 100%; border-collapse: collapse; margin-bottom: 1.5rem;">
${rows}
          </table>
          <p style="font-weight: 600; color: #64748b; margin-bottom: 0.5rem;">Message</p>
          <p style="margin: 0; padding: 1rem; background: #f8fafc; border-radius: 6px; white-space: pre-wrap;">${message}</p>
        </div>
      `.trim()

  const email = input.senderEmail?.trim()
  return { subject, html, replyTo: email && isSingleAddress(email) ? email : undefined }
}
