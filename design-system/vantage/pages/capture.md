# Capture (v2) — page override

> Overrides `MASTER.md` where the two differ. Everything else in `MASTER.md` applies.
> Behind the `experience_v2` organisation switch. v1 organisations see the search window and quick log unchanged.
> Reference: canvas board "Capture" (`Capture.dc.html`) on page "Round 2 — blank page".

## Purpose

"Telling Vantage what happened takes one sentence." You type one note about your day, Scout reads it, and you check what it heard, one card per touchpoint. Nothing is saved until you press Save. The AI only reads and proposes: it holds nothing that can write, and your Save does the saving.

It is a window over the page you are on, not a page of its own. You can capture from anywhere and stay where you were. On a phone (below 768px) it fills the screen.

## How it opens

- From the capture window (the v2 search window, Cmd+K or the capture bar):
  - With text typed, two rows: "Log this: “…”" and "Ask Scout: “…”". Enter takes the highlighted one. The question rule picks it: text that ends with "?", or starts with a word that only starts a question or a request (who, what, where, which, why, how, whose, show, list, find, give me, tell me), goes to Ask Scout. Anything else goes to Log this. Words that often start a note (did, is, can, when, will, should) need the "?" to count as a question (decided by Enzo, 2026-12-06: "Did coffee with Ruth" is a note).
  - With nothing typed: "Tell Scout what happened", "Ask Scout" and "Log a touchpoint" (the quick log, unchanged, shown only when `quick_log` is on).
- "Log this" opens the review window with your text in the note and reads it at once. "Tell Scout what happened" opens it empty, with the cursor in the note.

## Layout, top to bottom

1. **Title row**: "Tell Scout what happened" (card title, 18/26 700) and a close button (X, aria-label "Close").
2. **Your note**: a text box with the visible label "What happened today", 16px, at least three lines, growing to about eight, then scrolling. Under it: "Read it" (the one filled button until cards exist), then "Read it again" (secondary) after an edit, and the count "1,240 of 2,000" when the note passes 1,600 characters.
3. **Scout's line**: one summary (`ScoutLine`, size summary, with the dot). Focus moves here when the cards arrive, and it is a polite live region.
4. **Cards**: one per touchpoint, in the order of the note. A ruled list inside the window, not nested cards: each item is separated by a hairline, with 20px padding.
5. **Actions**, fixed at the bottom of the window: Save (48px, the one filled button once cards exist), Change something (secondary), Discard (text).

Width: 720px on a desktop (`max-width: min(720px, 100vw - 32px)`), with the list scrolling inside and the title and actions staying put. Below 768px it fills the screen, keeping the safe areas, and the actions bar sits above the home indicator.

## A card

```
VH  Vanessa Hart · Franklin                         Remove
    [Coffee · +50 ▾]
    “Coffee with Vanessa, she's thinking about year-end”
    Meter  ██████████  was 120 of 150, now full · Ready to ask
    To remember   Dog is sick                       Change
    Follow-up     Call on December 19               Change · Remove
    [x] Mark today's check-in done
```

- **Who**: initials avatar (`--indigo-soft`), the name (16/24 600) and the town in `--ink-2`. "Change" beside the name reopens the choice of person.
- **Kind**: a chip that is a menu of the organisation's own active kinds (from `loadTouchpointKinds`), showing "Coffee · +50". With `touchpoint_meter` off it shows the kind only ("Coffee").
- **Your words**: the part of your note this card is about, quoted in the sans (you wrote it), `--ink-2`. Never Lora.
- **Meter**: `MeterPill` with "was 40, now 70 of 150" (`meterLine` in `lib/capture/scout.ts`). A meter can run past its capacity, so the words never say "150 of 100": "was 120 of 150, now full" when this card fills it, "already full" when it was full before. When the card fills the meter, the fill is marigold and a "Ready to ask" chip (`Chip`, marigold-soft) follows. Two cards for one person show running totals: the second card starts where the first ended. Not shown when the meter is off or the person has no meter (an organisation where only chosen people have one).
- **To remember**: Scout's short detail ("Dog is sick"), editable in place (one line, at most 280 characters), and removable. It is saved to Things to remember. When there is none: "Nothing to remember" with "Add".
- **Follow-up**: "Call on December 19" with Change (a date field plus a "what" field) and Remove. "None" when there is none. A date in the past is dropped and shows as None, with "That date had passed." the first time.
- **Check-in**: shown only when the person has exactly one open follow-up due today or overdue: a ticked checkbox labelled "Mark today's check-in done (Call about the pledge, due today)". You can clear it.
- **A plan for later** (decision 11b, 2026-12-06): a note that only says what will happen ("Will call Vanessa tomorrow about the pledge") is a card with the person, your words and the follow-up only. In place of the kind menu, a read-only neutral `Chip`, "Plan for later · nothing logged" (text, not colour, says what it is, and it is not a button). No points, meter, To remember or check-in: a plan is not a contact. Save writes only the follow-up task, so it shows in Coming up; Undo deletes that task. If its follow-up is removed, Save is off with "Add a follow-up date to the plan, or remove it."
- **Remove**: a text button at the top right. The card leaves the list, and an inline "Card removed · Put it back" takes its place until the next read or save.

### Which person

- **Several people match**: the card's who-row becomes the heading "Which Ruth?", followed by a radio list. Each choice is 44px or taller and shows the name, then a reason line: town, last gift ("last gave $250 in October") and "check-in due today" when it applies. The list is ordered by most recent touchpoint first, shows at most five people, and ends with "Someone else", which opens the person search. When more people match (a common first name), a line under the heading says so and how to reach the rest: "The 5 you were in touch with most recently, of 100 named Ruth. For anyone else, choose Someone else and type their full name." It is plain text, not Scout's voice, and the list points to it with `aria-describedby`. After a choice the row reads "Ruth Miller · Springfield" with "Not the right Ruth", which reopens the list.
- **No one matches**: "I can't find Bob." in Lora with the dot (Scout is speaking), then the person search and Remove.
- **Person search**: a labelled search box ("Find a person"), with results as you type through the existing donor search. At most eight results, keyboard navigable, with "No one by that name." when empty. Adding a brand-new person is not offered here. That stays on the Donors screen.
- **Save stays off** until every card has a person, and says why beside the button: "Choose which Ruth first." (or "Choose a person for 2 cards first.").

## Scout's words

Filled in by code from the cards, never written by the model. Lora with the dot. Never a number that is not on the screen.

| When | Line |
|---|---|
| All ready | "I heard one touchpoint. It's ready to save." · "I heard three touchpoints. All three are ready to save." |
| Some need a choice | "I heard three touchpoints. One needs your eye." · "Two need your eye." |
| Nothing heard | "I didn't hear a touchpoint in that." plus the button "Ask Scout instead" |
| Plans | "I heard a plan for later." · "I heard two touchpoints and a plan for later." After saving only plans: "Saved. A check-in is set for December 7." |
| A gift mentioned | Only when money was actually given or promised, not when a pledge or a matching gift is just talked about. Added as a sentence: "Gifts are logged under Giving, so I left the $500 out." (without the amount if it can't be read) |
| Too many | "That's more than ten touchpoints. Try it in two goes." |

Numbers are words up to ten ("three touchpoints"). People are named by first name, or by full name when two cards share a first name.

## After saving

- An in-place green line (`--green-soft`, with a check) replaces the cards: "Saved three touchpoints. Vanessa Hart is ready to ask, and a check-in is set for December 19." with **Undo** and **Done**. Its parts: the count; each person the save made ready; each follow-up; "and today's check-in is marked done" when one was ticked.
- If the window is closed first, a Sonner toast carries the same sentence with Undo.
- Undo works for ten minutes. It takes back the touchpoints, the notes, the follow-ups and the ticked check-in, then puts the cards back exactly as they were. Afterwards: "Undone. Nothing from this note is saved." After ten minutes the Undo is gone, and pressing a stale one says "It's been more than ten minutes, so this can't be undone here. Each touchpoint can be removed from the person's timeline."
- A card that failed to save stays in the list, marked "Couldn't save this one." (red text with an icon) and "Try again", while the others show "Saved". Undo covers what was saved.

## States

- **Reading**: two skeleton cards in the card's shape. The Read button reads "Reading…" and is disabled. The note stays editable, and an edit marks the result stale ("Read it again").
- **Read failed**: "Scout couldn't read that." with "Try again", and "Log it by hand instead", which opens the quick log, when `quick_log` is on.
- **Too fast**: "That's a lot of reading in a minute. Try again in 30 seconds." (the real number).
- **Too long**: over 2,000 characters, Read is disabled, the count turns red, and the line says "Notes can be up to 2,000 characters. Split it in two."
- **Discard**: clears the cards and the note, and shows "Nothing was saved." with "Bring it back", which lasts until the window closes.
- **Close with a draft** (X, Escape, clicking outside): the window closes without asking and keeps the draft in memory. Opening it again brings the draft back. Reloading the page loses it, and nothing about an unsaved note is stored on the server.
- **Switch off or signed out mid-way**: Read and Save say "This isn't available right now." Nothing is written.

## Keyboard and access

- Enter in the note reads it (Shift+Enter makes a new line). Cmd/Ctrl+Enter saves when Save is on. Escape closes and keeps the draft.
- Focus opens in the note, moves to Scout's line when the cards arrive, and returns to whatever opened the window when it closes (`useReturnFocus`).
- Each card is a labelled group ("Touchpoint 2 of 3, Ruth"). The kind menu, the date and the radios are native or Radix controls with visible labels.
- Every state has words. "Ready to ask", "Saved" and "Couldn't save this one" never rely on colour alone.
- Every control is at least 44px tall, with 8px between them. Motion is limited to opacity at 150–200ms, and is none under reduced motion.

## Rules

- One filled indigo button at a time: Read it until cards exist, then Save. Nothing else is filled.
- Lora only for Scout's lines ("I heard…", "I can't find Bob."). Your words, names, kinds and dates are in the sans.
- Nothing is saved that is not on a card. Each card saves exactly: one touchpoint (kind, points, your words, the day it happened), its note if any, its follow-up if any, and its check-in tick if ticked.
- The window never scrolls sideways at 375px. Long names wrap.

## Voice (stage 2b)

Speak, stop, then see the words. Nothing is read until you press Read it, so a spoken note is checked exactly like a typed one ("Typed or spoken, the same thing happens."). Shown only when the organisation has `capture_voice` on (with `experience_v2`) and the browser can record; otherwise no microphone appears anywhere.

### On the capture bar

A 40px square button at the right end of the bar, after the ⌘K hint: radius 12px, `--indigo-soft` with an `--indigo-text` microphone (Lucide `Mic`, 1.75 stroke), aria-label "Speak instead". The bar keeps its 52px height. Pressing it opens the capture window already listening. It appears only after the organisation's voice setting has loaded, and takes no space before that.

### In the window

A row between the title row and the note:

```
( 🎙 )  Listening… tap to stop            Typed or spoken, the same thing happens.
        ▂▅▇▃▆▂▄  0:12 · stops at 2:00   Cancel
```

- **The button**: 56px round, `--indigo-soft` / `--indigo-text`, never filled (Read it or Save stays the one filled button). `aria-pressed` is true while listening; its label is "Start speaking" or "Stop and write it down". While listening the icon is `Square` (stop). Space and Enter work as on any button.
- **The status line** (16/24 600, a polite live region): "Speak, then tap to stop" when idle; "Starting the microphone…" while the browser asks; "Listening… tap to stop"; "Writing down what you said…"; "Check the words, then Read it." once they land. Errors replace it in `--red` with a recovery action (below). Status words, not the bars, carry the state.
- **Level bars**: seven 4px bars, 24px tall, `--indigo`, that follow the microphone's level while listening. Under reduced motion, or when the browser will not measure the level, they stand still at a third of their height. `aria-hidden`.
- **The timer**: tabular figures, `--ink-2`, "0:12 · stops at 2:00"; in the last 15 seconds "Stops in 0:15". At two minutes it stops by itself and the status says "Stopped at two minutes." before writing down.
- **Cancel** (text button) while listening: the recording is thrown away and the status goes back to idle.
- **The helper line** "Typed or spoken, the same thing happens." (`--ink-2`) sits at the right from 768px; below that it is left out.
- The note's placeholder becomes "Say or type what happened…" when voice is on. Read it is off while listening or writing down.

### Where the words go

Added after anything already in the note, on a new line, never replacing it. The cursor goes to the end of the note and the status says "Check the words, then Read it." A note pushed past 2,000 characters shows the usual red count.

### States

| When | Status line | Action |
|---|---|---|
| Not allowed | "Vantage can't use your microphone. Allow it in your browser's site settings, then press the microphone again." | — |
| No microphone | "No microphone found." | — |
| Microphone busy | "Your microphone is in use by another app." | — |
| Under one second | "That was too short to hear." | — |
| Nothing heard | "I didn't catch anything." | Press the microphone to speak again |
| Failed | "Couldn't turn that into words." | Try again (sends the same recording again; nothing to repeat) |
| Too fast | "That's a lot of recording in a minute. Try again in 30 seconds." (the real number) | — |
| Switched off | "Voice isn't available right now. You can type it instead." | — |

The recording is kept in the browser until it becomes words, so Try again never asks you to speak again. It is dropped once the words land, on Cancel, or on reload. Nothing about it is stored by Vantage.

### Closing and keys

- Escape while listening stops listening and writes down what was said; a second Escape closes the window.
- Closing the window while listening turns the microphone off at once and still writes the words down; they wait in the note when the window opens again.
- Pressing the bar's microphone while a draft is open adds to that draft. After a save or a discard it starts a fresh note.

### Rules

- The microphone is never the filled button.
- Voice changes nothing after the words land: the same Read it, cards, Save and Undo.
- The browser asks for the microphone only when a microphone button is pressed, never on page load.

## Left out on purpose

- Live words while speaking, voice anywhere but Capture, a language setting (English is assumed), and keeping recordings.
- Logging a gift from a note, adding a new person from a card, remembering which Ruth you meant last time, and "gives $200 a month" in a reason line.
- The phone bottom bar's Capture button (slice 15), and menu badges.

## Where this departs from the ui-ux-pro-max recommendation

- Voice has no confirm before Cancel throws a recording away: it is at most two minutes of speech, and a confirm would sit between a person and stopping the microphone.

- The skill asks to confirm before dismissing a sheet with unsaved changes. Here, closing keeps the draft instead of asking: one press to get back, no dialog in the way.
- The skill prefers deep links for key screens. The review is a window over any page, holding a draft that lives only in memory, so it has no address of its own.
- The skill prefers validation on blur. The Save button explains itself instead ("Choose which Ruth first."), because what is missing is a choice, not a typed value.
