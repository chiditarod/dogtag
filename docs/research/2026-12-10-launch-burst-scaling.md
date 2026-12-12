# Scaling dogtag for a registration opening (launch burst)

Research notes, 2026-12-10, updated 2026-12-12. The research itself was read-only: nothing was scaled and no config was changed. Measured facts are the ones in section 1 (read-only Heroku commands on 2026-12-10) and what the code says; everything about dogtag's performance is an estimate. Every external fact has a source link (section 11). Anything I could not confirm is marked **(unverified)**. All performance numbers for dogtag itself are estimates and need measuring on staging before anyone relies on them.

## 0. Summary

- **Owner decision, 2026-12-12:** keep `web` and `worker` on **Standard-1X for registration season** (about +$36 a month over Basic) and scale by hand with the manual runbook, [`docs/runbooks/registration-season-scaling.md`](../runbooks/registration-season-scaling.md). The automatic reconciler (sections 6 and 7) is **deferred, not rejected**: the design stays here for a later season. See 7.7.
- **Tier changes need anti-flap rules (section 7.5a).** Each Basic↔Standard move restarts every dyno, so the scaler moves up early and once, moves down only late at night with no window in the next 24 hours, and freezes on Standard after two tier changes in a day.
- **Production cannot scale out today.** `dogtag` runs one **Basic** web dyno and one **Basic** worker dyno. Basic allows only one dyno per process type, and an app on the Basic tier must use the same dyno type for every process. So any scale-out means moving **both** `web` and `worker` to Standard (or Performance) for the window, then back. Each type change restarts those dynos.
- **The database and Redis plans run out before the web dynos do.** Postgres `essential-0` allows **20 connections** and Redis `mini` allows **20 connections** (both measured on both apps today). Each Unicorn process holds one Postgres connection and, once it queues a job, one Redis connection. Sidekiq holds up to 5 of each, plus Sidekiq's own internal Redis connections. That limits the web tier to about **12 Unicorn processes (4 dynos × 3)** before something refuses connections. Anything bigger needs a plan change made ahead of time. Those changes are slow and manual, and cost little per month, so they belong on the owner's checklist, not in automation.
- **The headliner countdown (PR #398) creates a synchronized spike.** At zero, every open tab refetches `GET /api/v1/races` in the same second, with no jitter, then again after 5, 10 and 20 s and every 30 s after that (the backoff from the PR #398 review fixes) until the server reports the race open. With 2,000 tabs that's about 80 Unicorn-seconds of work arriving at once. Today's 3 processes would need roughly 27 s to clear it, close to the router's 30 s H12 limit. Adding jitter and caching that one response would cut the load more cheaply than any number of dynos.
- **Recommended approach (deferred on 2026-12-12; see the first bullet):** an in-app reconciler that checks every minute. It computes the desired formation from the races (featured race first) and applies it through a small `Scaling::Adapter` (Heroku first). It always returns the app to the baseline outside a window. It runs from two independent places (sidekiq-cron on the worker, plus Heroku Scheduler in a one-off dyno), under hard caps, a dry-run mode, a pause switch that needs no restart, and a Rollbar audit trail. Reactive autoscaling (Judoscale) is an optional second layer once the scheduled floor works.
- **Rough cost for one 2.5-hour window: under $1 to about $3 of dyno time.** The real money risk is forgetting to scale down: about $75–$750 a month depending on the profile. That's what the always-on return to baseline is for. Heroku has no native spending cap that I could find.
- **Owner decisions** are collected in section 7.7. The main ones: the dyno size and count for the headliner profile, whether to keep Standard as the permanent baseline, and the Postgres and Redis plans for registration season.
- **Unrelated to scaling, but more likely once it's in place:** correctness races in finalization (section 4.7; duplicate team numbers are fixed by PR #430, going over `max_teams` is now detected but still possible), and Unicorn's 15 s timeout being shorter than the Stripe client's 80 s read timeout (section 4.6; PR #434, pending merge, addresses it).

---

## 1. Current state (measured today)

Gathered with read-only commands (`heroku ps`, `heroku addons`, `heroku pg:info`, `heroku redis:info`) on 2026-12-10. I did not run `heroku config`, `heroku features` (preboot status), `heroku buildpacks` or `heroku apps:info`, so the config vars, preboot status, buildpack order and whether the apps are team-owned are **unknown**.

| | `dogtag` (production) | `dogtag-staging` |
|---|---|---|
| web | 1 × Basic (`unicorn`, `WEB_CONCURRENCY` default 3, `timeout 15`, `preload_app true`) | 1 × Basic |
| worker | 1 × Basic (Sidekiq, production `concurrency: 5`; staging 3) | 1 × Basic |
| Postgres | `essential-0`, **20 connections**, PG 18.4, 17.8 MB, no fork/follow. Created 2026-12-10 (fresh restore) | `essential-0`, 20 connections, 11.8 MB |
| Redis | `mini`, **20 connections**, 25 MB, `noeviction`, **no persistence**, no HA, TLS | `mini`, same |
| Other | rollbar `trial-5k`, sumologic `free` | papertrail, rollbar, sumologic |

From the repo:

- `config/database.yml` sets production `pool: 10`. Unicorn is single-threaded, so each process actually uses **1** connection. Sidekiq uses up to its concurrency (5).
- `config/sidekiq.yml` has the queues `important` (weight 2) and `default`. `config/schedule.yml` holds two cron jobs (`ClassyCacheOrgMemberCacher` every 20 min, `RegistrationReminders` daily at 9:00 America/Chicago).
- Jobs triggered by a registration: `WelcomeEmail` (sign-up), `PasswordResetEmail`, then `TeamFinalizer` → `TeamFinalizedEmail` + `ClassyCreateFundraisingTeam` → `ClassyFundraisingTeamEmail`.
- Payments are **synchronous in the web request**. `Payments::ChargeTeam` calls `Customer.get` (Stripe Customer retrieve or create) and then `Stripe::Charge.create`, holding a session-level `pg_try_advisory_lock(team_id, requirement_id)`. The browser side is legacy `checkout.js`.
- The SPA bundle is one JS file of **850 KB uncompressed** plus 28 KB of CSS and a 72 KB logo. Rails serves it if `RAILS_SERVE_STATIC_FILES` is set (likely on Heroku but **unverified**: I didn't read config). There is no `Rack::Deflater` and no cache headers for `/register/assets`. Fonts come from Google Fonts.
- PR #398 (`feature/headliner-countdown`): `useCountdown` calls `onZero` at the browser's zero and then every `RETRY_AFTER_ZERO_MS = 5 s` until the server says the race is open. `useRaces` polls every `HERO_POLL_MS = 30 s` while the hero shows. There's **no jitter**. TanStack pauses `refetchInterval` in background tabs, but the `onZero` `setInterval` still fires there, throttled by the browser.
- `docs/runbooks/2026-production-launch.md` already sets dynos with `heroku ps:type web=basic worker=basic` and `heroku ps:scale web=1 worker=1`.

---

## 2. Heroku facts that matter

### 2.1 Platform API: formation
- `GET /apps/{app}/formation` lists the process types. `GET /apps/{app}/formation/{type}` returns one.
- `PATCH /apps/{app}/formation` (**batch update**) takes `{"updates":[{"type":"web","quantity":4,"dyno_size":{...}}]}`. `PATCH /apps/{app}/formation/{type}` takes `quantity` and `dyno_size` as `{id}` or `{name}` (for example `"Standard-1X"`). The old `size` attribute is **deprecated** in favor of `dyno_size`. Headers: `Accept: application/vnd.heroku+json; version=3` and `Authorization: Bearer …`. [Platform API reference, Formation]
- The reference's batch example shows only `dyno_size: {id}`. Whether batch also accepts `{name}` is **unverified**: test on staging, or resolve the id first through the Dyno Size endpoint.
- Rate limit: a token bucket of 4,500 per account, refilling at about 75 a minute. A 429 means the bucket is empty. A one-minute reconciler uses about 60–120 calls an hour. [Platform API reference, Rate Limits]

### 2.2 Tokens
- `heroku authorizations:create` accepts `--scope`, `--expires-in` (seconds, default never expires), `--description` and `--short`. [CLI commands]
- Scopes: `global` (everything, the same as the CLI's own token). `read`/`write` covers all apps and resources **except account info and config vars**. `read-protected`/`write-protected` also covers config vars. Scopes are **not per-app**: they cover every app the account can reach. [OAuth article]
- Per-app limits come from **app permissions** (Heroku Teams). **Deploy** is the lowest permission that can "scale and resize processes", but it can also push code and view and edit config vars. Operate adds restart and logs. [App permissions]
- Least privilege on Heroku is therefore a dedicated bot account with Deploy on `dogtag` only (a separate one, or a separate token, for staging), with a token created as `--scope write` (no config var access at the OAuth layer) and `--expires-in` about one year. That a `write` token can PATCH a formation is an inference from "read and write access to all of your apps and resources" (**verify on staging**).
- Personal direct authorizations don't expire unless `--expires-in` is set. Team direct authorizations expire after at most a year. [OAuth article]

### 2.3 Dyno types and prices (Common Runtime, Cedar)

| Type | RAM | CPU | $/month max | ≈ $/hour | Scale out? | Preboot | Heroku autoscaling |
|---|---|---|---|---|---|---|---|
| Eco | 0.5 GB | shared 1x | $5 pool | — | no (1 per type) | no | no |
| Basic | 0.5 GB | shared 1x (1x–4x burst) | $7 | ~$0.01 | **no (1 per type)** | no | no |
| Standard-1X | 0.5 GB | shared 1x (1x–4x) | $25 | ~$0.03 (0.035) | yes | yes | no |
| Standard-2X | 1 GB | shared 2x (2x–8x) | $50 | ~$0.06 (0.07) | yes | yes | no |
| Performance-M | 2.5 GB | dedicated, 12x | $250 | ~$0.34 | yes (max 10 per type) | yes | **yes** |
| Performance-L | 14 GB | dedicated, 50x | $500 | ~$0.69 | yes (max 10 per type) | yes | yes |

Sources: [Dyno types], [Usage & billing], [Dyno tiers], [Scaling limits].

- Billing is per second of wall-clock time while a dyno is scaled above 0. [Usage & billing]
- Performance dynos require "an established payment history". [Dyno types]
- Limits: 100 dynos per app by default on Cedar. Performance, Private and Shield dynos are capped at 10 per process type. [Scaling limits]
- Basic: "Apps using Basic dynos can have only one dyno running per process type." [Dyno tiers] "Apps on the eco or basic tiers don't allow for mixing of various dyno types. Apps in these tiers must only use the same type of dyno for all processes." [Scaling] **So going from Basic to N × Standard-1X web means moving `worker` to Standard too.**
- Basic and Standard-1X have the same 512 MB. If the launch profile uses Standard-1X, `WEB_CONCURRENCY` (3) is still right, and no config var change is needed. A config var change creates a release, which restarts every dyno.

### 2.4 Boot, preboot, restarts
- Common Runtime: "It only takes a few seconds to start a one-off dyno process or to scale up a web or worker process." [Dyno lifecycle] Rails boot time comes on top of that. **Measure it**: preloaded Rails 8 plus the SPA probably takes 10–20 s **(unverified)**.
- A web process must bind `$PORT` within 60 s or it gets R10. A boot timeout tool can raise this on Cedar. [Error codes]
- Preboot is Standard and Performance only, web only. On restarts, scaling and type changes, new dynos take traffic as soon as they bind, and old ones stop 4–6 minutes later. While that happens, **connections double**. Heroku advises against preboot with Essential Postgres or Mini Key-Value Store, because the connection string can change. "During a release, scaling and other dyno formation changes are not allowed." [Preboot]
- Changing the type of the `worker` restarts it. Sidekiq gets SIGTERM, and Heroku waits about 30 s before SIGKILL (the shutdown period is from general Heroku knowledge, **unverified** in this pass).

### 2.5 Router
- Random dyno selection. On each router, at most **200 × (number of web dynos)** requests can be in flight for the app. Past that, the router returns H11 "Backlog too deep". [HTTP routing]
- **H12 at 30 s** without a first byte. The router buffers responses up to **1 MB** per connection, so Unicorn can hand off any response under 1 MB and move on. The 850 KB bundle fits, but only just: if the bundle grows past 1 MB, slow mobile clients would tie up Unicorn processes. [HTTP routing]
- `X-Request-Start` (ms) gives the queue time. Router 2.0 is now the default and is required on Basic. The legacy router reached end of life on 2025-09-30. [HTTP routing], [Router 2.0 changelogs]
- Heroku recommends Puma over Unicorn: Unicorn "must run behind NGINX, or it is vulnerable to slow client attacks". [Puma article] Switching is a bigger change than this topic and shouldn't happen right before a launch.

### 2.6 Heroku Scheduler
- Runs every 10 min, hourly or daily (daily times are in UTC). "Expected but not guaranteed": a run may be skipped or doubled. Each job is a one-off dyno, billed per second. For critical jobs Heroku recommends a clock process. [Scheduler]
- That's fine as a **backup** runner. It must not be the only one, and its 10-minute granularity is too coarse for the moment of opening.

### 2.7 Heroku's own autoscaling
- Performance, Private and Shield dynos only. **Web only.** The target is a p95 response time. It forecasts from the last 60 one-minute samples, adds or removes **one dyno at a time, at least a minute apart**, and scales down more slowly. Any manual `ps:scale` (CLI or API) **turns autoscaling off**. Heroku warns about a race condition when it is combined with third-party worker autoscalers. It stops scaling when 20% or more of requests fail. [Autoscaling]
- A trend-following predictor misses a herd that lasts a few seconds. It also needs Performance-M at $0.34/h each, and our scheduled reconciler would switch it off. **Not recommended here.**

### 2.8 Judoscale (formerly Rails Autoscale)
- A Heroku add-on (and also available for Render, Fly, AWS and Railway). It scales web on **request queue time** (or response time) and Sidekiq on **job queue latency** or depth. It supports **Standard** dynos. The vendor claims a 30 s reaction time, and "the first upscale event is always immediate when the threshold is breached". [Judoscale on Dev Center]
- Schedules are **weekly**, which suits recurring patterns. For a one-off event, the docs suggest a **temporary scale override** from your own job through the Team API: `POST /v1/processes/{process_id}/scale_override`, lasting **up to one day**, after which it **ends on its own**. [Judoscale schedules]
- Plans (direct; add-on prices are higher from Green up): White $0 (**20 autoscale events a month**), Yellow $20 (up to 5 Standard dynos, no Performance), Orange $40 (up to 10 Standard and 3 Performance), Green $85/$100, and so on. [Judoscale pricing] Which plans include schedules and overrides is **unverified**.
- It needs the adapter gems (`judoscale-rails`, `judoscale-sidekiq`; exact names **unverified**). That's a Gemfile change, so the owner must approve it.
- It can't do anything for Basic dynos, because a Basic process type can only have one dyno. The tier switch has to happen first.

### 2.9 Recent changes worth knowing
- **Fir** (Kubernetes-based) is GA only in **Fir Private Spaces** (since 2025-04-14). The Common Runtime and dyno autoscaling show "To Be Added" for Fir (Generations page, updated 2026-09-11). For dogtag, Cedar Common Runtime still applies. [Generations], [Fir GA changelog]
- **Postgres connection limits rose** on 2025-08-13: standard-0 and premium-0 went from 120 to **200**, the -2 plans from 400 to **500**, and the PgBouncer server limit on -0 from 90 to 150. [Changelog 3319]
- Heroku Redis is now presented as **Heroku Key-Value Store**. The CLI and add-on id are still `heroku-redis`. [Key-Value Store]
- **Router 2.0** is the default and required on Basic (2025). [Router 2.0 changelogs]

### 2.10 Data plans

| Plan | Connections | $/month | Notes |
|---|---|---|---|
| Postgres essential-0 / -1 | 20 | $5 / $9 | today |
| Postgres essential-2 | **40** | $20 | in-place `addons:upgrade` within the Essential tier |
| Postgres standard-0 | 200 | $50 | moving out of Essential needs **`pg:copy`** (about 3 min/GB of downtime; dogtag is about 18 MB) plus maintenance mode. Server-side PgBouncer is available, but in **transaction mode, which is incompatible with advisory locks** |
| Redis mini | 20 | $3 | no persistence, no HA |
| Redis premium-0 | **40** | $15 | HA. A plan change copies the data to a new instance and changes over in "several minutes" |
| Redis premium-1 | 80 | $30 | |

Sources: [Postgres plans], [Updating Postgres], [Connection pooling], [Postgres pricing], [Key-Value Store], [Key-Value Store pricing].

**Because of the advisory lock, use direct connections and size within the plan limit.** Heroku's pooler and any PgBouncer-on-a-dyno in transaction mode are out ([Connection pooling]: "aren't compatible with advisory locks"). A later option is to send only the payment path to `DATABASE_URL` and everything else to the pooler, but that's real work and the risk is easy to get wrong.

---

## 3. What the opening looks like (load model)

Assumptions, all **to be measured on staging** with production-like data:

| Symbol | Meaning | Assumed |
|---|---|---|
| V | open tabs at T0 | 300 / 1,000 / 2,000 |
| t_races | Unicorn time for `GET /api/v1/races` | 40 ms (the payload includes each race's whole `jsonform`) |
| t_small | `/me`, `/csrf`, `index.html`, a static file | 10–20 ms |
| t_write | team, person or questions write | 80 ms |
| t_login | Authlogic SCrypt login | 150–300 ms CPU **(unverified)** |
| t_pay | payment request (Customer and Charge round trips to Stripe, live) | 1.5–3 s **(unverified)** |
| M | `max_teams` for the headliner | 150 (owner to supply) |

Phases:

1. **T−30 min to T0, page loads and the poll.** With the PR #398 review fixes the hero polls every 10 minutes until 15 minutes before the opening, then every 30 s. From T−15 min, polling costs V/30 requests a second × t_races. With V = 2,000 that's 67 req/s × 40 ms ≈ **2.7 Unicorn processes busy**. With V = 300 it's about 0.4. First loads (4–5 requests each, through Unicorn when Rails serves the static files) add a little, plus about 1.7 GB of uncompressed JS at V = 2,000.
2. **T0, the herd.** Every tab fires within about 1–2 s, because browser clocks are mostly NTP-synced. That's V × t_races of work at once: **80 Unicorn-seconds at V = 2,000**, 40 at 1,000, and 12 at 300. With W Unicorn processes it drains in 80/W seconds: W = 3 (today) takes about 27 s, close to H12. W = 12 takes about 7 s, and W = 24 about 3.3 s. A browser clock running ahead of the server gets "not open yet" and retries after 5, 10 and 20 s, then every 30 s (the backoff added in the PR #398 review fixes). In the first 5 s that's up to V/5 × t_races = **16 processes busy at V = 2,000** if every clock is ahead, falling to the 30 s poll rate within about a minute. A retry also joins a request still in flight instead of cancelling it (`cancelRefetch: false`), so a slow server is no longer hit by a fresh request from each tab every 5 s.
3. **T0 to T+15 min, the rush.** Logins (anyone not already logged in pays the SCrypt cost), then create team → add 5 racers → answer questions (autosave on every click) → pay. That's roughly 50 API calls × about 60 ms, plus about 1.5 payments × t_pay ≈ **6 Unicorn-seconds per team**. If 1.5 × M = 225 teams try, 60% of them in the first 5 minutes, that averages about 2.7 processes with peaks around 8. Logins add about 1–2 processes. Background work: one `TeamFinalizer` → email and Classy chain per finalized team, which is light for 5 Sidekiq threads.
4. **After that:** browsing "Who's registered", the 10 s fundraising-URL poll on finalized teams (capped), and stragglers.

**Rough sizing (W = Unicorn processes in total):**

| V (tabs) | Herd drain at W | Sustained rush | Suggested W | Profile with `WEB_CONCURRENCY=3` |
|---|---|---|---|---|
| 300 | 12 Unicorn-seconds → 2 s at W=6 | about 3–5 | **6** | web 2 × Standard-1X |
| 1,000 | 40 → 3.3 s at W=12 | about 6–8 | **12** | web 4 × Standard-1X |
| 2,000 | 80 → 3.3 s at W=24 | about 10–16 | **24** | web 8 × Standard-1X (or 3 × Performance-M with `WEB_CONCURRENCY` 8) |

Caveat: Standard-1X is a **shared** 1x CPU share (bursting to 4x). Three CPU-bound Unicorn processes on one share may not reach three times the throughput of one. Load testing will show whether 8 × Standard-1X or 4 × Standard-2X (with more processes per dyno) is the better buy. That's an owner decision after measuring.

### Cheaper than dynos: reduce the load (app changes, owner decision)
1. **Jitter** the `onZero` refetch (random 0–3 s) and the retries (backoff from 5 s to 30 s since the PR #398 review fixes). Better still, correct the countdown with the server's clock (the `Date` header) so tabs stop retrying because their own clock is wrong. This spreads 80 Unicorn-seconds over several seconds and removes most of the retry load.
2. **Cache `GET /api/v1/races` for 2–5 s.** The payload doesn't depend on the user (`_race.json.jbuilder` has no per-user fields), so a per-process memory cache or an HTTP `Cache-Control: public, max-age=2` behind a CDN turns the herd into about one render per process. Any `config/environments` change needs approval.
3. **Static assets:** long-lived `Cache-Control` on the hashed `/register/assets/*`, gzip or brotli (the JS bundle is 850 KB uncompressed), or a CDN. This keeps first loads off Unicorn and keeps responses under the router's 1 MB buffer.
4. Ask people to **log in before the countdown ends** (copy on the hero), which moves the SCrypt work out of T0.

---

## 4. Bottlenecks beyond web dynos

### 4.1 Connection budget (the real ceiling)

```
Postgres: web_dynos × WEB_CONCURRENCY × 1  +  worker_dynos × sidekiq_concurrency  +  ~2 (release phase, heroku run, pg:info, Scheduler one-off)  ≤ plan limit
Redis:    web_dynos × WEB_CONCURRENCY × 1  +  worker_dynos × (concurrency 5 + up to 10 internal, lazily opened; ~3 typical)  +  ~1 (/sidekiq web)  ≤ plan limit
```

- Sidekiq 7 creates an internal pool of 10 connections plus one pool per capsule sized to `concurrency`, all opened lazily. [Sidekiq capsules docs, via Context7] Each Unicorn process opens one Redis connection the first time it queues a job. The Sidekiq client pool is lazy, and the process is single-threaded.
- **Preboot doubles the web term** for 4–6 minutes on any restart or type change.

| Profile | PG used / limit | Redis used / limit | Verdict |
|---|---|---|---|
| Today 1 × 3 + Sidekiq 5 | 10 / 20 | about 11 / 20 | OK |
| 2 × Standard-1X (W=6) | 13 / 20 | about 14 / 20 | OK on current plans |
| 4 × Standard-1X (W=12) | 19 / 20 | about 20 / 20 | **at the limit**; needs essential-2 and premium-0 |
| 8 × Standard-1X (W=24) | 31 / 40 (essential-2) | about 32 / 40 (premium-0) | OK on essential-2 + premium-0. premium-1 for headroom |
| 3 × Performance-M, `WEB_CONCURRENCY` 8 (W=24) | 31 / 40 | about 32 / 40 | same |

When Postgres runs out, new connections fail (`too many connections`) and requests return 500. When Redis runs out, enqueues fail, which breaks sign-up (`WelcomeEmail`) and finalization (`TeamFinalizer.perform_async`, after the team has already been saved as finalized). Redis Mini also has **no persistence**: a Redis restart in the middle of the launch loses every queued job.

### 4.2 Stripe
- Live mode allows 100 requests/s overall, 25 requests/s per endpoint, and **50 concurrent requests**. Sandbox is 25 requests/s. Stripe says to contact support for flash-sale-like events and to give at least 6 weeks' notice for large increases. Stripe **discourages load testing against the sandbox**: mock the calls and simulate live latency instead. [Stripe rate limits]
- dogtag makes about 2–3 Stripe calls per payment, and a few hundred payments arrive over minutes. That's far below the limits. The 50-concurrent limit can't be reached, because Unicorn processes cap our concurrency at W.
- The cost is **worker time**: each payment holds a Unicorn process for the length of the Stripe round trips.

### 4.3 Classy
- Classy publishes no rate limit. A third-party profile says requests beyond the limit get a 429, and mentions about 24 s retry-after guidance from developer reports. [apis.io Classy profile] **(unverified)**
- Classy work happens only in Sidekiq (`ClassyCreateFundraisingTeam`, with retries and backoff), one per finalized team. The `ClassyCacheOrgMemberCacher` runs every 20 minutes and pages through about 318 pages. That competes for the same threads and API quota during the window, so consider pausing that cron for the window. That's a schedule change, which is allowed.

### 4.4 SMTP (MXRoute)
- **400 outbound emails per hour per address**. [MXRoute limits] At launch, the emails are welcome emails (new accounts), password resets (people who forgot their password at T0), team-finalized emails and fundraising emails. The total is probably under 400 an hour, but a big sign-up wave could hit the cap, and then mail bounces for the rest of the hour.
- A failed delivery raises inside the job, so Sidekiq retries it. Password resets are the time-critical mail.
- Owner decision: a second sender address, or a transactional provider, for launch day.

### 4.5 Sidekiq worker
- 5 threads are plenty for this volume.
- The worker had R14/R15 trouble before, caused by native memory churn, now fixed (CLAUDE.md). Keep `MALLOC_ARENA_MAX=2`.
- The worker needs scaling only because Basic can't mix with Standard. It doesn't need more than one dyno.

### 4.6 The 15 s Unicorn timeout and Stripe (correctness risk under load)
- `config/unicorn.rb` sets `timeout 15`. Stripe-ruby 1.58 defaults to `open_timeout 30` and `read_timeout 80` (checked in the installed gem), with `max_network_retries 0`.
- If a charge request takes more than 15 s, the Unicorn master SIGKILLs the process **after Stripe may have charged the card but before the payment is recorded**. That bypasses the `flag_unknown_charge_outcome` alert. The advisory lock is released when the connection drops.
- This gets more likely when Stripe is slow or a dyno is overloaded. Possible fixes: set `Stripe.read_timeout` and `open_timeout` well below 15 s, or raise Unicorn's timeout to about 25 s, which still keeps it under the router's 30 s. Either is an initializer or config change, so ask first.
- **Status (2026-12-12): addressed by PR #434, open, pending merge.** It sets the Stripe client to `open_timeout` 5 s, `read_timeout` 10 s and `max_network_retries` 1, raises Unicorn's `timeout` from 15 to 25 (still under the router's 30 s), and saves a `ChargeAttempt` row with an idempotency key before `Stripe::Charge.create`, so the next payment for that team and fee replays the same key and records the first charge instead of charging again. The config changes were approved by the owner in that PR. Its timeout values are a judgement call, not measured against live Stripe latency, and if every Stripe call stalls the total can still pass 25 s (the first attempt then shows an error, and the next Pay records the charge). Until it merges and deploys, production still runs `timeout 15` (`config/unicorn.rb` on `main`).

### 4.7 Correctness races that more concurrency makes more likely (read from the code, not load tested)
Updated 2026-12-12 against `main` after PRs #430, #431 and #432 merged on 2026-12-11.

- **Duplicate team numbers: fixed (PR #430).** `Team#finalize` now opens a transaction, takes `race.lock!("FOR NO KEY UPDATE")` on the race row, reloads the team, and only then calls `next_available_team_num` and saves. Two teams in one race finalize one at a time. The partial unique index `index_teams_on_race_and_team_number` on `(race_id, assigned_team_number) WHERE assigned_team_number IS NOT NULL` (`db/schema.rb`) backs it up. PR #430 added a two-thread spec that failed before the change.
- **Going over `max_teams`: now detected, still possible.** PR #431 removed the waitlist: a full race is closed to racers, and `Payments::ChargeTeam` refuses payment (`race_full`) through `RegistrationAccess#allowed?(:pay)`. That check runs in `ChargeTeam#call` before the per-team+requirement advisory lock and outside the race row lock, and `ready_to_finalize?` doesn't look at capacity. So two teams paying for the last place at the same moment can both pass the check, both be charged and both finalize, giving `max_teams + k` teams. What changed is that it no longer goes unnoticed: after the commit, `Team#warn_if_over_limit` sends a Rollbar warning (unless staff or a Super Bonus Pass let the team in), and the staff race overview shows `Race#over_limit_by`. A Super Bonus Pass reservation (`RegistrationAccess#reserve_pass!`, PR #432) takes the same race row lock, but only on the pass path.
- More web processes means more true parallelism, so scaling up makes the over-limit case more likely. A full fix would recheck capacity under the race row lock before charging, which holds the race lock across a Stripe call; that's a trade-off for the owner, not part of this topic.

### 4.8 What actually limits throughput during the rush, in order
1. The Postgres and Redis **connection limits** (20/20). They cap W at about 12 no matter how much is spent on dynos.
2. **Unicorn process count** during the T0 herd: single-threaded, CPU-bound JSON rendering, synchronized arrival.
3. Payment requests holding processes for the Stripe round trips.
4. First-load static assets going through Unicorn, uncompressed.
5. SMTP's 400/hour (mail only, not the website).
6. Stripe and Classy limits (not a factor at this volume).

---

## 5. Options compared

| | (a) Manual runbook | (b) In-app scheduled reconciler | (c) Third-party autoscaler (Judoscale) | (d) Scheduled floor + reactive autoscaler |
|---|---|---|---|---|
| Setup | none | moderate code (adapter, plan, job, rake, audit table) | Gemfile change (adapter gems), add-on, UI config | (b) + (c) |
| Handles the T0 herd | yes, if done early | yes (scales up before T0) | **no on its own**: it reacts after queue time rises, which costs 30 s or more plus boot time, and needs Standard already | yes |
| Handles demand above the estimate | only if someone is watching | no (fixed profile) | yes, within plan and dyno caps | yes |
| Scale-down | a person must remember | automatic, enforced every tick | automatic (traffic-based; overrides expire within a day) | automatic, two independent mechanisms |
| Basic → Standard switch | manual | automatic | not handled (needs (a) or (b)) | handled by (b) |
| Cost | $0 tooling | $0 tooling | $0 (White, 20 events/month) to $40/month (Orange) | as (c) |
| Main risk | forgetting to scale down, a typo, 3 a.m. timing | bugs in our scaler, token scope | add-on outage, events cap, needs a Gemfile change | interaction between the two (see below) |
| Platform-agnostic | commands per platform | yes, via adapters | Judoscale also supports Render, Fly, AWS and Railway | partly |

### Failure modes and how each option copes

| Failure | (a) Manual | (b) Reconciler (recommended design) | (c) Judoscale |
|---|---|---|---|
| Scale-down never happens (cost runaway) | likely eventually: $75–$750 a month | every tick enforces the baseline outside a window. A second runner (Scheduler) does the same. Rollbar critical if the app stays above baseline past `SCALING_MAX_WINDOW_HOURS`. Billing Alarm add-on as a last resort | traffic-based scale-down; overrides expire within a day |
| Scale-up runs late | a person is late | a lead of 45 min plus a 1-minute tick: a missed tick costs a minute. Alert if desired ≠ current within T−15 min | reactive only, so always "late" for the herd |
| The worker running the job is itself being scaled | n/a | the PATCH returns before the restart. The job writes its intent before the call and the result after, and is idempotent, so a killed job is redone on the next tick. Transitions that change the **worker's type** are better left to the Scheduler one-off runner, which isn't part of the formation | n/a (external) |
| Token leak | n/a (personal CLI) | a dedicated bot account with Deploy on that one app, a `write`-scoped token (no config vars), an expiry, separate tokens per app, filtered from logs and Rollbar. The in-app caps **don't** limit someone using a leaked token directly | Judoscale holds its own credentials |
| Race opening moved after scale-up | a person must notice | the plan is recomputed from `races` every tick: moved later, it returns to baseline (with hysteresis); moved earlier, it scales up at the next tick | weekly schedule becomes stale; overrides must be redone |
| Two races opening close together | the human sums them | overlapping windows are merged; desired = per-process max of the active profiles | n/a |
| Staging vs production confusion | typing `-a` wrong | the adapter refuses unless `HEROKU_APP_NAME` (runtime-dyno-metadata) equals `SCALING_APP`; separate tokens; staging defaults to `dry_run` | separate add-on per app |
| Platform API down or 429 | CLI fails too | retry next tick; alert after N consecutive failures; manual runbook as fallback | n/a |
| Formation change refused (during a release or preboot) | retry | treated as a failure, retried next tick; deploys frozen around launch | n/a |
| Someone scaled by hand during an incident | — | the reconciler would undo it. Provide `rake scaling:hold[minutes]` (capped) so the current formation is accepted until it expires | Heroku native autoscaling is **turned off** by a manual scale; Judoscale has a "Scale Override" |
| Combined (d): fighting | — | In (d), the reconciler shouldn't PATCH quantities while Judoscale manages the process. It should set **Judoscale's floor** (its scale override) and handle only the tier switch plus the baseline outside windows. Never combine with Heroku's native autoscaling (a manual scale turns it off, and Heroku documents races with third-party autoscalers) | |

---

## 6. Recommendation

**Owner decision, 2026-12-12:** for this registration season, option (a) on a Standard baseline: `web` and `worker` stay on Standard-1X for the season, and web quantity is changed by hand with [`docs/runbooks/registration-season-scaling.md`](../runbooks/registration-season-scaling.md). Staying on Standard removes the Basic↔Standard restarts that made the manual approach risky, which was most of the case for automation. The reconciler below (option b) is **deferred, not rejected**: revisit it if openings become frequent enough that manual scaling is a burden, or if the runbook is missed. The phases below are the original recommendation, kept for that review.

**Phase 1, before the next launch:** decide the data plans (7.7). Add the reconciler (option b) with the Heroku adapter, in `dry_run` on both apps first. Rehearse it on staging. Keep the manual runbook (section 9) as the fallback. Make the cheap load reductions (section 3) if the owner agrees.

**Phase 2, optional:** if the staging load test shows demand could exceed the fixed profile, add Judoscale (White or Orange) and switch the reconciler to a "Judoscale floor" adapter for quantities (option d).

---

## 7. Design sketch

**Status: deferred (owner decision, 2026-12-12).** Nothing in this section has been built. It is kept as the design to start from if the reconciler is picked up later.

The approach is **desired-state reconciliation**, not "fire a scale-up job at T−30 and a scale-down job at T+120". Every minute the reconciler asks what the formation should be now, compares that with the actual formation, and patches the difference. That one loop covers late runs, missed runs, moved dates, overlapping races and the scale-down safety net.

### 7.1 Platform interface

```ruby
# app/services/scaling/adapter.rb
module Scaling
  # size is the platform's own size name ("standard-1x", "performance-m", ...); nil = leave unchanged.
  Formation = Data.define(:process_type, :quantity, :size)

  class Adapter
    # => { "web" => Formation, "worker" => Formation }
    def current_formation = raise(NotImplementedError)

    # Applies all changes in one call where the platform allows it (needed on Heroku: Basic can't mix).
    def apply(formations) = raise(NotImplementedError)

    def scale(process_type, quantity:, size: nil) = apply([Formation.new(process_type, quantity, size)])

    # Facts the plan needs to stay inside limits.
    def allowed_sizes = raise(NotImplementedError)
    def max_quantity(size) = raise(NotImplementedError)
  end
end
```

### 7.2 Heroku adapter (Net::HTTP, so no new gem; the `platform-api` gem would need Gemfile approval)

```ruby
# app/services/scaling/heroku_adapter.rb
module Scaling
  class HerokuAdapter < Adapter
    HOST = "api.heroku.com"
    SINGLE_ONLY = %w[eco basic].freeze

    def initialize(app:, token:)
      @app, @token = app, token
      expected = ENV["HEROKU_APP_NAME"] # needs `heroku labs:enable runtime-dyno-metadata`
      raise ArgumentError, "refusing to scale #{app} from #{expected.inspect}" unless expected == app
    end

    def current_formation
      request(:get, "/apps/#{@app}/formation").to_h do |f|
        [f["type"], Formation.new(f["type"], f["quantity"], f.dig("dyno_size", "name")&.downcase || f["size"]&.downcase)]
      end
    end

    def apply(formations)
      updates = formations.map do |f|
        { type: f.process_type, quantity: f.quantity, dyno_size: (f.size && { name: f.size }) }.compact
      end
      request(:patch, "/apps/#{@app}/formation", { updates: })   # verify on staging that batch accepts dyno_size.name
    end

    def max_quantity(size) = SINGLE_ONLY.include?(size) ? 1 : (size.start_with?("performance") ? 10 : 100)

    private

    def request(verb, path, body = nil)
      http = Net::HTTP.new(HOST, 443).tap { |h| h.use_ssl = true; h.open_timeout = 5; h.read_timeout = 15 }
      req = (verb == :get ? Net::HTTP::Get : Net::HTTP::Patch).new(path)
      req["Accept"] = "application/vnd.heroku+json; version=3"
      req["Authorization"] = "Bearer #{@token}"
      if body
        req["Content-Type"] = "application/json"
        req.body = JSON.generate(body)
      end
      res = http.request(req)
      raise Scaling::Error, "Heroku #{verb.upcase} #{path}: #{res.code} #{res.body.to_s[0, 300]}" unless res.is_a?(Net::HTTPSuccess)
      JSON.parse(res.body)
    end
  end
end
```

### 7.3 Other adapters (sketch only)

| Platform | `current_formation` | `apply` | Notes |
|---|---|---|---|
| **Render** | `GET /v1/services/{id}` per service (web, worker) | `POST /v1/services/{id}/scale` with `{ "numInstances": N }` (202) | Size is a separate service update (plan). Manual scaling up to 100 instances. **The value is ignored while Render autoscaling is on.** [Render scaling], [Render API] |
| **Fly.io** | Machines API: list machines per process group | create or destroy machines (`fly scale count` semantics), or keep N stopped machines plus `min_machines_running` with autostop/autostart | Autostart/autostop only starts and stops existing machines and never creates them. `min_machines_running` applies only in the primary region and only with `auto_stop_machines`. [Fly autostop], [Fly scaling] |
| **AWS ECS** | `DescribeServices` desiredCount | Prefer **Application Auto Scaling scheduled actions** (`put-scheduled-action --schedule "at(...)" --scalable-target-action MinCapacity=N`, `--timezone`). The adapter **writes the schedule** for each window instead of scaling live, so AWS runs it even if our app is down. Pair it with a second action that resets `MinCapacity` | Scheduled min plus target tracking gives option (d) natively. [AWS scheduled actions] |
| **Kubernetes** | Deployment `.spec.replicas` | **KEDA cron scaler** (`start`/`end` cron, IANA `timezone`, `desiredReplicas`). Outside the window it falls to `minReplicaCount` after `cooldownPeriod` (default 300 s). The adapter **renders a ScaledObject** per window; cron is recurring, so remove it after the event | The scale-down safety is built in. [KEDA cron] |
| **Judoscale (floor adapter)** | Judoscale process range | `POST /v1/processes/{id}/scale_override` with a min and a duration of at most one day | The override expires by itself, so the spin-down safety lives outside the app. [Judoscale schedules] |

Where the platform has its own scheduler (AWS, KEDA), the adapter should **declare windows** to it rather than act at the moment. The interface could grow a `schedule(window)` method that the Heroku adapter doesn't implement.

### 7.4 `LaunchScalingPlan`

```ruby
# app/services/scaling/launch_plan.rb
module Scaling
  class LaunchPlan
    Window = Data.define(:race_id, :starts_at, :ends_at, :profile)

    def initialize(config: Config.current, now: Time.current)
      @config, @now = config, now
    end

    def windows
      Race.where(registration_open: (@now - @config.hold - @config.lead)..(@now + @config.lookahead))
          .order(Arel.sql("featured DESC NULLS LAST"), :registration_open)   # `featured` comes with PR #398
          .filter_map do |race|
            profile = race.try(:featured) ? @config.profile(:headliner) : @config.profile(:default)
            next if profile.blank?
            Window.new(race.id, race.registration_open - @config.lead, race.registration_open + @config.hold, profile)
          end
    end

    def active_windows = windows.select { |w| (w.starts_at..w.ends_at).cover?(@now) }

    # Per process type, take the biggest active profile; otherwise the baseline.
    def desired
      active = active_windows
      return @config.baseline if active.empty?

      active.map(&:profile).reduce(@config.baseline) { |acc, prof| Formations.max(acc, prof) }
    end
  end
end
```

Rules the plan enforces:
- **All or nothing on Basic and Eco:** if any desired size isn't Basic, every process type in the desired formation moves to a non-Basic size. If the baseline is Basic, every type returns to Basic with quantity 1, in one batch call.
- **Hard caps:** clamp each quantity to `SCALING_MAX` and the platform's `max_quantity`. Refuse sizes outside `SCALING_ALLOWED_SIZES`.
- **Connection budget guard:** refuse (and alert) any formation where `web × WEB_CONCURRENCY + worker × SIDEKIQ_CONCURRENCY + reserve` exceeds `SCALING_DB_CONNECTION_LIMIT` or the Redis equivalent. This catches "someone raised the profile but not the DB plan".
- **Hysteresis:** don't scale down within `SCALING_MIN_UP_MINUTES` (for example 20) of a scale-up, unless the window was removed entirely.
- **Max duration:** no window longer than `SCALING_MAX_WINDOW_HOURS` (for example 6) is honored. Past that, return to the baseline and raise a Rollbar critical.

### 7.5 Reconciler, runners and safety net

```ruby
# app/services/scaling/reconciler.rb
module Scaling
  class Reconciler
    LOCK_KEY = 0x5CA1_1E00 # single-bigint advisory key space; doesn't overlap the payment lock's (int, int) keys

    def self.call(source:) = new(source:).call

    def call
      return audit(:skipped, reason: "mode off") if config.mode == "off"
      return audit(:skipped, reason: "paused until #{pause.until}") if pause&.active?

      with_lock do
        desired = Guards.apply!(plan.desired, config)          # caps, sizes, connection budget, all-or-nothing tier
        desired = TierPolicy.new(config:, events:, windows: plan.windows).constrain(current: adapter.current_formation, desired:)
                                                               # tier crosses Basic/Standard only under 7.5a's rules
        current = adapter.current_formation
        changes = Formations.diff(current, desired)
        next audit(:noop) if changes.empty?
        next audit(:would_apply, from: current, to: desired) if config.mode == "dry_run"

        event = audit(:applying, from: current, to: desired)   # intent first: the job may be killed by its own change
        adapter.apply(changes)
        event.update!(action: "applied")
        Rollbar.info("Scaling applied", from: current, to: desired, source: @source)
      end
    rescue => e
      audit(:failed, error: "#{e.class}: #{e.message}")
      Rollbar.error(e, source: @source)
      raise if @source == "scheduler" # nonzero exit is visible in the Scheduler logs
    end
  end
end
```

Runners. Each is independent and runs the **same idempotent call**:
1. **sidekiq-cron, every minute** (`config/schedule.yml`, queue `important`, plus a `sidekiq-unique-jobs` lock).
2. **Heroku Scheduler, every 10 minutes:** `bin/rails scaling:reconcile`. It runs in a one-off dyno, so it works when the worker dyno or Redis is down, and it isn't restarted by the formation changes it makes. It uses one Postgres connection for a few seconds, which counts toward the budget.
3. **Optional external check** (for example a GitHub Actions cron with its own read-only token) that alerts when the formation is above the baseline and no window is active. Treat it as an alarm, not a second scaler.
4. **Billing Alarm add-on**, or a monthly check of the bill, as the last line. Heroku itself has no spending cap that I could find. [Billing Alarm add-on]

Use the advisory lock (session-level, on a direct connection) so two runners never PATCH at the same time. If the lock is busy, skip.

### 7.5a Tier changes: no flip-flopping between Basic and Standard

A change of **quantity** within Standard adds or stops dynos and leaves the running ones alone. A change of **tier** (Basic to Standard or back) is different: Basic can't mix with other types, so both `web` and `worker` change type in the same call, and every dyno restarts. Basic also has no preboot, so each tier change is a short outage for everyone on the site. A scaler that crossed the tier line back and forth would restart the app again and again. That could happen with two races opening a few hours apart, a staff member moving an opening time, a run that fails halfway, or two controllers disagreeing. So the tier gets its own, stricter rules, and quantity changes never cross it.

**Rules (enforced by a `Scaling::TierPolicy` that the reconciler consults before any change that crosses the line):**

1. **Up is early, cheap to allow, and happens once.** Move to Standard at `T − SCALING_TIER_LEAD_MINUTES` (for example 90), before the quantity scale-up at `T − SCALING_LEAD_MINUTES` (45). The restart then happens well before anyone is waiting on the countdown. A tier-up is never blocked for cost reasons; erring toward Standard is the safe side.
2. **Down is late, slow and rare.** The reconciler moves back to Basic only when **all** of these hold:
   - no window is active, and none starts within `SCALING_TIER_QUIET_HOURS` (for example 24). This merges nearby windows, so two races opening on the same day or a day apart keep the app on Standard in between, instead of down and up again.
   - at least `SCALING_TIER_MIN_DWELL_HOURS` (for example 6) have passed since the last tier change.
   - the formation has sat at the Standard baseline (quantity already back to 1) for at least 60 minutes, so a quantity change and a tier change never happen in the same hour.
   - it is inside `SCALING_TIER_DOWN_HOURS` in the race's time zone (for example 03:00–06:00), because the move down restarts everything.
3. **A hard budget on tier changes.** At most `SCALING_MAX_TIER_CHANGES_PER_DAY` (2: one up, one down) in any rolling 24 hours, counted from applied `tier_up`/`tier_down` rows in `scaling_events` (the database, not Redis). If a third would be needed, the scaler **freezes on Standard**, does nothing else to the tier, and alerts Rollbar at `critical`. Only a person releases it (`rake scaling:release_tier`). Being stuck on Standard costs about $1.20 a day, which is far cheaper than a restart loop.
4. **Moved openings don't cause flapping.** Windows are recomputed from `registration_open` on every run, but the down rules only look forward. If staff move an opening later while the app is already on Standard, the quiet-hours rule normally keeps it there. If they move it far enough away for every down rule to pass, it goes down once and comes back up once, inside the budget.
5. **A half-applied change is not a new change.** The tier move is one batch formation call. If Heroku rejects it or the job dies mid-call, the next run sees the same desired state and retries. Only a change confirmed by reading the formation back is recorded as `tier_up` or `tier_down`, so retries don't use up the budget, and an unconfirmed attempt is never counted as done.
6. **One controller owns the tier.** If Judoscale (or Heroku autoscaling) is added later, it may change only `web` **quantity**, within Standard, between a min and max. During a window the reconciler treats its desired quantity as a **minimum**: if the autoscaler has added dynos, the reconciler doesn't remove them. Outside windows the reconciler sets the autoscaler's limits back to the baseline instead of fighting it dyno by dyno. Neither may ever move the tier, so two controllers can't take turns undoing each other.
7. **A season floor for registration season.** `rake scaling:floor[standard,until]` writes a `floor` row (no config change, so no restart). While it's active the scaler never goes below Standard. This suits weeks with several openings, and it's what the owner would choose after deciding (7.7 item 2) that Standard is worth +$36 a month for the season.

```ruby
# app/services/scaling/tier_policy.rb (sketch)
module Scaling
  class TierPolicy
    def initialize(config:, events:, windows:, now: Time.current)
      @config, @events, @windows, @now = config, events, windows, now
    end

    # Returns the formation to apply: `desired` as is, or `desired` moved back onto the current tier
    # (Standard quantities collapse to 1 each on Basic) when the tier may not change yet.
    def constrain(current:, desired:)
      tier = decide(current_tier: Formations.tier(current), desired_tier: Formations.tier(desired))
      Formations.on_tier(desired, tier)
    end

    # current_tier / desired_tier are :basic or :standard. Returns the tier to apply.
    def decide(current_tier:, desired_tier:)
      return current_tier if current_tier == desired_tier
      return current_tier if frozen?                 # budget spent: stay put, already alerted
      return budget_exhausted!(current_tier) if changes_in_last_day >= @config.max_tier_changes_per_day

      desired_tier == :standard ? :standard : (may_go_down? ? :basic : current_tier)
    end

    private

    def may_go_down?
      @windows.none? { |w| w.active?(@now) || w.starts_within?(@now, @config.tier_quiet_hours.hours) } &&
        hours_since_last_tier_change >= @config.tier_min_dwell_hours &&
        @events.at_standard_baseline_since?(@now - 60.minutes) &&
        @config.tier_down_hours.cover?(@now.in_time_zone(@config.time_zone).hour) &&
        !@events.floor_active?(@now)
    end

    def budget_exhausted!(tier)
      @events.record!(:tier_frozen, tier:)
      Rollbar.critical("Scaling tier change budget exhausted; holding #{tier}")
      tier
    end
  end
end
```

Specs for the policy are plain unit tests over a list of windows and events, with Timecop, covering: two openings 3 hours apart (one up, no down between), an opening moved by 30 minutes, an opening moved by a week, a failed batch call retried for 10 runs (one recorded change), a third change in 24 hours (frozen on Standard plus a critical alert), a down request at 14:00 (waits for 03:00), and an active floor.

### 7.6 Configuration

Set config vars **days before** the launch. Each change creates a release and restarts every dyno, which is also why the pause switch doesn't live in an env var.

| Env var | Example | Purpose |
|---|---|---|
| `SCALING_MODE` | `off` \| `dry_run` \| `on` | Default `off`. Staging: `dry_run`, then `on` for the rehearsal |
| `SCALING_PLATFORM` | `heroku` | picks the adapter |
| `SCALING_APP` | `dogtag` | must equal `HEROKU_APP_NAME` |
| `SCALING_HEROKU_TOKEN` | (secret) | bot account, `--scope write`, `--expires-in 31536000` |
| `SCALING_BASELINE` | `web=1:basic,worker=1:basic` | formation outside any window |
| `SCALING_PROFILE_HEADLINER` | `web=8:standard-1x,worker=1:standard-1x` | featured race |
| `SCALING_PROFILE_DEFAULT` | *(empty = baseline)* or `web=2:standard-1x,worker=1:standard-1x` | other races |
| `SCALING_LEAD_MINUTES` / `SCALING_HOLD_MINUTES` | `45` / `120` | the window around `registration_open` |
| `SCALING_LOOKAHEAD_HOURS` | `48` | how far ahead to list upcoming windows (for the staff view and the T−24h preflight alert) |
| `SCALING_MAX` | `web=10,worker=2` | hard cap per process type |
| `SCALING_ALLOWED_SIZES` | `basic,standard-1x,standard-2x` | adding `performance-m` is a deliberate owner action |
| `SCALING_MAX_WINDOW_HOURS` | `6` | longer than this is a bug: return to baseline and alert |
| `SCALING_DB_CONNECTION_LIMIT` / `SCALING_REDIS_CONNECTION_LIMIT` | `20` / `20` | connection budget guard (update when the plans change) |
| `SCALING_TIER_LEAD_MINUTES` | `90` | move to Standard this long before the opening (before the quantity lead) |
| `SCALING_TIER_QUIET_HOURS` | `24` | stay on Standard if another window starts within this many hours |
| `SCALING_TIER_MIN_DWELL_HOURS` | `6` | minimum time on a tier before changing it again |
| `SCALING_TIER_DOWN_HOURS` | `3-6` | local hours (race time zone) when moving down to Basic is allowed |
| `SCALING_MAX_TIER_CHANGES_PER_DAY` | `2` | rolling 24 h budget; past it the scaler freezes on Standard and alerts |

**Pause or hold without a restart:** `rake scaling:pause[minutes]` and `rake scaling:hold[minutes]` write a row to `scaling_events` (`action: "pause"` or `"hold"`, `until`). The reconciler reads the latest row. Use the database, not Redis: Mini has no persistence. Both are capped (for example 12 h), and both alert when they expire.

**Audit log:** a `scaling_events` table (`text` columns per project conventions: `action`, `mode`, `source`, `reason`, `error`; `jsonb` `from_formation` and `to_formation`; `race_id`; `until`; `created_at`). It needs a migration. Later it could feed a small staff page. Every applied change also goes to Rollbar at `info` level, and failures at `error`. "Above baseline with no active window for more than 15 minutes" goes at `critical`.

### 7.7 Owner decisions
1. **Headliner profile:** dyno size and count (for example 8 × Standard-1X versus 3 × Performance-M), chosen after the staging load test. Plus a budget ceiling per launch.
2. **Baseline tier:** stay on Basic (switching tier for each window restarts both dynos twice, and there's no preboot), or move production to **Standard-1X permanently** (+$36 a month for web and worker). That allows quantity-only changes, preboot and Judoscale. **Decided 2026-12-12:** Standard-1X for registration season, scaled by hand with the manual runbook; the automatic reconciler is deferred, not rejected. When the season ends, moving back to Basic is part of the runbook.
3. **Data plans for registration season:** Postgres essential-2 ($20, in place) or standard-0 ($50, `pg:copy` with brief downtime; it isn't needed for the pooler, since that can't be used here). Redis premium-0 ($15, with persistence and HA) or premium-1 ($30). Upgrade **days** before, not inside the window.
4. **Token ownership:** a bot account in a Heroku Team with Deploy on `dogtag` only. Who holds and rotates it.
5. App-level load reductions (section 3) and the correctness fixes (sections 4.6 and 4.7). Status 2026-12-12: team numbers fixed (PR #430); over-limit detected but not prevented (4.7); the Stripe timeout fix is PR #434, pending merge.
6. Whether to add Judoscale (a Gemfile change) and at which plan.
7. A second SMTP sender or a transactional provider for launch day.
8. Pausing `classy_org_member_cacher` during the window.

---

## 8. Capacity and cost for one window (T−30 min to T+2 h = 2.5 h)

Assumptions: section 3's per-request times, `WEB_CONCURRENCY=3`, Sidekiq concurrency 5, Standard-1X at $25/720 h ≈ $0.035/h, Performance-M at $0.347/h, per-second billing. Add-on prices are monthly maximums, prorated hourly.

| Scenario | Formation for the window | Dyno cost for the window | Data plans needed | If scale-down never happens (per month) |
|---|---|---|---|---|
| **S**: about 300 tabs | web 2 × Standard-1X, worker 1 × Standard-1X | 3 × 0.035 × 2.5 ≈ **$0.26** | current plans OK (PG 13/20, Redis about 14/20) | $75 vs $14 today |
| **M**: about 1,000 tabs | web 4 × Standard-1X, worker 1 × Standard-1X | 5 × 0.035 × 2.5 ≈ **$0.43** | **essential-2 + premium-0** (at the 20/20 limit otherwise) | $125 + data plans |
| **L**: about 2,000 tabs | web 8 × Standard-1X, worker 1 × Standard-1X | 9 × 0.035 × 2.5 ≈ **$0.78** | essential-2 + premium-0 (premium-1 for headroom) | $225 + data plans |
| **L, alternative** | web 3 × Performance-M (`WEB_CONCURRENCY=8`, a config change days before), worker 1 × Standard-1X | 3 × 0.347 × 2.5 + 0.09 ≈ **$2.70** | same | about $775 |

Data plan uplift if kept for the season (for example a month): essential-2 +$15, premium-0 +$12. Judoscale (optional): $0–$40 a month. Stripe, Classy and SMTP: no extra cost.

**The dyno time costs almost nothing; the cost risk is a formation left running.** Hence the baseline enforcement every tick, two runners, the max-window alert, and the Billing Alarm.

---

## 9. Pre-launch runbook checklist

This checklist assumes the reconciler. For the season the owner chose the manual path: use [`docs/runbooks/registration-season-scaling.md`](../runbooks/registration-season-scaling.md) instead.

**About 6 weeks before**
- [ ] Owner picks the profile, budget and data plans (7.7). If the expected volume could approach Stripe limits (it shouldn't), contact Stripe support at least 6 weeks ahead.
- [ ] Bot account and token created. Set `SCALING_*` on staging (`dry_run`) and production (`off`).

**2–3 weeks before: staging load test**
- [ ] Copy production data to staging (synthetic or restored, per existing practice). Create a test race opening at a known time, marked featured.
- [ ] Load test (k6 or similar) that replays the model in section 3: page loads, the 30 s poll, a synchronized T0 herd of V requests to `/api/v1/races`, then sign-in, create team, racers, questions, and **mock** payments (`MockPaymentRequirement`). Stripe discourages sandbox load tests. Add a sleep that mimics live Stripe latency if a realistic payment path is wanted.
- [ ] Measure: `X-Request-Start` queue time, p95 per endpoint, H11/H12/H13/R14 counts, Unicorn memory per process, Postgres connections (`pg:info`), Redis clients, Sidekiq latency, dyno boot time after a scale-up.
- [ ] Rehearse the reconciler with `SCALING_MODE=on` on staging: scale-up at T−lead, hold, scale-down. Also: move `registration_open` mid-window, delete the race mid-window, kill the worker mid-scale, run `scaling:pause` and `scaling:hold`, and revoke the token (the alert must fire).

**1 week before**
- [ ] Apply the data plan upgrades on production (`addons:upgrade` for essential-2 and premium-0), then verify the connection limits with `pg:info` and `redis:info`. Update `SCALING_*_CONNECTION_LIMIT`.
- [ ] Production `SCALING_MODE=dry_run`. Check Rollbar for the expected `would_apply` events against the real race.
- [ ] Freeze deploys from T−24 h to T+3 h. A release blocks formation changes, and the release phase uses a connection.

**Launch day**
- [ ] T−24 h: switch production to `SCALING_MODE=on` (this restarts dynos, so do it at a quiet hour, not near T0).
- [ ] T−lead (for example 45 min): confirm `heroku ps -a dogtag` shows the profile and both dynos are `up`. Warm up with a few requests to `/register`, `/api/v1/races` and `/api/v1/me` per dyno (random routing makes "per dyno" approximate).
- [ ] T−15 min: open the Heroku Metrics (response time, throughput, memory, errors), Rollbar, `/sidekiq`, and the Postgres connection count.
- [ ] T0 to T+30: watch for H11/H12, `too many connections`, Redis `max number of clients`, Sidekiq latency, and payment errors (`in_progress`, `stripe_error`). If something is saturated and connections allow it, run `rake scaling:hold[120]` and then scale by hand within the caps.
- [ ] T+hold: confirm the automatic return to baseline (Rollbar `applied` event, `heroku ps`). If it didn't happen, run the manual fallback below.

**Manual fallback** (for the owner to run; syntax to be checked on staging):
```bash
# up (Basic can't mix: move both process types)
heroku ps:scale web=8:standard-1x worker=1:standard-1x -a dogtag
# down
heroku ps:scale web=1:basic worker=1:basic -a dogtag
heroku ps -a dogtag
```

**Rollback / abort**
- Scaling problem: `rake scaling:pause[720]`, then run the manual commands above.
- App problem: `heroku rollback` (blocked while preboot is in progress). Maintenance mode only as a last resort, because it closes registration for everyone.
- Afterwards: export `scaling_events` and the metrics for the next year's runbook, and copy any profile changes into `docs/runbooks/`.

---

## 10. Open questions / not verified
- Whether `RAILS_SERVE_STATIC_FILES` is set, the buildpack order (the Node buildpack could set `WEB_CONCURRENCY` if it runs last; a 2021 Ruby buildpack change addresses this), preboot status, and whether the apps are team-owned (needed for a bot account with per-app permissions). I didn't run those commands.
- Whether Formation **batch** PATCH accepts `dyno_size: {name}`, and whether a single batch call can move `web` and `worker` from Basic to Standard (and back) atomically. Test on staging.
- Whether a `write`-scoped token can PATCH a formation (inferred, not stated).
- Real numbers for request time, SCrypt cost, Rails boot time, memory per Unicorn process, live Stripe latency, and `max_teams`.
- Classy rate limits. Which Judoscale plans include schedules and overrides. The Judoscale gem names.
- Heroku's SIGTERM-to-SIGKILL window (about 30 s, from memory).

---

## 11. Sources

Heroku
- [Platform API reference (Formation, Rate limits)](https://devcenter.heroku.com/articles/platform-api-reference)
- [OAuth (scopes, direct authorizations)](https://devcenter.heroku.com/articles/oauth)
- [Heroku CLI commands (`authorizations:create`)](https://devcenter.heroku.com/articles/heroku-cli-commands)
- [App permissions](https://devcenter.heroku.com/articles/app-permissions)
- [Dyno types](https://devcenter.heroku.com/articles/dyno-types)
- [Usage and billing](https://devcenter.heroku.com/articles/usage-and-billing)
- [Dyno tiers](https://devcenter.heroku.com/articles/dyno-tiers)
- [Scaling your dyno formation](https://devcenter.heroku.com/articles/scaling)
- [Dyno scaling and process limits](https://devcenter.heroku.com/articles/dyno-scaling-and-process-limits)
- [Autoscaling](https://devcenter.heroku.com/articles/autoscaling)
- [Preboot](https://devcenter.heroku.com/articles/preboot)
- [Dyno lifecycle](https://devcenter.heroku.com/articles/dyno-lifecycle)
- [Error codes](https://devcenter.heroku.com/articles/error-codes)
- [HTTP routing](https://devcenter.heroku.com/articles/http-routing)
- [Router 2.0: new apps default](https://devcenter.heroku.com/changelog-items/3296), [Basic requires Router 2.0](https://devcenter.heroku.com/changelog-items/3307), [Standard/Performance migration](https://devcenter.heroku.com/changelog-items/3313), [Legacy router EOL FAQ](https://help.heroku.com/JJ3M1TOM/common-runtime-legacy-router-end-of-life-faq)
- [Scheduler](https://devcenter.heroku.com/articles/scheduler)
- [Generations (Cedar vs Fir)](https://devcenter.heroku.com/articles/generations), [Fir GA changelog](https://devcenter.heroku.com/changelog-items/3188)
- [Dyno metadata](https://devcenter.heroku.com/articles/dyno-metadata)
- [Deploying Rails with Puma (Unicorn slow-client note, pool formula)](https://devcenter.heroku.com/articles/deploying-rails-applications-with-the-puma-web-server)
- [Ruby buildpack `WEB_CONCURRENCY` change](https://devcenter.heroku.com/changelog-items/2260), [2015 SENSIBLE_DEFAULTS](https://devcenter.heroku.com/changelog-items/618)
- [Postgres plans](https://devcenter.heroku.com/articles/heroku-postgres-plans), [Postgres pricing](https://elements.heroku.com/addons/heroku-postgresql), [Changing the Postgres plan](https://devcenter.heroku.com/articles/updating-heroku-postgres-databases), [Connection pooling](https://devcenter.heroku.com/articles/postgres-connection-pooling), [Connection limit increase, 2025-08-13](https://devcenter.heroku.com/changelog-items/3319)
- [Heroku Key-Value Store](https://devcenter.heroku.com/articles/heroku-redis), [Key-Value Store pricing](https://elements.heroku.com/addons/heroku-redis)
- [Billing Alarm add-on](https://elements.heroku.com/addons/billing-alarm)

Autoscalers and other platforms
- [Judoscale on Dev Center](https://devcenter.heroku.com/articles/judoscale), [Judoscale schedules](https://judoscale.com/docs/leveraging-schedules), [Judoscale pricing](https://judoscale.com/pricing), [Judoscale schedule redesign (newsletter)](https://buttondown.com/judoscale/archive/judoscale-news-scheduled-scaling-october-2024)
- [Render scaling](https://render.com/docs/scaling), [Render API: scale service](https://api-docs.render.com/reference/scale-service)
- [Fly autostop/autostart](https://fly.io/docs/launch/autostop-autostart/), [Fly scaling](https://fly.io/docs/reference/scaling/)
- [AWS Application Auto Scaling scheduled actions](https://docs.aws.amazon.com/autoscaling/application/userguide/create-scheduled-actions.html), [ECS scheduled actions](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/scheduled-action-create-policy.html)
- [KEDA cron scaler](https://keda.sh/docs/latest/scalers/cron/)

External services
- [Stripe rate limits (and load-testing guidance)](https://docs.stripe.com/rate-limits)
- [Classy rate limits (third-party profile, unconfirmed)](https://apis.io/rate-limits/classy-org/classy-org-rate-limits/)
- [MXRoute limits](https://docs.mxroute.com/docs/presales/limits.html)
- Sidekiq 7.3 capsules and Redis pools: `docs/capsule.md` in sidekiq v7.3.10 (via Context7)
- [PostgreSQL advisory lock functions](https://www.postgresql.org/docs/current/functions-admin.html#FUNCTIONS-ADVISORY-LOCKS) ("these two key spaces do not overlap", section 9.29.10)
