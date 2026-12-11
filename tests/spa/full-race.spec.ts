import { test, expect, type Locator, type Page } from '@playwright/test';
import { fillSecret } from '../e2e/fill-secret';
import { seed, type Seed } from '../helpers/seed';

/**
 * A full race is closed to racers: the tile says Full with no Start link, the new-team page
 * says so, the owner's unfinished team can still be edited (the captain) but its fee card has
 * no Pay, and Who's registered has no waitlist.
 */

interface Credentials {
  race_id: number;
  race_name: string;
  owner_email: string;
  visitor_email: string;
  password: string;
  team_id: number;
  team_name: string;
  racers: { id: number; name: string }[];
}

let seeded: Seed<Credentials>;

async function logIn(page: Page, email: string) {
  await page.goto('/register/login');
  await page.getByLabel('Email', { exact: true }).fill(email);
  await fillSecret(page.getByLabel('Password', { exact: true }), seeded.credentials.password);
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page).not.toHaveURL(/\/register\/login/);
}

function tile(page: Page, raceName: string): Locator {
  return page
    .getByRole('listitem')
    .filter({ has: page.getByRole('heading', { level: 2, name: raceName, exact: true }) });
}

async function expectNoSideScroll(page: Page, width: number) {
  const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(scrollWidth).toBeLessThanOrEqual(width);
}

test.describe('SPA full race', () => {
  test.beforeAll(() => {
    seeded = seed<Credentials>('full_race');
  });
  test.afterAll(() => seeded.dispose());

  for (const width of [1280, 320]) {
    test(`at ${width}px the tile says Full with no Start link and the new-team page says the race is full`, async ({
      page,
    }) => {
      const c = seeded.credentials;
      await page.setViewportSize({ width, height: 900 });
      await logIn(page, c.visitor_email);

      await page.goto('/register');
      const full = tile(page, c.race_name);
      await expect(full.getByText('Full', { exact: true })).toBeVisible();
      await expect(full.getByRole('link', { name: /Start/ })).toHaveCount(0);
      await expectNoSideScroll(page, width);

      await page.goto(`/register/races/${c.race_id}/teams/new`);
      await expect(page.getByText('This race is full.')).toBeVisible();
      await expect(page.getByLabel('Team name')).toHaveCount(0);
      await expectNoSideScroll(page, width);
    });
  }

  test('the owner can still change the captain, but the fee card is closed with no Pay', async ({ page }) => {
    const c = seeded.credentials;
    const [ada, bo] = c.racers;
    await page.setViewportSize({ width: 1280, height: 900 });
    await logIn(page, c.owner_email);
    await page.goto(`/register/teams/${c.team_id}`);
    const racers = page.getByRole('group', { name: 'Racers' });
    await expect(racers.getByText(ada.name, { exact: true })).toBeVisible();

    await test.step('Ada is captain; Bo offers Make captain', async () => {
      await expect(page.locator('[data-captain="true"]')).toContainText(ada.name);
      await expect(racers.getByRole('button', { name: `Make ${bo.name} captain` })).toBeVisible();
    });

    await test.step('Making Bo captain sticks after a reload', async () => {
      await racers.getByRole('button', { name: `Make ${bo.name} captain` }).click();
      await expect(page.locator('[data-captain="true"]')).toContainText(bo.name);
      await page.reload();
      await expect(racers.getByText(bo.name, { exact: true })).toBeVisible();
      await expect(page.locator('[data-captain="true"]')).toContainText(bo.name);
      await expect(racers.getByRole('button', { name: `Make ${ada.name} captain` })).toBeVisible();
    });

    await test.step('The fee card says payment is closed and offers no Pay', async () => {
      await expect(page.getByText('This race is full, so payment is closed.')).toBeVisible();
      await expect(page.getByRole('button', { name: /^Pay/ })).toHaveCount(0);
    });
  });

  test("Who's registered shows Still registering and no waitlist", async ({ page }) => {
    const c = seeded.credentials;
    await logIn(page, c.visitor_email);
    await page.goto(`/register/races/${c.race_id}/registrations`);
    await expect(page.getByRole('tab', { name: /^Still registering/ })).toBeVisible();
    await expect(page.getByRole('tab', { name: /Waitlist/ })).toHaveCount(0);
  });
});
