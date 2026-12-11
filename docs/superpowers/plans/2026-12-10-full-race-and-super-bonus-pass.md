# Full Race, Unique Team Numbers and Super Bonus Pass Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Team numbers never repeat. A full race is closed to racers, and the waitlist is removed. Staff can grant Super Bonus Passes that let a user register one team in a full or closed race until `final_edits_close`.

**Architecture:**
- `Team#finalize` runs under a `races` row lock (`race.lock!`), backed by a unique partial index on team numbers.
- One `RegistrationAccess` service holds every racer rule (create, edit, people, pay, delete). The Ability, controllers, validators, `ChargeTeam` and a new `access` object in the team payload all ask it.
- Passes are rows in `super_bonus_passes`. A pass is reserved for a team the first time an action needs it, and used or released in `finalize` under the same race lock.

**Tech Stack:** Rails 8, PostgreSQL, CanCanCan, Sidekiq, jbuilder, RSpec/FactoryBot/Timecop; React 19 + TypeScript + TanStack Query + Tailwind, Vitest/MSW; Playwright.

**Spec:** `docs/superpowers/specs/2026-12-10-full-race-and-super-bonus-pass-design.md`

## Global Constraints

- **Stacking.** Stack on PR #398 (`feature/headliner-countdown`):
  - PR 1 is `feature/finalize-race-lock` from 398.
  - PR 2 is `feature/full-means-closed` from PR 1.
  - PR 3 is `feature/super-bonus-pass` from PR 2.
  - Each PR opens against `main` with a "Stacked on #N" note (`gh pr create --repo chiditarod/dogtag --base main --head ometa:<branch>`).
  - Push over HTTPS: `git -c credential.helper= -c credential.helper='!gh auth git-credential' push https://github.com/ometa/dogtag.git <branch>:<branch>`.
- **Migrations:** `text`, never `string`; `datetime`, never `timestamp`; create them with `bin/rails g migration`.
- **Strong params:** `params.expect(...)`.
- **API errors:** `{ error, errors }` via `render_errors`, plus a stable `code`.
- **Copy:** the SPA's in `frontend/src/locales/en.ts` through `t()`; staff copy under `staff.*`.
- **Layout:** pages must work at 320px with no horizontal scroll.
- **Tests:**
  - RSpec: `instance_double` only, mock only external APIs, Timecop for time.
  - Specs run under Zonebie, so build times with explicit zones.
  - Request specs assert status plus data changes.
- **Every SPA feature:** Vitest tests plus a `tests/spa/*.spec.ts` with its own `test_seeds:*` task (unique `TEST_UNIQUE_ID`, `@example.com`), swept by `test_seeds:cleanup`. Run Playwright only with a separate `DATABASE_URL` and `TEST_PORT=3199`. State in each PR whether e2e ran.
- **Shared databases:** never commit another branch's lines in `db/schema.rb` (the dev and test DBs are shared); after migrating, keep only this branch's own lines.
- **Config files:** no changes to the Gemfile, `config/initializers`, `config/environments` or `config/application.rb`.
- **Docs:** `CLAUDE.md` gets the key learnings in each PR.
- **Commits:** end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`; PR bodies end with `🤖 Generated with [Claude Code](https://claude.com/claude-code)`.
- **Status values** after PR 2: `open`, `full`, `closed`, `not_yet_open`. `full` replaces `waitlist` at the same sort rank.
- **The pass window** runs from `registration_open` to `final_edits_close`, both inclusive, with times from `Time.zone.now`.
- **Exact copy:**
  - Fee card when full: "This race is full, so payment is closed."
  - `api.errors.race_full`: "This race is full, so payment is closed. Your card was not charged."
  - Intro: "Places are first come, first served: once the race is full, registration closes."
  - Old mail-kind label: "Waitlisted (old)".

## Review Focus

1. **The deadline boundaries.**
   - A pass at exactly `final_edits_close` still works, and one second later it doesn't.
   - A racer at exactly `registration_close` is still open (existing rule).
   - Owner: Task 4 (no pass) and Task 10 (pass).
2. **The race stops being full before the pass team finishes** (staff raise `max_teams`, or a refund reopens a place). The reserved pass is released, not used. Owner: Task 10.
3. **Staff revoke a reserved pass mid-registration** on a team with no payments. The racer's next action answers 403 `registration_closed`, the team stays unfinalized, and the pass shows revoked. Owner: Task 11.
4. **Deleting the account or the team.**
   - Deleting a team that holds a reservation makes the pass available again.
   - Deleting a pass holder's account removes their passes and doesn't fail on the FK.
   - Owner: Task 9.
5. **A browser tab left open from before PR 2 receives `registration_status: "full"`.** The SPA renders unknown statuses as Closed and never crashes. A logged-out visitor (no `me`) sees no ticket and no error. Owner: Task 7 and Task 13.

---

## Task 0: Bring #398 up to date and move the design onto it

**Files:** `CLAUDE.md` (conflict only)

- [ ] **Step 1: Merge `main` into 398.**
  - In `.claude/worktrees/headliner-countdown`: `git fetch https://github.com/chiditarod/dogtag.git main && git merge FETCH_HEAD`.
  - Resolve `CLAUDE.md` by keeping both sides' notes: #396's in-progress dialog, #399's logo, #397's notes, and 398's headliner notes.
- [ ] **Step 2: Run `bin/check frontend build`.** Expected: ok.
- [ ] **Step 3: Commit and push** with "Merge main into the headliner countdown", then check that `gh pr view 398 --repo chiditarod/dogtag --json mergeable` reports `MERGEABLE`.
- [ ] **Step 4: Move the design onto 398.** Create `feature/finalize-race-lock` from `feature/headliner-countdown`. Cherry-pick the design-doc commit and this plan's commit from `feature/full-race-bonus-pass`, then delete that local branch.

---

## PR 1: Team numbers and overfill (`feature/finalize-race-lock`)

### Task 1: `Team#finalize` under a race row lock

**Files:**
- Modify: `app/models/team.rb` (`finalize`, `next_available_team_num`)
- Test: `spec/models/team_finalize_lock_spec.rb` (new; `self.use_transactional_tests = false`, unique names, cleanup by id in `after`, as in `spec/models/orphaned_team_spec.rb`)

**Interfaces:**
- Produces:
  - `Team#finalize -> true | nil` (raises on a failed save, as today).
  - Inside the lock it calls `finalize_hooks_under_lock` (a private no-op here, filled by Task 10).
  - After the commit it calls `after_finalize_commit` (enqueues `Workers::TeamFinalizer`; Task 3 adds the alert).

- [ ] **Step 1: Write the failing specs.**
  - `"gives two teams finalizing at once different numbers"`:
    - Two ready teams in one race (`max_teams: 5`).
    - `allow_any_instance_of(Team)` is not allowed. Use a `Thread` pair with a `Queue` barrier inside a `Team.prepend` test module that wraps `next_available_team_num`, defined in the spec file.
    - Expect `Team.where(id: ids).pluck(:assigned_team_number).uniq.size == 2`.
  - `"keeps its number when re-finalized"`: finalize, `unfinalize`, finalize. Expect the same `assigned_team_number`.
  - `"enqueues the finalizer only after the commit"`: under `Sidekiq::Testing.fake!`, expect one `Workers::TeamFinalizer` job after `finalize`, and none when `ready_to_finalize?` is false.
- [ ] **Step 2: Run them.** `bundle exec rspec spec/models/team_finalize_lock_spec.rb`. Expected: the first example FAILS (duplicate numbers).
- [ ] **Step 3: Implement.**
  - `Team.transaction { race.lock!; reload; ... }` as in the spec's sketch.
  - `save!` inside the transaction.
  - Enqueue after the block, only when it finalized.
- [ ] **Step 4: Run them, then the existing finalize specs.** `bundle exec rspec spec/models/team_finalize_lock_spec.rb spec/models/team_spec.rb spec/listeners`. Expected: PASS.
- [ ] **Step 5: Commit** "Finalize teams under a race row lock".

### Task 2: Unique index on team numbers, and a duplicates check

**Files:**
- Create: `db/migrate/<ts>_add_unique_team_number_index.rb` (`disable_ddl_transaction!`; `add_index :teams, [:race_id, :assigned_team_number], unique: true, where: "assigned_team_number IS NOT NULL", algorithm: :concurrently, name: "index_teams_on_race_and_team_number"`)
- Modify: `db/schema.rb` (only this index)
- Modify: `lib/tasks/db.rake`, or create it if missing: `db:duplicate_team_numbers` (read-only; prints `race_id, assigned_team_number, team ids` per duplicate; exits 1 when any exist)
- Test: `spec/tasks/duplicate_team_numbers_spec.rb`

- [ ] **Step 1: Write the failing spec.**
  - `"lists duplicates and exits 1"`: insert two teams with the same number through `update_column`, before the index exists. If the index is already migrated, use the committed-row pattern with `session_replication_role = replica`, as in `orphaned_team_spec.rb`.
  - `"prints nothing and exits 0 when clean"`.
- [ ] **Step 2: Run.** Expected: FAIL (no task).
- [ ] **Step 3: Implement the task, then the migration.** Run `bin/rails db:migrate` and `RAILS_ENV=test bundle exec rails db:migrate`, then trim `db/schema.rb` to this index only.
- [ ] **Step 4: Run** `bundle exec rspec spec/tasks/duplicate_team_numbers_spec.rb spec/models/team_finalize_lock_spec.rb`. Expected: PASS.
- [ ] **Step 5: Commit** "Add a unique team-number index and a duplicates check". Note in the PR body: the owner runs `bundle exec rake db:duplicate_team_numbers` against a fresh production dump before deploying.

### Task 3: Over-limit alert and staff display

**Files:**
- Modify: `app/models/race.rb` (`over_limit_by`), `app/models/team.rb` (`after_finalize_commit`, `let_in_by_staff?`)
- Modify: `app/views/api/v1/staff/races/_staff_race.json.jbuilder` (`over_limit_by`)
- Modify: `frontend/src/features/staff-races/api/types.ts`, `components/race-overview.tsx`, `src/locales/en.ts` (`staff.race.overLimit`: "Over the team limit by {n}")
- Test: `spec/models/race_spec.rb`, `spec/models/team_finalize_lock_spec.rb`, `race-overview` Vitest

**Interfaces:**
- Produces:
  - `Race#over_limit_by -> Integer`: `[finalized_teams.size - max_teams, 0].max`; reads `@finalized_teams_count` when preloaded.
  - `Team#let_in_by_staff? -> Boolean`: any active completed requirement whose `user` passes `Payments::ChargeTeam.staff_payer?`.
  - `Team#let_in_by_pass?`: `false` here; Task 10 overrides it.

- [ ] **Step 1: Write the failing specs.**
  - `Race#over_limit_by` is 0 at the limit and 2 with `max_teams + 2` finalized.
  - Finalizing a racer-paid team past the limit calls `Rollbar.warning` once, with a message including the race id, team id and count. A staff-paid team past the limit sends nothing.
  - Vitest: the overview shows "Over the team limit by 1" when `over_limit_by: 1`, and nothing at 0.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.** `after_finalize_commit` warns when `race.reload.over_limit_by.positive? && !let_in_by_staff? && !let_in_by_pass?`.
- [ ] **Step 4: Run** `bin/check rspec frontend`. Expected: ok.
- [ ] **Step 5: Commit** "Alert staff when a race goes over its team limit". Update `CLAUDE.md` (Team finalization: the lock, the index and the alert). Push, and open PR 1, stacked on #398.

---

## PR 2: Full means closed (`feature/full-means-closed`, from PR 1)

### Task 4: `Race#accepting_racers?`, the `full` status, and `RegistrationAccess` without passes

**Files:**
- Modify: `app/models/race.rb` (`accepting_racers?`; `registration_status` returns `:full`; `REGISTRATION_STATUS_RANKS = { open: 0, full: 1, closed: 2, not_yet_open: 3 }`)
- Create: `app/services/registration_access.rb`
- Test: `spec/services/registration_access_spec.rb`, `spec/models/race_spec.rb`

**Interfaces:**
- Produces:
  - `Race#accepting_racers? -> Boolean`, which is `open_for_registration? && not_full?`.
  - `RegistrationAccess.new(user:, race:, team: nil)`.
  - `#allowed?(action) -> Boolean` for `action` in `%i[create_team edit_team edit_people pay delete_team]`; raises `ArgumentError` on any other action.
  - `#staff? -> Boolean` (admin or operator).
  - `#to_h -> { edit_team:, add_racers:, edit_racers:, set_captain:, edit_questions:, pay: }`, all Booleans. `edit_questions` also needs `race.jsonform.present?`.
  - `#via_pass?(action) -> Boolean`: always `false` in this PR; Task 10 fills it.

- [ ] **Step 1: Write the failing specs.** One example per cell of the spec's table for "Racer without a pass" and "Admin or operator", with Timecop at each boundary. Times are built in `ActiveSupport::TimeZone["America/Chicago"]`.
  - `create_team`: true open and not full; false when full; false after `registration_close`; true for an operator when full and closed.
  - `edit_team`: true when full and open (the team can still edit); false after `registration_close` for a racer.
  - `edit_people`: true in the final-edits window (today's rule); false after `final_edits_close`.
  - `pay`: false when full, even when the team already paid one fee (owner decision); true for an operator when full.
  - Boundary: exactly at `registration_close` a racer may still `create_team` when not full.
  - `Race#registration_status` is `:full` for a full open race.
- [ ] **Step 2: Run** `bundle exec rspec spec/services/registration_access_spec.rb spec/models/race_spec.rb`. Expected: FAIL.
- [ ] **Step 3: Implement.** For racers, owner checks stay where they are today (the Ability); `RegistrationAccess` answers only the time and capacity question.
- [ ] **Step 4: Run them.** Expected: PASS.
- [ ] **Step 5: Commit** "Add RegistrationAccess and the full status".

### Task 5: Route every server check through `RegistrationAccess`

**Files:**
- Modify:
  - `app/models/ability.rb:36-49`: team `update` and `destroy`, person `show/edit/update`.
  - `app/models/race.rb`: `accepts_new_teams_from?(user)` becomes `RegistrationAccess.new(user:, race: self).allowed?(:create_team)`.
  - `app/services/staff_team_permissions.rb`: `questions_open?` and `people_window?`.
  - `app/validators/person_validator.rb:25`.
  - `app/services/payments/charge_team.rb`: `payable_now?` and `waitlisted?` become one `pay?` check. A refusal answers `race_full` when the race is full and open, else `registration_closed`.
  - `config/locales/en.yml`: `api.errors.race_full`, exact copy from Global Constraints.
- Test: `spec/requests/api/v1/teams_spec.rb`, `payments_spec.rb`, `questions_spec.rb`, `captains_spec.rb`, `people_spec.rb`, `spec/services/payments/charge_team_spec.rb`

- [ ] **Step 1: Write the failing request specs.**
  - `POST /api/v1/races/:id/teams` (the existing create path) as a racer in a full race answers 403 with `registration_closed`, and no team is created.
  - The payment POST for an unfinished team in a full race answers 422 with `code: "race_full"` and the new message, and Stripe is not called (StripeMock shows no charge).
  - A captain change and a questions save on an unfinished team in a full, open race answer 200.
- [ ] **Step 2: Run them.** Expected: FAIL (team creation in a full race is currently allowed).
- [ ] **Step 3: Implement** the swaps listed under Files. The existing specs must still pass unchanged, except where they assert the waitlist message.
- [ ] **Step 4: Run** `bin/check rspec`. Expected: ok.
- [ ] **Step 5: Commit** "Close full races to racers through RegistrationAccess".

### Task 6: Team `access` in the payload; the SPA reads it

**Files:**
- Modify:
  - `app/views/api/v1/teams/_team.json.jbuilder`: `json.access RegistrationAccess.new(user: current_user, race: team.race, team:).to_h`.
  - `frontend/src/types/api.ts`: `TeamAccess` type plus `Team.access`.
  - `frontend/src/features/teams/permissions.ts`: `racerPermissions` reads `team.access` instead of `race.open_for_registration`.
  - `frontend/src/features/payments/components/fee-card.tsx`: full-race copy `fee.full`.
  - `frontend/src/features/questions/components/questions-card.tsx:430` and `frontend/src/features/teams/components/team-checklist.tsx:141` read `team.access`.
  - `frontend/src/features/races/components/race-list.tsx`: a `full` badge with danger tone and `races.full` "Full"; Start only when `race.registration_status === 'open'`.
  - The new-team route shows "This race is full." when `registration_status === 'full'` and there is no access.
- Test: `frontend/src/features/teams/components/team-page-permissions.test.tsx`, `fee-card` tests, `race-list.test.tsx`, `spec/requests/api/v1/teams_spec.rb`

**Interfaces:**
- Produces: TS `interface TeamAccess { edit_team: boolean; add_racers: boolean; edit_racers: boolean; set_captain: boolean; edit_questions: boolean; pay: boolean }`.

- [ ] **Step 1: Write the failing tests.**
  - Request spec: `GET /api/v1/teams/:id` includes `access.pay == false` for an owner in a full race.
  - Vitest:
    - With `access.pay: false` on a full race, the fee card shows "This race is full, so payment is closed." and no Pay button.
    - With `access.set_captain: false`, there is no Make captain control.
    - The race tile for a full race shows "Full" and no Start link.
- [ ] **Step 2: Run** `npx vitest run src/features/teams src/features/payments src/features/races` and the request spec. Expected: FAIL.
- [ ] **Step 3: Implement.** Staff paths (`staffPermissions`) are unchanged.
- [ ] **Step 4: Run** `bin/check rspec frontend`. Expected: ok.
- [ ] **Step 5: Commit** "Drive the team page's racer gates from the server's access".

### Task 7: Remove the waitlist

**Files:**
- Modify:
  - `app/controllers/api/v1/registrations_controller.rb`: drop `waitlist_positions`; `@registering` is always newest update first.
  - `app/views/api/v1/registrations/_team.json.jbuilder` and `index.json.jbuilder`: drop `waitlist_position` and `registering_kind`.
  - `app/mailers/user_mailer.rb`: drop `team_waitlisted_email`; delete `app/views/user_mailer/team_waitlisted_email.*`.
  - `app/models/team.rb`: drop `waitlist_position`. `app/models/race.rb`: drop `waitlist_count` and `waitlisted_teams`.
  - `app/services/reminder_selector.rb`: comment only.
  - `lib/staging_seed.rb` and `spec/lib/staging_seed_spec.rb`: no `waitlisted_teams`.
  - `spec/mailers/*`: remove the waitlisted-email examples.
  - `frontend/src/features/registrations/*`: no waitlist tab, kind or position column.
  - `frontend/src/features/staff-emails/kinds.ts`: `team_waitlisted: 'Waitlisted (old)'`.
  - `frontend/src/features/payments/staff-pay.ts`: the `waitlist` gap becomes `full`, with copy `staff.fee.gapFull` "The race is full. Paying as staff puts the race over its team limit."
  - `frontend/src/features/staff-races/components/status-badge.tsx` and `race-overview.tsx` (`staff.race.onWaitlist` becomes "{n} still registering"), and the staff payments status label.
  - `frontend/src/features/races/components/registration-intro.tsx` and `en.ts`: `intro.waitlist` becomes the new intro copy, with the toggle "How registration works".
  - Remove every unused `*waitlist*` key from `en.ts`.
- Test: the registrations request spec and `registrations-page.test.tsx`; status-label Vitest for an unknown status.

- [ ] **Step 1: Write the failing tests.**
  - Request spec: a full race's registrations JSON has no `registering_kind`, and its rows have no `waitlist_position`.
  - Vitest:
    - The registrations page for a full race shows the tab "Still registering (n)".
    - `StatusBadge` and the race list render an unknown status `"waitlist"` as "Closed" (Review Focus 5).
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Remove** the code listed under Files. Then `git grep -n -i waitlist -- app lib frontend/src config` lists only `SentEmail::KINDS`, the `kinds.ts` label and fixtures.
- [ ] **Step 4: Run** `bin/check`. Expected: ok.
- [ ] **Step 5: Commit** "Remove the waitlist".

### Task 8: Full-race e2e and notes

**Files:**
- Modify: `lib/tasks/test_seeds.rake`: `test_seeds:full_race`, which creates:
  - a full open race (`max_teams: 1`, one finalized team), named `Race <short> Full`;
  - an owner with an unfinished team that has paid one mock fee of two;
  - a racer with no team.
- Create: `tests/spa/full-race.spec.ts`
- Modify: `tests/README.md`, `CLAUDE.md` (Race list: statuses and full means closed; `RegistrationAccess` as the one rule; the waitlist gone)

- [ ] **Step 1: Write the spec.**
  - At 1280 and 320px: the tile shows "Full" with no Start link.
  - `/register/races/<id>/teams/new` says "This race is full."
  - The owner's team page: the captain can still be changed, and the fee card shows the full copy with no Pay.
  - Who's registered shows "Still registering".
  - `document.documentElement.scrollWidth <= 320`.
- [ ] **Step 2: Rebuild the SPA, then run it.** `npm --prefix frontend run build`, then `DATABASE_URL=postgres://postgres@localhost/<fresh db> PIDFILE=tmp/pids/e2e-3199.pid TEST_PORT=3199 npx playwright test tests/spa/full-race.spec.ts tests/spa/whos-registered.spec.ts tests/spa/race-list-order.spec.ts`. Expected: all pass.
- [ ] **Step 3: Commit** "Add the full-race e2e spec and notes". Push, and open PR 2, stacked on PR 1.

---

## PR 3: Super Bonus Pass (`feature/super-bonus-pass`, from PR 2)

### Task 9: `SuperBonusPass` model and table

**Files:**
- Create:
  - `db/migrate/<ts>_create_super_bonus_passes.rb`, with the columns in the spec's table. Foreign keys:
    - `user_id` to users, `on_delete: :cascade` (Review Focus 4);
    - `race_id` to races, cascade;
    - `granted_by_id` and `revoked_by_id` to users, `on_delete: :nullify` (`granted_by_id` nullable for that reason);
    - `team_id` to teams, `on_delete: :nullify`.
  - Indexes: `[:user_id, :race_id]`, `:team_id`, and a unique partial index on `:team_id` with `where: "used_at IS NULL AND revoked_at IS NULL AND team_id IS NOT NULL"`.
  - `app/models/super_bonus_pass.rb`
- Modify:
  - `app/models/user.rb` and `app/models/race.rb`: `has_many :super_bonus_passes`.
  - `app/models/team.rb`: `has_one :reserved_bonus_pass, -> { live }, class_name: "SuperBonusPass"`, plus an `after_destroy` hook that clears `reserved_at` on rows whose `team_id` was nulled.
  - `app/models/ability.rb`: operators get `can :manage, SuperBonusPass`; refunders get `can :read, SuperBonusPass`.
- Test: `spec/models/super_bonus_pass_spec.rb`, `spec/factories/super_bonus_pass.rb`

**Interfaces:**
- Produces:
  - Scopes: `live` (not used, not revoked), `available` (live and `team_id IS NULL`), `reserved` (live with a team), `used`.
  - `#state -> "available" | "reserved" | "used" | "revoked"`.
  - `#revoke!(by:) -> Symbol`, one of:
    - `:ok`;
    - `:already_final` (used or revoked);
    - `:pass_in_use_by_paid_team` (reserved, and the team has an active completed requirement).
  - `SuperBonusPass.available_count(user:, race:) -> Integer`.

- [ ] **Step 1: Write the failing specs.**
  - `state` for each of the four states.
  - `revoke!` returns each of its three results, and a revoked pass has `revoked_by` set.
  - Destroying a team with a reserved pass makes it `available` again (`reserved_at` nil).
  - Destroying the holder's account deletes their passes without an error.
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.** Migrate both DBs, and trim `db/schema.rb` to this table only.
- [ ] **Step 4: Run them.** Expected: PASS.
- [ ] **Step 5: Commit** "Add the SuperBonusPass model".

### Task 10: Pass rules in `RegistrationAccess`; reserve, use and release

**Files:**
- Modify: `app/services/registration_access.rb`, `app/models/team.rb` (`finalize_hooks_under_lock`, `let_in_by_pass?`), and the callers from Task 5 (team create, people, captain, questions, `ChargeTeam`)
- Test: `spec/services/registration_access_spec.rb`, `spec/models/super_bonus_pass_spec.rb`, `spec/models/team_finalize_lock_spec.rb`, the request specs from Task 5

**Interfaces:**
- Consumes: Task 9's scopes; Task 1's `finalize_hooks_under_lock`.
- Produces:
  - `RegistrationAccess#via_pass?(action) -> Boolean`: true when it is allowed only because of a pass, which requires:
    - the race is full or past `registration_close`;
    - `registration_open <= now <= final_edits_close`;
    - for `create_team`, the user has an available pass;
    - for a team, the team holds a live reservation, or the user has an available pass and the team has none.
  - `delete_team` never goes through a pass.
  - `RegistrationAccess#reserve_pass!(team) -> SuperBonusPass | nil`: under `race.lock!`, picks the user's oldest available pass and sets `team_id` and `reserved_at`; a no-op if the team already holds one.
  - Callers call `reserve_pass!` right after a `via_pass?` action succeeds. Team create does it in the same transaction as the team.
  - `Team#let_in_by_pass?`: a used pass with this team's id.

- [ ] **Step 1: Write the failing specs.**
  - Each "Pass holder" cell of the spec's table: allowed, and `via_pass?` true, when full or closed.
  - At exactly `final_edits_close` it is allowed; at `+1.second` it is denied (Review Focus 1).
  - Before `registration_open` it is denied.
  - Open and not full: allowed, `via_pass?` false, and no reservation after the action. After finalizing, the pass is still available (owner rule).
  - Two teams, one pass: the first team's paid action reserves it, and the second team's `pay` is denied.
  - With two passes, both teams may pay.
  - A holder with a finalized team can start a second team with an available pass.
  - In `finalize` on a full race: the reserved pass becomes `used`, and no over-limit alert is sent.
  - If staff raised `max_teams` first, so the race is not full and still open: the pass goes back to `available` (Review Focus 2).
  - Concurrency, with committed rows: two requests reserve for different teams at once with one pass. Exactly one gets it.
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.** `finalize_hooks_under_lock` uses the reserved pass when the race is full, excluding this team (`race.finalized_teams.where.not(id: id).count >= race.max_teams`), or after `registration_close`. Otherwise it releases the pass.
- [ ] **Step 4: Run** `bin/check rspec`. Expected: ok.
- [ ] **Step 5: Commit** "Let Super Bonus Passes open full and closed races".

### Task 11: Staff pass API

**Files:**
- Modify: `config/routes.rb` (inside `namespace :staff`: `resources :users, only: [...] do resources :bonus_passes, only: [:index, :create] end` and `resources :bonus_passes, only: [:destroy]`)
- Create:
  - `app/controllers/api/v1/staff/bonus_passes_controller.rb`
  - `app/views/api/v1/staff/bonus_passes/index.json.jbuilder` and `_pass.json.jbuilder`
- Test: `spec/requests/api/v1/staff/bonus_passes_spec.rb`

**Interfaces:**
- Produces:
  - `GET` returns `{ races: [{ race: { id, name, final_edits_close, time_zone }, passes: [{ id, state, note, granted_by: { id, name } | null, created_at, team: { id, name } | null, reserved_at, used_at, revoked_at, revoked_by: { id, name } | null }] }] }`.
    - Races are those whose `final_edits_close` is in the future, plus races where the user has any pass, ordered by `race_datetime`.
  - `POST` takes `{ bonus_pass: { race_id, count, note } }`:
    - `count` is 1–5, else 422 `errors.count`;
    - a race past `final_edits_close` is a 422 `errors.race_id`;
    - success returns the `GET` body with 201.
  - `DELETE` returns 200 with the `GET` body, or 422 with `code` = the `revoke!` result.

- [ ] **Step 1: Write the failing request specs.**
  - An operator grants 2: 201, and two available rows exist with `granted_by` set.
  - A refunder: `GET` 200, `POST` 403, and no rows are created.
  - A racer: 403.
  - `count: 6`: 422, nothing created.
  - Revoking a reserved pass on a team with a payment: 422 `pass_in_use_by_paid_team`, and the row is unchanged.
  - Revoking a reserved pass on an unpaid team: 200. Then the racer's `pay` on that team answers 403 `registration_closed` and the team is still unfinalized (Review Focus 3).
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.** Authorize with `authorize!(:create, SuperBonusPass)`, `:read`, `:destroy`; use `params.expect(bonus_pass: [:race_id, :count, :note])`.
- [ ] **Step 4: Run them.** Expected: PASS.
- [ ] **Step 5: Commit** "Add the staff Super Bonus Pass API".

### Task 12: Staff UI

**Files:**
- Create:
  - `frontend/src/features/bonus-passes/api/use-staff-bonus-passes.ts`: `useStaffBonusPasses(userId)`, `useGrantBonusPasses(userId)`, `useRevokeBonusPass(userId)`.
  - `frontend/src/features/bonus-passes/components/staff-bonus-passes-card.tsx`
  - `frontend/src/features/bonus-passes/types.ts`
- Modify:
  - `frontend/src/features/staff-users/components/user-page.tsx`: render the card.
  - `frontend/src/features/staff-teams/components/staff-team-panel.tsx`: the line "Account holder has {n} Super Bonus Passes for this race", linking to the user page.
  - `app/views/api/v1/staff/teams/show.json.jbuilder`: `account_holder_bonus_passes` count.
  - `en.ts`: `staff.bonusPasses.*`.
- Test: `staff-bonus-passes-card.test.tsx`, `staff-team-panel.test.tsx`

- [ ] **Step 1: Write the failing Vitest tests.**
  - The card lists each race with counts by state.
  - Grant: pick a count of 2 and a note, then Grant. Expect a POST with `{ bonus_pass: { race_id, count: 2, note } }`, and the list refetches.
  - Revoke on a reserved pass whose answer is 422 `pass_in_use_by_paid_team` shows an alert.
  - A refunder (`can_edit` false from the API) sees no Grant or Revoke.
  - At 320px nothing overflows: the card uses `grid-cols-[minmax(0,1fr)]`.
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.** The API's `GET` body gains top-level `can_edit` (operator or admin).
- [ ] **Step 4: Run** `bin/check frontend`. Expected: ok.
- [ ] **Step 5: Commit** "Add Super Bonus Pass controls for staff".

### Task 13: The ticket and racer flows

**Files:**
- Modify:
  - `app/views/api/v1/users/_user.json.jbuilder` (the `/me` payload): `bonus_passes`, in the spec's shape, only for `current_user`.
  - `frontend/src/types/api.ts`.
- Create:
  - `frontend/src/features/bonus-passes/components/super-bonus-ticket.tsx`: `SuperBonusTicket({ available, inUse }: { available: number; inUse: boolean })`.
  - `frontend/src/features/bonus-passes/use-my-bonus-passes.ts`: `useMyBonusPasses(raceId) -> { available: number; reservedTeamIds: number[] }`, reading `useMe()`; zeros when logged out.
- Modify:
  - `race-list.tsx`: the ticket, plus "Start a team with your pass" on a full or closed tile when `available > 0` and the time is before `final_edits_close`.
  - The team header (`team-header.tsx`): "Super Bonus Pass in use" when the team id is in `reservedTeamIds`.
  - The new-team route: the ticket, and the form enabled when `available > 0`.
  - `en.ts`: `bonusPass.*`, including the aria label "{n} Super Bonus Passes for this race" (singular for 1).
- Test: `super-bonus-ticket.test.tsx`, `race-list.test.tsx`, new-team route tests

- [ ] **Step 1: Write the failing tests.**
  - The ticket renders "SUPER BONUS PASS × 2" with the aria label "2 Super Bonus Passes for this race", and the singular for 1.
  - A full tile with `available: 1` shows the ticket and "Start a team with your pass"; with 0, neither.
  - Logged out (`/me` 401): no ticket and no error (Review Focus 5).
  - The team page with a reserved pass shows "Super Bonus Pass in use".
  - Request spec: `GET /api/v1/me` lists only the caller's passes.
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.** The ticket is styled with the design tokens: white with a star-red border, notched short sides via a `mask` radial gradient, a dashed divider and Oswald. After any team mutation, invalidate `meQueryKey` so the counts update.
- [ ] **Step 4: Run** `bin/check`. Expected: ok.
- [ ] **Step 5: Commit** "Show Super Bonus Passes to racers".

### Task 14: Pass e2e, notes and PR

**Files:**
- Modify: `lib/tasks/test_seeds.rake`: `test_seeds:bonus_pass`, which creates:
  - an operator;
  - a full open race and a closed race (past `registration_close`, before `final_edits_close`);
  - a latecomer with no team;
  - a racer with an unfinished team in the closed race;
  - one mock fee per race.
- Create: `tests/spa/bonus-pass.spec.ts`
- Modify: `tests/README.md`, `CLAUDE.md` (a Super Bonus Pass section: states, reserve, use and release, revoke rules, endpoints, the ticket)

- [ ] **Step 1: Write the spec.**
  1. The operator grants the latecomer 1 pass for the full race and the racer 1 for the closed race on the staff user page.
  2. The latecomer sees the ticket, starts a team with the pass, and adds racers, a captain and answers. They pay with the mock fee, and the team finalizes.
  3. The ticket count drops to 0, and the staff page shows the pass used.
  4. The racer finishes their team in the closed race the same way.
  5. Check at 1280 and 320px (`scrollWidth <= 320`).
- [ ] **Step 2: Rebuild and run it.** Use the command from Task 8 with `tests/spa/bonus-pass.spec.ts tests/spa/full-race.spec.ts tests/spa/staff-users-emails.spec.ts tests/spa/staff-team-panel.spec.ts`. Expected: all pass.
- [ ] **Step 3: Commit** "Add the Super Bonus Pass e2e spec and notes". Push, and open PR 3, stacked on PR 2. In the body: the new table, no backfill, and no deploy within a week of an opening.
