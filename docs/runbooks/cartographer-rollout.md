# Cartographer Production Rollout Runbook

Checklist for shipping the converged Cartographer stack (PRs `#469`–`#478`) to production (`dogtag`).

> Never run `e2e:staging` or `staging:seed` against production. Confirm every step on `dogtag-staging` before touching `dogtag`.

## 1. Pre-Deploy Verification
- Confirm all 10 PRs (`#469`–`#478`) are **9/9 CI green** and approved.
- Confirm `dogtag-staging` passed:
  - `heroku run -a dogtag-staging "bin/rails db:migrate:status"` (zero pending migrations)
  - `npm run e2e:staging:maps -- --reporter=list` (live Google Geocoding, Distance Matrix, Static Maps, Route PDF)
  - Manual walkthrough of route plans, custom routes, print logos, team assignment board, auto-assign warnings, bib auto-fill, and all 3 PDF exports.
- Capture a production Postgres backup before migrating:
  ```bash
  heroku pg:backups:capture -a dogtag
  ```

## 2. Heroku Config Vars (`dogtag`)
- Set **`GOOGLE_API_KEY`** with **Geocoding API**, **Distance Matrix API**, **Maps Static API**, and **Street View Static API** enabled and billing active. Street View is checked through the Street View Metadata endpoint first; that pre-check is free and avoids billing for locations with no imagery (those are cached as "unavailable" and not requested again until the coordinates change). Use **API restrictions** only — do **not** apply browser HTTP-referrer restrictions (these are server-side requests), and only add IP restrictions if a Heroku static-IP add-on is configured.
- Confirm **`MOCK_MAP` is unset** in production (production hard-ignores it regardless).
- Confirm existing `REDIS_URL`, `SIDEKIQ_USER`, `SIDEKIQ_PASS`, and `MALLOC_ARENA_MAX=2` are configured.

## 3. Deploy & Migrations
- Deploy merged `main` to `dogtag`.
- Note on migration ordering (if deploying without Heroku `release` phase):
  - `teams.bib_number` is guarded with `has_attribute?(:bib_number)` in `Team#next_available_team_num`, so pre-migration dynos keep finalizing teams between push and migrate.
  - Run `heroku run -a dogtag "bin/rails db:migrate"` immediately after push, then `heroku restart -a dogtag`.
  - Verify `cartographer_route_plans.checkin_card_content` has `column_default = NULL`, `cartographer_race_logos` exists, and the concurrent unique bib index is valid (`indisvalid = t`):
    ```bash
    heroku pg:psql -a dogtag -c "\d cartographer_race_logos"
    heroku pg:psql -a dogtag -c "\d cartographer_location_images"
    heroku pg:psql -a dogtag -c "SELECT column_default FROM information_schema.columns WHERE table_name='cartographer_route_plans' AND column_name='checkin_card_content';"
    heroku pg:psql -a dogtag -c "SELECT indexrelid::regclass, indisvalid FROM pg_index WHERE indexrelid = 'index_teams_on_race_id_and_bib_number'::regclass;"
    ```

## 4. Roles & Permissions
- `:admin` users automatically inherit `can :manage, :cartographer`.
- Grant `:cartographer` explicitly to route-planning volunteers via `/register/staff/users`.
- `:cartographer`-only users cannot access other staff surfaces (`/staff/races`, `/staff/users`, `/staff/payments`, `/staff/emails`, or `/sidekiq`).
- Upload the race default print image via `/register/staff/races/:id` (**Print image** card) or `/register/staff/cartographer/plans/:id`.

## 5. Importing Standalone Cartographer Data (Optional)
Dogtag remains the sole source of truth for races, teams, and racers — never import teams from standalone Cartographer.

1. **In Dogtag** (locally or via `heroku run`), print the standalone export script:
   ```bash
   bundle exec rake cartographer:export_standalone_script > /tmp/export.rb
   ```
2. **In the standalone Cartographer app**, run that script to produce the JSON dump:
   ```bash
   bundle exec rails runner /tmp/export.rb > /tmp/cartographer_export.json
   ```
3. **Pipe the JSON into Dogtag** for a **dry run** first (rolls back inside a transaction; `cartographer:import[-]` reads from `$stdin` so Heroku dynos do not need local file access):
   ```bash
   heroku run -a dogtag --no-tty 'bundle exec rake "cartographer:import[-]" RACE_ID=<id>' < /tmp/cartographer_export.json
   ```
   (Locally, you may pass the file path directly: `bundle exec rake "cartographer:import[/tmp/cartographer_export.json]" RACE_ID=<id>`.)
4. Inspect created/skipped counts, then apply:
   ```bash
   heroku run -a dogtag --no-tty 'bundle exec rake "cartographer:import[-]" RACE_ID=<id> APPLY=1' < /tmp/cartographer_export.json
   ```

## 6. Post-Deploy Smoke Check
- Check dynos and logs:
  ```bash
  heroku ps -a dogtag
  heroku logs -n 100 -a dogtag
  ```
- Confirm Sidekiq queue weights match `[important, 4], [default, 2], [cartographer, 1]` (`config/sidekiq.yml` — weighted random polling, not strict priority, so avoid running heavy Cartographer jobs during active registration openings).
- Confirm `Workers::Cartographer::PruneExports` is registered in Sidekiq Cron (`config/schedule.yml`) and enforces the 4-hour TTL and 100 MB storage cap.
- Sign in as a `:cartographer` user on `/register/staff/cartographer`, confirm `/api/v1/staff/cartographer/stats` returns 200, and confirm a non-cartographer `:operator` receives 403.
- Generate one Route PDF, one Timecard PDF, and one Check-in Card PDF and verify the uploaded race print image renders cleanly.
- Location images (`cartographer_location_images`) keep their own dedicated 50 MB LRU cap (`Cartographer::LocationImage::MAX_TOTAL_BYTES`), evicting least-recently-fetched bytes. That table is exempt from `Workers::Cartographer::PruneExports` and from `Cartographer::Export`'s 4-hour TTL and 100 MB cap, so pruning exports never deletes a cached location image.
- Smoke-check the Location Detail previews: on `/register/staff/cartographer`, open a geocoded location and confirm the **Area Map** (Static Maps) and **Street View** previews render side by side, that **Refresh** re-fetches them, and that a location with no Street View imagery shows the unavailable state without an error. Confirm the new rows with `heroku pg:psql -a dogtag -c "SELECT kind, status, count(*), sum(byte_size) FROM cartographer_location_images GROUP BY 1, 2;"`.
