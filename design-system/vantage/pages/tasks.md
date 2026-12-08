# Tasks (v2) — page override

> Overrides `MASTER.md` where the two differ. Everything else in `MASTER.md` applies.
> Behind the `experience_v2` organisation switch. v1 organisations see the old Tasks screen unchanged.
> No canvas board: designed from the user's job through the `ui-ux-pro-max` skill.

## Purpose

What is due, for whom, done in one tap, and a new one added quickly. The page lists every open task in the organisation by when it is due. Two kinds sit in the one list:

- a **follow-up** is about a person (the same follow-ups Home and the donor profile show);
- a **to-do** is about no one in particular ("Order receipt paper").

## Sections, in order

1. **Header** — "Tasks". Button: **Add a task** (the page's one filled button).
2. **Scout's summary** — one sentence from the counts on screen (see below). Left out when either kind failed to load, so Scout never states a count that may be short.
3. **Whose** — only when the team has two or more people: two pills, Everyone (default) · Mine. One is on at a time, and the choice is remembered in the browser. **Mine** is every task assigned to me, plus every task I added that has no owner.
4. **Overdue · Today · Coming up** — a heading with its count ("Overdue · 3"), then a ruled list. A group with nothing in it is not shown. Twenty-five rows per group, then "Show all 40" opens the rest in place.
5. **Done** — a text button "Show done". Opens the fifty most recent, with "Showing 50 of 212" when there are more.

## A row

- A round 44px button with a tick: "Mark done: (the task)".
- What needs doing.
- Under it, small: the person's name (opens their profile) or the word "To-do" · the due wording · whose it is (only with two or more people on the team): "For Seho", or "For you" when it is mine; with no owner, "Added by Sam" when that name is known.
- Follow-ups only, when the organisation has the quick log: **Log it** opens the quick log for that person.
- **More** — a 44px button with three dots, named "More for: (the task)". Its menu holds **Edit** and **Delete**.

## One rule for due and overdue

A task's due day is a calendar day in the viewer's time zone. For a follow-up it is the local day of its stored date; for a to-do it is the day that was picked. Then:

| State | Rule | Wording |
|---|---|---|
| Overdue | due day before today | "Due yesterday", then "Was due November 4" (red) |
| Today | due day is today | "Due today" |
| Coming up | due day after today | "Due tomorrow", then "Due December 12" |

Home's "Follow-up due" rows, the donor profile's "Coming up" and this page all use this rule (`frontend/lib/tasks/due.ts`). Home lists people, so several follow-ups for one person are one row there and several rows here.

Order: Overdue, longest overdue first. Today, by the person's name, to-dos after people. Coming up, soonest first.

## Scout's summary

No AI model is called. The sentence is filled in from the rows on screen (after the Whose pill).

| Rows | Sentence |
|---|---|
| Some overdue, some today | "Three are overdue. Two are due today." |
| Only overdue | "One is overdue." |
| Only today | "Two are due today." |
| Only coming up | "Nothing is due today. Next up is Thursday." (tomorrow · a weekday within six days · "December 18" after that) |
| None | "Nothing is waiting." |

Counts up to twelve are words; above that, digits.

## Add a task

A small window: **Who is it about?** (A person, with a search box · No one in particular), **What needs doing**, **Due** (tomorrow by default), and, with two or more people on the team, **Who will do it**: a labelled list with "Me" first (chosen to start with), then teammates by name, then "No one yet". With one person on the team the list is not shown and the task is theirs. A person makes a follow-up, written through `logTouchpoint()` exactly as the donor profile's "Add a follow-up" does. No one makes a to-do. Errors sit under their field and the first one takes focus. "Task added" confirms in a toast and the list reloads.

## Edit a task

**Edit** opens the same small window, titled "Edit task", filled in: **What needs doing**, **Due**, **Who will do it**. Who the task is about is shown and cannot be changed. One window covers a new wording, a new day and handing it to someone else. Errors sit under their field and the first one takes focus. "Saved" confirms in a toast and the list reloads. Save with nothing changed just closes.

Anyone on the team may edit, reassign or delete any task, as anyone may mark any task done.

## Delete a task

**Delete** turns the row into a question in place: "Delete this task? It can't be brought back." with **Delete** (red) and **Keep**. Focus goes to Keep. After deleting, a toast says "Task deleted" and the row is gone. There is no Undo, which is why it asks first. Every delete is written to the audit log with the task's words and who deleted it. Only open tasks can be deleted.

## Telling the owner

When someone gives a task to a teammate (on adding it, or by changing who will do it), that teammate gets one short email: "Eric gave you a task", the task, the person it is about, the due day and a link to Tasks. Nothing is sent when you give a task to yourself or take the owner off. The email goes after the save and can never make the save fail.

## A teammate who leaves

When someone is removed from the team, their name comes off every task in that organisation. Those tasks have no owner again, so they show for everyone on Home.

## States

- **Loading**: a skeleton in the shape of the page.
- **Empty**: "Nothing is waiting. Add a task and it shows here."
- **Error**: follow-ups, to-dos and the done list each fail on their own, with what failed and "Try again"; the other kind still lists. If nothing loads: "Couldn't load Tasks." with "Try again".
- **Saved**: marking done confirms in place ("Done.") with Undo for eight seconds; a background reload never removes it early.
- **Already handled elsewhere**: a task a teammate finished first shows a toast ("That one was already done.") and the list reloads. Nothing is overwritten.
- **To-dos not available** (the `org_todos` table is missing): the page works with follow-ups only and the add window always asks for a person.
- **Changed elsewhere**: saving an edit to a task a teammate has since changed, finished or deleted shows a toast ("That one was already changed.") and the list reloads. Nothing is overwritten.
- **No longer on the team**: choosing someone who was removed a moment ago is refused under the field: "They are no longer on the team."
- **Owners not available** (the owner column is missing): no "Who will do it", no "For …", Mine means "added by me". Edit and delete still work.

## Left out on purpose

Nothing is on screen that is not real.

- Changing who a task is about, or turning a to-do into a follow-up. Delete it and add it again.
- Undo for delete, and deleting a task that is already done.
- Editing or deleting from Home or the donor profile. Both show the owner; changes are made here.
- A "show me Seho's" pill. Everyone already shows whose each task is.
- An owner chosen by Scout, by a captured note or in the phone app: those tasks arrive with no owner and show for everyone.
- A bell inside Vantage, and a way to switch the email off. Neither exists yet.
- The day a follow-up was finished: nothing records it. (A to-do records it.)
- Scout creating a to-do; to-dos in the phone app.
- A menu badge.
