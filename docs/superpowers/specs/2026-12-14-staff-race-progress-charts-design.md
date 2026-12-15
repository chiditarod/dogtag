# Registration pace on the staff race page

## Intent

When an operator or admin opens a race on the staff pages (`/register/staff/races/:id`), they want to know at a glance how registration is going: how many teams have been created versus finalized and how fast that is moving (last hour, last day, last week), and, separately, how many newbie teams there are. Today the overview shows only current totals (the Teams card: finalized of max, still registering), with no sense of pace.

## Goals

- A **Registration pace** card with exactly two measures, **Created** and **Finalized**: counts for the last hour, last day and last week plus totals, a sparkline each, and a chart the viewer toggles between **Last hour**, **Last day**, **Last week** and **Since opening**.
- Separately, a **newbie teams** stat on the same page (in the Teams card), not part of the pace card or chart.
- Works at 320px, in dark mode, and for screen readers (the numbers are text; the chart has a text alternative).

## Non-goals

- Minute-by-minute or live-updating monitoring. The page refreshes on load and on window focus (TanStack defaults); no polling.
- Year-over-year comparison, money charts, racer counts, per-fee breakdowns.
- Newbie counts over time or by period: newbie is one stat, not a pace measure (owner: "I want only Created and Finalized").
- Charts on any racer page.

## Anti-goals

- Racers' bundle grows: the chart library must load only on the staff race page.
- Numbers that disagree: the "last day" count and the sum of the "Last day" chart must match exactly.
- A deploy window where finalizing a team fails because the new column is missing.

## Definitions (owner decisions)

- **Created**: teams in the race by `teams.created_at`. Deleted teams are gone and are not counted.
- **Finalized**: teams currently finalized, by the new `teams.finalized_at`. A team that unfinalizes drops out; if it finalizes again it counts at its new time.
- **Newbie teams** (the Teams card stat only): finalized teams with `teams.new_team = true`, the stored flag, so staff overrides are respected (owner: "don't ignore staff override"). Labelled "newbie", the owner's word, so it cannot be read as "newly created". Only finalized teams count (my call: a team still registering has a roster that can change, and no racers means `new_team` nil).
- **Last hour / day / week**: trailing windows ending now (`now - 1h`, `now - 24h`, `now - 7d`), not calendar periods.

## Approaches considered

Library (owner picked visx):
- **visx** (picked): React components over SVG, modular, v4.0.0 (June 2026) supports React 19. SVG means the theme's CSS variables and Tailwind classes style it, so dark mode is free and an accessible text alternative is easy. About 50 KB gzip for what we use; more code to write than a batteries-included library.
- uPlot: smallest (about 22 KB) and fastest, but canvas: dark mode needs colours read in JS and a redraw on theme change, nothing for screen readers, and a hand-written React wrapper. Built for dense time series, which this is not.
- Recharts: most used, but about 150 KB gzip for a handful of bars and lines.

Where the numbers come from (owner picked server):
- **Server** (picked): a new endpoint returns counts and bucketed series, computed in Ruby in the race's time zone. One definition, specced in RSpec, small response.
- Browser: send every team's timestamps and bucket in TypeScript. Fine at a few hundred teams, but the rules would live in the SPA.

## Data

### `teams.finalized_at` (new column)

- `bin/rails g migration AddFinalizedAtToTeams finalized_at:datetime` (nullable, no index needed: always read per race, which `teams.race_id` already narrows).
- `Team#finalize` sets it with `notified_at` (same timestamp); `Team#unfinalize` clears it with `notified_at`. Write it only when `has_attribute?(:finalized_at)`, so a dyno booted before the migration (whose schema cache lacks the column) keeps finalizing. Same pattern as `Race#headliner?`.
- Backfill in the migration through a data method (`backfill`, specced in `spec/migrations/` per the convention): for finalized teams, `finalized_at = notified_at`. A finalized team with no `notified_at` is left nil (my call): it counts in totals but sits in no time bucket. The "Since opening" chart starts it at the first point so the cumulative line still reaches the total.
- Deploy: the column is nullable and the code tolerates its absence, so the ordinary push-then-migrate order is safe. No backup needed (no drop). A dyno booted before the migration can still finalize a team after the backfill ran, leaving that team without `finalized_at`, so `backfill` is idempotent (only fills nil `finalized_at` on finalized teams) and the deploy notes give the one-liner to rerun it after the restart, as for the payment-columns migration (my call).

### Delete `Race#stats`

Unused in `app/`, `lib/` and the SPA. Delete the method and its block in `spec/models/race_spec.rb`.

## API

`GET /api/v1/staff/races/:race_id/progress` on `Api::V1::Staff::RacesController` (a `progress` member action), authorized like `show` (admin and operator; a refunder gets 403, a racer 403, logged out 401). Route added under the existing staff races resource.

The calculation lives in a plain Ruby object, `app/services/races/registration_progress.rb` (`Races::RegistrationProgress.new(race, now: Time.current).to_h`), reading one query: `race.teams.pluck(:created_at, :finalized, :finalized_at)`. Bucketing happens in Ruby in `race.time_zone`.

Response (jbuilder, `progress.json.jbuilder`):

```json
{
  "progress": {
    "now": "2026-12-14T15:04:05Z",
    "time_zone": "America/Chicago",
    "max_teams": 150,
    "totals": { "created": 61, "finalized": 42 },
    "recent": {
      "hour": { "created": 2, "finalized": 0 },
      "day":  { "created": 14, "finalized": 6 },
      "week": { "created": 61, "finalized": 30 }
    },
    "series": {
      "hour": [{ "start": "...", "end": "...", "created": 0, "finalized": 0 }],
      "day":  [ ... 24 ... ],
      "week": [ ... 7 ... ],
      "since_opening": [{ "date": "2026-12-07", "created": 40, "finalized": 12 }]
    }
  }
}
```

- `hour`: 12 trailing five-minute buckets ending at `now`; `day`: 24 trailing one-hour buckets; `week`: 7 trailing 24-hour buckets. Buckets are half-open `[start, end)` with the last ending at `now`, so each series sums exactly to its `recent` created and finalized counts.
- `since_opening`: **cumulative** daily points, one per calendar day in the race's zone, from the earlier of `registration_open` and the first team's `created_at` through the later of the day of `final_edits_close` and the day of the latest team timestamp, but never past today (my call: staff can create or finalize after `final_edits_close`, and the last point must equal the totals). Each point is the running total at the end of that day (today: as of now). An empty race returns zeros and an empty `since_opening`.
- `max_teams` may be null.

### Newbie stat

`GET /api/v1/staff/races/:id` (`show.json.jbuilder`) gains `teams.newbie`: the count of finalized teams with `new_team = true`. It comes from the existing grouped `team_counts` query in `Api::V1::Staff::RacesController` as one more `COUNT(*) FILTER (WHERE finalized AND new_team)` column, so no extra query.

## SPA

### Placement and layout

A full-width **Registration pace** card at the top of the overview grid (`md:col-span-2`, above the Teams and Money cards), because pace is the first question when opening a race. It is its own feature component in `features/staff-races/components/registration-pace.tsx` with `useRaceProgress(raceId)` in `features/staff-races/api/`.

```
Registration pace                         [Last hour][Last day][Last week][Since opening]
                     Last hour   Last day   Last week   Total
Created     ╱╲╱▔       2          14          61        61
Finalized   ▁▂▅█       0           6          30        42 of 150

[ chart for the selected period ]
```

- The counts table is always visible (all three windows at once, as the owner asked), two rows only, as a real `<table>` with row and column headers. Below `sm` it becomes one block per measure with the four numbers as a small definition list, so nothing scrolls sideways at 320px.
- Created and Finalized each have a sparkline: the cumulative `since_opening` series for that measure (no axes, a dot at the latest value, `aria-hidden` because the numbers beside it carry the data).
- The toggle is a segmented control (`role="radiogroup"` of radios, arrow keys move), default **Last day**. The selected column in the counts table is highlighted to tie the toggle to the numbers.
- The chart, for **Last hour / day / week**: bars per bucket, created and finalized side by side; x axis in the race's local time (`h:mm` for hour, `ha` for day, weekday for week). For **Since opening**: cumulative lines for created and finalized, with a dashed horizontal rule at `max_teams` when set, labelled "Team limit 150".
- Text alternative: a visually hidden table (or `<details>` "Show as a table") of the selected series, plus a one-sentence `aria-label` summary on the SVG ("Last day: 14 teams created, 6 finalized").
- Colours from the design tokens, never hardcoded: created in link blue (`text-link`), finalized in star red; axes and grid in `navy` at low opacity. Dark mode follows the CSS variables. The dataviz skill's mark and colour checks apply when building the chart.
- Empty state: a race with no teams shows the counts as zeros and, in place of the chart, "No teams yet. Pace shows here once the first team is created."
- Loading and error states are local to the card (the rest of the overview does not wait on it); an error shows `QueryError` with retry inside the card.

### Compact sizing (owner approved the mockup, then asked to "tighten it up")

Mockup: `2026-12-14-staff-race-progress-charts-mockup.html` beside this doc (light, dark, 320px). The card is compact: chart height 130px (120px below `sm`), counts at 15px bold with 12px column headers and about 3px row padding, sparklines 72x18px, the toggle at 12px text, the summary line at 12px directly under the chart. No separate chart legend: the colour key beside each row name in the counts table is the legend. Chart colours (validated with the dataviz palette checks): created `#2f5aae` light / `#6f9cf0` dark, finalized `#e4002b` light / `#ff4d6a` dark; add these as chart-only CSS variables beside the theme tokens. Y axis on bar views shows three ticks (0, half, max).

### Newbie stat in the Teams card

The existing `TeamsCard` (`race-overview.tsx`) gets one line under the finalized count: "18 newbie teams (43% of finalized)", omitted percentage when nothing is finalized ("0 newbie teams"). Copy under `staff.race.newbie*`.

```
Teams
42 finalized of 150
18 newbie teams (43% of finalized)
19 still registering
```

### Code splitting

The router imports every route eagerly today. The chart (and every visx import) lives in `registration-pace-chart.tsx`, loaded with `React.lazy` inside the card behind `Suspense`, so visx lands in its own chunk. Verify in the build output that the entry chunk does not grow by more than the card's own code.

### Dependencies

Add to `frontend/package.json` only the visx packages used (expected: `@visx/scale`, `@visx/shape`, `@visx/axis`, `@visx/group`, `@visx/responsive`), all at `^4.0.0`. Call it out in the PR body.

### Copy

All strings under `staff.race.pace.*` in `frontend/src/locales/en.ts`.

## Seeds

- `lib/staging_seed.rb`: spread `teams.created_at` (and `finalized_at`/`notified_at` for finalized teams) over the registration window with an opening-day spike and a long tail, via `update_columns` after create, so staging shows a believable chart.
- New `test_seeds:registration_pace` (unique `TEST_UNIQUE_ID`, `@example.com` users, added to `test_seeds:cleanup`): one race with teams at known offsets from now (inside the last hour, last day, last week and older), a mix of finalized and unfinalized teams, newbie and staff-overridden newbie teams, and a `max_teams`.

## Tests

- RSpec: `Races::RegistrationProgress` (each window and bucket boundary, half-open edges, sums equal recent counts, time zone with Zonebie by building times in the race zone, cumulative since-opening including a nil `finalized_at`, empty race), the request spec for `show` asserting `teams.newbie` (staff override counted, an unfinalized new team not counted), the request spec for `progress` (status per role plus body), `Team#finalize`/`#unfinalize` setting and clearing `finalized_at`, the migration `backfill`, and removing `#stats`.
- Vitest: the Teams card newbie line (with and without finalized teams); the pace card renders counts, toggle switches the chart and the highlighted column, keyboard on the radiogroup, empty and error states, the text alternative.
- Playwright `tests/spa/registration-pace.spec.ts` on the new seed: pace counts and the newbie stat match the seed, toggle works, no horizontal scroll at 320px, dark mode renders.

## Left to the builder

- Exact visx composition (width from `ParentSize`).
- Axis tick density at 320px.
- Whether the hidden table is `sr-only` or a visible `<details>` toggle.
