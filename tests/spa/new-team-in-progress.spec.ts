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
      await expect(page.getByLabel('Team name')).toBeVisible();
      await expect(page.getByRole('dialog')).toHaveCount(0);
      const revisited = teamsLoaded(page);
      await page.goto(newTeamUrl(c.race_id));
      await revisited;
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
});
