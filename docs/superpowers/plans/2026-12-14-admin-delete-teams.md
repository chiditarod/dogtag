# Admin multi-select team deletion Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An admin can select several teams of one race on the Who's registered page and delete them permanently, behind two confirmations, so an emptied test race can then be deleted with the existing race delete.

**Architecture:** One service, `Teams::AdminDelete`, owns every check and the all-or-nothing delete; a thin staff controller calls it. One query helper, `Teams::UnrefundedPayments`, defines "blocked" and feeds both the service and the registrations JSON. The SPA adds a select mode and two dialogs to the existing registrations feature and renders the server's refusal text.

**Tech Stack:** Rails 8, CanCanCan, RSpec/FactoryBot, React 19 + TypeScript, TanStack Query, Vitest + MSW, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-14-admin-delete-teams-design.md`

## Global Constraints

- Admin only: new Ability action `:force_destroy` on `Team`, with no rule for operator, racer or refunder (only `can :manage, :all` matches). Never authorize it with `:destroy`.
- Blocked team: any completed requirement whose `CompletedRequirement.payment_status_sql` is `paid` or `refunding`. `refunded`, `not_refundable` and reopened rows do not block. Never re-derive the status.
- All-or-nothing in one transaction; one race per request; cap `Teams::AdminDelete::LIMIT = 50`; typed confirmation `DELETE N TEAMS` (case and spacing ignored, canonical text posted).
- Error body is `{ error, errors: { "<field>": [String] }, code }` via the same shape as `render_errors`; the one extra key is `blocked_teams`.
- No "test race" flag or column anywhere; no change to `Team#deletable?`, `DELETE /api/v1/teams/:id`, or the race delete.
- No Gemfile, initializer, config or migration changes. Routes are fine.
- Ruby: double quotes, `params.expect`, blank line at end of file, `instance_double` never `double`. SPA copy in `frontend/src/locales/en.ts` via `t()`; server messages in `config/locales/en.yml` under `admin_delete_teams.*`. Dark-mode tokens only (`bg-card`, no `bg-white`); works at 320px.
- Branch `feat/admin-delete-teams` from `main`; PR to `chiditarod/dogtag` (`gh pr create --repo chiditarod/dogtag`); never merge. Commits end with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`; the PR body ends with `🤖 Generated with [Claude Code](https://claude.com/claude-code)`.

## Review Focus

1. `team_ids` that is not a list of integers, or has duplicates: refused with `bad_request` ("team_ids must be a list of team ids"), nothing deleted.
2. A selected team deleted by someone else between review and confirm: `unknown_teams` names it, nothing is deleted.
3. A payment goes `paid` to `refunding` after review: refused as `teams_have_unrefunded_payments` with the "being refunded right now" line, not as `selection_changed`.
4. Deleting a finalized team must not enqueue finalizer, Classy or email jobs and must lower the race's finalized count.
5. Rows selected and then hidden by a search or tab change are still listed in the review dialog and counted in `DELETE N TEAMS`.

---

### Task 1: Define "blocked" once

**Files:**
- Modify: `app/models/completed_requirement.rb` (near `with_payment_status`, line ~93)
- Create: `app/services/teams/unrefunded_payments.rb`
- Modify: `app/models/team.rb` (add `#unrefunded_payments`)
- Test: `spec/services/teams/unrefunded_payments_spec.rb`

**Interfaces:**
- Produces: `CompletedRequirement.unrefunded` (scope: joins `requirement`, status `paid` or `refunding`); `Teams::UnrefundedPayments.for(team_ids) -> Hash{Integer => Array<CompletedRequirement>}` in one query, each row loaded with `payment_status` and `requirement`; `Team#unrefunded_payments -> Array<CompletedRequirement>`.

- [ ] **Step 1: Write the failing spec** `spec/services/teams/unrefunded_payments_spec.rb`: a team with a `paid` row is returned; a `refunded` row, a reopened row, and a `not_refundable` row (no `charge_id`) are not; a row with a queued `refund_batch_items` in a fresh batch is returned with `payment_status == "refunding"`; `for([a.id, b.id])` returns both teams' rows keyed by id in 3 queries or fewer (`expect { }.to make_database_queries(count: ..3)` is not available, so count with `ActiveSupport::Notifications` as `query_count_spec.rb` does).
- [ ] **Step 2: Run** `bundle exec rspec spec/services/teams/unrefunded_payments_spec.rb`. Expected: FAIL (`uninitialized constant Teams::UnrefundedPayments`).
- [ ] **Step 3: Implement** the scope as `scope :unrefunded, -> { joins(:requirement).where("#{payment_status_sql} IN ('paid', 'refunding')") }`, and `.for` as `CompletedRequirement.unrefunded.where(team_id: ids).select("completed_requirements.*", "#{payment_status_sql} AS payment_status").includes(:requirement).group_by(&:team_id)`; `Team#unrefunded_payments` is `Teams::UnrefundedPayments.for([id]).fetch(id, [])`.
- [ ] **Step 4: Run** the spec. Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "Define which teams hold an unrefunded payment"` (with the Co-Authored-By line).

### Task 2: The delete service

**Files:**
- Create: `app/services/teams/admin_delete.rb`
- Modify: `config/locales/en.yml` (add `admin_delete_teams.*` messages)
- Modify: `app/models/ability.rb` (nothing to add for admin; confirm `can :manage, :all` covers `:force_destroy`, and add an `ability_spec` assertion)
- Test: `spec/services/teams/admin_delete_spec.rb`, `spec/models/ability_spec.rb`

**Interfaces:**
- Consumes: `Teams::UnrefundedPayments.for` (Task 1).
- Produces: `Teams::AdminDelete.call(user:, race:, team_ids:, reviewed:, confirmation:) -> Teams::AdminDelete::Result` where `Result = Data.define(:ok, :code, :message, :errors, :blocked_teams, :deleted)`; `LIMIT = 50`. `errors` is `{ "team_ids" => [String] }` or `{}`. `blocked_teams` is `[{ id: Integer, payments_path: String }]` (path `/staff/payments?race_id=<race>&team_id=<id>&status=paid`). `deleted` is `[{ id:, name: }]`. Codes: `bad_request`, `empty_selection`, `batch_too_large`, `unknown_teams`, `confirmation_mismatch`, `teams_have_unrefunded_payments`, `selection_changed`. `reviewed` is `{ "<team_id>" => payment_row_count }` (all completed requirement rows, `all_completed_requirements.size`).

- [ ] **Step 1: Write failing specs**, one example per code with the exact message, in the order of checks (bad_request, empty_selection, batch_too_large, unknown_teams, confirmation_mismatch, blocked, selection_changed), each asserting nothing was deleted (`Team.count` unchanged):
  - `empty_selection`: "Pick at least one team."
  - `batch_too_large` with 51 ids: "You picked 51 teams; at most 50 can be deleted at once."
  - `unknown_teams` (an id of another race and a missing id): `Team 1999 isn't in <race name>.` for each.
  - `confirmation_mismatch` typed `DELETE 2 TEAMS` for 3: `Type DELETE 3 TEAMS to confirm. You typed 'DELETE 2 TEAMS'.`
  - blocked, one line per team in `errors["team_ids"]`: `Team <id> "<name>" (#<assigned_team_number>) has an unrefunded $75 payment for <fee name>, paid <Mon d>. Refund it on the Payments page first.`; a `refunding` row says `... is being refunded right now. Wait for the refund to finish, then try again.`; a team without a number omits the `(#n)` part; `blocked_teams` carries the payments path; a good team in the same batch is not deleted.
  - `selection_changed`: reviewed 1 row, team now has 2: `Team <id> "<name>" changed since you reviewed it (it had 1 payment, now 2). Review the selection again.`
  - Success: teams, their people, `team_buddies`, all completed requirements (history rows, refunded and reopened included) and their `refund_batch_items`, and `SentEmail` rows with that `team_id` are gone; teams not selected are untouched; a reserved `SuperBonusPass` is released (its `team_id` nil, `reserved_at` nil, via the model's existing nullify, assert what actually happens); a finalized team lowers `race.teams.where(finalized: true).count` and enqueues no jobs (`Sidekiq::Worker.jobs` unchanged); `deleted` lists id and name.
  - Ability: admin `can?(:force_destroy, Team)`, operator, refunder and racer cannot.
- [ ] **Step 2: Run** `bundle exec rspec spec/services/teams/admin_delete_spec.rb spec/models/ability_spec.rb`. Expected: FAIL.
- [ ] **Step 3: Implement** `Teams::AdminDelete.call` following `Payments::QueueRefundBatch` (class-method `call`, private `failure`). Validation order is the order above. In the transaction, `Team.where(id: ids).lock` and re-run the blocked check and the reviewed-count check under the lock, then per team `all_completed_requirements.destroy_all` (so `refund_batch_items` go via `dependent: :destroy`), `SentEmail.where(team_id: id).delete_all`, `destroy!`. Log `Rails.logger.info("admin_delete_teams user=<id> race=<id> deleted=<id:name,...>")`. Messages come from `I18n.t("admin_delete_teams.<key>", ...)`; amounts with `ActionController::Base.helpers.number_to_currency(cents / 100.0, precision: 0)` when whole dollars; dates formatted in the race zone (`race.local(time)`, `%b %-d`). A payment still in flight at Stripe when the lock is taken is an accepted gap, as for revoking a pass.
- [ ] **Step 4: Run** the specs. Expected: PASS.
- [ ] **Step 5: Commit** `"Add the admin team delete service"`.

### Task 3: Endpoint

**Files:**
- Create: `app/controllers/api/v1/staff/team_deletions_controller.rb`
- Modify: `config/routes.rb` (inside `namespace :staff`: `resources :team_deletions, only: [:create]`)
- Test: `spec/requests/api/v1/staff/team_deletions_spec.rb`

**Interfaces:**
- Consumes: `Teams::AdminDelete.call` (Task 2).
- Produces: `POST /api/v1/staff/team_deletions` with `{ race_id, team_ids, reviewed, confirmation }`. 200 `{ deleted: [{ id, name }] }`. Refusals: `selection_changed` 409; every other code 422; body `{ error:, errors:, code:, blocked_teams: }` (the last only for `teams_have_unrefunded_payments`). Unknown `race_id` is a 404.

- [ ] **Step 1: Write failing request specs** (use `api_login`, `session_user_id` from `spec/support/api_helpers.rb`): admin deletes two teams, status 200, `Team.where(id:)` empty, `deleted` names; operator 403, refunder 403, racer 403, logged out 401, all with teams intact; each service code maps to its status and `code`; the blocked body carries `errors.team_ids` lines and `blocked_teams[0].payments_path`; `team_ids: "1"` and `team_ids: [1, 1]` are 422 `bad_request`; unknown race 404.
- [ ] **Step 2: Run** `bundle exec rspec spec/requests/api/v1/staff/team_deletions_spec.rb`. Expected: FAIL (no route).
- [ ] **Step 3: Implement** the controller: `authorize!(:force_destroy, Team)`, params via `params.expect(:race_id, :confirmation, team_ids: [], reviewed: {})` (check what `expect` returns for a free-form hash; if it cannot, read `reviewed` with `params.fetch(:reviewed, {}).permit!.to_h` and say why in a comment), and render per the Interfaces block. Inherits `Staff::BaseController`, so operators pass the base check and are stopped by `:force_destroy`.
- [ ] **Step 4: Run** the spec. Expected: PASS.
- [ ] **Step 5: Commit** `"Add the admin team deletion endpoint"`.

### Task 4: Registrations payload

**Files:**
- Modify: `app/controllers/api/v1/registrations_controller.rb` (load `Teams::UnrefundedPayments.for(teams.map(&:id))` once; helper_method `unrefunded_for(team)`)
- Modify: `app/views/api/v1/registrations/_team.json.jbuilder`, `index.json.jbuilder`
- Test: `spec/requests/api/v1/registrations_spec.rb`, `spec/requests/api/v1/query_count_spec.rb`

**Interfaces:**
- Consumes: `Teams::UnrefundedPayments.for` (Task 1).
- Produces: inside each row's `staff` object, `unrefunded_payments: [{ amount_cents, fee_name, paid_at, status ("paid" or "refunding"), payments_path }]` (staff roles only, as the rest of `staff`); `viewer.can_force_destroy` (boolean, `@ability.can?(:force_destroy, Team)`); race JSON gains `id` already present.

- [ ] **Step 1: Write failing specs**: an admin sees `unrefunded_payments` for a paid team and `[]` for a refunded one, and `viewer.can_force_destroy` true; an operator and a refunder see the rows but `can_force_destroy` false; a racer sees `staff: null`. Extend the query-count spec so adding teams with payments does not add queries per row.
- [ ] **Step 2: Run** the two spec files. Expected: FAIL.
- [ ] **Step 3: Implement** the controller load and jbuilder keys (no per-row queries).
- [ ] **Step 4: Run** the specs. Expected: PASS.
- [ ] **Step 5: Commit** `"Show unrefunded payments in the registrations list"`.

### Task 5: SPA select mode and dialogs

**Files:**
- Modify: `frontend/src/features/registrations/types.ts` (`RegistrationStaffInfo.unrefunded_payments`, `viewer.can_force_destroy`)
- Create: `frontend/src/features/registrations/api/use-delete-teams.ts`, `components/select-teams-bar.tsx`, `components/delete-teams-dialog.tsx`, `use-team-selection.ts`
- Modify: `components/registrations-list.tsx` (checkbox column in select mode), `components/registrations-page.tsx`, `frontend/src/locales/en.ts` (`registrations.select.*`, `registrations.deleteTeams.*`)
- Test: `components/delete-teams-dialog.test.tsx`, `use-team-selection.test.ts`, `components/registrations-page.test.tsx`

**Interfaces:**
- Consumes: the Task 3 endpoint and Task 4 payload.
- Produces: `useTeamSelection(rows: RegistrationRow[]) -> { selected: Set<number>; toggle(id); selectAll(visibleRows) -> { skipped: number }; clear(); isBlocked(row) }` (selection held by id across tabs and filters; `isBlocked` is `row.staff?.unrefunded_payments.length > 0`); `useDeleteTeams(raceId)` mutation posting `{ race_id, team_ids, reviewed, confirmation }` and invalidating the registrations query and `['races']` on success; `matchesDeleteConfirmation(typed: string, count: number): boolean` for `DELETE ${count} TEAMS`.

- [ ] **Step 1: Write failing Vitest tests** (MSW for the endpoint):
  - Admin sees `Select teams`; operator and refunder do not (`viewer.can_force_destroy` false).
  - In select mode a blocked row's checkbox is disabled and its visible text reads `Paid $75, refund first` with a link to its `payments_path`, tied by `aria-describedby`; `Select all` ticks only unblocked rows and says `N skipped`.
  - Dialog 1 lists each selected team (name, number, finalized, racers, payments), including one hidden by an active search (Review Focus 5); `Continue` leads to dialog 2; `Delete` stays disabled until `matchesDeleteConfirmation` holds (accepts lower case and extra spaces, rejects a wrong count).
  - The POST body has `reviewed` counts and the canonical `DELETE 3 TEAMS`; on success the selection clears and select mode closes.
  - Server refusals show their `error` and `errors.team_ids` lines in the dialog (`teams_have_unrefunded_payments`, `selection_changed`, `unknown_teams`), with the blocked team's Payments link; logic keys off `ApiError.code`, never the sentence.
- [ ] **Step 2: Run** `npm --prefix frontend test -- registrations`. Expected: FAIL.
- [ ] **Step 3: Implement** the hook, dialogs (reuse `components/ui` dialog and focus trap as `ConfirmRefundDialog` does; Escape closes one level), list checkbox column (the empty-cell rule in `ListRow` stays), and copy. Layout: bar above the table, `Select teams` toggles; mobile cards at 320px show the checkbox inline.
- [ ] **Step 4: Run** `npm --prefix frontend test` and `npm --prefix frontend run lint`. Expected: PASS, warnings not above the cap of 22.
- [ ] **Step 5: Commit** `"Add multi-select team deletion to Who's registered"`.

### Task 6: Seed, end-to-end, docs, PR

**Files:**
- Modify: `lib/tasks/test_seeds.rake` (`test_seeds:admin_delete_teams`, and add its data to `test_seeds:cleanup`; header comment line)
- Create: `tests/spa/admin-delete-teams.spec.ts`
- Modify: `CLAUDE.md` (a short Domain/Staff note on the endpoint, the blocked rule, and the test names), `README.md` only if a command changed

- [ ] **Step 1: Write the seed** (unique `TEST_UNIQUE_ID`, `@example.com` emails): an admin, an operator, a race with a team that is unpaid, a finalized team, a team refunded and reopened, and a team with an unrefunded payment (a `paid` row with a `ch_seed_` charge id); output ids as the other seeds do.
- [ ] **Step 2: Write the Playwright spec** at 1280px and 320px: the admin selects the three deletable teams, the unrefunded one cannot be ticked and shows its reason; both dialogs; the typed phrase; the three teams disappear; the race's delete button then works and the race is gone; the operator sees no `Select teams`. Seed and run with a separate DB: `DATABASE_URL=postgres://postgres@localhost/dogtag_test_2 npx playwright test tests/spa/admin-delete-teams.spec.ts` (set `PIDFILE`/`TEST_PORT` as CLAUDE.md says if another server runs; rebuild with `npm --prefix frontend run build` first).
- [ ] **Step 3: Run the gates** with `bin/check` (lint, rspec, frontend, build) and `bundle exec brakeman`. Expected: all pass.
- [ ] **Step 4: Update CLAUDE.md** (key learnings) and check README.
- [ ] **Step 5: Push and open the PR** on `feat/admin-delete-teams`: summary, the backup reminder (`heroku pg:backups:capture --app dogtag` before first use; deletion is permanent), the "not_refundable rows do not block" call, and whether the e2e spec was actually run. Commit message `"Seed and test admin team deletion"`.
