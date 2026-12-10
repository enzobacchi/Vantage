# Scout in the app (v2) — page override

> Overrides `MASTER.md` where the two differ. Everything else in `MASTER.md` applies.
> Behind the `experience_v2` organisation switch. A v1 organisation keeps the centred Scout window and the bottom chat bar unchanged.
> Reference: canvas boards "Scout — beside the page" (`Scout.dc.html`) and "Scout — quick answer and the dot" (`ScoutQuick.dc.html`) on page "Round 2 — blank page".
> Designed with the `ui-ux-pro-max` skill (2026-12-09). Owner's decisions the same day: both a panel and top-bar answers; chats start fresh with the last few behind "Earlier"; the dot may split and orbit while Scout thinks.
> **Status: built 2026-12-09** (panel, quick answers, the dot, fresh chats and Earlier). Where the build differs from a line below, the line says so.

## The job

"I'm looking at Vanessa and I want to ask something about her, without losing her." Today Scout is a window in the middle of the screen: it covers the page, a click on a donor link closes it, and every question ever asked sits in one long thread. Scout should be a colleague at the next desk: beside the work, aware of what you are looking at, and starting each conversation clean.

Three parts, one conversation:

1. **A quick answer** under the capture bar, for a question with a one-line answer.
2. **The panel** beside the page, for anything longer.
3. **The dot**, which shows when Scout is thinking.

## 1. The panel

### Where it sits

| Window width | Behaviour |
|---|---|
| 1280px and up | A column on the right, **400px** wide, inside the page frame: the page gets narrower, nothing is covered. Hairline `--border` on its left, background `--bg`. As tall as the frame under the top bar; it scrolls inside itself |
| 768 to 1279px | The same panel, 400px, laid over the right edge of the page with one soft shadow (the page would be too narrow to share). No dimming, and the page stays clickable |
| Under 768px | Fills the screen above the bottom bar's safe area; the bottom bar is hidden while it is open |

It is **not a dialog**: it never dims or blocks the page, and a click on the page never closes it. Donor links in an answer open the profile in the page beside it. It stays open while you move between screens, and a reload in the same browser tab brings it back open.

Opening: the top bar's "Ask Scout" button, Cmd/Ctrl+J, "Keep talking" on a quick answer, and every existing "Ask Scout" hand-off (capture window, donors list, reports). The same button and key close it. The `/chat` full page and "Maximize" are removed in v2 (the address sends you to Home with the panel open).

### Layout, top to bottom

1. **Header** (56px, hairline under it): Scout's dot (10px), the word "Scout" (16/24, 700, sans: it is a label, not Scout speaking), then on the right "Earlier" (text button with a chevron), "New chat" (text button, shown once there is a message) and Close (X, `aria-label="Close Scout"`).
2. **What Scout can see** (one line, 14/20, `--ink-2`, on `--surface`): "Looking at Vanessa Hart" on a profile; otherwise "On Giving", "On Home". It always tells the truth about what is sent (see "Scout knows where you are").
3. **The conversation** (scrolls):
   - **What you asked**: sans, 16/24, in an `--indigo-soft` box (radius 16px, 12px 16px padding), right-aligned, at most 85% of the width.
   - **What Scout says**: Lora 17/27 with the dot beside the first line, no box, full width. Names of people are links (`--indigo-text`, underlined on hover).
   - **Cards** (numbers, a chart, a list of people, a comparison): a hairline box, radius 16px, full width of the panel, under Scout's sentence. Charts follow `MASTER.md` → Charts and are redrawn for 352px.
   - **Something to save** (a touchpoint, a task, a gift, a new person): a hairline box headed "Scout would like to save this", the details as a short ruled list, then **Save** (filled, 44px; the panel's only filled button) and "Don't save" (text). Nothing is written until Save is pressed. After: the green line "Saved." with what was saved. This is today's confirm step, restyled and not loosened.
   - **While Scout works**: the thinking dot (part 3) and one line of plain sans `--ink-2` saying what it is doing in ordinary words: "Looking through gifts…", "Finding people…", "Working it out…".
4. **The box you type in** (pinned to the foot, hairline above it): a text box that grows from one line to five, 16px, radius 16px, `1.5px` outline that turns indigo on focus, placeholder "Ask Scout anything". Enter sends; Shift+Enter makes a new line. A send button (44px, arrow-up icon, `aria-label="Send"`) sits inside the box on the right: `--indigo-soft` with `--indigo-text`, greyed until something is typed. While Scout answers it becomes Stop (square icon).
   - Under the box, only when it matters: "12 of 100 questions left this month" from 80% used, and at the limit "You've used this month's questions." with "See plans".

### An empty conversation

Scout's line, by what it can see: "Ask me about Vanessa, or anything else." / "What would you like to know about giving?" / "What would you like to know?" Under it, three suggestions as outlined chips (44px tall, wrap onto lines), chosen by screen:

| Screen | Suggestions |
|---|---|
| A donor's profile | "What should I know before I call?" · "How has her giving changed?" · "When did we last talk?" (his / her / their is never guessed: the built wording uses the first name) |
| Donors | "Who is slipping away?" · "Who gave for the first time this year?" · "Who haven't we thanked?" |
| Giving | "How does this month compare with last year?" · "Which gifts have no fund?" · "Who gave most this year?" |
| Major gifts | "Who is ready to ask?" · "Who have I not spoken to in 60 days?" · "What is still open?" |
| Anywhere else | "Who needs a call this week?" · "How are we doing this year?" · "Who is ready to ask?" |

### Fresh start, and "Earlier"

- A conversation is one sitting. Opening Scout after **30 minutes** without a message starts a new, empty one; within 30 minutes it carries on where it was. "New chat" starts one at once. Nothing is deleted by starting fresh.
- **Earlier** opens a menu of the last **five** conversations, newest first: the first question (one line, cut with an ellipsis) and when ("Today", "Yesterday", "Monday", then the date). Choosing one puts it back in the panel, cards and charts included, and it can be carried on. At the foot: "Clear earlier chats" (asks first, in the menu).
- Conversations older than **30 days**, and any beyond the five most recent, are removed automatically. An empty menu says "Nothing earlier yet."
- Each person sees only their own conversations.

### Scout knows where you are

With every question the app sends the screen's name and, on a profile, that person's id (a person selected in a list is not sent yet). The server looks the person up in the organisation (and ignores an id that is not in it), and the person's name goes to the model as a placeholder, as every name already does. Nothing on the screen itself is sent: no table rows, no notes, no figures. So "when did she last give?" on Vanessa's profile is understood, and "who is she?" on Home is answered with "Who do you mean?".

## 2. A quick answer under the capture bar

A question typed in the capture window (Cmd/Ctrl+K, or the capture bar) and sent with Enter is answered **in that window**, under the box, instead of opening anything.

- The rows are replaced by: the thinking dot and "Working it out…", then Scout's answer in Lora with the dot (17/27, up to about 60 words).
- Under the answer: **Keep talking** (text button; opens the panel with this same question and answer at the top) and **Done** (text; Escape does the same). Typing a new question in the box asks again in place.
- It stays a quick answer only when the answer is words. If it needs a card, a chart or something to save, or runs past about 600 characters, the window closes and the panel opens with it, so nothing is squeezed into a small space and nothing is saved from here.
- A quick answer is part of a conversation like any other: it shows under Earlier and counts as one question.
- Under 768px the capture window already fills the screen; the answer shows the same way.

## 3. The dot

One component with four states. It always takes a **20 × 20px** box when it can animate, so nothing moves around it.

| State | Looks like | When |
|---|---|---|
| Resting | one 10px marigold dot | everywhere Scout's words are shown |
| Thinking | the dot splits into three 5px dots that circle a 12px ring, one turn every 1.2s | from sending a question until the first word arrives; Capture's "reading your note" |
| Speaking | the three come back together into one dot (250ms, ease-out) and it stays still | while the answer is arriving |
| Done | one dot | the answer is complete |

- Split and join take 250ms ease-out; the turn is steady (linear). It can be interrupted at any moment (Stop, or the answer arriving).
- **Reduced motion**: no splitting and no turning. The single dot fades between full and 40% once every 1.2s while thinking, and is still otherwise.
- **Never colour or motion alone**: the plain-words line ("Looking through gifts…") is always beside it, and screen readers hear "Scout is thinking" once, then the answer when it is complete (a polite live region; the words are not read out one by one as they arrive).
- **Where it moves**: the panel, the quick answer, Capture's reading step, and the top bar's "Ask Scout" button while the panel is closed and Scout is still working. **Where it never moves**: Scout's lines on Home and the other screens, which are not live.
- This is a named exception to `MASTER.md` → Motion ("colour and opacity only"), for Scout's dot alone. No other element may move this way.

## Keyboard and screen readers

- The panel is a region named "Scout" (`complementary`), not a dialog; Tab moves through the page and the panel in order.
- Opening it puts the cursor in the box. Escape, with the cursor in the panel, closes it and returns focus to whatever opened it. Cmd/Ctrl+J and the top bar's button open and close it.
- Every icon button has a name and a tooltip; every target is at least 44px with 8px between.
- Over the page (768–1279px) and on a phone it is still not a trap: Tab can leave it over the page; on a phone it fills the screen, so focus stays in it until Close.

## States

| State | What shows |
|---|---|
| Loading an earlier chat | three skeleton lines in the conversation |
| Couldn't answer | "I couldn't answer that just now." (Scout's line) with **Try again** |
| Offline | "You're offline. I'll be here when you're back." The box is off |
| Limit reached | the line under the box (above); earlier chats can still be read |
| Stopped | what had arrived stays, with "Stopped." in `--ink-2` under it |

## What must stay true

- Every read and write is by the signed-in person in their own organisation; a conversation is only ever shown to the person who had it.
- Names never reach the model: the person in view, like every other, is a placeholder.
- Nothing Scout proposes is saved without Save. The confirm step's rules (`lib/chat/confirm-gate.ts`) do not change.
- The phone app keeps working: `/api/chat` and `/api/chat/history` answer as they do today.
- With `experience_v2` off, nothing moves by a pixel.

## Left out on purpose

- Talking to Scout by voice in the panel (Capture has the microphone).
- Dragging the panel wider, or moving it to the left.
- Scout opening by itself, or speaking first.
- Pinning or naming a conversation; searching earlier chats.
- Scout reading what is on the screen (only the screen's name and the person in view are sent).
- A Scout item in the phone's bottom bar or More sheet: on a phone Scout is reached by asking in Capture's window, then "Keep talking".
- A person selected in a list as "the person in view" (only an open profile counts).
- "Stopped." and the questions-left line are built; an offline message is shown under the box.

## Where this departs from the ui-ux-pro-max recommendation

- The skill's motion rules say to animate one or two things per view, keep it under 400ms and never decorate. The thinking dot turns for as long as Scout thinks. It is kept because it carries meaning (work is happening), is the only moving thing in view, has words beside it and has a reduced-motion form.
- The skill prefers a modal sheet with a dimmed page for focus. The owner's brief is the opposite (Scout must not cover or block the work), so the panel is a region beside the page, and a sheet without dimming where there is no room.

## Notes for the build (not design)

- Storage is the existing `chat_conversations` and `chat_messages` tables, unchanged (no migration): the answer's parts, tool results included, are kept in `chat_messages.tool_calls` so cards come back. `chat_history` stays for the phone app and the v1 window.
- Today's known faults this replaces: history loads the oldest 50 messages rather than the newest; cards and charts vanish on reopening; Scout is not told the screen or the person.
- Browser tests that look for the dialog named "Scout, the Vantage Agent" are rewritten for the region named "Scout".
