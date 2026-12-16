# Stripe charge-safety rollout (#434, #435)

Prepared 2026-12-14. Nothing here has been run against production. Steps marked **OWNER** need the owner at the time; **CLAUDE** steps Claude can do; **BOTH** need both.

**Status:** HOLD. Do not merge or deploy #434 or #435 until the registration opening push is done and the gate in Phase 2 passes.

## What ships

- #434 (fix/stripe-timeouts-second-payment, ea00fb3b): ChargeAttempt table and replay, Stripe client timeouts (open 5 s, read 10 s, one network retry), Unicorn worker timeout 15 s to 25 s, Team#deletable? guard, and a migration (create_charge_attempts).
- #435 (refactor/stripe-gateway, 6b16c1f3, stacked on #434): every Stripe call goes through Payments::StripeGateway, plus expand: ["refunds"] on charge retrieve. No Gemfile, config or migration change.
- Follow-ups not built yet: a sweep for old charge attempts, racer wording that says paying again is safe, and a guard against deleting a fee that has attempt rows.

## Why it waits

- #434 changes the timeout of every web request, adds a migration and rewrites the payment path. None of that should land in the hours when the most racers pay at once.
- The existing scaling runbook already says: no deploy from the day before an opening until the rush is over. The release phase (db:migrate) also takes a database connection.

## Risk while it waits

- The bug #434 fixes stays live: a worker killed at 15 s after Stripe charged a card records nothing, and the racer's next Pay can charge again. The app alerts on a Stripe error it sees, but a killed worker cannot alert.
- Phase 0 lists how to spot and settle those cases by hand during the opening.

The same checklist, with progress that is saved, is the Claude artifact "Stripe charge-safety rollout".

## Phase 0. Hold (Now, until the opening push is done)

Keep production on the current payment code. Nothing in this phase changes production.

- [ ] **OWNER** Confirm the date and time of the registration opening push, and enter it in the Dates box.
  The 2026-12-06 to 2026-12-09 deploy freeze in the other runbooks was set for an earlier date. If the opening moved, the freeze moves with it.
- [ ] **OWNER** Keep #434 and #435 unmerged until Phase 3.
  Any deploy of main ships everything merged to it. Leaving them open keeps an urgent unrelated fix from carrying the payment change along. Claude rebases both on request.
- [ ] **OWNER** Check that Heroku does not auto-deploy main to dogtag.
  Heroku dashboard, app dogtag, Deploy tab, Automatic deploys. Not verified; the runbooks describe manual pushes only. If it is on, turn it off now.
- [ ] **OWNER** Before the opening, find where to watch: Rollbar, Stripe Dashboard (live mode) payments list, and the staff Payments page open in separate tabs.
  These are the alerts that already exist on main: "Charge outcome unknown", "Charged but not recorded", "Duplicate charge".
- [ ] **BOTH** During and after the opening, reconcile: every successful live charge in Stripe has a matching paid row on the staff Payments page.
  A charge in Stripe with no matching row is an unrecorded charge. Match on the charge's metadata (team_id, requirement_id) and amount. Do not ask the racer to pay again: on the current code that charges a second time. The owner decides how to settle it: refund it in the Stripe Dashboard, or have Claude record it from a production console. Refund only after confirming the racer has no recorded payment for that fee.
- [ ] **OWNER** Prepare a short reply for a racer who says they were charged but the fee shows unpaid, or charged twice.
  Say that staff will check Stripe and fix it, and ask them not to pay again until told.

## Phase 1. Finish and soak (During the hold; staging only)

All of this can happen before the gate. Production is untouched. Staging (dogtag-staging, Stripe test keys) may be deployed at any time.

- [ ] **CLAUDE** Build the follow-ups as one PR stacked on #434: a sweep for charge attempts older than about 10 minutes (config/schedule.yml), racer wording that paying again is safe, and a guard against deleting a fee that has attempt rows.
  The sweep settles an attempt it can find at Stripe and sends a Rollbar alert for one it cannot. Needs the owner's OK on the wording of the racer message.
- [ ] **CLAUDE** Rebase #434, the follow-up PR and #435 on latest main; run full rspec, rubocop and brakeman on a throwaway database; update each PR description.
- [ ] **BOTH** Measure real Stripe latency from the opening: how long live charge calls took (p50, p95, max) in Sumo Logic or Rollbar timings.
  The timeouts (5 s connect, 10 s read, one retry, Unicorn 25 s) are a judgement call, not measured against production. If charges often take over 8 s, revisit before the gate.
- [ ] **BOTH** Deploy the combined build (#435 branch contains #434) to dogtag-staging, migrate, restart.
  ```bash
  git push staging <branch>:main
  heroku run -a dogtag-staging "bin/rails db:migrate:status" | tail -5
  heroku restart -a dogtag-staging
  ```
- [ ] **OWNER** Run the staging e2e suite against that build. It includes the refunds spec, which exercises the gateway refund path.
  Claude does not run this one.
  ```bash
  E2E_CHECK_EMAIL=1 E2E_CHECK_CLASSY=1 npm run e2e:staging
  ```
- [ ] **BOTH** Staging by hand with the Stripe test cards: a declined card clears the attempt and a retry with a good card works; two different fees on one team charge separately; pay, refund, reopen, pay again records a new charge.
  ```bash
  heroku run -a dogtag-staging "bin/rails runner 'puts ChargeAttempt.count'"   # expect 0 after the checks
  ```
- [ ] **CLAUDE** Run the create_charge_attempts migration against a copy of a production dump and confirm it adds an empty table with its keys and nothing else.
  Restore into dogtag_staging_copy as described in CLAUDE.md; never against a shared development database.
- [ ] **OWNER** Review and approve the final PRs. Claude never merges.

## Phase 2. Gate (The day you choose to ship)

Every box must be checked before anything merges. The owner says go.

- [ ] **OWNER** The opening push is over: traffic is back to normal in Heroku Metrics and web is scaled back per the scaling runbook, section 5.
- [ ] **OWNER** No registration opening, registration deadline or final_edits_close in the next 72 hours.
  Check the Races page in staff. CLAUDE.md asks for deploys at low traffic and well before an opening.
- [ ] **OWNER** Not inside any deploy freeze.
- [ ] **OWNER** Rollbar has no open Stripe or payment items, and Phase 0 reconciliation is settled.
- [ ] **BOTH** Phase 1 is complete: CI is green on every PR, staging e2e passed, staging checks done.
- [ ] **OWNER** Pick a quiet hour (early morning Central) and say go, with the date and time in the Dates box.

## Phase 3. Ship #434 to production (At the chosen hour)

#434 and its follow-up PR first. #435 waits for Phase 6.

- [ ] **OWNER** Merge #434, then the follow-up PR, into main.
- [ ] **OWNER** Capture a database backup and note the current release number (the rollback target).
  ```bash
  heroku pg:backups:capture --app dogtag
  heroku releases -a dogtag | head -3
  ```
- [ ] **OWNER** Check the live Stripe keys without printing them.
  ```bash
  heroku config:get STRIPE_SECRET_KEY -a dogtag | cut -c1-8   # sk_live_
  heroku config:get STRIPE_PUBLISHABLE_KEY -a dogtag | cut -c1-8   # pk_live_
  ```
- [ ] **OWNER** Deploy. Do not change dyno counts or types in the same sitting.
  The Procfile release phase runs db:migrate before the new dynos start. Confirm it ran in the release output. If production is not on the release phase yet, run the next step by hand straight away.
  ```bash
  git fetch upstream
  git push heroku upstream/main:main
  ```
- [ ] **OWNER** Only if the release phase did not migrate: migrate, then restart.
  A dyno that booted before the migration treats the new table as missing and skips attempt rows, so payments would run without protection. Restart even when the release phase ran, to be safe.
  ```bash
  heroku run -a dogtag "bin/rails db:migrate"
  heroku restart -a dogtag
  ```
- [ ] **BOTH** Smoke test: /register loads, the race list loads, the Sidekiq page loads, no new Rollbar errors, and the new settings are live.
  ```bash
  heroku run -a dogtag "bin/rails runner 'puts ChargeAttempt.count, Stripe.open_timeout, Stripe.read_timeout'"   # 0, 5, 10
  ```
- [ ] **OWNER** Live check with a real card: pay a low-price fee on a test race, confirm the payment is recorded and ChargeAttempt.count is 0 again.
  A live charge needs the owner at the time. Keep the charge until Phase 6 so the refund exercises the gateway, or refund it now on the staff Payments page.

## Phase 4. Watch (First 48 hours after the deploy)

What to look at, and what each finding means.

- [ ] **OWNER** Rollbar: look for "Stripe replayed a server error", "Dropped an unsettled charge attempt", "was refunded at Stripe before it was recorded", and "Charge outcome unknown".
  Each message names the team, fee and charge key. Check Stripe for that charge before doing anything else.
- [ ] **BOTH** Stuck attempts: any row older than 10 minutes is a charge that may not be recorded.
  Look the key up in Stripe. If it charged, ask the racer to press Pay on that fee (the replay records the first charge). If it did not, the sweep or a manual delete clears it.
  ```bash
  heroku run -a dogtag "bin/rails runner 'puts ChargeAttempt.where(%q(created_at < ?), 10.minutes.ago).pluck(:id, :team_id, :requirement_id, :idempotency_key)'"
  ```
- [ ] **OWNER** Router timeouts: H12 should stay rare now that workers may run to 25 s (Heroku cuts requests at 30 s).
  ```bash
  heroku logs --tail -a dogtag | grep -E 'code=(H1[0-9]|R1[0-5])'
  ```
- [ ] **OWNER** Stripe Dashboard, Developers, Logs: no run of idempotency errors, and no spike of 4xx or 5xx on charges.
- [ ] **BOTH** Next day: every successful live charge in Stripe has a paid row on the staff Payments page, and ChargeAttempt.count is 0 or explained.

## Phase 5. Roll back (Only if a trigger fires)

Triggers: payments failing for racers who should succeed, idempotency errors on a retry, an H12 spike, or any charge a racer paid that the app cannot record.

- [ ] **OWNER** Before rolling back, list every ChargeAttempt row and settle each at Stripe (record, or refund).
  The old code never reads these rows, so an unsettled one would never be recorded after the rollback.
  ```bash
  heroku run -a dogtag "bin/rails runner 'puts ChargeAttempt.all.pluck(:id, :team_id, :requirement_id, :idempotency_key, :created_at)'"
  ```
- [ ] **OWNER** Roll back the release.
  The charge_attempts table stays and is harmless. Do not run db:rollback unless the table is empty; it would drop any rows in it.
  ```bash
  heroku rollback -a dogtag
  ```
- [ ] **BOTH** Go back to the Phase 0 watch, write down what happened, and tell Claude so the fix is made before trying again.

## Phase 6. Ship #435 to production (At least 24 hours after #434, clean)

The gateway refactor. No migration, no config change.

- [ ] **OWNER** Phase 4 stayed clean for a full day, and #435 is rebased with green CI.
  Claude rebases #435 after #434 merges; it should then show only its own commits.
- [ ] **OWNER** Merge #435 and deploy (staging first).
  ```bash
  git push staging upstream/main:main
  git push heroku upstream/main:main
  ```
- [ ] **BOTH** Smoke test as in Phase 3, then refund the Phase 3 live charge on the staff Payments page. The refund goes through the gateway and records Stripe's refund id and time.
  If the refund row shows a refund id and the racer's fee card shows Refunded, the live refund path works.
- [ ] **OWNER** Watch Rollbar and the Payments page for a day. Roll back with heroku rollback -a dogtag if refunds or payments fail.

## Phase 7. After (Once both are live and quiet)

Close out and set up the next step, the stripe gem upgrade.

- [ ] **CLAUDE** Update CLAUDE.md and the runbooks with what was learned, and remove the worktrees for the merged branches.
- [ ] **OWNER** Decide when the stripe gem upgrade (issue #387) happens. Not during registration season.
  It needs the owner's OK for the Gemfile. Before it, check the live account's API version in the Stripe Dashboard (Developers) and decide whether to pin one; verify the card: to source: change against Stripe test mode.
- [ ] **OWNER** Close the Dependabot stripe 18 and stripe-ruby-mock 2.5 PRs only when the upgrade lands (CLAUDE.md, Technical Debt).

## Not verified

- Whether Heroku auto-deploys main to dogtag (Phase 0, item 3).
- Whether production already runs the Procfile release phase. CLAUDE.md says production was not yet switched; the scaling runbook says the release phase takes a connection on every deploy.
- That the 5 s, 10 s and 25 s timeouts suit real Stripe latency. They are a judgement call, not measured.
- The lost-answer and replay paths against real Stripe. They are covered by specs (WebMock over the real stripe 1.58 client and an in-memory gateway), not by a live fault test.
- The owner's real opening date. This plan avoids hard-coding one.
- The staging e2e suite and a Heroku build for these PRs. The PR descriptions say they were not run.
