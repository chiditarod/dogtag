# Registration season scaling runbook (manual)

Owner decision, 2026-12-12: during registration season `web` and `worker` run on **Standard-1X**, and web is scaled **by hand** with this runbook. The automatic reconciler is deferred, not rejected (design in `docs/research/2026-12-10-launch-burst-scaling.md`, sections 6 and 7). Background, numbers and sources are in that doc.

**Production changes need the owner's confirmation at the time.** Every command below is written against `dogtag-staging`. Run the same command with `-a dogtag` only when the owner says go, right then. Read-only commands (`ps`, `pg:info`, `redis:info`, `logs`) are safe on either app.

Anything marked **verify on staging** has not been tried on our apps.

## Why Standard for the season

- Basic allows one dyno per process type, and an app on Basic must use the same dyno type for every process. Scaling web out means moving both `web` and `worker` off Basic.
- A dyno type change restarts those dynos, and Basic has no preboot, so each Basic↔Standard move is a short outage. Moving once at the start of the season and once at the end keeps restarts away from openings.
- On Standard, changing the **number** of web dynos adds or stops dynos without restarting the running ones.

Cost: Standard-1X costs more than Basic and is billed per second, so an extra web dyno for a window costs little; one left running is billed for the whole month.

## 1. Season start: move to Standard

When: at least a day before the season's first registration opening, at a quiet hour, outside a deploy and outside the 2026-12-06 to 2026-12-09 freeze. Not on the day of an opening.

```bash
heroku ps -a dogtag-staging                                   # current formation
heroku ps:type web=standard-1x worker=standard-1x -a dogtag-staging
heroku ps -a dogtag-staging                                   # both up, both Standard-1X
```

- Verify on staging: that this one call moves both process types off Basic (Heroku refuses mixed types on Basic). The CLI also accepts a single size for every process type (`heroku ps:type standard-1x`). If the two-type form is refused, use that.
- Verify on staging: how long the site is down during the restart, and whether `heroku features -a dogtag-staging` shows `preboot` enabled. Heroku advises against preboot with Essential Postgres or Mini Redis, and preboot doubles web connections for 4–6 minutes on each restart (section 2 below).
- Then smoke test: `/register` loads, log in, open a team page, check `/sidekiq` (admin) shows the worker.
- Production: the same `ps:type` command with `-a dogtag`, **owner confirms at the time**.

## 2. Connection budget (check before adding web dynos)

Postgres `essential-0` and Redis `mini` each allow **20 connections** (measured on both apps on 2026-12-10). Each Unicorn process uses one of each; Sidekiq uses up to its concurrency in each, plus its own internal Redis connections.

```
Postgres: web_dynos × WEB_CONCURRENCY + Sidekiq concurrency + ~2 (release phase, heroku run, pg:info) ≤ 20
Redis:    web_dynos × WEB_CONCURRENCY + Sidekiq concurrency + ~3 internal (up to 10) + ~1 (/sidekiq) ≤ 20
```

Read the inputs, don't assume them:

```bash
heroku config:get WEB_CONCURRENCY -a dogtag-staging   # blank means config/unicorn.rb's default of 3
heroku pg:info -a dogtag-staging                      # plan, connections in use / limit
heroku redis:info -a dogtag-staging                   # plan, connection limit
```

Sidekiq concurrency is in `config/sidekiq.yml`: 5 on production, 3 on staging.

Estimates for production (`WEB_CONCURRENCY` 3, Sidekiq 5; not measured under load):

| Web dynos | Postgres | Redis (approx.) | |
|---|---|---|---|
| 1 | 10 / 20 | 11 / 20 | season baseline |
| 2 | 13 / 20 | 14 / 20 | fine on current plans |
| 3 | 16 / 20 | 17 / 20 | fine, little headroom |
| 4 | 19 / 20 | 20 / 20 | **at the limit**: needs Postgres essential-2 and Redis premium-0 first |

- If preboot is on, a restart or deploy doubles the web term for 4–6 minutes, so 2 web dynos briefly look like 4.
- The `Procfile` release phase (`db:migrate`) takes a connection during every deploy. Don't deploy during an opening.
- More than 3 web dynos needs a data plan upgrade **days before** (owner decision; see the research doc, sections 2.10 and 7.7). When Postgres runs out, requests return 500. When Redis runs out, enqueues fail, which breaks sign-up emails and finalization jobs.
- **Cartographer queue & optional worker:** Cartographer background jobs (geocoding, leg/route generation, ranking, PDF exports) share the `worker` dyno on queue `cartographer` (`[important, 4], [default, 2], [cartographer, 1]` in `config/sidekiq.yml`), with hourly `cartographer_prune_exports` cron keeping combined binary storage under 100 MB. Sidekiq queue weights are **weighted random, not strict priority**, so avoid running heavy Cartographer jobs (leg/route generation, ranking, batch PDFs) during active registration openings. If a dedicated `cartographer_worker` dyno (`-c 1`) is ever added later, budget an extra **+1 Postgres connection** and **+~4 Redis connections** (1 thread plus ~3 internal Sidekiq connections).

## 3. Before each opening: add web dynos

When: 30–60 minutes before `registration_open`, after the connection check above.

```bash
heroku ps:scale web=2 -a dogtag-staging        # quantity only; the type stays Standard-1X
heroku ps -a dogtag-staging                    # wait until every web dyno is "up"
```

- How many: the research doc's estimate is 2 web dynos for about 300 open tabs and 4 (needs bigger data plans) for about 1,000. These are estimates, not load-tested. Without a staging load test, 2 is the default.
- Verify on staging: Rails boot time after a scale-up (estimated 10–20 s, unmeasured).
- Warm up: load `/register` and `/api/v1/races` a few times.
- Production: same with `-a dogtag`, **owner confirms at the time**.

## 4. During the opening: what to watch

- **Rollbar:** new errors, and the over-limit warning ("Race N is over its team limit by K"), which means two teams took the last place at once (research doc 4.7).
- **Router and dyno errors:**
  ```bash
  heroku logs --tail -a dogtag-staging | grep -E 'code=(H1[0-9]|R1[0-5])'
  ```
  - H12: a request took over 30 s (requests are queuing; add a web dyno if the budget allows).
  - H10 / H13: dynos crashing or closing connections.
  - R14 / R15: memory over quota. The worker has had this before; check `MALLOC_ARENA_MAX=2` is still set.
- **Heroku Metrics** in the dashboard: response time, throughput, memory, errors.
- **Connections:** `heroku pg:info` (in use / limit), log lines with `too many connections` or Redis `max number of clients`.
- **Sidekiq:** `/sidekiq` (admin only): queue latency and retries.
- **Payments:** Rollbar for "Charge outcome unknown" and "Duplicate charge" alerts (each needs a manual check at Stripe), plus card and Stripe errors; the staff Payments page.

If something is saturated and the connection budget allows it, add one web dyno at a time with `ps:scale` (owner confirms on production).

## 5. After each opening: scale web back

When: once the rush is over (requests per minute back near normal in Heroku Metrics), usually 1–2 hours after the opening.

```bash
heroku ps:scale web=1 -a dogtag-staging
heroku ps -a dogtag-staging
```

Leave both process types on Standard-1X until the season ends. A forgotten extra web dyno is billed for the whole month, so check `heroku ps -a dogtag` the next day.

## 6. Season end: back to Basic

When: after the season's last `final_edits_close`, with no opening in the next few weeks, at a quiet hour.

```bash
heroku ps:scale web=1 worker=1 -a dogtag-staging
heroku ps:type web=basic worker=basic -a dogtag-staging   # restarts both dynos; no preboot on Basic
heroku ps -a dogtag-staging
```

Production: same with `-a dogtag`, **owner confirms at the time**. If the data plans were upgraded for the season, downgrading them is a separate owner decision.

## Checklist

**Season start**
- [ ] Owner confirms the date for moving to Standard.
- [ ] Staging: `ps:type` to Standard-1X, check both dynos up, note the restart time and preboot status.
- [ ] Production (owner confirms): same, then smoke test.
- [ ] Record `WEB_CONCURRENCY`, `pg:info` and `redis:info` limits for both apps.
- [ ] If more than 3 web dynos may be needed: owner decides on data plan upgrades, done days before.

**Each opening**
- [ ] No deploy planned from the day before until after the rush.
- [ ] Connection budget checked for the planned web count.
- [ ] T−60 to T−30 min: `ps:scale web=N` (owner confirms on production); all web dynos up; warm up.
- [ ] T−15 min: Rollbar, Heroku Metrics, `heroku logs --tail` filter, `/sidekiq` open.
- [ ] After the rush: `ps:scale web=1`; next day, `heroku ps -a dogtag` shows one web dyno.
- [ ] Note what happened (peak, errors, dyno count) for next year.

**Season end**
- [ ] Owner confirms the date.
- [ ] `ps:scale web=1 worker=1`, then `ps:type web=basic worker=basic` (staging first, owner confirms on production).
- [ ] `heroku ps` shows Basic on both apps.

## Not verified

- That `heroku ps:type web=standard-1x worker=standard-1x` (or `ps:type standard-1x`) moves a Basic app to Standard in one call. The Heroku CLI docs (via Context7, `heroku/cli` `docs/ps.md`) document `ps:type TYPE=SIZE` and a one-argument form, and `ps:scale web=3:Standard-2X`, but don't describe the Basic-to-Standard move. The Dev Center scaling article shows `heroku ps:type worker=standard-2x` and says Basic apps can't mix dyno types.
- Restart length, Rails boot time and preboot status on our apps.
- Real request times and how many tabs an opening brings: every dyno count here is an estimate from the research doc.
- Redis connection counts under load (the Sidekiq internal pool opens lazily).
