import { test, expect, type Locator, type Page } from '@playwright/test';
import { fillSecret } from '../e2e/fill-secret';
import { seed, type Seed } from '../helpers/seed';

/**
 * SPA end-to-end: Super Bonus Passes. An operator grants a latecomer a pass for a full race and a
 * racer a pass for a closed race; each starts or finishes a team with it, pays the mock fee and the
 * team finalizes. The ticket disappears and the staff user page shows the pass as Used.
 *
 * Seeded credentials (`test_seeds:bonus_pass`, all @example.com, one shared password): an operator,
 * a latecomer with no team (full race), a racer with an empty team in the closed race.
 */

interface Credentials {
  short: string;
  password: string;
  operator_email: string;
  latecomer_email: string;
  latecomer_id: number;
  latecomer_name: string;
  racer_email: string;
  racer_id: number;
  racer_name: string;
  full_race_id: number;
  full_race_name: string;
  closed_race_id: number;
  closed_race_name: string;
  closed_team_id: number;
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

async function expectNoSideScroll(page: Page, width = 320) {
  const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(scrollWidth).toBeLessThanOrEqual(width);
}

function raceSection(page: Page, raceName: string): Locator {
  return page.getByRole('region', { name: 'Super Bonus Passes' }).locator('section').filter({
    has: page.getByRole('heading', { level: 3, name: raceName, exact: true }),
  });
}

async function grantPass(page: Page, userId: number, raceName: string) {
  await page.goto(`/register/staff/users/${userId}`);
  const section = raceSection(page, raceName);
  await expect(section).toBeVisible();
  await section.getByRole('form', { name: `Grant passes for ${raceName}` }).getByRole('button', { name: 'Grant' }).click();
  await expect(section.getByText('Available', { exact: true })).toBeVisible();
}

/** Adds two racers, makes the first captain and pays the mock fee; the team finalizes. */
async function finishTeam(page: Page, label: string) {
  const racers = page.getByRole('group', { name: 'Racers' });
  for (let i = 1; i <= 2; i += 1) {
    await racers.getByRole('button', { name: '+ Add someone new' }).first().click();
    const form = page.getByRole('form', { name: 'Add a racer' });
    await form.getByLabel('First name').fill(`${label}${i}`);
    await form.getByLabel('Last name').fill('Pusher');
    await form.getByLabel('Email', { exact: true }).fill(`${label.toLowerCase()}${i}-${seeded.uniqueId}@example.com`);
    await form.getByLabel('Phone').pressSequentially('3125550144');
    await form.getByLabel('Years racing', { exact: true }).fill('2');
    await form.getByRole('button', { name: 'Save' }).click();
    await expect(racers.getByText(`${label}${i} Pusher`, { exact: true })).toBeVisible();
  }
  await racers.getByRole('button', { name: `Make ${label}1 Pusher captain` }).click();
  await expect(racers.locator('[data-captain="true"]').getByText(`${label}1 Pusher`, { exact: true })).toBeVisible();

  await page.getByRole('group', { name: 'Registration fee' }).getByRole('button', { name: 'Mock pay' }).click();
  const done = page.getByRole('dialog', { name: "You're fully registered!" });
  await expect(done).toBeVisible({ timeout: 30_000 });
  await done.getByRole('button', { name: 'Got it' }).click();
  await expect(page.getByRole('img', { name: 'Super Bonus Pass in use' })).toHaveCount(0);
  await expect(page.getByText(/^Team #\d+/).first()).toBeVisible();
}

test.describe('SPA Super Bonus Pass', () => {
  test.describe.configure({ mode: 'serial' });
  test.use({ viewport: { width: 1280, height: 900 } });

  test.beforeAll(() => {
    seeded = seed<Credentials>('bonus_pass');
  });
  test.afterAll(() => seeded.dispose());

  test('the operator grants one pass to each user and the staff page shows it Available', async ({ page }) => {
    const c = seeded.credentials;
    await logIn(page, c.operator_email);
    await grantPass(page, c.latecomer_id, c.full_race_name);
    await grantPass(page, c.racer_id, c.closed_race_name);
    await expect(raceSection(page, c.closed_race_name).getByText('1 available', { exact: false })).toBeVisible();
  });

  test('the latecomer starts a team in the full race with the pass, pays and finalizes', async ({ page }) => {
    const c = seeded.credentials;
    await logIn(page, c.latecomer_email);
    await page.goto('/register');
    const full = tile(page, c.full_race_name);
    await expect(full.getByRole('img', { name: '1 Super Bonus Pass for this race' })).toBeVisible();
    await expect(full.getByText('SUPER BONUS PASS × 1')).toBeVisible();

    await page.setViewportSize({ width: 320, height: 800 });
    await expectNoSideScroll(page);
    await page.setViewportSize({ width: 1280, height: 900 });

    await full.getByRole('link', { name: 'Start a team with your pass' }).click();
    await expect(page.getByLabel('Team name')).toBeVisible();
    await page.setViewportSize({ width: 320, height: 800 });
    await expectNoSideScroll(page);
    await page.setViewportSize({ width: 1280, height: 900 });

    await page.getByLabel('Team name').fill(`Test Team Late ${c.short}`);
    await page.getByLabel('Description').fill('Late but legal');
    await page.getByLabel('Team years racing', { exact: true }).selectOption({ index: 1 });
    await page.getByRole('button', { name: 'Create team' }).click();
    await expect(page).toHaveURL(/\/register\/teams\/\d+$/);
    await expect(page.getByRole('img', { name: 'Super Bonus Pass in use' })).toBeVisible();

    await finishTeam(page, `Late${c.short}`);

    await page.goto('/register');
    await expect(tile(page, c.full_race_name).getByRole('img', { name: /Super Bonus Pass/ })).toHaveCount(0);
    await expect(tile(page, c.full_race_name).getByRole('link', { name: 'Start a team with your pass' })).toHaveCount(0);
  });

  test('the racer finishes the unfinished team in the closed race with the pass', async ({ page }) => {
    const c = seeded.credentials;
    await logIn(page, c.racer_email);
    await page.goto('/register');
    await expect(tile(page, c.closed_race_name).getByText('SUPER BONUS PASS × 1')).toBeVisible();

    await page.goto(`/register/teams/${c.closed_team_id}`);
    await finishTeam(page, `Closed${c.short}`);

    await page.goto('/register');
    await expect(tile(page, c.closed_race_name).getByRole('img', { name: /Super Bonus Pass/ })).toHaveCount(0);
  });

  test('the staff page shows both passes Used', async ({ page }) => {
    const c = seeded.credentials;
    await logIn(page, c.operator_email);
    for (const [userId, raceName] of [
      [c.latecomer_id, c.full_race_name],
      [c.racer_id, c.closed_race_name],
    ] as const) {
      await page.goto(`/register/staff/users/${userId}`);
      const section = raceSection(page, raceName);
      await expect(section.getByText('Used', { exact: true })).toBeVisible();
      await expect(section.getByText('0 available · 0 reserved · 1 used · 0 revoked')).toBeVisible();
    }
    await page.setViewportSize({ width: 320, height: 800 });
    await expectNoSideScroll(page);
  });
});
