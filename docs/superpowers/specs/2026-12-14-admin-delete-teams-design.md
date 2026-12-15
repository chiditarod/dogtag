# Admin multi-select team deletion (design)

Status: draft for owner approval (2026-12-14). Size: a project (API, SPA, seeds, specs).

## Intent

The owner creates test races in production (e.g. `/register/staff/races/11`) and needs to remove them. A race can only be deleted when it has no teams (`race_has_teams`), and a team can never be deleted once it has any payment history (`Team#deletable?`, `has_payments` 409), even for admins. So a test race with a refunded-and-reopened team can never go away.

Goal: an admin can permanently delete several teams of one race in one action, then delete the empty race with the existing race delete.

## Goals

- Admin-only, multi-select, all-or-nothing team deletion on the Who's registered page.
- Two confirmations (review dialog, then a typed phrase), re-checked by the server.
- A team with a completed payment that has not been refunded cannot be selected, and the server refuses it too.
- Every refusal names the team(s) and says what to do next.

## Non-goals and anti-goals

- No "test race" flag, column or label anywhere. Any race can be cleaned up; the admin decides.
- No change to the normal team-delete rule for racers and operators (`Team#deletable?`, `DELETE /api/v1/teams/:id`).
- No change to the race delete beyond what already works once the race has no teams.
- Classy fundraising teams are not removed (the owner does that by hand).
- Not a way to remove money records silently: a team holding an unrefunded real charge is never deletable here.

## Approaches considered

- A. One "delete race and everything in it" action: atomic and one place, but one click path to destroy a whole race, and it hides the per-team picture. Not chosen.
- B. Admin force-delete of selected teams, then the existing race delete (chosen by the owner): more steps, so safer; the race delete stays unchanged.
- C. A rake task: not an admin feature in the app. Not chosen.

## Design

### Who can use it (`Ability`)

New action `:force_destroy` on `Team` with no rule for operators, racers or refunders, so only `can :manage, :all` (admin) matches. Never authorize it with `:destroy` (same pattern as `:staff_update`).

### Which teams are blocked

A team is blocked while any of its active completed requirements has `payment_status` `paid` or `refunding` (`CompletedRequirement.with_payment_status`; never re-derive). Rows that are `refunded`, `not_refundable` (no Stripe charge, so nothing to refund) or reopened do not block. (Owner can overrule the `not_refundable` choice: it is my call, because blocking those would make such a team undeletable forever.)

One definition: `Team#unrefunded_payments` (the rows above), used by the registrations JSON, the endpoint and the specs. It reads every row with its status in one statement (review fix): separate `paid` and `refunding` queries could miss a payment whose refund failed between them.

### API

`POST /api/v1/staff/team_deletions` (`Api::V1::Staff::TeamDeletionsController`, route added in `config/routes.rb`)

Body: `race_id`, `team_ids` (array), `reviewed` (object of `team_id` to payment row count the admin saw), `confirmation` (string).

Order of checks, each with a stable `code` and a message that names the team:

1. `empty_selection`: "Pick at least one team."
2. `batch_too_large`: "You picked 60 teams; at most 50 can be deleted at once." (limit in one constant, `Teams::AdminDelete::LIMIT`).
3. `unknown_teams`: "Team 1999 isn't in <race name>; it may already have been deleted." (names every id not found or in another race; nothing is deleted).
4. `confirmation_mismatch`: "Type DELETE 3 TEAMS to confirm. You typed 'DELETE 2 TEAMS'." One team is `DELETE 1 TEAM`. Case and spacing ignored, canonical text posted (as `REFUND N`).
5. `teams_have_unrefunded_payments` (422): one line per unrefunded payment in `errors.team_ids` (a team with two such payments gets two lines; `blocked_teams` lists each team once, so lines and teams do not line up by index), for example: `Team 1340 "Cart Pushers" (#12) has an unrefunded $75 payment for Race Registration, paid Dec 8. Refund it on the Payments page first.` (a payment from another year adds it: `paid Dec 8, 2025`). A payment mid-refund says: `... is being refunded right now. Wait for the refund to finish, then try again.` Each blocked team carries its Payments link path (`status=all`, since the Paid filter leaves out refunding rows) in the response so the SPA can link it.
6. `selection_changed` (409): "Team 1340 "Cart Pushers" changed since you reviewed it (it had 1 payment, now 2). Review the selection again."
7. `try_again` (409, review fix): a deadlock or lock wait timeout against another request rolled everything back. "Another change to these teams was being saved at the same moment. Try again." The same request may be sent again.

If all pass, one transaction deletes, per team: `completed_requirements` (their `refund_batch_items` go with them), sent-email rows for the team, then `team.destroy!` (people, buddy picks, bonus-pass link already handled by the model; a reserved pass is released). Returns 200 with `{ deleted: [{ id, name }] }`.

Audit: one `Rails.logger.info` line per deleted team with the admin's user id, race id, team id, name and `classy_id`, and each deleted payment's id, requirement id, charge id, amount, refund time, `stripe_refund_id` and reopen time (review fix: the rows are gone, so the log is what reconciles Stripe and Classy).

### SPA (`features/registrations`, wide page)

- Admin only (`can_force_destroy` on the registrations payload; the server is the gate). A `Select teams` button switches the table to select mode, with a checkbox per row and select all on the page.
- Rows carry `unrefunded_payments` (staff object, preloaded: `spec/requests/api/v1/query_count_spec.rb` must not gain per-row queries). A blocked row's checkbox is disabled with visible text, linked by `aria-describedby`: `Paid $75, refund first` and a link to `/staff/payments?race_id=&team_id=&status=all`. Select all skips blocked rows and says how many it skipped. Past the cap (`viewer.delete_limit`) the bar says how many to untick and disables Delete selected. A ticked team that becomes blocked or leaves the data is unticked for good.
- Dialog 1 lists every selected team with number, finalized state, racers and payments; dialog 2 asks for `DELETE N TEAMS` (`DELETE 1 TEAM`). API errors show in the dialog using the server's text (`ApiError.code` for logic, never the sentence). Only `try_again` and `confirmation_mismatch` may be sent again from the dialog; a failure with no answer may have deleted the teams, so it says so and the admin checks the refreshed list. Copy in `en.ts` under `registrations.*`; the pending-refund and cap numbers come from the API, never hardcoded.
- After success the registrations query and `['races']` are invalidated; the race page then lets the admin delete the empty race.
- Works at 320px with no horizontal scroll; dark-mode tokens only.

### Tests

- RSpec: request spec (admin deletes; operator, racer, refunder get 403; each refusal above with its message and code; all-or-nothing on a blocked team; reviewed-count mismatch; other-race ids), model spec for `Team#unrefunded_payments`, query-count spec for the registrations list.
- Vitest: select mode, disabled blocked rows with reason, both dialogs, server-error display.
- Playwright: `test_seeds:admin_delete_teams` (unique `TEST_UNIQUE_ID`, `@example.com` emails, added to `test_seeds:cleanup`) and `tests/spa/admin-delete-teams.spec.ts` (1280px and 320px). The PR states whether the e2e spec was actually run.

### Delivery

Branch from `main`, PR to `chiditarod/dogtag`, never merged by Claude. No Gemfile, initializer or config changes. No migration. PR body notes: take `heroku pg:backups:capture --app dogtag` before first use; the deletion is permanent.

## Left to the builder

Exact copy wording (within the messages above), dialog layout, the select-all behavior on later pages, the limit value if 50 proves wrong.
