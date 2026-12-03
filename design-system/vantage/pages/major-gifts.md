# Major gifts (v2) — page override

> Overrides `MASTER.md` where the two differ. Everything else in `MASTER.md` applies.
> Behind the `experience_v2` organisation switch. v1 organisations see the pipeline board unchanged.
> Reference: canvas board "Major gifts" (`MajorGifts.dc.html`) on page "Round 2 — blank page".

## Purpose

Who should I ask, who is nearly there, and who have I lost touch with. The page lists the relationships that matter most, grouped by how close each is to an ask, with the asks already in motion beside them. It replaces the drag-and-drop board: an ask is a row you open, not a card you drag.

## Sections, in order

1. **Header** — "Major gifts". Buttons: Who's on this list (text), Add an ask (secondary). When the team has two or more people, a group of pills labelled "Whose relationships": Everyone, then each team member by first name ("You" for the viewer). One pill is on at a time and it narrows the whole page.
2. **Scout summary** — one line in Lora with the dot (see Scout's words).
3. **Ready to ask** — one marigold card per person whose meter is full: initials, name, "Dana's relationship · last gift $50,000 in December 2025", one Scout line, the full meter with "80 of 80 · Ready". Buttons: Plan the ask, Record an ask. Three cards, then "Show all 7".
4. **Getting close**, **Building**, **Out of touch** — ruled lists, each with a hint beside its heading ("One or two touchpoints away", "Early in the relationship", "No touchpoint in 60 days"). A row: initials, name, "Dana looks after this · last: text on Nov 18", the meter with "100 of 150 · 50 to go", one button (Open; Reach out in Out of touch). Ten rows, then "Show all 34" opens the rest in place. A group with no one is not shown.
5. **Asks in motion** (right column) — Planning, Asked, Promised: each with "2 asks · $250,000" and its rows ("John Whitaker · year-end gift" and the amount). Five rows a stage, then "Show all". Under them "Received this year · 6 asks · $318,000" and, when there are any, "Declined this year · 2 asks"; pressing either lists those asks. Every row opens the ask window.
6. **Portfolios** (right column, only when the team has two or more people) — per team member who looks after someone on the page: name, "14 people", and "31 touchpoints this week · 1 ready, 2 close, 1 out of touch". Pressing one switches on that person's pill.

## Who is on the page

Three rules, added together; a person who meets several is listed once. Each rule is a setting of the organisation, changed in "Who's on this list".

| Rule | Brings in | Starts |
|---|---|---|
| People you're working | A meter at two thirds of full or more (the donors list's rule), or an open ask, or a meter size someone set by hand | On |
| People someone looks after | Anyone assigned to a team member | On |
| Givers over an amount | The organisation's amount, measured one of three ways: in one fiscal year (this one or either of the two before), in their lifetime, or in a single gift (within those three fiscal years) | Off until an amount is set |

- An amount equal to the organisation's figure counts. Totals are summed from the gifts themselves, by gift date.
- With `touchpoint_meter` off, "People you're working" means an open ask only.
- With every rule off the page lists no one and says so.

## The groups

One group per person, the first that applies:

| Group | Rule |
|---|---|
| Ready to ask | The meter is full |
| Out of touch | No touchpoint on record, or the last one was 60 days ago or more |
| Getting close | The meter is at two thirds of full or more |
| Building | Everyone else |

- A touchpoint here is something personal that has happened: not a task, not a bulk email or receipt, not dated in the future. It is dated by the day it happened, in the viewer's time zone. Exactly 60 days ago is out of touch; 59 is not.
- Someone close to ready but silent for 60 days is Out of touch: the silence is the news.
- Order: Ready by meter size, largest first; Getting close by points to go, fewest first; Building by how full the meter is, fullest first; Out of touch by longest silence first, then people with no touchpoint at all, largest last gift first. Ties go by name.
- With `touchpoint_meter` off there is no Ready section and no Getting close: the groups are **In touch** ("A touchpoint in the last 60 days", newest touchpoint first) and **Out of touch**, and a row shows the last gift ("Last gift $5,000 · Jun 12") in place of the meter.
- With a pill on and no one of theirs listed: "No one on this page is in Sam's portfolio." ("in your portfolio" for the viewer).
- "Out of touch" is this page's own label. "Gone quiet" on the donors list means no gift in two years, so it is not reused here.

## Asks

| On the page | Stored as (v1's stage) |
|---|---|
| Planning | To Contact, Qualified |
| Asked | Solicited |
| Promised | Committed |
| Received | Closed Won |
| Declined | Closed Lost |

- A new ask is stored as To Contact. Editing an ask without changing its stage leaves a Qualified ask Qualified.
- An ask belongs to whoever looks after its donor; with a pill on, the asks shown are that person's.
- "This year" is the organisation's fiscal year; the line reads "Received this fiscal year" when that does not start in January. An ask counts in the year it was closed. Asks closed before the close date was recorded count by their expected date, else the day they were created.
- **The ask window**: Person (a search when opened from Add an ask; fixed otherwise), What for (placeholder "Year-end gift"), Amount, Stage, Expected (optional). Person, What for and an Amount more than zero are required ("Choose a person.", "Say what the ask is for.", "Enter an amount more than zero."); a search with no match says "No one by that name." Save is the window's own filled button. Delete is red text, only on an existing ask, and asks first in the window ("Delete this ask?" with Keep it and Delete).
- If the ask was deleted by someone else meanwhile, the window closes with "That ask is no longer there." If the person was removed meanwhile: "That person isn't in your list any more."
- Plan the ask opens the window for that person, or their open ask when they have one. Record an ask opens the existing record-ask window.
- Moving an ask to Received or Declined from an open stage offers the record-ask window afterwards, when `touchpoint_meter` is on. Nothing changes on the meter unless that is saved.
- Any team member can add, change or delete an ask, as on the v1 board.

## Who's on this list (the settings window)

Three switches, each with one line saying who it brings in. Switching on "Givers over an amount" reveals Amount (required, more than zero) and "Measured" with three choices: In one fiscal year · In their lifetime · In a single gift. Save is disabled until something changes. Owners and admins can save; a member sees the same window read-only with "Only an owner or admin can change this." Every save is written to the audit log with the values before and after.

## Scout's words

No AI model writes the page. Every line is filled in from database numbers, in Lora with the dot, and never states a number that is not in the data. People are named by first name; organisations and households by their full name.

**The summary** is up to three sentences, in this order, following the pill that is on:

| Part | Sentence |
|---|---|
| Ready | "John is ready." · "John and Vanessa are ready." · "Four people are ready." |
| Closest (the first Getting close person) | "Vanessa is one coffee or meal away." when one touchpoint of a kind would fill the meter, else "Vanessa is 20 points away." |
| Out of touch | "Harold has had no touchpoint in sixty days." · "Two relationships have had no touchpoint in sixty days." |

When none applies: "Nothing is waiting on you here." With the meter off the first two parts are replaced by "Three asks are in motion, $285,000 in all." (left out when there are none). No summary when no one is on the page.

**The Ready card's line**: "The meter filled on Friday with a coffee or meal. Eight touchpoints since the last ask." ("so far" in place of "since the last ask" when no ask has been recorded.) When the moment it filled cannot be told from the touchpoints: "The meter is full. Eight touchpoints since the last ask."

**An empty Ready section** (people are listed, none is ready): "Nobody is ready yet. Elaine Brooks is closest, 20 points away." With a pill on: "Nobody in Sam's portfolio is ready yet. …" ("in your portfolio" for the viewer). When no one is close either: "Nobody is ready yet."

Row texts ("Dana looks after this · last: text on Nov 18", "100 of 150 · 50 to go", "no touchpoint yet", "last: call on Sep 22, 69 days ago") are interface text, in the sans. The owner part is "You look after this" for the viewer and is left out when no one does.

## Rules

- One filled indigo button: Plan the ask on the first Ready card. Every other Plan the ask is secondary, like Record an ask. With no one ready the page has no filled button. The Save inside a window is that window's own.
- A full meter is marigold and says "Ready"; every other meter is indigo with its numbers beside it. Colour is never the only signal.
- The pill that is on is kept in the address as `?owner=`; anything that is not a current team member's id is ignored and removed.
- Two columns from 1280px wide (people on the left, asks and portfolios on the right); one column below that, in the order above. Not from 1024px: beside the menu the people column would be about 300px there, and every row would stack into three lines. A row is one line when its list is 672px wide or more, and two lines below that: who it is, then the meter and the button. The page never scrolls sideways. Names wrap to two lines rather than being cut.
- Money uses tabular figures. Totals are added in cents.
- Open goes to the donor's profile. Reach out opens the quick log for that person when `quick_log` is on, and the profile otherwise.

## States

- **Loading**: a skeleton in the shape of the page.
- **No one listed**: "No one is on this page yet." / "People appear here when their meter is nearly full, when they have an open ask, or when someone looks after them." with Who's on this list and Add an ask. With every rule off: "Every rule is switched off, so no one is listed."
- **No asks**: "No asks in motion." / "Add one when you start planning an ask." with Add an ask.
- **Error**: the people, the asks and the week's count each fail on their own with "Couldn't load this." and Try again. If only the amount rule cannot be read, the page shows everyone else and says "The amount rule couldn't be checked just now."
- **Saved**: a toast ("Ask saved", "Ask deleted", "List updated") and the page reloads quietly. If that reload fails, a second toast says so.
- **After a touchpoint is logged or undone**, an ask is recorded, or the page is returned to after a minute away, it reloads quietly. A teammate's change shows on the next reload.

## Left out on purpose

Nothing is on screen that is not real. These wait for the feature behind them:

- The menu badge ("1 ready"): it would cost a full meter scan on every page.
- An owner on each ask, a setting for the 60 days, a "Building" suggestion on the donors list.
- Drafted asks and thank-yous.

Not carried over from the v1 board: dragging between stages (the ask window's Stage does it, and works from the keyboard), the six-column layout, and separate To Contact and Qualified columns.

## Where this departs from the ui-ux-pro-max recommendation

- The skill's shadcn guidance prefers `react-hook-form` for every form. The two windows here have three and five fields and use plain state, like the other v2 windows, with visible labels, errors under the field and a disabled Save while saving.
- The skill asks for a keyboard alternative to drag-and-drop. v2 goes further and removes the drag: stage is a labelled choice in the ask window.
- The skill prefers state in the address. Only the pill is kept there; which groups are opened ("Show all") is not, since it is a moment's choice.
