# Redact racers' personal details from logs (#465)

## Intent
Production logs, shipped to Better Stack, carry racers' names, emails, phones, handles and free-text answers in clear. A log compromise would be a privacy violation. Stop writing them.

## Goals
- Request parameter logging masks personal fields.
- `lib/classy_user.rb` logs `user.id` (and `classy_id`) instead of the email, including in the `TransientError` message (it reaches Sidekiq's retry set and Rollbar).
- Specs prove both.

## Non-goals
- Purging old log lines (they age out with Better Stack retention).
- Scrubbing at the Better Stack drain.
- Hashing emails for logs (still personal data, easy to reverse).
- Logging any token column (`persistence_token` etc. are credentials).

## Constraints
- `config/initializers` change needs owner OK (given 2026-12-17); call it out in the PR body.
- No uid column exists; "uid" means `users.id`.
- `:email` is a partial match and also masks `stripe_email` and similar keys, in logs and Rollbar. Accepted.

## Approaches
1. **Filter parameters plus fix the log lines (chosen).** Fixes the source, covers Rollbar.
2. Hash identifiers in logs: still personal data.
3. Filter at the drain: leaves data in Heroku's buffer and Rollbar.

## Design
1. Add `:email, :phone, :first_name, :last_name, :instagram, :tiktok, :other_buddies, :answers` to `filter_parameters`.
2. In `lib/classy_user.rb`, replace each `email: #{user.email}` log and error message with `user_id=#{user.id}` (plus `classy_id` where known). Classy calls still send the email.
3. Request spec: capture the log for a people create and assert email, phone and names are absent. `classy_user` spec: assert log lines and the `TransientError` message contain no email.

## Left to the builder
Exact log wording; how to capture the log in specs.
