# In-progress team reminder (design)

## Intent
Racers sometimes open "Start a team" for a race where they already have an unfinished team, and end up with duplicates. When they reach the new-team page and already have one or more unfinalized teams in that race, show a modal that asks whether they meant to continue one of those, with links.

## Goals
- Modal on `/races/:raceId/teams/new` listing every unfinalized team the user owns in that race (name, status chip, link to `/teams/:id`).
- Starting another team is always allowed ("No, start a new team"); some racers register 3+ teams.
- A "Don't remind me again for this race" checkbox suppresses the modal for that user and race.

## Non-goals / anti-goals
- No blocking, limits or confirmation steps on creating teams.
- No server change: no migration, no API change, no Gemfile/config change.
- Finalized teams never trigger the modal.

## Approaches
1. **Client-only check on the new-team page, preference in `localStorage` (chosen).** Reuses `useMyTeamsByRace()`; covers direct links and the legacy `/teams/new?race_id=` redirect. Trade-off: the opt-out is per browser.
2. Same, with the opt-out stored server-side. Follows the user across devices but needs a migration and endpoint; too heavy for a nudge.
3. Check on the race tile click. Misses direct links and redirects.

## Design
- Component `InProgressTeamsDialog` in `frontend/src/features/teams/components/`, built on `DialogSheet`. Escape and backdrop do not dismiss it (`closeOnBackdrop` off); the only exits are a team link or "No, start a new team".
- Shown by `NewTeamRoute` once the teams query has loaded, when this race has at least one team with `!checklist.finalized` and the opt-out is not set. Not shown while loading or on a query error. Shown once per visit.
- Opt-out key: `dogtag:new-team-reminder:v1:<user id>:<race id>` = `1`. Reads and writes are wrapped in try/catch with an in-memory fallback when storage is blocked. The key is written only when the box is checked and the user picks "No, start a new team"; following a team link does not store it.
- Copy goes in `frontend/src/locales/en.ts` with singular/plural wording. The status chip comes from `teamChip`.

## Testing
- Vitest: one team, several teams, none, finalized-only, opt-out set, opt-out saved on dismiss, storage blocked, teams query error.
- Playwright `tests/spa/new-team-in-progress.spec.ts` with its own `test_seeds:new_team_in_progress` task (unique `TEST_UNIQUE_ID`, `@example.com` emails) added to `test_seeds:cleanup`; check at 320px. The PR states whether the e2e spec was actually run.

## Left to the builder
Exact copy and layout, within the existing dialog styles and Bulletproof React folder layout.
