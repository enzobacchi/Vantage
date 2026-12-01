# Product

> **Status.** This is the product direction approved on 2026-11-30 ("Experience v2"). Parts of it are not built yet. What exists today is in `CLAUDE.md`; what is planned is in `PROJECT_CONTEXT.md` → Roadmap. The visual system is in `design-system/vantage/MASTER.md`, and the reference designs are at https://claude.ai/artifact/EhvnX588Kd83rZKtm3RM5r.

## Register

product

## Users

Staff at small nonprofits and ministries: one to five people, typically under 5,000 donors, working out of QuickBooks and a free giving page. Non-technical and short of time. Two people to design for:

- **The executive director who is also the fundraiser.** About fifteen hours a week on fundraising, 25 to 50 donor touchpoints in that time, and no patience for typing them up. Thinks in relationships: who needs a call, who is ready to be asked.
- **The development coordinator.** Keeps gifts, tags, thank-yous and receipts right. Today this person re-types every gift and tags it by hand.

They open Vantage between meetings or from a car park after coffee with a donor. They want certainty in a glance and to be finished in a minute.

## Product Purpose

Vantage is the one place a ministry runs its donor work from. It plugs into what they already use, does the busywork with AI, and tells them who needs them. Success looks like a one-person development office that runs like a five-person one.

Five promises:

1. **Gifts arrive on their own.** Whatever comes in through QuickBooks, Stripe or a giving page shows up matched to a donor and tagged. A person approves; nobody re-types. Entering a gift by hand is possible but never the front door.
2. **Telling Vantage what happened takes one sentence.** "Coffee with Vanessa, her dog is sick, check in two weeks." Typed or spoken, from anywhere. Vantage files the touchpoint, keeps the detail, sets the follow-up and moves the meter.
3. **Vantage tells you who needs you.** Home opens on people: ready to ask, to thank, slipping away, due today. Numbers sit underneath.
4. **Everything a small shop needs in one calm place.** Donors, Major gifts, Giving, Campaigns, Grants, Mailings, Reports. Each screen starts simple and opens up when asked.
5. **Set up for you, and never a trap.** Connections show what is plugged in and what flows where. Data can be exported at any time. No long contracts.

Vantage plugs into the ministry's own giving page and payment tools. It does not host giving pages or take a cut of gifts.

## Brand Personality

A colleague with a perfect memory: warm, perceptive, unhurried, plain-spoken. The idea is "See who needs you." Never a database, never a dashboard that celebrates data, never SaaS-flashy.

Scout is the part of Vantage that notices and drafts. Scout speaks in its own typeface with a marigold dot, so a person can always tell what the AI wrote.

## Anti-references

- Enterprise-CRM bloat: Salesforce-style density, configuration sprawl, features that need an administrator. A design partner's words for the major-gifts side of the tool they are leaving: "bulky", "hard to keep up with".
- A home screen of charts and identical metric cards.
- Forms as the main way to get information in.
- The generic SaaS look: gradient accents, glass, sparkle icons for AI. The v1 green-to-cyan gradient is retired in v2.
- Scores without reasons ("Engagement: 87").

## Design Principles

1. **People before charts.** Every surface answers "who needs me, and what should I do next" before it reports numbers.
2. **Nothing typed twice.** If a connection or Scout can supply it, the person only confirms it.
3. **One sentence in, one tap to approve.** The fewest steps and the least reading that still leave the person in control.
4. **AI drafts, people approve.** Nothing is sent, saved or changed by Scout without being shown first. Scout's words are always visibly Scout's.
5. **Say it in their words.** "Arrived overnight", "ready to ask", "needs a look". Every score comes with its reason.
6. **Calm by default, depth on demand.** Earned familiarity and standard controls; detail opens when asked for.
7. **Both themes are first-class.** Light and dark are designed, not derived.

## Navigation

Home · Donors · Major gifts · Giving · Campaigns · Grants · Mailings · Reports, with Connections and Settings below. One capture bar sits on every screen: it is search, command menu, Scout and touchpoint logging in one place.

## Accessibility & Inclusion

WCAG AA. Text contrast at least 4.5:1 (3:1 for large text) in both themes. Body text 16px, never below 14px; controls at least 44px tall. Colour is never the only signal: states carry words. Charts keep legends and direct labels, are told apart by line style as well as colour, and have a text summary. `prefers-reduced-motion` is honoured for all animation.
