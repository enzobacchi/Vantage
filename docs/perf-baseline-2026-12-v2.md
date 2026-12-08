# Speed baseline for the v2 screens, 2026-12-06

The "before" for the speed work (PROJECT_CONTEXT.md → "To SALT's switch and launch"). Taken on
`main` at `41654a6`, before any speed change. Re-run the same test after each change and compare.

## How it was measured

`frontend/e2e/speed.e2e.ts` (see CLAUDE.md → Commands) against a production build
(`next build`, `next start`) on a laptop, with the local database and the 3,000-donor sample
organisation (9,089 gifts, 1,207 touchpoints), all four switches on (`experience_v2`,
`touchpoint_meter`, `quick_log`, `giving_pacing`). Each figure is the middle of three tries.

A local database answers in about a millisecond, so the test holds every database request for a
set time to imitate the real distance:

- **70 ms: as hosted today.** The app's servers run in Washington DC (`iad1`), the database in
  Oregon (`us-west-2`). 70 ms a round trip is an estimate, not a measurement.
- **5 ms: servers next to the database.**

What this does not show: a server waking from idle, a slow connection, or the real database
under load. Two things make the 70 ms first-load figures somewhat worse than production: the
test browser opens at most six connections to the server at once, where production allows many
more, so the background requests listed below hold up the screen's own request more here than
they do live. Menu clicks make few requests and are not affected. Treat these as a yardstick for
before and after, not as what a customer sees to the millisecond.

- **Shown**: the screen's own content is on the page and no loading placeholder is left.
- **Database trips**: requests the app's servers made to the database for that one load or click.

## Results

Time until shown, in seconds.

| Screen | First load, today | First load, next to database | Menu click, today | Menu click, next to database | Trips, first load | Trips, click |
|---|---|---|---|---|---|---|
| Home | 3.7 | 1.2 | 0.1 (already loaded) | 0.1 | 208 | 44 |
| Donors list | 5.4 | 2.4 | 2.0 | 1.3 | 212 | 48 |
| Donor profile | 3.6 | 2.2 | 3.1 | 1.6 | 157 | 60 |
| Donors map | 6.6 | 2.3 | 2.3 | 0.5 | 197 | 25 |
| Tasks | 5.2 | 1.9 | 1.7 | 0.5 | 240 | 76 |
| Major gifts | 5.3 | 1.9 | 3.3 | 1.3 | 164 | 42 |
| Giving, all gifts | 5.8 | 3.1 | 2.6 | 0.5 | 193 | 29 |
| Giving, trends | 4.4 | 1.7 | 1.5 | 0.2 | 203 | 21 |
| Campaigns | 3.8 | 1.4 | 2.2 | 0.7 | 137 | 19 |
| Mailings | 3.4 | 1.2 | 2.0 | 1.0 | 137 | 19 |
| Reports | 5.3 | 2.2 | 1.3 | 0.8 | 183 | 19 |
| Connections | 2.7 | 1.6 | 2.6 | 0.7 | 145 | 68 |

Coming back to a screen: Home, the donors list, the map, Tasks, Giving and Reports reopen at
once (under 0.1 s) while the person stays among them, because they live on one page and keep
what they loaded. The donor profile, Major gifts, Campaigns, Mailings and Connections are pages
of their own and load from nothing every time (1.5 to 2.8 s today).

First load downloads 870 to 900 KB of compressed JavaScript for the screens on the dashboard
page and 580 to 630 KB for pages of their own; the difference is the old interface's code, which
a v2 organisation never uses.

## What the counts show

1. **Every request that reaches the server costs four database trips before any work starts**:
   the sign-in check, two team-membership lookups and the subscription lookup in
   `frontend/proxy.ts`. A request that then needs the organisation repeats three of them.
2. **A first load of Home makes 32 background requests for screens the person has not asked
   for** (each menu item and each donor link on the page, twice). Each pays the four trips: 128
   of Home's 208. They return nothing useful, since every screen fetches its data only after it
   opens.
3. **Every screen on the dashboard page loads Home first.** The donors list's first load runs
   five server actions; three belong to Home.
4. **The frame asks for QuickBooks status twice** and posts to `/api/auth/link-pending-org` on
   every dashboard load.
5. **Distance multiplies all of it.** The trips mostly run one after another, so 200 trips at
   70 ms is seconds, and the same 200 at 5 ms is still about one second.

The full figures are in `frontend/e2e/.speed/before-2026-12-06.json` on the machine that ran
them (git-ignored).

## After release 1 (2026-12-07)

Same test, same machine, same 3,000-donor organisation, production build of the release 1 code. "Today" holds each database round trip for 70 ms (servers in Washington, D.C., database in Oregon); "next to the database" holds it for 5 ms, which is what moving the servers to Portland should give. Release 1 contains both the code changes and that move, so the honest headline is the first "before" column against the last "after" column.

First load in a new browser, time until the screen shows its content:

| Screen | Before, today | After, today | After, next to the database | Database trips before → after | Requests before → after |
|---|---|---|---|---|---|
| Home | 3.7 s | 2.7 s | 0.7 s | 208 → 74 | 87 → 47 |
| Donors list | 5.4 s | 3.3 s | 0.7 s | 212 → 67 | 82 → 48 |
| Donor profile | 3.6 s | 3.1 s | 0.7 s | 157 → 64 | 74 → 49 |
| Donors map | 6.6 s | 3.0 s | 0.7 s | 197 → 54 | 82 → 49 |
| Tasks | 5.2 s | 2.6 s | 0.6 s | 240 → 49 | 93 → 47 |
| Major gifts | 5.3 s | 3.4 s | 0.6 s | 164 → 63 | 75 → 49 |
| Giving, all gifts | 5.8 s | 3.2 s | 0.6 s | 193 → 59 | 80 → 48 |
| Giving, trends | 4.4 s | 2.7 s | 0.6 s | 203 → 69 | 82 → 50 |
| Campaigns | 3.8 s | 2.6 s | 0.5 s | 137 → 47 | 70 → 46 |
| Mailings | 3.4 s | 2.5 s | 0.5 s | 137 → 47 | 69 → 45 |
| Reports | 5.3 s | 2.6 s | 0.5 s | 183 → 51 | 79 → 52 |
| Connections | 2.7 s | 2.1 s | 0.5 s | 145 → 61 | 75 → 51 |

A click on the menu from another screen (first visit to that screen):

| Screen | Before, today | After, today | After, next to the database |
|---|---|---|---|
| Home | 0.1 s | 1.2 s | 0.2 s |
| Donors list | 2.0 s | 1.7 s | 0.4 s |
| Donor profile | 3.1 s | 2.7 s | 1.5 s |
| Donors map | 2.3 s | 1.4 s | 0.3 s |
| Tasks | 1.7 s | 1.0 s | 0.2 s |
| Major gifts | 3.3 s | 2.1 s | 0.7 s |
| Giving, all gifts | 2.6 s | 1.6 s | 0.3 s |
| Giving, trends | 1.5 s | 0.9 s | 0.2 s |
| Campaigns | 2.2 s | 1.6 s | 0.6 s |
| Mailings | 2.0 s | 1.3 s | 0.6 s |
| Reports | 1.3 s | 1.0 s | 0.5 s |
| Connections | 2.6 s | 2.0 s | 0.4 s |

What changed, and what did not:

- The background requests on menu and donor links are gone, the asked-for screen opens without Home behind it, the request gate asks the database once instead of three times, and the frame's duplicate requests are dropped. A first load makes about a third of the database trips it did.
- A v2 organisation no longer downloads the old interface: about 300 KB less script on the screens that live at `/dashboard`.
- Clicking Home from another screen was instant before only because Home had always been loaded behind that screen. It now loads when first asked for (about 1.2 s today, 0.2 s next to the database) and is instant after that.
- The donors map's script grew (902 → 1,044 KB in this test); not looked into yet.
- Donor profile, Major gifts and Connections are still slow to click to, because the time is in their own reads. That is release 2.
- Tried and taken out: sharing the sign-in lookup inside one page render (React `cache`). It made the frame and the page finish neck and neck, which exposed a hydration fault on Mailings (see `CLAUDE.md` → Multi-Tenant Org Scoping). Not in these numbers.
- Not done: a new index on touchpoints. `interactions_org_date_idx` already covers it and no measured read needs another.

Full numbers: `frontend/e2e/.speed/after-release-1.json` (git-ignored, on the machine that ran it).

## Production, before release 2 (2026-12-07)

The first timing of the live app, after release 1 and the move to `pdx1`. Demo Ministry on app.vantagedonorai.com, signed in as Enzo, browser on the East Coast (Vercel's Cleveland edge), one try per screen, with `frontend/scripts/speed/prod-timing.js`. Time until the screen shows its content:

| Screen | First load | Menu click |
|---|---|---|
| Home | 4.8 s | 1.7 s |
| Donors list | 4.8 s | 2.1 s |
| Donor profile | 4.1 s | 2.4 s |
| Donors map | 3.8 s | — |
| Tasks | 4.2 s | 1.2 s |
| Major gifts | 4.6 s | 1.7–2.3 s |
| Giving, all gifts | 5.6 s | 1.9 s |
| Giving, trends | 3.6 s | — |
| Campaigns | 4.0 s | 2.1 s |
| Mailings | 3.7 s | 1.9 s |
| Reports | 3.8 s | 1.0 s |
| Connections | 2.8 s | 2.2 s |

Release 1's local estimate (0.5–0.7 s) missed two things that only production has, both read from Supabase's request logs:

1. **`proxy.ts` runs in Washington (`iad1`), near the visitor, not in `pdx1`.** Its `getUser` (median 244 ms) and `gate_org_subscription` (median 234 ms) each cross the country, so every page, server action and `/api` request paid about half a second before starting. The same `getUser` from the functions in `pdx1` takes 19 ms. A small signed-in route (`/api/stripe/status`) took 0.63 s; a public page 0.27 s; a static file 0.10 s.
2. **The browser sends server actions one at a time.** Every first load sends three frame actions (about 0.6–0.9 s each) before the screen's own loader can start: about 2.2 s of every first load.

Release 2 works through these in order (plan: proxy, then one-trip sign-in lookup and frame actions, then the screens one at a time). Each step adds its production numbers below.

### Release 2, step 1 live (PR #63, 2026-12-07)

The proxy checks the sign-in token itself (`getClaims`) and remembers "let through" for five minutes. Same organisation, browser and method as above, one try per screen. First load:

| Screen | Before | After |
|---|---|---|
| Home | 4.8 s | 3.0 s |
| Donors list | 4.8 s | 2.7 s |
| Donor profile | 4.1 s | 2.2 s |
| Tasks | 4.2 s | 1.9 s |
| Major gifts | 4.6 s | 2.3 s |
| Giving, all gifts | 5.6 s | 2.5 s |
| Campaigns | 4.0 s | 2.1 s |
| Mailings | 3.7 s | 1.7 s |
| Reports | 3.8 s | 2.3 s |
| Connections | 2.8 s | 1.7 s |

A small signed-in route (`/api/quickbooks/status`) went from 0.63 s to 0.32 s. In Supabase's logs for the eight minutes after the deploy: no sign-in checks from Washington (all from `pdx1`, the functions), three paywall checks instead of one per request, and five key-set fetches (new server instances). Home still sends its four server actions one after another (0.4–0.7 s each); that is step 2.

### Release 2, step 2, measured locally (2026-12-07, not deployed yet)

One database trip for the caller's organisation, role and switches in every server call (`getSessionContext`, function `current_membership`), and the frame sends no server call on page load: the organisation's name and logo, whether quick log is on and whether Capture offers the microphone come from the layout (the third frame action was `getCaptureVoiceV2`, the microphone check). `e2e/speed.e2e.ts` on a local production build, every database request held 70 ms, middle of 3:

| Screen | First load before | after | Server calls on a first load before → after | Menu click before | after |
|---|---|---|---|---|---|
| Home | 2.47 s | 0.98 s | 4 → 1 | 0.88 s | 0.62 s |
| Donors list | 2.88 s | 1.26 s | 5 → 2 | 1.61 s | 1.16 s |
| Donor profile | 2.83 s | 1.33 s | 4 → 1 | 2.40 s | 2.10 s |
| Donors map | 2.64 s | 1.16 s | 4 → 1 | 1.05 s | 0.76 s |
| Tasks | 2.26 s | 0.80 s | 4 → 1 | 0.97 s | 0.71 s |
| Major gifts | 2.97 s | 1.49 s | 4 → 1 | 1.71 s | 1.46 s |
| Giving, all gifts | 2.64 s | 0.93 s | 5 → 2 | 1.37 s | 0.87 s |
| Giving, trends | 2.19 s | 0.99 s | 5 → 2 | 0.66 s | 0.40 s |
| Campaigns | 2.36 s | 0.74 s | 4 → 1 | 1.24 s | 0.71 s |
| Mailings | 2.16 s | 0.71 s | 4 → 1 | 0.88 s | 0.70 s |
| Reports | 2.20 s | 0.75 s | 4 → 1 | 0.89 s | 0.67 s |
| Connections | 2.04 s | 0.43 s | 4 → 1 | 1.59 s | 0.48 s |

Sign-in database requests per first load fell from 7–10 to 0–2. What is left on a click is each screen's own loader (steps 3–6). Production numbers are below.

### Release 2, step 2 live (PR #65, 2026-12-08)

Production function `current_membership` applied by hand first (it picks the same organisation as `gate_org_subscription` for all 14 logins). Demo Ministry on app.vantagedonorai.com, signed in as Enzo, East Coast browser, one try per screen, the same "shown" rule as `prod-timing.js`. First load:

| Screen | Before release 2 | After step 1 | After step 2 |
|---|---|---|---|
| Home | 4.8 s | 3.0 s | 1.2 s |
| Donors list | 4.8 s | 2.7 s | 1.1 s |
| Donor profile | 4.1 s | 2.2 s | 1.5 s |
| Tasks | 4.2 s | 1.9 s | 1.2 s |
| Major gifts | 4.6 s | 2.3 s | 1.8 s |
| Giving, all gifts | 5.6 s | 2.5 s | 1.3 s |
| Campaigns | 4.0 s | 2.1 s | 1.3 s |
| Mailings | 3.7 s | 1.7 s | 0.8 s |
| Reports | 3.8 s | 2.3 s | 1.0 s |
| Connections | 2.8 s | 1.7 s | 0.8 s |

The page's own requests now start together, about 40 ms after the HTML arrives, instead of one after another behind the frame's: on Home three requests ran from 0.70 s to 0.71–1.26 s. The HTML itself arrives in 0.23–0.67 s. These were timed in the app's browser pane while it was not on screen, where the browser can run a page's timers more slowly, so they may be slightly high. Menu clicks were not re-timed. What is left is each screen's own loader (steps 3–6); Major gifts and the donor profile are the slowest.
