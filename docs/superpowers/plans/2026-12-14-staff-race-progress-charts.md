# Registration Pace Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show staff how registration is going on the staff race page: a compact Registration pace card (Created and Finalized counts for last hour/day/week/total, sparklines, a period-toggled chart) plus a newbie-teams line in the Teams card.

**Architecture:** A new `teams.finalized_at` column records when each team finalized. A plain Ruby service, `Races::RegistrationProgress`, buckets one `pluck` of team timestamps in the race's time zone; `GET /api/v1/staff/races/:id/progress` renders it. The SPA card reads it with TanStack Query; the chart is a lazily loaded visx component so racers never download visx. The newbie count rides on the existing grouped `team_counts` query.

**Tech Stack:** Rails 8, RSpec, jbuilder; React 19, TanStack Query, Tailwind, visx 4 (`@visx/scale`, `@visx/shape`, `@visx/axis`, `@visx/group`, `@visx/responsive`), Vitest + MSW, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-14-staff-race-progress-charts-design.md` (mockup: `docs/superpowers/specs/2026-12-14-staff-race-progress-charts-mockup.html`; open it in a browser, it is the visual target).

## Global Constraints

- Pace card shows only **Created** and **Finalized**. No newbie counts in the card, the chart or the progress endpoint.
- Newbie stat = finalized teams with stored `teams.new_team = true` (staff override respected); shown only in the Teams card.
- Windows are trailing from now: hour = 12 five-minute buckets, day = 24 one-hour buckets, week = 7 twenty-four-hour buckets; each series sums exactly to its `recent` counts.
- `since_opening` is cumulative per calendar day in `race.time_zone`.
- Access: admin and operator only (the controller's existing `authorize!(:update, Race)`); refunder and racer 403, logged out 401.
- Migrations: `text`/`datetime` only; created with `bin/rails g migration`; migration specs call the data method, never `up`/`down`.
- visx only in the lazily loaded chart module; the entry chunk must not import it.
- Chart colours: created `#2f5aae` light / `#6f9cf0` dark, finalized `#e4002b` light / `#ff4d6a` dark, as CSS variables (RGB channels like the other tokens) in `src/index.css`.
- Sizes: chart 130px tall (120px below `sm`), counts 15px bold, headers 12px, sparklines 72x18px, toggle text 12px, summary 12px. No separate chart legend (the colour key beside each row name is the legend).
- Copy in `frontend/src/locales/en.ts` via `t()`; double-quoted Ruby strings; no new rubocop todo entries; frontend lint cap `--max-warnings 22` must not rise.
- Works at 320px with no horizontal scroll; dark mode via CSS variables only (no hardcoded light colours).
- `frontend/package.json` gains the visx packages at `^4.0.0` (owner approved the library); call it out in the PR body.

## Review Focus

1. A race whose registration has not opened and has no teams: `since_opening` is `[]`, all counts 0; the card shows the empty message instead of a chart, with no crash or NaN. (Task 3 `empty race`, Task 6 `empty state`.)
2. A team created at exactly `now` or exactly on a bucket edge lands in exactly one bucket and in the matching `recent` count. (Task 3 `bucket edges`.)
3. A finalized team with nil `finalized_at` (legacy, no `notified_at`): counted in `totals.finalized` and from the first `since_opening` point, in no window bucket; the last `since_opening` point equals the totals. (Task 3 `nil finalized_at`.)
4. A staff-created or staff-finalized team after `final_edits_close`: `since_opening` extends to that day, so its last point still equals the totals. (Task 3 `after final edits`.)
5. Zonebie random `Time.zone` and a race in a different zone (e.g. `America/Los_Angeles`): day boundaries follow the race zone, not `Time.zone`. (Task 3 `race time zone`.)

---

### Task 1: `teams.finalized_at`, set on finalize, cleared on unfinalize, backfilled

**Files:**
- Create: `db/migrate/<timestamp>_add_finalized_at_to_teams.rb` (via `bin/rails g migration AddFinalizedAtToTeams finalized_at:datetime`)
- Modify: `app/models/team.rb` (`#finalize` ~line 99, `#unfinalize` ~line 123), `db/schema.rb`
- Test: `spec/migrations/add_finalized_at_to_teams_spec.rb`, `spec/models/team_spec.rb`

**Interfaces:**
- Produces: column `teams.finalized_at` (datetime, nullable); `AddFinalizedAtToTeams#backfill_finalized_at` (idempotent: only fills `finalized_at IS NULL AND finalized` rows from `notified_at`).

- [ ] **Step 1: Write the failing tests**

`spec/models/team_spec.rb`, in the finalize/unfinalize area:
- `"records finalized_at with notified_at when it finalizes"`: Timecop.freeze; build a team ready to finalize (reuse the spec's existing ready-team setup); `team.finalize`; `expect(team.reload.finalized_at).to eq(team.notified_at)` and `to be_within(1.second).of(Time.current)`.
- `"clears finalized_at when it unfinalizes"`: finalized team, `team.unfinalize(true)`; `expect(team.reload.finalized_at).to be_nil`.

`spec/migrations/add_finalized_at_to_teams_spec.rb` (pattern of `add_captain_to_teams_spec.rb`; `backfill` helper calls `migration.suppress_messages { migration.backfill_finalized_at }`):
- `"copies notified_at into finalized_at for finalized teams"`: finalized team with `update_columns(notified_at: t, finalized_at: nil)` → `finalized_at == t`.
- `"leaves unfinalized teams and teams without notified_at alone"`: unfinalized team with a `notified_at` stays nil; finalized team with nil `notified_at` stays nil.
- `"does not overwrite an existing finalized_at"`: finalized, `finalized_at: t1`, `notified_at: t2` → stays `t1` (idempotent rerun).

- [ ] **Step 2: Run to verify they fail**

Run: `bundle exec rspec spec/models/team_spec.rb spec/migrations/add_finalized_at_to_teams_spec.rb`
Expected: FAIL (unknown attribute / missing migration file).

- [ ] **Step 3: Implement**

Migration: `add_column :teams, :finalized_at, :datetime` in `up`, then `backfill_finalized_at`; `down` removes the column. `backfill_finalized_at` is one `UPDATE teams SET finalized_at = notified_at WHERE finalized AND finalized_at IS NULL AND notified_at IS NOT NULL`.
`Team#finalize`: set `self.finalized_at = notified_at` only `if has_attribute?(:finalized_at)` (a dyno booted before the migration lacks the attribute). `Team#unfinalize`: `self.finalized_at = nil if has_attribute?(:finalized_at)`. Comment both with the reason. Run `bin/rails db:migrate` and `RAILS_ENV=test bundle exec rails db:migrate`.

- [ ] **Step 4: Run to verify they pass**

Run: `bundle exec rspec spec/models/team_spec.rb spec/migrations/add_finalized_at_to_teams_spec.rb`
Expected: PASS.

- [ ] **Step 5: Commit**

`git add db/migrate db/schema.rb app/models/team.rb spec/models/team_spec.rb spec/migrations/add_finalized_at_to_teams_spec.rb && git commit -m "Record when a team finalized"` (message ends with the Co-Authored-By line).

### Task 2: Delete `Race#stats`

**Files:**
- Modify: `app/models/race.rb:281-288`, `spec/models/race_spec.rb:530-560` (the `describe '#stats'` block)

- [ ] **Step 1:** Confirm no caller: `grep -rn "\.stats\b" app lib frontend/src spec` shows only `spec/models/race_spec.rb`.
- [ ] **Step 2:** Delete the method and the spec block. If `CompletedRequirement#net_paid_cents` is then used only by `Team#money_paid_in_cents`, keep it (still used).
- [ ] **Step 3:** Run `bundle exec rspec spec/models/race_spec.rb` → PASS; `bundle exec rubocop app/models/race.rb` → no offenses.
- [ ] **Step 4:** Commit `"Remove unused Race#stats"`.

### Task 3: `Races::RegistrationProgress`

**Files:**
- Create: `app/services/races/registration_progress.rb`
- Test: `spec/services/races/registration_progress_spec.rb`

**Interfaces:**
- Consumes: `teams.finalized_at` (Task 1).
- Produces: `Races::RegistrationProgress.new(race, now: Time.current)`, `#to_h` →
  ```ruby
  {
    now: Time, time_zone: String, max_teams: Integer|nil,
    totals: { created: Integer, finalized: Integer },
    recent: { hour: {created:, finalized:}, day: {...}, week: {...} },
    series: {
      hour: [{ start: Time, end: Time, created:, finalized: }] * 12,
      day:  [...] * 24,
      week: [...] * 7,
      since_opening: [{ date: Date, created:, finalized: }]  # cumulative
    }
  }
  ```
  Constant `WINDOWS = { hour: [12, 5.minutes], day: [24, 1.hour], week: [7, 24.hours] }.freeze`.

Rules (from the spec, exact):
- One query: `race.teams.pluck(:created_at, :finalized, :finalized_at)`. Finalized events = rows with `finalized` true; their time is `finalized_at` (may be nil).
- Bucket `i` of a window with `n` buckets of `size`: `start = now - (n - i) * size`, `end = start + size`; membership `start <= t < end`, except the last bucket also includes `t == now`. `recent[k]` = sum of that window's buckets (compute it from the buckets so they cannot disagree).
- `since_opening`: zone = `race.time_zone`. `first = [race.registration_open, earliest created_at].compact.min`; `start_date = first.in_time_zone(zone).to_date`; `last_event = latest of created_at and finalized_at` (may be nil); `end_date = [[race.final_edits_close, last_event].compact.max.in_time_zone(zone).to_date, now.in_time_zone(zone).to_date].min`. Empty array if `start_date > end_date`. For each date `d`, cutoff = end of `d` in zone, or `now` for today; `created` = count of `created_at <= cutoff`; `finalized` = count of finalized rows with `finalized_at <= cutoff` **plus** finalized rows with nil `finalized_at` (counted from the first point).
- `totals.created` = row count; `totals.finalized` = finalized row count.

- [ ] **Step 1: Write the failing tests** (build times with `ActiveSupport::TimeZone["America/Chicago"]`, never bare `Time.zone`, because Zonebie randomizes it; `now` passed explicitly; teams via FactoryBot then `update_columns(created_at:, finalized:, finalized_at:)`):
- `"empty race"`: race with `registration_open` tomorrow, no teams → totals `{created: 0, finalized: 0}`, every `recent` zero, hour/day/week arrays of 12/24/7 zero buckets, `since_opening == []`.
- `"bucket edges"`: teams created at exactly `now`, `now - 5.minutes` and `now - 1.hour` → `series[:hour].last[:created] == 2` (the last bucket is `[now - 5.minutes, now]`), `series[:hour].first[:created] == 1` (`now - 1.hour` is the first bucket's start), `recent[:hour][:created] == 3`; a team at `now - 1.hour - 1.second` is in no hour bucket. Assert each series' sum equals its recent count for all three windows.
- `"counts finalized by finalized_at, not created_at"`: created 3 days ago, finalized 30 minutes ago → in `recent[:hour][:finalized]`, not in `recent[:day][:created]`.
- `"unfinalized teams count only as created"`.
- `"nil finalized_at"`: finalized team with nil `finalized_at` → `totals[:finalized] == 1`, every window bucket 0 finalized, `since_opening.first[:finalized] == 1`, `since_opening.last[:finalized] == totals[:finalized]`.
- `"after final edits"`: `final_edits_close` 5 days ago, a team finalized 1 day ago → `since_opening.last[:date] == now.in_time_zone(zone).to_date` and `last[:finalized] == totals[:finalized]`.
- `"stops at final_edits_close for a race whose last activity was before it"`: race over (`final_edits_close` 10 days ago, last team 20 days ago, `now` today) → `since_opening.last[:date] == final_edits_close.in_time_zone(zone).to_date`.
- `"race time zone"`: race in `America/Los_Angeles`, `now` = 2026-12-14 01:00 Los Angeles; a team created 2026-12-13 23:30 Los Angeles → counted on `Date.new(2026, 12, 13)`, not the 14th, regardless of `Time.zone`.
- `"is cumulative"`: teams on day 1 and day 3 → `since_opening.map { _1[:created] } == [1, 1, 2, ...]`.

- [ ] **Step 2:** Run `bundle exec rspec spec/services/races/registration_progress_spec.rb` → FAIL (uninitialized constant).
- [ ] **Step 3:** Implement `Races::RegistrationProgress` per the rules above. One query; everything else in Ruby.
- [ ] **Step 4:** Run the spec → PASS; `bundle exec rubocop app/services/races` → no offenses.
- [ ] **Step 5:** Commit `"Compute registration pace for a race"`.

### Task 4: Progress endpoint and the newbie count

**Files:**
- Modify: `config/routes.rb:80` (add `get :progress, on: :member` beside `export`), `app/controllers/api/v1/staff/races_controller.rb` (`progress` action; `team_counts` ~line 147), `app/views/api/v1/staff/races/show.json.jbuilder` (`teams.newbie`)
- Create: `app/views/api/v1/staff/races/progress.json.jbuilder`
- Test: `spec/requests/api/v1/staff/races_spec.rb`

**Interfaces:**
- Consumes: `Races::RegistrationProgress` (Task 3).
- Produces: `GET /api/v1/staff/races/:id/progress` → `{ "progress": { "now", "time_zone", "max_teams", "totals": {"created","finalized"}, "recent": {"hour"|"day"|"week": {"created","finalized"}}, "series": {"hour"|"day"|"week": [{"start","end","created","finalized"}], "since_opening": [{"date": "YYYY-MM-DD","created","finalized"}]} } }` (times ISO 8601 UTC). `GET /api/v1/staff/races/:id` → `race.teams.newbie` (Integer).

- [ ] **Step 1: Write the failing request specs** (follow the file's existing login helpers):
- `"progress: an operator gets the race's pace"`: two teams (one finalized with `finalized_at` 10 minutes ago) → 200; `json["progress"]["totals"] == {"created" => 2, "finalized" => 1}`; `json["progress"]["series"]["day"].size == 24`; `json["progress"]["recent"]["hour"]["finalized"] == 1`.
- `"progress: refunder 403, racer 403, logged out 401, unknown race 404"`.
- `"show: teams.newbie counts finalized teams whose new_team is true"`: finalized team with `new_team: true`; finalized team with `new_team: false, new_team_overridden: true`; finalized team with `new_team: true, new_team_overridden: true`; unfinalized team with `new_team: true` → `json["race"]["teams"]["newbie"] == 2`.
- Existing `spec/requests/api/v1/query_count_spec.rb` must still pass (the newbie count is a FILTER column on the existing grouped query, not a new query).

- [ ] **Step 2:** Run `bundle exec rspec spec/requests/api/v1/staff/races_spec.rb` → FAIL.
- [ ] **Step 3:** Implement. `progress`: `@race = Race.find(params[:id]); @progress = Races::RegistrationProgress.new(@race).to_h`. `team_counts`: add `COUNT(*) FILTER (WHERE finalized AND new_team)` as `newbie` (default `{ finalized: 0, total: 0, newbie: 0 }`). `show.json.jbuilder`: `json.newbie counts[:newbie]` in `teams`. Leave the index jbuilder unchanged.
- [ ] **Step 4:** Run the races request spec and `spec/requests/api/v1/query_count_spec.rb` → PASS.
- [ ] **Step 5:** Commit `"Add the staff race progress endpoint and newbie count"`.

### Task 5: Newbie line in the Teams card

**Files:**
- Modify: `frontend/src/features/staff-races/api/types.ts` (`StaffRace.teams` gains `newbie: number`), `frontend/src/features/staff-races/test-fixtures.ts` (`staffRace` gets `newbie`), `frontend/src/features/staff-races/components/race-overview.tsx` (`TeamsCard`), `frontend/src/locales/en.ts`
- Test: `frontend/src/features/staff-races/components/race-overview.test.tsx`

Copy: `'staff.race.newbie': '{n} newbie teams'`, `'staff.race.newbieShare': '({pct}% of finalized)'`. The line sits between the finalized count (and over-limit warning) and "still registering": `<strong>{newbie}</strong>` text bold, share muted; share omitted when `finalized === 0`; `pct = Math.round(newbie / finalized * 100)`.

- [ ] **Step 1: Write the failing Vitest tests:**
- `"shows the newbie teams with their share of finalized"`: `teams: { finalized: 48, total: 101, registering: 53, newbie: 17 }` → Teams region contains `17 newbie teams` and `(35% of finalized)`.
- `"shows no share when nothing is finalized"`: `{ finalized: 0, total: 3, registering: 3, newbie: 0 }` → `0 newbie teams`, no `% of finalized`.
- [ ] **Step 2:** `npm --prefix frontend test -- race-overview` → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Same command → PASS.
- [ ] **Step 5:** Commit `"Show newbie teams on the staff race page"`.

### Task 6: Registration pace card and lazy visx chart

**Files:**
- Modify: `frontend/package.json` + lockfile (`npm --prefix frontend install @visx/scale@^4 @visx/shape@^4 @visx/axis@^4 @visx/group@^4 @visx/responsive@^4`), `frontend/src/index.css` (chart variables), `frontend/tailwind.config.*` (colours `chartCreated`, `chartFinalized` from the variables), `frontend/src/features/staff-races/api/types.ts`, `frontend/src/features/staff-races/test-fixtures.ts` (`raceProgress` fixture), `frontend/src/features/staff-races/components/race-overview.tsx` (render the card first in the grid, `md:col-span-2`), `frontend/src/features/staff-races/components/race-overview.test.tsx` (`serve()` also answers `/progress`), `frontend/src/locales/en.ts`
- Create: `frontend/src/features/staff-races/api/use-race-progress.ts`, `frontend/src/features/staff-races/components/registration-pace.tsx`, `frontend/src/features/staff-races/components/sparkline.tsx`, `frontend/src/features/staff-races/components/registration-pace-chart.tsx`, `frontend/src/features/staff-races/pace.ts`
- Test: `frontend/src/features/staff-races/components/registration-pace.test.tsx`, `frontend/src/features/staff-races/pace.test.ts`

**Interfaces:**
- Consumes: the progress JSON (Task 4).
- Produces:
  - types: `type PacePeriod = 'hour' | 'day' | 'week' | 'since_opening'`; `interface PaceCounts { created: number; finalized: number }`; `interface PaceBucket extends PaceCounts { start: string; end: string }`; `interface PacePoint extends PaceCounts { date: string }`; `interface RaceProgress { now: string; time_zone: string; max_teams: number | null; totals: PaceCounts; recent: Record<'hour'|'day'|'week', PaceCounts>; series: { hour: PaceBucket[]; day: PaceBucket[]; week: PaceBucket[]; since_opening: PacePoint[] } }`.
  - `useRaceProgress(raceId: string | number | undefined)`: key `[...staffRaceKey(raceId ?? ''), 'progress']` (so existing race invalidations refresh it), `apiFetch<{ progress: RaceProgress }>(`/staff/races/${id}/progress`)` → `.progress`.
  - `pace.ts`: `bucketLabel(bucket: PaceBucket, period: 'hour'|'day'|'week', timeZone: string): string` (`h:mm a` for hour, `h a` lower-case for day, short weekday for week, with the last week bucket `Today`), `paceSummary(progress: RaceProgress, period: PacePeriod): string`, `PERIODS: { id: PacePeriod; label: string; short: string }[]` in order hour, day, week, since_opening. Use `Intl.DateTimeFormat` with `timeZone` (as `lib/dates.ts` does).
  - `Sparkline({ values }: { values: number[] })`: plain SVG (no visx), 72x18, 2px line, end dot with a 2px card-coloured ring, `aria-hidden`, scaled to its own min..max.
  - `RegistrationPace({ raceId }: { raceId: string })`: the card.
  - `registration-pace-chart.tsx` default export `RegistrationPaceChart({ progress, period }: { progress: RaceProgress; period: PacePeriod })`, loaded with `React.lazy(() => import('./registration-pace-chart'))` inside `Suspense` (fallback: an empty box of the chart's height, so nothing jumps).

Copy (`en.ts`): `staff.race.pace.title` `Registration pace`; `.period` `Chart period`; `.lastHour` `Last hour`; `.lastDay` `Last day`; `.lastWeek` `Last week`; `.sinceOpening` `Since opening`; `.hourShort` `Hour`; `.dayShort` `Day`; `.weekShort` `Week`; `.total` `Total`; `.created` `Created`; `.finalized` `Finalized`; `.of` `of {max}`; `.summaryWindow` `{period}: {created} created, {finalized} finalized.`; `.summarySince` `Since opening: {created} teams created, {finalized} finalized.`; `.summaryLimit` ` Team limit {max}.`; `.teamLimit` `Team limit {max}`; `.today` `Today`; `.showTable` `Show as a table`; `.hideTable` `Hide table`; `.empty` `No teams yet. Pace shows here once the first team is created.`; `.loadError` (reuse `QueryError`).

Behaviour (match the mockup):
- Header row: `h2` title left, toggle right (`role="radiogroup"` labelled `.period`, four `role="radio"` buttons with `aria-checked`, roving `tabIndex`, Arrow keys move and select, default `day`). Below `sm` the toggle is a 2x2 grid at full width.
- Counts from `sm` up: a `<table>`: columns (row header, sparkline, Last hour, Last day, Last week, Total); rows Created (blue key) and Finalized (red key); Finalized total shows `48` plus muted `of 150` when `max_teams` is set. The selected period's column (`since_opening` → Total) has a subtle `bg-navy/5` background. Below `sm`: one block per measure (name + key + sparkline, then a 4-column `dl` with `Hour`/`Day`/`Week`/`Total`), same highlight.
- Sparklines use `series.since_opening` for that measure (hidden when it has fewer than two points).
- Chart (lazy): bar views draw created and finalized side by side per bucket (2px gap, 4px rounded tops, bar width capped at 16px), y ticks at 0, half and max (max rounded up to a nice number, at least 4), x labels thinned so they never collide at 320px (every 3rd hour on day from `sm`, every 6th below; every 2nd on hour from `sm`, every 4th below; all 7 on week). Since opening: two 2px lines with end dots and, when `max_teams` is set, a dashed rule labelled `Team limit {max}`, y max a nice number at or above `max(max_teams, created)`. Hover/focus on a bucket shows a tooltip (`{label}: {created} created, {finalized} finalized`). The SVG has `role="img"` and `aria-label` = `paceSummary`.
- Under the chart: `paceSummary` text, then a `Show as a table` button toggling a plain table of the selected series (label, created, finalized).
- Loading: a placeholder of the card's height; error: `QueryError` inside the card with retry; the rest of the overview does not wait on it.
- Empty (`totals.created === 0`): counts show zeros, and the chart area shows `.empty` instead of a chart (no lazy load).

- [ ] **Step 1: Write the failing tests**
  - `pace.test.ts`: `bucketLabel` for each period in `America/Chicago` (`2026-12-14T21:00:00Z` → `3 pm` for day; `2026-12-14T21:05:00Z` → `3:05 PM` for hour; last week bucket → `Today`); `paceSummary(progress, 'day')` → `Last day: 3 created, 2 finalized.`; `paceSummary(progress, 'since_opening')` with `max_teams: 150` → `Since opening: 101 teams created, 48 finalized. Team limit 150.`
  - `registration-pace.test.tsx` (MSW `/api/v1/staff/races/:id/progress` with the `raceProgress` fixture; mirror the overview test's `renderApp`):
    - `"shows created and finalized for each period"`: the Registration pace region's table has rows `Created` and `Finalized`, and cells `1`, `3`, `49`, `101` and `48`, `of 150`.
    - `"defaults to Last day and switches period"`: `Last day` radio `aria-checked="true"`; clicking `Since opening` checks it and the chart's `img` name becomes the since-opening summary (await the lazy chart with `findByRole('img')`).
    - `"arrow keys move the selection"`: focus `Last day`, ArrowRight → `Last week` checked and focused.
    - `"shows the selected period as a table"`: click `Show as a table` → a table with 24 rows for Last day.
    - `"empty state"`: totals zero, `since_opening: []` → `.empty` text, no `img`.
    - `"error stays inside the card"`: progress 500 → retry button inside the Registration pace region; the Teams region still renders.
  - `race-overview.test.tsx`: extend `serve()` with the progress handler so existing tests keep passing.
- [ ] **Step 2:** `npm --prefix frontend test -- registration-pace pace race-overview` → FAIL.
- [ ] **Step 3:** Install the visx packages; add the CSS variables (light: `--color-chart-created: 47 90 174; --color-chart-finalized: 228 0 43;` dark: `111 156 240` and `255 77 106`) and Tailwind colours; implement the files above.
- [ ] **Step 4:** Tests → PASS. `npm --prefix frontend run lint` (cap unchanged) and `npm --prefix frontend run build`. Confirm in Vite's build output that a separate `registration-pace-chart-*.js` chunk exists and that the entry `index-*.js` gzip size grew by under 10 kB compared with a build of the commit before this task (record that size before Step 3).
- [ ] **Step 5:** Commit `"Add the registration pace card to the staff race page"` (package.json and lockfile included).

### Task 7: Seeds and Playwright

**Files:**
- Modify: `lib/staging_seed.rb` (spread team timestamps), `lib/tasks/test_seeds.rake` (new task; cleanup already deletes `Race %` races and `@example.com` users), `spec/lib/staging_seed_spec.rb` if it exists (keep it passing)
- Create: `tests/spa/registration-pace.spec.ts`

**Interfaces:**
- Consumes: Tasks 1–6.
- Produces: `test_seeds:registration_pace` printing JSON credentials like its neighbours: `{ operator: { email, password }, raceId, raceName }`.

- [ ] **Step 1:** Staging seed: after creating teams, `update_columns` each team's `created_at` across the registration window (about half on opening day, the rest decaying to today) and, for finalized teams, `finalized_at`/`notified_at` a few hours to days after `created_at` (never in the future). Run `bundle exec rspec spec/lib` (if a staging seed spec exists) → PASS.
- [ ] **Step 2:** `test_seeds:registration_pace` (unique id from `TEST_UNIQUE_ID`, race `Race Pace <id>`, `max_teams: 150`, open since 7 days ago, an operator `pace-operator-<id>@example.com`): teams with `update_columns` so that `recent` is hour 1/0, day 3/2, week 6/4 created/finalized, totals 8 created and 5 finalized, 2 of the finalized with `new_team: true` (one via `new_team_overridden: true`) and one unfinalized with `new_team: true`.
- [ ] **Step 3: Write `tests/spa/registration-pace.spec.ts`** (pattern of `tests/spa/staff-team-panel.spec.ts`: `seed<Credentials>('registration_pace')`, log in at `/register/login`, open `/register/staff/races/<raceId>`):
  - `"shows pace and newbie teams"`: the Registration pace region's table shows `3` and `2` in the Last day column and totals `8` and `5`; Teams region shows `2 newbie teams`.
  - `"switches the chart period"`: click `Since opening` → radio checked, `img` named `Since opening: 8 teams created, 5 finalized. Team limit 150.`
  - `"fits a 320px screen in light and dark"`: viewport 320x800; `document.documentElement.scrollWidth <= 320`; then set `dogtag:theme` = `dark` in localStorage, reload, same check and the card is visible.
- [ ] **Step 4:** Run with a separate database (CLAUDE.md): `npm --prefix frontend run build && DATABASE_URL=postgres://postgres@localhost/dogtag_test_2 PIDFILE=tmp/pids/e2e-3199.pid TEST_PORT=3199 npx playwright test tests/spa/registration-pace.spec.ts` → 3 passed.
- [ ] **Step 5:** Commit `"Seed registration pace data and add its e2e spec"`.

### Task 8: Docs, full checks, PR

- [ ] **Step 1:** CLAUDE.md: add a "Registration pace" bullet under Staff pages (endpoint, service, windows and half-open rule, `since_opening` end rule, `finalized_at` set/cleared with `notified_at` behind `has_attribute?`, rerun `backfill_finalized_at` after the deploy restart, visx only in the lazy chart chunk, chart CSS variables, `test_seeds:registration_pace`); add `finalized_at` to the migrations list under Deployment; remove nothing else. Check README.md for changed commands (none expected).
- [ ] **Step 2:** `bin/check` (lint, rspec, frontend, build) → all pass; quote the summary.
- [ ] **Step 3:** Push `feature/staff-race-progress-charts` to `origin`; `gh pr create --repo chiditarod/dogtag` with: summary, screenshots, the new visx dependency called out, the migration and its deploy note (push, migrate, restart, then rerun the backfill one-liner `heroku run rails runner 'require Rails.root.join("db/migrate/<file>").to_s; AddFinalizedAtToTeams.new.backfill_finalized_at'`), whether the e2e spec was run, and the closing `Generated with Claude Code` line.
