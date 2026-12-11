# In-progress team reminder Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** On `/races/:raceId/teams/new`, warn a racer who already has unfinalized teams in that race, link to each, and let them opt out per race.

**Architecture:** Frontend only. `NewTeamRoute` reads the user's teams through the existing `useMyTeamsByRace()`, and a new `InProgressTeamsDialog` (built on `DialogSheet`) shows when this race has unfinalized teams and no opt-out is stored. The opt-out lives in `localStorage` behind a small try/catch helper with an in-memory fallback.

**Tech Stack:** React 19, TypeScript, Vitest + MSW, Playwright (`tests/spa/`), Rails rake seed.

**Spec:** `docs/superpowers/specs/2026-12-10-in-progress-team-reminder-design.md`

## Global Constraints

- Bulletproof React layout: new files under `frontend/src/features/teams/{components,utils}`; `@` alias for `src`.
- All copy through `t()` in `frontend/src/locales/en.ts`; no Gemfile, config, migration or API change.
- Opt-out key is exactly `dogtag:new-team-reminder:v1:<user id>:<race id>` with value `1`.
- Escape and backdrop must NOT dismiss the dialog (`closeOnBackdrop` off; Escape ignored).
- Works at 320px with no horizontal scroll.
- Every SPA feature needs Vitest tests and a Playwright spec in `tests/spa/` seeded by its own `test_seeds:*` task (unique `TEST_UNIQUE_ID`, `@example.com` emails) added to `test_seeds:cleanup`. The PR states whether the e2e spec was run.
- Commit only this task's changes; messages end with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.

## Review Focus

- Teams query still loading: no dialog flash, form usable. (Task 2 test)
- Teams query errors: no dialog, form still works. (Task 2 test)
- `localStorage` throws (private window): dialog still works and opt-out holds for the session. (Task 1 test)
- User has teams in other races only: no dialog. (Task 2 test)
- Team gets finalized between visits: no dialog for finalized-only. (Task 2 test)

---

### Task 1: Opt-out storage and dialog component

**Files:**
- Create: `frontend/src/features/teams/utils/new-team-reminder.ts`
- Create: `frontend/src/features/teams/components/in-progress-teams-dialog.tsx`
- Test: `frontend/src/features/teams/utils/new-team-reminder.test.ts`, `frontend/src/features/teams/components/in-progress-teams-dialog.test.tsx`
- Modify: `frontend/src/locales/en.ts`

**Interfaces:**
- Produces: `reminderKey(userId: number, raceId: number): string`; `isReminderOff(userId: number, raceId: number): boolean`; `setReminderOff(userId: number, raceId: number): void`.
- Produces: `InProgressTeamsDialog({ teams, onStartNew }: { teams: Team[]; onStartNew: (dontRemind: boolean) => void })`, where `Team` is from `@/types/api`.

- [ ] **Step 1: Write failing storage tests** in `new-team-reminder.test.ts`: `reminderKey(3, 7)` equals `dogtag:new-team-reminder:v1:3:7`; `isReminderOff` is false by default, true after `setReminderOff`; with `Storage.prototype.getItem`/`setItem` mocked to throw, `setReminderOff(3, 7)` does not throw and `isReminderOff(3, 7)` is true (in-memory fallback), while `isReminderOff(3, 8)` stays false.
- [ ] **Step 2: Run** `npm --prefix frontend test -- new-team-reminder` and confirm FAIL (module missing).
- [ ] **Step 3: Implement the three functions** in `new-team-reminder.ts`; follow the in-memory-mark pattern the guided tour uses in `frontend/src/features/tour/`.
- [ ] **Step 4: Run** the same command; expect PASS.
- [ ] **Step 5: Write failing dialog tests** in `in-progress-teams-dialog.test.tsx` (render inside the app's router helper): with two teams, the dialog has role `dialog`, lists both names as links to `/teams/<id>`, shows each `teamChip`, and uses the plural title; with one team it uses the singular title; clicking "No, start a new team" calls `onStartNew(false)`, and with the checkbox ticked calls `onStartNew(true)`; pressing Escape and clicking the backdrop do not call `onStartNew`.
- [ ] **Step 6: Run** `npm --prefix frontend test -- in-progress-teams-dialog`; expect FAIL.
- [ ] **Step 7: Implement `InProgressTeamsDialog`** with `DialogSheet` (`closeOnBackdrop` off, `onClose` a no-op so Escape does nothing), `useId` for the title, the existing `teamChip` for status, a checkbox labelled by the new copy, and the "No, start a new team" button as the only dismiss. Add singular/plural title, body, link, checkbox and button copy to `en.ts` under a `teams.inProgress.*` prefix, following how `en.ts` handles plurals today.
- [ ] **Step 8: Run** both test files; expect PASS.
- [ ] **Step 9: Commit** (`Add in-progress teams dialog and reminder storage`).

### Task 2: Wire into the new-team page

**Files:**
- Modify: `frontend/src/app/routes/new-team.tsx`
- Test: `frontend/src/app/routes/new-team.test.tsx` (create; model on `create-team-form.test.tsx` using `renderApp('/races/1/teams/new')` with MSW handlers for `/api/v1/csrf`, `/me`, `/races/1`, `/teams`)

**Interfaces:**
- Consumes: `useMyTeamsByRace()` (`Map<raceId, Team[]>`), `useMe`-style current user id, and Task 1's `isReminderOff`, `setReminderOff`, `InProgressTeamsDialog`.

- [ ] **Step 1: Write failing tests**: (a) one unfinalized team in race 1 shows the dialog; (b) two show both; (c) finalized-only shows none; (d) unfinalized teams only in race 2 show none; (e) opt-out set beforehand shows none; (f) ticking the checkbox and choosing "No, start a new team" closes the dialog, stores the key and leaves the "Create your team" form usable; (g) choosing it without the checkbox stores nothing; (h) a `/teams` 500 shows no dialog and the form renders; (i) a link in the dialog navigates to `/teams/<id>` and stores nothing; (j) the dialog is not shown while `/teams` is still pending. Call `localStorage.clear()` in `afterEach`.
- [ ] **Step 2: Run** `npm --prefix frontend test -- new-team`; expect FAIL.
- [ ] **Step 3: Modify `NewTeamRoute`** so the dialog renders only when the teams query has succeeded, this race has teams with `!checklist.finalized`, `isReminderOff` is false and it has not been dismissed this visit (local state). `onStartNew(dontRemind)` hides it and calls `setReminderOff` only when `dontRemind` is true.
- [ ] **Step 4: Run** the full frontend suite `npm --prefix frontend test`; expect all PASS.
- [ ] **Step 5: Commit** (`Show in-progress teams dialog on the new-team page`).

### Task 3: Seed, Playwright spec and docs

**Files:**
- Modify: `lib/tasks/test_seeds.rake` (new `test_seeds:new_team_in_progress`, add to `test_seeds:cleanup`)
- Create: `tests/spa/new-team-in-progress.spec.ts`
- Modify: `CLAUDE.md`, and `README.md` only if a command changed (none expected)

- [ ] **Step 1: Add the seed**: an open race, a racer with two unfinalized teams and, in a second open race, one finalized team (unique `TEST_UNIQUE_ID`, `@example.com` emails, race names starting `Race `). Add its cleanup to `test_seeds:cleanup`.
- [ ] **Step 2: Write the spec** modelled on `tests/spa/team-captain.spec.ts` (seed in `beforeAll`, dispose in `afterAll`, log in at `/register/login`): visiting the new-team page of the first race shows a dialog with both team links; following one lands on `/register/teams/<id>`; returning, choosing "No, start a new team" with the checkbox ticked lets the team be created; revisiting shows no dialog; the second race shows no dialog; at 320px the dialog has no horizontal scroll.
- [ ] **Step 3: Run** with a separate DB: `DATABASE_URL=postgres://postgres@localhost/dogtag_test_2 npm --prefix frontend run build` then `npx playwright test tests/spa/new-team-in-progress.spec.ts` (add `PIDFILE=tmp/pids/e2e-3199.pid TEST_PORT=3199` if another server is running). Expect PASS; record whether it ran for the PR.
- [ ] **Step 4: Add a CLAUDE.md bullet** under Registration SPA: the dialog, opt-out key, trigger rule, and the seed/spec names.
- [ ] **Step 5: Commit** (`Add e2e spec and notes for the in-progress teams dialog`).
