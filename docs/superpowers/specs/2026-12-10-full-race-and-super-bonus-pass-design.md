# Full race, unique team numbers and the Super Bonus Pass: design

Date: 2026-12-10. Status: draft for owner approval (builder check done).

## Why

An investigation of upstream main (`ea779cc`) found two problems with how a race fills up:

1. **Races overfill.** `Team#finalize` never checks `max_teams`. The only capacity check is in `Payments::ChargeTeam#waitlisted?`, before the card is charged and outside any lock. So two teams paying for the last place at once both finalize, and a team that paid while places remained still finalizes after the race has filled (for example when it picks its captain later).
2. **Team numbers can repeat.** `Team#next_available_team_num` reads the used numbers and picks the lowest free one with no lock, and `teams.assigned_team_number` has no index. Two teams finalizing at once got the same number in a reproduction. Numbers feed bibs, the CSV export and the registrations page.

The "waitlist" is not a real waitlist. The race list shows a Waitlist badge, Who's registered shows a Waitlist tab with positions, and racers in a full race can't pay. But nobody is told they are waitlisted (`team_waitlisted_email` is never sent), and when a place opens, payment reopens to everyone, so positions mean nothing.

The owner's decisions:
- **Remove the waitlist concept.** A race that reaches `max_teams` is **full**, and full means **closed to racers**.
- **Accept a small overfill** from the two edge cases (two payments at once, a team that paid before the race filled), and alert staff.
- **Add a Super Bonus Pass.** Staff give a user a pass for a race, at their discretion (for example a latecomer they want to let in). It lets that user fully register one team even when the race is full or registration has closed.

## Goals

1. Team numbers are unique within a race, always.
2. A full race is closed to racers. They can't start a team or pay. An unfinished team can still edit its roster, captain and answers while registration is open, as today.
3. The waitlist is gone from the product: status, badges, tabs, positions, copy, the unused email and dead code.
4. Overfill from the edge cases is allowed, and staff are told about it.
5. Operators and admins can grant, and revoke, Super Bonus Passes per user per race. A pass holder sees how many passes they have, as a ticket.
6. A pass lets its holder register one team fully (create it if needed, add racers, pick a captain, answer, pay) when the race is full or registration has closed, until the race's `final_edits_close`.
7. A pass is used up only when it was needed.

## Non-goals

- A real waitlist (ordered queue, offers, holds).
- The Stripe timeout and lost-charge fixes. They are a separate piece of work.
- Changing what staff (admins, operators, refunders) can already do.

## Anti-goals (a failure even if it technically works)

- A pass is used up by a team that didn't need it.
- One pass lets two teams in.
- A pass lets anyone act after `final_edits_close`.
- A pass holder is blocked by a check the pass should have opened, for example: the team page lets them add racers, but payment says "registration closed".
- A paid team is left stuck unfinalized because of the new rules.
- A racer can see another user's passes.

## Owner decisions (from the conversation)

- Full means closed to racers (option A). Overfill is accepted and alerted (option c).
- A pass works when the race is full **and** after registration has closed, until `final_edits_close`.
- A pass is consumed only if it was needed. If the race is open with places free, finishing does not use the pass.
- A pass can create a team when the user has none in that race, or let an existing unfinished team finish. Once the team finalizes, the pass gives nothing more ("not after that").
- **Full means closed for every payment.** A team that paid one fee before the race filled can't pay the rest as a racer. Staff refund it, finish it with staff Pay, or give the holder a pass.
- **One pass, one team, the holder's choice.** A pass can let an existing unfinished team finish, or start a new team even when the user already has a team (finished or not) in that race. Two passes mean two teams.
- Operators and above grant passes. A user can hold several passes for one race. The count shows as a ticket on the racer side.
- **Storage: one row per pass** (picked over a count plus a separate history log).

## Approaches considered

**Storage:**
- **One row per pass (picked).** A `super_bonus_passes` row per pass. The count is a query, and the history is the rows themselves. Using a pass marks one row inside a lock.
- A count per user and race plus a history log. Simpler reads, but two things to keep in step, and the count can drift from the history.
- A "bonus team" flag on a team. Dropped: it can't cover a user who has no team yet.

**Where the rules live:**
- **One access check (picked):** a `RegistrationAccess` service answers "may this user do X on this race (or team) right now?". It replaces the separate open and full checks used today by team creation, the Ability team and person rules, questions, captain and payment.
- Patching each check in place. Dropped: there are about ten of them (see "Places that change"), and a pass holder would be blocked wherever one was missed, which is an anti-goal.

## Design

### 1. Team numbers and finalize under a race lock (PR 1)

`Team#finalize` runs in a transaction that row-locks the race:

```ruby
def finalize
  finalized_now = Team.transaction do
    race.lock!                       # SELECT ... FOR UPDATE on the races row
    reload
    next false if finalized || !ready_to_finalize?
    # (PR 3) use a pass here if one is reserved for this team
    self.notified_at = Time.zone.now
    self.assigned_team_number ||= next_available_team_num
    self.finalized = true
    save!
    true
  end
  return nil unless finalized_now
  alert_if_over_limit
  Workers::TeamFinalizer.perform_async({ "team_id" => id })
  true
end
```

- The row lock is transaction-scoped. It works behind a connection pooler and can't leak, unlike the payment advisory lock. The only other lock involved is the payment lock, taken with the non-blocking `pg_try_advisory_lock`, so no lock cycle can block.
- The job is enqueued after the commit.
- Keep the current return values: `nil` when not finalized, `true` when it finalized, raise on a failed save.
- **Unique partial index** as the backstop: `add_index :teams, [:race_id, :assigned_team_number], unique: true, where: "assigned_team_number IS NOT NULL", algorithm: :concurrently` with `disable_ddl_transaction!`. Before it ships, the owner runs a duplicates check on a fresh production dump: `select race_id, assigned_team_number, count(*) from teams where assigned_team_number is not null group by 1,2 having count(*) > 1`. Any duplicates are renumbered by hand first.
- **Over-limit alert:** after a finalize commits, if the race's finalized count is above `max_teams` and this finalization was not let in by staff or a pass, send `Rollbar.warning` with the race, the team and the count. The staff race overview shows "Over the team limit by N" when finalized teams exceed `max_teams`.
  - "Let in by staff" means a completed requirement on the team was paid by an admin or operator (`Payments::ChargeTeam.staff_payer?` on `completed_requirements.user`).
- Specs: committed-row concurrency specs (as in `spec/models/orphaned_team_spec.rb`) for two finalizes at once (distinct numbers) and two payments for the last place (both finalize, one alert). Also a re-finalized team keeps its number.

### 2. Full means closed; the waitlist goes (PR 2)

**Status.** `Race#registration_status` returns `:open`, `:full`, `:closed` or `:not_yet_open` (`:full` replaces `:waitlist`, same rank). `open_for_registration?` keeps its current meaning, the date window, because `in_final_edits_window?`, reminders and the people rules use it. Add `Race#accepting_racers?`, which is `open_for_registration? && not_full?`.

**`RegistrationAccess`** (`app/services/registration_access.rb`) is the one place racer rules live:

| Action | Racer without a pass | Pass holder (PR 3) | Admin or operator |
|---|---|---|---|
| Create a team | `accepting_racers?` | also from `registration_open` to `final_edits_close` when the race is full or closed, if the user has an available pass (whatever teams they already have); the new team reserves it | any time (today) |
| Edit an unfinalized team: name, captain, questions, remove racers | `open_for_registration?` (a full race is still editable) | also until `final_edits_close` | today's rules |
| Add or edit racers | today: open, or the final-edits window | also until `final_edits_close` for an unfinalized team | today's rules |
| Pay | `accepting_racers?`, for every fee (no exception for a team that already paid one) | also until `final_edits_close` when the race is full or closed | any time (today) |
| Delete own deletable team | `open_for_registration?` (today) | unchanged | today's rules |

The Ability rules, `Race#accepts_new_teams_from?`, `StaffTeamPermissions.questions_open?`, `PersonValidator`, `CaptainsController`, `QuestionsController` and `Payments::ChargeTeam` (`payable_now?`, `waitlisted?`) all call `RegistrationAccess` instead of checking dates and fullness themselves.

`ChargeTeam`'s `race_full` failure stays as the code for "this race is full". Its message changes from the waitlist sentence to "This race is full, so payment is closed. Your card was not charged."

**What racers see when the race is full:**
- **Race list:** a "Full" badge (danger tone, like Closed) and no Start a team button.
- **New team page:** "This race is full." No create form.
- **Team page:** roster, captain and questions stay editable while registration is open. The fee card says "This race is full, so payment is closed."
- **Who's registered:** the second tab is always "Still registering", newest update first, with no positions.
- **Landing intro:** the waitlist line becomes "Places are first come, first served: once the race is full, registration closes."

**Removed:**
- the `team_waitlisted_email` mailer method and its views
- `Team#waitlist_position`, `Race#waitlist_count`, `Race#waitlisted_teams` (update the staging seed spec)
- `waitlist_positions` in `Api::V1::RegistrationsController`
- `waitlist_position` and `registering_kind` in the registrations JSON
- the SPA's waitlist tab, position column and copy
- the `waitlist` member of the SPA `RegistrationStatus` type, replaced by `full` (race list, staff races, staff payments labels, `staffPayGaps`' waitlist gap becomes "full")

`SentEmail::KINDS` keeps `team_waitlisted`, and the SPA keeps its label as "Waitlisted (old)", so any past rows still display. `ReminderSelector` keeps skipping full races; only its comment changes.

### 3. Super Bonus Pass (PR 3)

**Table `super_bonus_passes`:**

| Column | Type | Notes |
|---|---|---|
| `user_id` | FK users, not null | the holder |
| `race_id` | FK races, not null | |
| `granted_by_id` | FK users, nullable (`ON DELETE SET NULL`, so deleting a staff account keeps the history) | |
| `note` | text | optional reason, staff only |
| `team_id` | FK teams, nullable, `ON DELETE SET NULL` | the team it is reserved for or was used by |
| `reserved_at` | datetime | |
| `used_at` | datetime | set when the team finalizes |
| `revoked_at`, `revoked_by_id` | datetime, FK users | |
| timestamps | | |

Indexes on `(user_id, race_id)` and `team_id`, plus a unique partial index on `team_id WHERE used_at IS NULL AND revoked_at IS NULL AND team_id IS NOT NULL`, so a team holds at most one live reservation.

States: **available** (no team, not used, not revoked), **reserved** (team set, not used), **used**, **revoked**. Only an available or reserved pass can be revoked; a used pass is history. A reserved pass whose team already has an active payment can't be revoked (422 `pass_in_use_by_paid_team`), because the paid team would be stuck; staff can still finish that team with staff Pay. *(Builder-check call.)*

**When a pass is needed, reserved and used:**
- A pass is **needed** for an action when `RegistrationAccess` would refuse that action to the user without one: creating a team or paying while the race is full or closed, or editing after `registration_close`.
- The first time an action is allowed only because of a pass, the user's oldest available pass for that race is **reserved** for that team. Creating a team reserves for the new team. The reservation is taken under the race row lock, so two requests can't take one pass.
- Later actions on that team are allowed because it holds a reservation. The holder's other teams can't use it.
- In `Team#finalize`, under the race lock, a reserved pass on the team is marked **used** only if it is still needed at that moment (the race is full or registration has closed). If a place opened meanwhile and the race is open with places free, the reservation is released and the pass is available again. This applies the owner's "used only when needed" rule at the moment it counts. *(Builder-check call.)*
- A team that finishes while the race is open with places free never reserves a pass, so none is used. This is the owner's rule.
- If the team is deleted, the reservation is released (`team_id` nulled by the FK; also clear `reserved_at`) and the pass is available again.
- A pass-reserved team is still bound by `final_edits_close`: after it, the reservation gives nothing, and an unfinished team stays unfinished.
- If a used pass's team is later un-finalized (a refund and reopen), the pass stays used. Staff can grant another.

**Over the limit:** a pass-let-in team finalizing over `max_teams` is deliberate and sends no over-limit alert.

**Staff API** (operators and admins write; refunders read):
- `GET /api/v1/staff/users/:user_id/bonus_passes`: passes grouped by race, with state, team and who granted, reserved, used or revoked them.
- `POST /api/v1/staff/users/:user_id/bonus_passes` with `{ race_id, count (1-5), note }`.
- `DELETE /api/v1/staff/bonus_passes/:id` revokes.
- Ability: `can :manage, SuperBonusPass` for operators (admins have `:manage, :all`) and `can :read, SuperBonusPass` for refunders.

**Staff UI:**
- **Staff user page:** a "Super Bonus Passes" card. Per race (races whose `final_edits_close` hasn't passed, plus any race the user already holds passes for), show the counts by state, a Grant control (count plus optional note) and a Revoke button on each available or reserved pass, with the history underneath.
- **Staff team panel:** "Account holder has N Super Bonus Passes for this race", linking to the user page.

**Racer API:**
- `GET /api/v1/me` gains `bonus_passes: [{ race_id, available, reserved: [{ team_id, team_name }] }]`, for that user only.
- The team payload gains an `access` object from `RegistrationAccess`: `{ edit_team, add_racers, edit_racers, set_captain, edit_questions, pay }`. The SPA's `racerPermissions` reads it instead of `race.open_for_registration`, so the server and the page always agree.
- The races list stays public and per-user free (it is cached and polled). The SPA combines it with `me.bonus_passes`.

**Racer UI: the ticket.**

```
  ┌──────────────────────────────┐
  ◖  ★  SUPER BONUS PASS  × 2   ◗
  └──────────────────────────────┘
```

A ticket shape (rounded rectangle with semicircle notches on the short sides, a dashed tear line, star red on white, Oswald), shown:
- on the race tile on `/register`, when the user has available or reserved passes for that race. With a pass, a full or closed race keeps a "Start a team with your pass" button;
- on the team page header, when the team holds a reservation ("Super Bonus Pass in use") or the user has available passes for that race;
- on the new team page for that race.

Its `aria-label` is "2 Super Bonus Passes for this race". It must fit at 320px.

### Places that change (main at `ea779cc`)

- `app/models/race.rb`: `registration_status`, `accepts_new_teams_from?`, `full?` (unchanged), new `accepting_racers?`; waitlist methods removed.
- `app/models/team.rb`: `finalize`, `next_available_team_num`; `waitlist_position` removed.
- `app/models/ability.rb`: team `update`/`destroy` and person rules go through `RegistrationAccess`; new pass rules.
- `app/services/staff_team_permissions.rb` (`questions_open?`, `people_window?`), `app/validators/person_validator.rb:25`, `app/services/payments/charge_team.rb` (`payable_now?`, `waitlisted?`), `app/controllers/api/v1/teams_controller.rb:19`, `questions_controller.rb:12`, `captains_controller.rb`, `base_controller.rb:64`.
- `app/controllers/api/v1/registrations_controller.rb` and its views, `app/mailers/user_mailer.rb`, `app/services/reminder_selector.rb` (comment only).
- SPA: `features/teams/permissions.ts`, `features/payments/components/fee-card.tsx` and `staff-pay.ts`, `features/races/components/race-list.tsx` and `registration-intro.tsx`, `features/registrations/*`, `features/staff-races/*` (status badge, overview counts), `features/staff-payments` (status label), `features/questions/components/questions-card.tsx:430`, `features/teams/components/team-checklist.tsx:141`, `types/api.ts`, `locales/en.ts`.

## Deploy

- PR 1: the index migration is schema-only, built concurrently. It must not ship until the production duplicates check is clean. It fits the release phase.
- PR 2: no migration. The status value `waitlist` becomes `full` in API responses. The SPA and the server ship together, but an old SPA tab would show an unknown status until reloaded; map unknown statuses to "Closed" in the SPA.
- PR 3: a new table only. No backfill.
- None of these PRs should deploy within a week of a registration opening.

## Tests

Per CLAUDE.md: RSpec for every rule in `RegistrationAccess` (each row of the table, with Timecop at each boundary: open, full, `registration_close`, `final_edits_close`), the reservation and use rules (two teams racing for one pass; a delete releases it; finishing while open uses nothing), the concurrency specs above, and request specs for the staff pass API (status plus data changes; refunders 403 on write). Vitest for the ticket, the access-driven permissions and the Who's registered changes. Playwright with its own seeds: `test_seeds:full_race` (`tests/spa/full-race.spec.ts`) and `test_seeds:bonus_pass` (`tests/spa/bonus-pass.spec.ts`: grant on the staff page, then the holder registers a team in a full race and in a closed one, at 1280 and 320px), both added to `test_seeds:cleanup`.

## Left to the builder

- Exact ticket styling within the design tokens, and the exact copy wording (keep it in `en.ts`).
- How the staff user page's race list is ordered.
- Whether `RegistrationAccess` is memoized per request.
