# Headliner race and registration countdown Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Staff can pin one race as the headliner. While it is `not_yet_open`, `/register` shows a large Chicago-star countdown hero for it above the race list, other not-yet-open races show a compact countdown, and the page flips to the normal rendering when registration opens.

**Architecture:** A nullable `races.featured` boolean (partial unique index `WHERE featured`) is exposed in the public and staff race JSON; the staff API clears other pins in the same transaction. The SPA adds a `useCountdown` hook (browser clock, confirmed by a server refetch), a `HeadlinerHero`, a `CountdownChip`, and a "Pin as headliner" checkbox on the staff race form. The server's `registration_status` stays the only authority on who can register.

**Tech Stack:** Rails 8 + RSpec/FactoryBot; React 19 + TypeScript + Tailwind + TanStack Query; Vitest + MSW; Playwright.

**Spec:** `docs/superpowers/specs/2026-12-10-headliner-countdown-design.md`. Mockups (approved look, option "C" with the Hancock Holdup, race header centered across the whole card): `/private/tmp/claude-501/s/060622706781/scratchpad/mockups/headliner-v2.html`. The scratchpad can be cleared, so Task 4 copies everything it needs into the repo.

## Global Constraints

- No legacy UI work: do not touch `RacesController`, `app/views/races/*` (HAML) or the legacy `race_params`.
- Ask before Gemfile, `config/initializers`, `config/environments`, `config/application.rb`, `spec/spec_helper.rb` changes. This plan needs none. Call the migration out in the PR body.
- Migrations: `bin/rails g migration`; Booleans nullable; `text` for strings.
- Ruby: double-quoted strings, blank line at end of file. RSpec: FactoryBot, `instance_double` never `double`, for validations test only the invalid case, Timecop for time, specs run under Zonebie (build expected times with explicit zones).
- Frontend: Bulletproof React feature folders; copy in `frontend/src/locales/en.ts` via `t()`; design tokens bg `#f4f8fb`, flag blue `#b3ddf2`, star red `#e4002b`, navy `#12202f`; Oswald (500/700) + Inter; mobile-first, works at 320px with no horizontal scroll.
- The Chicago star is 14 in tall with six points drawn from a 6 in circle: 12 vertices, tips at radius 50, inner corners at radius 50 × 3/7, in a 100×100 box, first tip pointing up.
- Respect `prefers-reduced-motion`: no tick pulse.
- Every SPA feature needs Vitest tests and a Playwright spec in `tests/spa/` seeded by its own `test_seeds:*` task (unique `TEST_UNIQUE_ID`, `@example.com` emails) added to `test_seeds:cleanup`. State in the PR whether the e2e spec was actually run (use `DATABASE_URL` for a separate migrated DB, `TEST_PORT=3199` if another server runs; never run a seed without `DATABASE_URL`).
- Commit only each task's own changes; commit messages end with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`; the PR body ends with `🤖 Generated with [Claude Code](https://claude.com/claude-code)`. PR opens against `chiditarod/dogtag` (`gh pr create --repo chiditarod/dogtag`) from the `origin` branch. Never merge.
- Work only inside `/Users/devin/repo/dogtag-2/.claude/worktrees/headliner-countdown`. Test and dev databases are shared across checkouts (see memory `shared-test-db`): discard foreign `schema.rb` dumps.

## Review Focus

Failure modes the tasks' main tests would not otherwise hit; each has its own test in the owning task.

1. The countdown reaches zero but the server still says `not_yet_open` (client clock ahead): the page keeps the hero showing `00 00 00 00`, never negative numbers, and refetches every 5 s until the server flips (Task 3).
2. A laptop sleeps or a tab is hidden past the opening moment: on wake the hook recomputes from `Date.now()` at once rather than resuming a stale count (Task 3).
3. Two staff pin different races at the same moment: the unique index raises; the API answers a clean 422 `{ error, errors }`, not a 500 (Task 2).
4. The pinned race is already open, closed, or in the past, or no race is pinned: no hero, no crash, ordinary list (Task 5).
5. Days of 100 or more ("120" in a star): digits still fit the star's hub (Task 4).

---

### Task 1: `races.featured` column, model rules and sort order

**Files:**
- Create: `db/migrate/<timestamp>_add_featured_to_races.rb` (via `bin/rails g migration AddFeaturedToRaces featured:boolean`, then add the index)
- Modify: `app/models/race.rb` (`registration_sort_key`, new class method), `db/schema.rb` (regenerated; keep only this change)
- Test: `spec/models/race_spec.rb`

**Interfaces:**
- Produces: `races.featured` (boolean, nullable); `Race.clear_headliner_except(race) -> void` (sets `featured` to false on every other featured race); `Race#registration_sort_key` now starts with `0` for a featured race and `1` otherwise.

- [ ] **Step 1: Write the failing tests** in `spec/models/race_spec.rb`:
  - `"sorts the featured race first, whatever its status"`: a featured `not_yet_open` race and an open race; `[open, featured].sort_by(&:registration_sort_key).first` is the featured race.
  - `".clear_headliner_except unfeatures every other race"`: three races, two featured; after `Race.clear_headliner_except(kept)`, `kept.reload.featured` is unchanged and the others are `false`.
  - `"the database refuses a second featured race"`: `update_columns(featured: true)` on a second race raises `ActiveRecord::RecordNotUnique`.
- [ ] **Step 2: Run** `bundle exec rspec spec/models/race_spec.rb` → the three new examples FAIL (no column).
- [ ] **Step 3: Migration**: `add_column :races, :featured, :boolean` and `add_index :races, :featured, unique: true, where: "featured", name: "index_races_on_featured_headliner"`. Run `bin/rails db:migrate` and `RAILS_ENV=test bundle exec rails db:migrate`.
- [ ] **Step 4: Implement** `Race.clear_headliner_except(race)` as `where(featured: true).where.not(id: race.id).update_all(featured: false)` (a new, unsaved race has a nil id, so guard: `scope = scope.where.not(id: race.id) if race.persisted?`), and prepend `featured ? 0 : 1` to `registration_sort_key`'s array (update its comment).
- [ ] **Step 5: Run** `bundle exec rspec spec/models/race_spec.rb` → PASS. Also run `bundle exec rspec spec/requests/api/v1/races_spec.rb` to confirm existing ordering specs still pass.
- [ ] **Step 6: Commit** `git add db/migrate db/schema.rb app/models/race.rb spec/models/race_spec.rb && git commit -m "Add races.featured with one-headliner index and sort order"` (with the Co-Authored-By line).

---

### Task 2: API: public and staff JSON, staff pin

**Files:**
- Modify: `app/views/api/v1/races/_race.json.jbuilder`, `app/views/api/v1/staff/races/_staff_race.json.jbuilder`, `app/views/api/v1/staff/races/new.json.jbuilder`, `app/views/api/v1/staff/races/show.json.jbuilder` (only if it does not already extract the summary partial), `app/controllers/api/v1/staff/races_controller.rb`
- Test: `spec/requests/api/v1/races_spec.rb`, `spec/requests/api/v1/staff/races_spec.rb`

**Interfaces:**
- Consumes: `Race.clear_headliner_except` (Task 1).
- Produces: `featured: boolean` in `GET /api/v1/races`, `GET /api/v1/races/:id`, and every staff race response (list, show, new defaults, create/update). `race[featured]` accepted by `POST /api/v1/staff/races` and `PUT /api/v1/staff/races/:id`.

- [ ] **Step 1: Write the failing request specs.**
  - Public: `"lists the featured race first and marks it featured"` (featured not-yet-open race listed before an open race, `featured: true` in its JSON, `false` in the other).
  - Staff: `"pins a race and unpins the previous headliner"` (PUT `featured: true` on race B while A is featured: B `featured` true, A reloaded `false`); `"unpins with featured false"`; `"a refunder cannot pin"` (403, nothing changed); `"two simultaneous pins answer 422, not 500"` (stub `Race.clear_headliner_except` is not enough: raise `ActiveRecord::RecordNotUnique` from `Race#save!` via `allow_any_instance_of(Race).to receive(:save!).and_raise(ActiveRecord::RecordNotUnique)` and expect status 422 with `error` and `errors.featured`); `"a new race can be created featured"`; `"new defaults carry featured false"`.
- [ ] **Step 2: Run** `bundle exec rspec spec/requests/api/v1/races_spec.rb spec/requests/api/v1/staff/races_spec.rb` → new examples FAIL.
- [ ] **Step 3: Implement.** Add `:featured` to the `json.extract!` in the public partial and `_staff_race`; add `featured` to `new` defaults (false) and `show`. In `Api::V1::Staff::RacesController`: add `featured` to `RACE_FIELDS`; in `save_race`, after validation passes, replace the bare `@race.save!` with a transaction that calls `Race.clear_headliner_except(@race)` only when `attrs["featured"]` is true and then `@race.save!`, and `rescue ActiveRecord::RecordNotUnique` to add `@race.errors.add(:featured, "was just taken by another race; try again")` and `render_errors(@race)`.
- [ ] **Step 4: Run** the same specs plus `bundle exec rspec spec/requests/api/v1/query_count_spec.rb` → PASS (no per-row queries added).
- [ ] **Step 5: Commit** `"Expose and set the featured race through the API"`.

---

### Task 3: `useCountdown` hook

**Files:**
- Create: `frontend/src/features/races/hooks/use-countdown.ts`
- Test: `frontend/src/features/races/hooks/use-countdown.test.tsx`
- Modify: `frontend/src/types/api.ts` (`Race.featured: boolean`)

**Interfaces:**
- Consumes: `racesQueryKey` from `features/races/api/use-races.ts`; TanStack `useQueryClient`.
- Produces: `splitCountdown(ms: number): { days: number; hours: number; minutes: number; seconds: number }` (non-negative, whole seconds, floors at zero) and `useCountdown(targetIso: string, options?: { onZero?: () => void }): { days: number; hours: number; minutes: number; seconds: number; done: boolean }`.

- [ ] **Step 1: Write the failing tests** (vitest fake timers, `renderHook` with a `QueryClientProvider`): `splitCountdown` of `12d 4h 31m 9s` returns those parts and of a negative number returns all zeros; the hook ticks once a second; setting `document.hidden`/dispatching `visibilitychange` after advancing the system time 10 minutes recomputes at once; at zero `done` is true and the numbers are `0`, never negative; the Review Focus case: after zero, `onZero` fires immediately and again every 5 s (assert 3 calls after 10 s) until the target is moved forward or the hook unmounts; unmount clears timers.
- [ ] **Step 2: Run** `npm --prefix frontend test -- use-countdown` → FAIL.
- [ ] **Step 3: Implement** the two exports. `useCountdown` keeps `now` in state, ticks with `setInterval(…, 1000)`, listens for `visibilitychange` to set `now = Date.now()`, and once `done` runs `onZero` immediately and every 5000 ms (an interval started only while done). It does not fetch anything itself. Add `featured: boolean` to the `Race` type.
- [ ] **Step 4: Run** `npm --prefix frontend test -- use-countdown` and `npx --prefix frontend tsc -b --noEmit` (use the project's typecheck script if different) → PASS. Fix any fixture that now misses `featured` (search `frontend/src` for `registration_status:` race literals).
- [ ] **Step 5: Commit** `"Add the useCountdown hook"`.

---

### Task 4: `ChicagoStar`, `CountdownChip`, `HeadlinerHero`, logo and copy

**Files:**
- Create: `frontend/src/features/races/components/chicago-star.tsx`, `countdown-chip.tsx`, `headliner-hero.tsx`, each with a `.test.tsx` beside it; `frontend/src/assets/hancock-holdup.png`
- Modify: `frontend/src/locales/en.ts` (`races.headliner.*`, `races.countdown.*`)

**Interfaces:**
- Consumes: `useCountdown` (Task 3); `formatDate` from `@/lib/dates`; `racesQueryKey`; `Race` type.
- Produces: `chicagoStarPoints(): string` (the 12-vertex `points` string in a 100×100 box); `<ChicagoStar value: string pulse?: boolean />` (red star with the number centered; digits font-size 30% of the star's width for 1–2 digits and 22% for 3 or more; pulse only when `pulse` and motion is allowed); `<CountdownChip race: Race />` (text "Opens in 58d 2h 12m", switches to hours/minutes/seconds under a day); `<HeadlinerHero race: Race />`.

- [ ] **Step 1: Asset.** Convert the owner's artwork (a PDF inside the `.ai`) to a trimmed transparent PNG and downscale it: `pdftocairo -png -transp -r 200 -x 600 -y 190 -W 1350 -H 2630 -singlefile "/Users/devin/Library/CloudStorage/Dropbox/Chiditarod/Design Assets/Logos/Hancock Holdup/Hancock Holdup CS5.ai" <scratch>/holdup-trim` then `sips --resampleWidth 360 <scratch>/holdup-trim.png --out frontend/src/assets/hancock-holdup.png`. Confirm the file is RGBA (`file` says "RGBA").
- [ ] **Step 2: Write the failing tests.**
  - `chicago-star.test.tsx`: `chicagoStarPoints()` has 12 pairs, the first is `50.00,0.00`, tip radius 50 and inner radius `50*3/7` (assert the second point is at distance ≈21.43 from the centre); renders the value; `pulse` adds no animation class when `matchMedia('(prefers-reduced-motion: reduce)')` matches; a three-digit value gets the smaller font class.
  - `headliner-hero.test.tsx` (MSW, fake timers): shows the race name, `formatDate` of `registration_open` in `race.time_zone`, four stars labelled days, hours, minutes and seconds with the right numbers; the logo `img` has `alt=""`; when the clock passes `registration_open` it refetches `/races` (assert the MSW handler was hit) and keeps showing zeros while the handler still answers `not_yet_open`.
  - `countdown-chip.test.tsx`: days/hours/minutes form over a day; hours/minutes/seconds under a day.
- [ ] **Step 3: Run** `npm --prefix frontend test -- chicago-star headliner-hero countdown-chip` → FAIL.
- [ ] **Step 4: Implement** the three components and `en.ts` keys, matching the approved mockup: flag-blue (`#b3ddf2`) card with rounded corners; race name in Oswald 700 and the opens-at line centered across the whole card; four equal columns of stars with `days / hours / minutes / seconds` labels under them; the logo stands on the card's bottom-left edge when the card is at least 640px wide and sits above the title below that (use a container query, not a viewport media query, because the card is `max-w-xl` below `lg`); the seconds star pulses once a second. `HeadlinerHero` calls `useCountdown(race.registration_open, { onZero })` where `onZero` invalidates `racesQueryKey`. Use real words in `en.ts`, no filler (e.g. `races.headliner.opensAt`: "Registration opens {when}").
- [ ] **Step 5: Run** the three test files and the typecheck → PASS. Check the hero at 320px in a browser (Playwright MCP) with no horizontal scroll; screenshot compared with the mockup.
- [ ] **Step 6: Commit** `"Add the Chicago-star countdown hero and chip"`.

---

### Task 5: Landing page integration

**Files:**
- Modify: `frontend/src/app/routes/races.tsx`, `frontend/src/features/races/components/race-list.tsx`, `frontend/src/features/races/components/race-list.test.tsx`, `frontend/src/app/router.tsx` only if the landing's `handle` must change
- Create: `frontend/src/features/races/utils.ts` (+ `utils.test.ts`)

**Interfaces:**
- Consumes: `HeadlinerHero`, `CountdownChip` (Task 4); `useRaces`.
- Produces: `heroRace(races: Race[]): Race | undefined` (the race with `featured` and `registration_status === 'not_yet_open'`, else undefined).

- [ ] **Step 1: Write the failing tests.** `utils.test.ts`: `heroRace` returns the featured not-yet-open race; undefined when the featured race is open, closed or waitlist; undefined when nothing is featured (Review Focus 4). `race-list.test.tsx`: while the hero race exists the list omits its tile (the hero shows it) and a second not-yet-open race shows the chip and no "Closed" badge; once the headliner is open the list shows its tile first with a `Headliner` badge and no hero; with no featured race the list is unchanged; the existing `Opens` assertions still pass.
- [ ] **Step 2: Run** `npm --prefix frontend test -- race-list utils` → FAIL.
- [ ] **Step 3: Implement.** In `races.tsx` render `HeadlinerHero` full width above the existing two-column grid when `heroRace(data)` returns a race (reads the same `useRaces()` data). In `RaceList` skip the hero race, replace the not-yet-open `RaceStatus` branch with the chip (keep one "Opens <date>" line for text), and add the `Headliner` badge for `race.featured`.
- [ ] **Step 4: Run** `npm --prefix frontend test` (whole Vitest suite) → PASS.
- [ ] **Step 5: Commit** `"Show the headliner hero and countdown chips on /register"`.

---

### Task 6: Staff form checkbox and list badge

**Files:**
- Modify: `frontend/src/features/staff-races/api/types.ts` (`StaffRaceSummary.featured`, `StaffRaceDefaults.featured`, `RacePayload.featured?`), `build-race-payload.ts` (`RaceFormValues.featured: boolean`, `raceFormValues`, `FIELDS`), `components/race-form.tsx` (checkbox in Basics), `components/races-list.tsx` (Headliner badge), `test-fixtures.ts`, `frontend/src/locales/en.ts` (`staff.races.form.featured`, `staff.races.headliner`)
- Test: `build-race-payload.test.ts`, `components/race-form.test.tsx`, `components/races-list.test.tsx`

**Interfaces:**
- Consumes: the API `featured` field (Task 2).
- Produces: `RaceFormValues.featured: boolean`; `buildRacePayload` sends `featured` for a new race and only when changed on an edit.

- [ ] **Step 1: Write the failing tests.** Payload: a new race sends `featured: false`; an edit that ticks it sends only `{ featured: true }`; unchanged sends nothing. Form: checkbox labelled "Pin as headliner" reflects the saved value and posts `featured: true` when ticked; saving a pin invalidates `['races']` and the staff races queries. List: the headliner row shows a `Headliner` badge.
- [ ] **Step 2: Run** `npm --prefix frontend test -- build-race-payload race-form races-list` → FAIL.
- [ ] **Step 3: Implement** the types, `FIELDS.featured: (v) => v.featured`, the checkbox (a plain `input type="checkbox"` inside `Field`, with a one-line hint that pinning replaces the current headliner), the badge, and fixtures. Make sure the staff save also invalidates `racesQueryKey` so the public list is fresh.
- [ ] **Step 4: Run** the whole Vitest suite and the typecheck → PASS.
- [ ] **Step 5: Commit** `"Add the Pin as headliner checkbox to the staff race form"`.

---

### Task 7: Seed, Playwright spec, docs and PR

**Files:**
- Modify: `lib/tasks/test_seeds.rake` (new `test_seeds:headliner`, header index, `test_seeds:cleanup`), `CLAUDE.md` (a short "Headliner and countdown" note in the Registration SPA section and the per-feature seed list), `README.md` only if a setup step or command changed (likely not)
- Create: `tests/spa/headliner.spec.ts`
- Check: `tests/spa/race-list-order.spec.ts` (`getByText(/^Opens /)`)

**Interfaces:**
- Consumes: everything above; `seed('headliner')` from `tests/helpers/seed.ts`.

- [ ] **Step 1: Seed** `test_seeds:headliner` modeled on `race_list_order` (unique id, `@example.com` users, `Race <short> Headliner`): a featured not-yet-open race whose `registration_open` is about 20 seconds ahead (via `update_columns`), one other not-yet-open race a week out, one open race. Add it to `test_seeds:cleanup`.
- [ ] **Step 2: Spec** `tests/spa/headliner.spec.ts` at 1280px and 320px: the hero shows the headliner's name and four stars; the other upcoming race shows a chip; no horizontal scroll at 320px; with no reload, once the opening moment passes the hero disappears and the headliner's tile shows `Headliner` and a start link; a staff user (seed an operator) pins a second race and sees the first unpinned.
- [ ] **Step 3: Run** `DATABASE_URL=postgres://postgres@localhost/dogtag_test_2 TEST_PORT=3199 PIDFILE=tmp/pids/e2e-3199.pid npx playwright test tests/spa/headliner.spec.ts tests/spa/race-list-order.spec.ts` after `npm --prefix frontend run build` → PASS. If it cannot run, say so in the PR.
- [ ] **Step 4: Full checks:** `bin/check` (rspec, frontend, build) → green.
- [ ] **Step 5: Docs.** Add the CLAUDE.md note (one paragraph: the `featured` flag and unique index, hero rules, hook behavior, seed name). Re-read `README.md` for new setup steps (expect none).
- [ ] **Step 6: Commit** the seed, spec and docs separately from earlier tasks (`"Add the headliner seed, e2e spec and notes"`), push the branch to `origin`, and open the PR against `chiditarod/dogtag` (`gh pr create --repo chiditarod/dogtag`). The body: summary, the migration called out, screenshots of the hero at 1280px and 320px, whether the e2e spec ran, the unconfirmed star and stripe geometry (the city page describes the star as 14 in tall from a 6 in circle; "points at 30 degree angles" was read as inner corners 30° off each tip), and the deploy note (migrate right after push, `dogtag-staging` first). Never merge.
