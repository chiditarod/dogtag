import { test, expect, type Page } from '@playwright/test';
import { seed, type Seed } from '../helpers/seed';

/**
 * SPA end-to-end: old racer and staff URLs land on the SPA.
 *
 * Seeded credentials (`test_seeds:legacy_redirects`, all @example.com):
 *   captain_email / captain_password  the owner of the team (racers cannot sign in to staff pages)
 *   team_id, team_name, race_id       the owner's team in an open race
 *   reset_token                       a second user's fresh password reset token
 *   admin_email / admin_password      an admin, for the old staff URLs
 *   short                             the first 8 characters of the unique id (in the team and race names)
 */

interface Credentials {
  captain_email: string;
  captain_password: string;
  team_id: number;
  team_name: string;
  race_id: number;
  race_name: string;
  reset_token: string;
  admin_email: string;
  admin_password: string;
  short: string;
}

let seeded: Seed<Credentials>;

async function login(page: Page, email: string, password: string) {
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Log in' }).click();
}

test.describe('Legacy racer URLs', () => {
  test.beforeAll(() => {
    seeded = seed<Credentials>('legacy_redirects');
  });
  test.afterAll(() => seeded.dispose());
  test.use({ viewport: { width: 320, height: 700 } });

  test('the old home page lands on the race list', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveURL(/\/register\/?$/);
    await expect(page.getByRole('heading', { name: 'Choose your race' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);

    await page.goto('/races');
    await expect(page).toHaveURL(/\/register\/?$/);
    await page.goto('/login');
    await expect(page).toHaveURL(/\/register\/login$/);
  });

  test('an old team link asks for a login, then opens the team in the SPA', async ({ page }) => {
    const c = seeded.credentials;
    await page.goto(`/teams/${c.team_id}`);
    await expect(page).toHaveURL(/\/register\/login\?next=/);

    await login(page, c.captain_email, c.captain_password);
    await expect(page).toHaveURL(new RegExp(`/register/teams/${c.team_id}$`));
    await expect(page.getByRole('heading', { name: c.team_name })).toBeVisible();

    // The old nested racer pages end on the team page too.
    await page.goto(`/teams/${c.team_id}/people/new`);
    await expect(page).toHaveURL(new RegExp(`/register/teams/${c.team_id}$`));
    await expect(page.getByRole('heading', { name: c.team_name })).toBeVisible();
  });

  test('an old password reset link opens the SPA reset page', async ({ page }) => {
    const c = seeded.credentials;
    await page.goto(`/password_resets/${c.reset_token}/edit`);
    await expect(page).toHaveURL(new RegExp(`/register/reset-password/${c.reset_token}$`));
    await expect(page.getByRole('heading', { name: 'Choose a new password' })).toBeVisible();
  });

  test('old account and registrations links open their SPA pages when logged in', async ({ page }) => {
    const c = seeded.credentials;
    await page.goto('/register/login');
    await login(page, c.captain_email, c.captain_password);
    await expect(page.getByRole('link', { name: 'My teams' })).toBeVisible();

    await page.goto('/account');
    await expect(page).toHaveURL(/\/register\/account$/);

    await page.goto(`/races/${c.race_id}/registrations`);
    await expect(page).toHaveURL(new RegExp(`/register/races/${c.race_id}/registrations$`));
    await expect(page.getByRole('heading', { name: "Who's registered" })).toBeVisible();
  });
});

test.describe('Old staff URLs', () => {
  test.beforeAll(() => {
    seeded = seed<Credentials>('legacy_redirects');
  });
  test.afterAll(() => seeded.dispose());
  test.use({ viewport: { width: 1280, height: 800 } });

  test('an admin lands on the SPA staff pages from the old bookmarks', async ({ page }) => {
    const c = seeded.credentials;
    await page.goto('/register/login');
    await login(page, c.admin_email, c.admin_password);
    await expect(page.getByRole('link', { name: 'My teams' }).or(page.getByRole('navigation', { name: 'Staff' }))).toBeVisible();

    await page.goto('/users');
    await expect(page).toHaveURL(/\/register\/staff\/users$/);
    await expect(page.getByRole('navigation', { name: 'Staff' })).toBeVisible();

    await page.goto('/sent_emails');
    await expect(page).toHaveURL(/\/register\/staff\/emails$/);

    await page.goto('/races/new');
    await expect(page).toHaveURL(/\/register\/staff\/races\/new$/);

    await page.goto(`/races/${c.race_id}/edit`);
    await expect(page).toHaveURL(new RegExp(`/register/staff/races/${c.race_id}/edit$`));
  });
});
