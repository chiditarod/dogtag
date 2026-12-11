import { test, expect, type Page } from '@playwright/test';
import { seed, type Seed } from '../helpers/seed';

/**
 * SPA end-to-end: opening the new-team page while a team is unfinished asks whether the racer meant to
 * continue it. The "Don't remind me again for this race" box is respected, per race, and only when ticked.
 */

interface Credentials {
  owner_email: string;
  owner_password: string;
  race_id: number;
  other_race_id: number;
  empty_race_id: number;
  team_names: string[];
  team_ids: number[];
  other_team_name: string;
}

let seeded: Seed<Credentials>;

const DIALOG = 'You already have teams in progress';
const DIALOG_ONE = 'You already have a team in progress';
const START_NEW = 'No, start a new team';
const DONT_REMIND = "Don't remind me again for this race";

async function logIn(page: Page, c: Credentials) {
  await page.goto('/register/login');
  await page.getByLabel('Email', { exact: true }).fill(c.owner_email);
  await page.getByLabel('Password', { exact: true }).fill(c.owner_password);
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page).not.toHaveURL(/\/register\/login/);
}

const newTeamUrl = (raceId: number) => `/register/races/${raceId}/teams/new`;

/** Waits for the racer's teams to load, so "no dialog" is asserted after the page could have decided. */
const teamsLoaded = (page: Page) =>
  page.waitForResponse((r) => r.url().endsWith('/api/v1/teams') && r.request().method() === 'GET');

/** The response lands a tick before React renders it; wait for a frame and a task so the page has decided. */
const settled = (page: Page) =>
  page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0))));

test.describe('SPA racers: in-progress teams dialog', () => {
  test.beforeAll(() => {
    seeded = seed<Credentials>('new_team_in_progress');
  });
  test.afterAll(() => seeded.dispose());

  test('lists every unfinished team and links to each', async ({ page }) => {
    const c = seeded.credentials;
    await logIn(page, c);
    await page.goto(newTeamUrl(c.race_id));

    const dialog = page.getByRole('dialog', { name: DIALOG });
    await expect(dialog).toBeVisible();
    for (const [index, name] of c.team_names.entries()) {
      await expect(dialog.getByRole('link', { name: new RegExp(name) })).toHaveAttribute(
        'href',
        `/register/teams/${c.team_ids[index]}`,
      );
    }

    await dialog.getByRole('link', { name: new RegExp(c.team_names[0]) }).click();
    await expect(page).toHaveURL(new RegExp(`/register/teams/${c.team_ids[0]}$`));
  });

  test('Escape and the backdrop do not dismiss it, and unticked it comes back next visit', async ({ page }) => {
    const c = seeded.credentials;
    await logIn(page, c);
    await page.goto(newTeamUrl(c.race_id));
    const dialog = page.getByRole('dialog', { name: DIALOG });
    await expect(dialog).toBeVisible();

    await page.keyboard.press('Escape');
    await page.mouse.click(2, 2);
    await expect(dialog).toBeVisible();

    await dialog.getByRole('button', { name: START_NEW }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByLabel('Team name')).toBeVisible();

    await page.reload();
    await expect(page.getByRole('dialog', { name: DIALOG })).toBeVisible();
  });

  test('ticking "Don\'t remind me again" is respected for that race only, across reloads', async ({ page }) => {
    const c = seeded.credentials;
    await logIn(page, c);
    await page.goto(newTeamUrl(c.race_id));
    const dialog = page.getByRole('dialog', { name: DIALOG });
    await dialog.getByRole('checkbox', { name: DONT_REMIND }).check();
    await dialog.getByRole('button', { name: START_NEW }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByLabel('Team name')).toBeVisible();

    await test.step('Reloading and revisiting the same race shows no dialog', async () => {
      const reloaded = teamsLoaded(page);
      await page.reload();
      await reloaded;
      await settled(page);
      await expect(page.getByLabel('Team name')).toBeVisible();
      await expect(page.getByRole('dialog')).toHaveCount(0);
      const revisited = teamsLoaded(page);
      await page.goto(newTeamUrl(c.race_id));
      await revisited;
      await settled(page);
      await expect(page.getByLabel('Team name')).toBeVisible();
      await expect(page.getByRole('dialog')).toHaveCount(0);
    });

    await test.step('The other race still asks', async () => {
      await page.goto(newTeamUrl(c.other_race_id));
      const other = page.getByRole('dialog', { name: DIALOG_ONE });
      await expect(other).toBeVisible();
      await expect(other.getByRole('link', { name: new RegExp(c.other_team_name) })).toBeVisible();
    });
  });

  test('the dialog fits a 320px screen without horizontal scroll', async ({ page }) => {
    const c = seeded.credentials;
    await page.setViewportSize({ width: 320, height: 640 });
    await logIn(page, c);
    // The previous test's opt-out lives in that test's own browser context, so this one asks again.
    await page.goto(newTeamUrl(c.race_id));
    const dialog = page.getByRole('dialog', { name: DIALOG });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('button', { name: START_NEW })).toBeInViewport();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    expect(overflow).toBe(false);
  });

  test('creating a first team in a race never shows the dialog on the way to the team page', async ({ page }) => {
    const c = seeded.credentials;
    await logIn(page, c);
    // Count every time this dialog appears, however briefly, from before the page loads.
    await page.addInitScript((title) => {
      const w = window as unknown as { __inProgressDialogSeen: number };
      w.__inProgressDialogSeen = 0;
      new MutationObserver(() => {
        const open = Array.from(document.querySelectorAll('[role="dialog"]')).some((d) =>
          d.textContent?.includes(title),
        );
        if (open) w.__inProgressDialogSeen += 1;
      }).observe(document, { childList: true, subtree: true });
    }, DIALOG_ONE);

    const loaded = teamsLoaded(page);
    await page.goto(newTeamUrl(c.empty_race_id));
    await loaded;
    await settled(page);
    await page.getByLabel('Team name', { exact: true }).fill('Test Team In Progress First');
    await page.getByLabel('Description', { exact: true }).fill('Our first cart');
    await page.getByLabel('Team years racing', { exact: true }).selectOption({ index: 1 });
    await page.getByRole('button', { name: 'Create team' }).click();
    await expect(page).toHaveURL(/\/register\/teams\/\d+$/);
    await settled(page);

    const seen = await page.evaluate(
      () => (window as unknown as { __inProgressDialogSeen: number }).__inProgressDialogSeen,
    );
    expect(seen).toBe(0);
  });
});
