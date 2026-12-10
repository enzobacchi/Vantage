# Billing (v2) — page override

> Overrides `MASTER.md` where the two differ. Everything else in `MASTER.md` applies.
> Behind the `experience_v2` organisation switch. A v1 organisation sees the v1 Billing tab, which shares this page's logic and wording but keeps its own cards and dialogs.
> Decided with Enzo on 2026-12-08: plan changes and cancelling happen in Vantage with a confirm step showing real amounts; Stripe's page opens only to update the card; invoiced (Enterprise) and hand-set plans see their usage and a note; only owners and admins change billing.

## Purpose

What am I paying, what do I get, how do I change it. One sentence says the plan, how it is billed and the next charge; the rest of the page answers each question in turn. Nothing on the page sends someone to Stripe except **Update card**, and that says so.

The address is `/settings?tab=billing`; Checkout and the card form send people back there (`?session_id=` after Checkout, `?card=updated` after the card form; both are removed from the address once the message has shown).

## Who sees what

The view comes from `billingView` in `frontend/lib/billing/rules.ts`:

| View | When | Shows |
|---|---|---|
| **subscribed** | the row names a Stripe subscription and the status is active, trialing, past due or unpaid | everything below |
| **trial** | plan `trial`, status trialing, trial not over | plan list with Choose buttons (the trial's size is the one filled button) |
| **locked** | nothing paid running (trial over, plan ended or cancelled) | a bordered notice, the plan list, the data export |
| **managed** | Enterprise while active, or any running paid plan with no Stripe subscription (set up by hand) | Your plan and usage, plus one note and the support address. No plan list, no card, no invoices, no cancel |

A managed plan is never told it has ended: the rest of the app treats it as active. Enterprise says "billed by invoice"; a hand-set plan says "arranged directly with Vantage".

Members (anyone not owner or admin) see the same page with every button removed and one line, "Only owners and admins can change billing." The routes refuse them too (403).

## Sections, in order

1. **Title and Scout's summary** — "Billing", then one `ScoutLine` (size `summary`) from `summarySentence`.
2. **Your plan** — plan name, a chip with words (`Renews …`, `Ends …`, `Trial · 9 days left`, `Payment failed` in red outline), two indigo usage bars (people; Scout messages this month) with a plain sentence near or at the limit. "Keep my plan" when cancelling is scheduled.
3. **Change plan** (or **Choose a plan**) — a Monthly / Yearly segmented control ("Yearly is two months free.") over a ruled list of Starter, Growth, Pro. Each row: name, one line, limits, price, and a "Current plan" chip or a secondary button. A switch opens a confirm panel in place under its row (one at a time) with the preview sentence, a filled **Switch to …** and Cancel; Escape closes it.
4. **Payment** — "Visa ending 4242 · expires 12/30", any credit of a dollar or more, the line "Opens our payment processor, Stripe, then brings you back." and **Update card** (filled only when a payment failed).
5. **Invoices** — ruled list: date, amount, status chip ("Paid", "Not paid yet" in red text, "Credit" for a negative invoice, shown without a minus), View and PDF links to Stripe's hosted invoice.
6. **Cancel plan** — a red text button at the foot; the in-place confirm says until when everything is kept, with "Keep my plan" focused.

The page's one filled button: the suggested Choose button while choosing, the Switch button inside an open panel, or Update card when a payment failed.

## Money rules

- Every change takes effect now. An upgrade, or monthly to yearly, charges the difference today (`proration_behavior: "always_invoice"`, `payment_behavior: "error_if_incomplete"`); a declined card changes nothing and says so. A downgrade, or yearly to monthly, turns unused time into account credit that pays later bills.
- The panel's sentence comes from `stripe.invoices.createPreview` at a proration date the server picks; confirming sends that date back, the server accepts it only if it is recent (`PREVIEW_VALID_SECONDS`) and never takes an amount from the browser.
- When credit already on the account pays part or all of today's charge, the sentence says so ("Nothing to pay today. Your credit covers the $900.").
- Checkout is only for an organisation with no live Stripe subscription and no plan set up by hand; otherwise the route answers 409 and the page offers a switch. Opening Checkout expires the customer's older unpaid Checkout pages, so two tabs cannot both be paid.
- A switch whose previewed price has gone stale (the plan renewed in between) is not applied: the panel works out today's price and says why.
- The webhook reads the plan from the price ID and ignores update and delete events for a subscription the organisation's row is not linked to while that one is running; once the linked one has ended, an update from a new subscription relinks the row (a re-subscribe whose Checkout event was lost).

## Words

Every sentence is in `frontend/lib/billing/words.ts`, unit-tested in `lib/billing/billing.test.ts`.
