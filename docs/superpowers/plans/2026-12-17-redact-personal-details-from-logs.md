# Redact Personal Details From Logs Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Stop writing racers' names, emails, phones, handles and free-text answers to logs (#465).

**Architecture:** Mask personal request parameters through Rails `filter_parameters`, and log `user.id` (never the email) in `ClassyUser`. Each change gets a spec that captures the log output.

**Tech Stack:** Rails 8, RSpec request specs, WebMock.

**Spec:** `docs/superpowers/specs/2026-12-17-redact-personal-details-from-logs-design.md`

## Global Constraints

- "uid" means `users.id`; never log `persistence_token`, `single_access_token` or `perishable_token`.
- Classy API calls still send the email; only logging changes.
- `config/initializers` change is owner-approved (2026-12-17); call it out in the PR body.
- Double-quoted strings, blank line at end of file, `instance_double` not `double`.
- Branch `fix/redact-personal-details-from-logs` (already created); PR against `chiditarod/dogtag`; never merge.
- Commit messages end with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`; PR body ends with `🤖 Generated with [Claude Code](https://claude.com/claude-code)`.

## Review Focus

- `POST /api/v1/session` params: `email` masked, password still masked.
- `PATCH /api/v1/me` and sign-up (`POST /api/v1/users`) params masked.
- `PUT /api/v1/teams/:id/questions` `answers` and `other_buddies` masked.
- The `TransientError` message (Sidekiq retry set, Rollbar) carries no email.
- Rollbar still receives a request without the masked values (nothing breaks when keys are filtered).

---

### Task 1: ClassyUser logs ids, not emails

**Files:**
- Modify: `lib/classy_user.rb:51,69,74,76,80,83`
- Test: `spec/lib/classy_user_spec.rb`

**Interfaces:**
- Produces: log lines of the form `... for user_id=<user.id>`; `TransientError` message `error: could not find classy member for user_id=<user.id>`.

- [ ] **Step 1: Write the failing test.** In the existing context "when the email is already a classy member and supporter, and the cache has no record" add `it "never logs the user's email"`: swap `Rails.logger` for `ActiveSupport::Logger.new(io = StringIO.new)` (restore in `ensure`), run the lookup-by-email path (stub as in "looks up the member by email when the cache misses"), assert `io.string` does not include `user.email` and does include `"user_id=#{user.id}"`. Add `it "keeps the email out of the TransientError message"` using the 404 path: `raise_error(TransientError) { |e| expect(e.message).not_to include(user.email) }`.
- [ ] **Step 2: Run** `bundle exec rspec spec/lib/classy_user_spec.rb` — Expected: the two new examples FAIL.
- [ ] **Step 3: Edit `lib/classy_user.rb`**: in each of the six messages replace `email: #{user.email}` with `user_id=#{user.id}` (line 74 keeps its "looking up member by email" wording without the address; line 76 becomes `error: could not find classy member for user_id=#{user.id}`). Leave the Classy calls and the `ClassyCacheOrgMember.where(email:)` query untouched.
- [ ] **Step 4: Run** `bundle exec rspec spec/lib/classy_user_spec.rb` — Expected: all PASS.
- [ ] **Step 5: Commit** `lib/classy_user.rb` and the spec: "Classy: log user ids, not email addresses".

### Task 2: Filter personal request parameters

**Files:**
- Modify: `config/initializers/filter_parameter_logging.rb`
- Test: `spec/requests/api/v1/people_spec.rb`, `spec/requests/api/v1/sessions_spec.rb`, `spec/requests/api/v1/questions_spec.rb`

**Interfaces:**
- Produces: `Rails.application.config.filter_parameters` additionally contains `:email, :phone, :first_name, :last_name, :instagram, :tiktok, :other_buddies, :answers`.

- [ ] **Step 1: Write the failing tests.** Add a shared helper in `spec/support/log_capture.rb` (new file): `capture_log { ... }` that sets `Rails.logger` and `ActionController::Base.logger` to one `ActiveSupport::Logger` on a `StringIO`, yields, restores both in `ensure`, and returns the string. Then:
  - people_spec: `it "keeps the racer's personal details out of the log"` posts `person_params` and asserts the captured log includes `"Parameters:"` and none of `ada@example.com`, `312-555-0144`/`(312) 555-0144`, `Ada`, `Lovelace`, `@ada`.
  - sessions_spec: a login post's log omits the email and the password.
  - questions_spec: a PUT with `other_buddies: "Zed and the Zebras"` and an `answers` value leaves both out of the log.
- [ ] **Step 2: Run** `bundle exec rspec spec/requests/api/v1/people_spec.rb spec/requests/api/v1/sessions_spec.rb spec/requests/api/v1/questions_spec.rb` — Expected: the new examples FAIL.
- [ ] **Step 3: Add the eight symbols to `filter_parameters`** in `config/initializers/filter_parameter_logging.rb` (keep the existing list).
- [ ] **Step 4: Run** the three files again, then `bundle exec rspec` — Expected: all PASS. Fix any spec that read a now-filtered value out of a log or `inspect`.
- [ ] **Step 5: Lint** `bundle exec rubocop lib/classy_user.rb config/initializers spec/support/log_capture.rb`; fix offenses in files you touched.
- [ ] **Step 6: Commit** the initializer, helper and specs: "Filter personal fields from request parameter logs".
- [ ] **Step 7: Update `CLAUDE.md`**: under "Other Quirks" add one line: personal fields are in `filter_parameters` and `ClassyUser` logs `user.id`, never emails; new personal params need adding to the filter. Commit with the PR.
- [ ] **Step 8: Push the branch to `origin` and open the PR** with `gh pr create --repo chiditarod/dogtag`, body noting the `config/initializers` change, that `:email` also masks `stripe_email`, and that old lines age out of Better Stack (`Fixes #465`).
