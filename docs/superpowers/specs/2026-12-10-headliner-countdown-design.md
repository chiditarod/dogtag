# Headliner race and registration countdown

Status: awaiting owner approval. Nothing is built yet.

## Intent

Racers who open `/register` before a race opens should see a big, fun countdown to the moment registration opens. Staff can pin one race as the **headliner**. The headliner gets the large hero. Every other race that has not opened gets a compact countdown. When the headliner opens, the hero goes away and the page is today's `/register` rendering.

## Goals

- Staff pin at most one race as the headliner (checkbox on the SPA staff race form). Pinning one unpins any other.
- A headliner that is still `not_yet_open` shows the hero above the race list. Open races stay usable below it.
- Every `not_yet_open` race shows a compact countdown in place of today's "Closed" badge and "Opens <date>" line.
- The page flips to the normal rendering when the countdown reaches zero, without a manual reload.
- The pinned race always sorts first in the list, with a small "Headliner" badge once it is open.

## Non-goals and anti-goals

- No legacy UI work. The HAML race form and `RacesController` are left alone; the owner is deleting them.
- No reminder signup, no multiple headliners, no countdown to the race date or the close date.
- Anti-goal: the countdown must never decide who can register. The server's `registration_status` stays the only authority.

## Approaches considered

- **Pin storage.** (A) A nullable `races.featured` boolean with a partial unique index `WHERE featured`, cleared on other races in the same transaction. (B) A site-settings row pointing at a race. Picked A: the database guarantees one headliner and B is more machinery for one flag.
- **Hero look.** Four options were mocked up (stars on a card, flag stripes, each with and without the Hancock Holdup logo). The owner picked **A with the logo** ("C" in the mockups): flag-blue card, four red Chicago stars for days, hours, minutes and seconds, the logo standing on the bottom-left edge, and the race name and date line centered on the whole card.
- **Flip at open time.** Drive it from the browser clock and confirm with the server (below), rather than polling the race list on a timer.

## Design

**Data and API**
- Migration adds `races.featured` (boolean, nullable) and the partial unique index. The PR body calls out the schema change.
- Public race JSON (`_race.json.jbuilder`) gains `featured`. `Race#registration_sort_key` puts a featured race first, then the existing order.
- Staff API (`RACE_FIELDS` in `Api::V1::Staff::RacesController`) accepts `featured`. When it is true, the same transaction clears it on every other race. The staff summary and detail JSON return it.
- Request and model specs cover: only one race featured after pinning a second, unpinning, sort order, and staff-only permission.

**Frontend** (Bulletproof React, `features/races` and `features/staff-races`)
- `useCountdown(targetIso)`: ticks every second, recomputes from `Date.now()` on `visibilitychange`, and returns days, hours, minutes, seconds and `done`.
- At zero it invalidates the `['races']` query. If the server still says `not_yet_open` (clock skew), it retries every 5 seconds, and the page never shows a negative number.
- `HeadlinerHero`: shown by `RaceList` when the featured race is `not_yet_open`. `CountdownChip` goes on other `not_yet_open` tiles.
- The star is the city's: 14 in tall, six points drawn from a 6 in circle (inner radius 3/7 of the outer). Digits are 30% of the star's width so they stay inside its hub. Only the seconds star pulses once per tick, and not under `prefers-reduced-motion`.
- The logo is the owner's Hancock Holdup artwork, converted from the `.ai` file to a transparent PNG, trimmed and downscaled for the web (`frontend/src/assets`). Below 760px it moves above the title. Alt text is empty because the image is decorative.
- Staff form: a "Pin as headliner" checkbox in `RaceForm`, wired through `RaceFormValues`, `FIELDS` and `RacePayload`. The staff races list marks the headliner.
- Copy lives in `en.ts` (`races.headliner.*`, `races.countdown.*`).
- The hero must work at 320px with no horizontal scroll.

**Tests**
- Vitest: `useCountdown` (fake timers, hidden tab, zero, skew retry), hero, chip, race list order, staff form payload.
- Playwright: `tests/spa/headliner.spec.ts`, seeded by `test_seeds:headliner` (unique `TEST_UNIQUE_ID`, `@example.com` emails, added to `test_seeds:cleanup`). The PR states whether the e2e spec was actually run. Existing `race-list-order.spec.ts` asserts `getByText(/^Opens /)`, which the chip may affect, so it gets checked.

## Left to the builder

- Exact copy wording and the compact chip's layout.
- The logo's rendered size and the 320px arrangement, checked against the mockup file in the scratchpad.
- Whether the staff races list shows the badge in the Setup column or beside the name.

## Calls I made (not the owner's)

- The hero stays hidden once the headliner is open. The pinned race then only sorts first and carries a badge.
- The countdown shows four units even when days are zero.
- The migration uses the nullable boolean (per project conventions) rather than a non-null default.
