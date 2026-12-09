# Following up with new signups: slice 1, a welcome from Enzo

Agreed with Enzo on 2026-12-08. Short design (one slice).

## Why

People who start a trial get stuck at the start and nobody notices. Riverside Farm Institute signed up on 2026-11-08, never added a donor, and nobody followed up. Enzo wants every new signup to feel welcomed by a person, to be offered help getting set up with the tools they already use, and to hear about each signup himself so he can email or call straight away.

## Goals

- The moment someone starts a new organisation, they get one personal email from Enzo (enzo@vantagedonorai.com) offering to help them get set up. It replaces today's automatic welcome email, so they get one email, not two.
- At the same moment, Enzo gets a heads-up with who signed up and how to reach them.
- The signup form gets an optional phone number field, so Enzo can call.

## Non-goals (later slices)

- A daily check-in for trials that haven't got going (e.g. no donors after 3 days). That will need a daily job, as discussed (approach B below).
- A list of trials and how far each got.
- Making import itself easier to use.

## Anti-goals

- Anything that reads as a marketing email: banners, buttons, big logos. It must look typed by a person.
- Anyone getting the email twice, or a team member invited onto an existing organisation getting it.
- A failed email ever blocking a signup.

## Approaches considered

- **A. Sent at signup (chosen).** Done in the one request that makes a new organisation (`claim.created` in `createFirstOrganization`, `frontend/lib/auth.ts`), where the welcome email is sent today. That step already runs once per new organisation, so nobody gets it twice. No database change, no daily job. Enzo first chose "queued for the next morning", then moved it to "straight away", because people get stuck in their first minutes.
- **B. A daily job** (riding on the existing 14:00 UTC trial-reminders run). More to build, and can check things before sending. Kept for the next slice (the "hasn't got going" check-in).
- **C. Instant, alongside the existing welcome.** Two automatic emails in the same second; rejected.

## The design

1. **Signup form** (`frontend/components/signup-form.tsx`): an optional "Phone (optional)" field with the hint "If you'd like a hand getting set up." Only on the new-organisation signup, not the join-a-team flow. Saved on the login's account details (`user_metadata.phone`), trimmed, at most 30 characters, digits and `+ - ( ) . space` and "ext" only; anything else is dropped rather than refusing the signup. No schema change.
2. **Enzo's welcome email** replaces `sendWelcomeEmail` when a new organisation is made:
   - From `FOUNDER_EMAIL_FROM` (e.g. `Enzo Bacchiocchi <enzo@vantagedonorai.com>`). Replies go to that address, which forwards to Enzo's inbox. **If the variable is unset, today's welcome email goes out unchanged** (the off switch).
   - Plain look: a few short paragraphs of text, no button, no banner. Subject "Welcome to Vantage, {first name}" ("Welcome to Vantage" without a name).
   - Body: Enzo introduces himself, names their organisation, says every organisation keeps donors somewhere different, offers to help set Vantage up around whatever they use, asks them to reply and say what they use, offers to bring their list in together on a quick call, and says he reads every reply himself.
   - Booking link (added 2026-12-08 after market research): with `FOUNDER_BOOKING_URL` set (an https address, e.g. a Google Calendar appointment page on enzo@), the call offer ends "pick a time that suits you" as a link. Reply first, booking second, is the common pattern.
   - It never asks for the donor list by email (the first draft said "send me your spreadsheet"): donor names, addresses and giving would sit in an inbox, and the privacy policy makes promises about donor data.
   - A P.S. with what today's welcome says: the 14-day trial is on until {date}, no card needed, and where to sign in.
   - Signature: Enzo's headshot as a small round photo (from `Website/brand_assets/Enzo_Headshot.jpg`, served from the app's public folder), "Enzo", "Founder, Vantage".
   - A plain-text version alongside the HTML.
3. **Heads-up to Enzo**, sent to `FEEDBACK_EMAIL_TO` at the same moment: their name, email, phone (tap to call) if given, organisation, the size they picked and the time. Plain, internal.
4. **Who is left out**: test and demo addresses (ending `.local`, `.test`, `.example`, `.invalid`, or at `example.com/.org/.net`) get neither new email; they keep today's automatic welcome. People joining an existing team never reach this step.
5. Both emails are best effort: a failure or a send with no answer after 5 seconds is logged and the signup carries on.

The off switch covers only Enzo's welcome. The heads-up goes out whenever `FEEDBACK_EMAIL_TO` is set, which it already is in production (builder's call: Enzo wanted to hear about every signup).
6. **Privacy policy**: the "When you create an account, we collect…" line adds "and, if you give one, a phone number".

## Builder's calls

- The exact email wording (drafted in the PR for Enzo to edit).
- Photo size and crop; where the file sits under `frontend/public/`.

## Enzo's side (outside the code)

- Set `FOUNDER_EMAIL_FROM` in Vercel when ready to switch it on.
- Optional: a free Google account on enzo@vantagedonorai.com with his photo, so Gmail shows his face beside the sender; "Send mail as" in Gmail so his replies come from enzo@.
