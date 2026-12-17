import { test, expect, type Page } from '@playwright/test';
import { seed, type Seed } from '../helpers/seed';

/** SPA end-to-end: :cartographer role isolation, staff nav landing, and owning-team access. */

interface Credentials {
  cartographer_id: number;
  cartographer_email: string;
  operator_email: string;
  admin_email: string;
  password: string;
  team_id: number;
  team_name: string;
  race_name: string;
}

let seeded: Seed<Credentials>;

async function login(page: Page, email: string, password: string) {
  await page.context().clearCookies();
  await page.goto('/register/login');
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page.getByRole('link', { name: 'My teams' })).toBeVisible();
}

const staffNav = (page: Page) => page.getByRole('navigation', { name: 'Staff' });

test.describe('SPA staff cartographer access', () => {
  test.describe.configure({ mode: 'serial' });

  test.beforeAll(() => {
    seeded = seed<Credentials>('staff_cartographer_access');
  });
  test.afterAll(() => seeded.dispose());

  test('cartographer lands on /staff/cartographer, is isolated from other staff pages, and still edits own team', async ({
    page,
  }) => {
    const c = seeded.credentials;
    await login(page, c.cartographer_email, c.password);

    await page.getByRole('link', { name: 'Staff', exact: true }).click();
    await expect(page).toHaveURL(/\/register\/staff\/cartographer$/);
    await expect(page.getByRole('heading', { name: 'Cartographer' })).toBeVisible();

    const nav = staffNav(page);
    await expect(nav.getByRole('link', { name: 'Cartographer' })).toBeVisible();
    await expect(nav.getByRole('link', { name: 'Races' })).toHaveCount(0);
    await expect(nav.getByRole('link', { name: 'Users' })).toHaveCount(0);
    await expect(nav.getByRole('link', { name: 'Emails' })).toHaveCount(0);
    await expect(nav.getByRole('link', { name: 'Payments' })).toHaveCount(0);

    for (const path of ['/register/staff/payments', '/register/staff/users', '/register/staff/races', '/register/staff/emails']) {
      await page.goto(path);
      await expect(page.getByRole('heading', { name: 'Not allowed' })).toBeVisible();
    }

    // Cartographer volunteering on a race still owns and edits their own team normally.
    await page.goto(`/register/teams/${c.team_id}`);
    await expect(page.getByRole('heading', { level: 1, name: c.team_name })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Staff', exact: true })).toHaveCount(0);

    await page.getByRole('button', { name: 'Edit team details' }).click();
    const renamed = `${c.team_name} Edited`;
    await page.getByLabel('Team name').fill(renamed);
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByRole('heading', { level: 1, name: renamed })).toBeVisible();
  });

  test('operator is blocked from /staff/cartographer', async ({ page }) => {
    const c = seeded.credentials;
    await login(page, c.operator_email, c.password);
    await expect(staffNav(page).getByRole('link', { name: 'Cartographer' })).toHaveCount(0);
    await page.goto('/register/staff/cartographer');
    await expect(page.getByRole('heading', { name: 'Not allowed' })).toBeVisible();
  });

  test('admin can open /staff/cartographer, sees Cartographer role checkbox on users, and layout fits at 320px', async ({
    page,
  }) => {
    const c = seeded.credentials;
    await login(page, c.admin_email, c.password);

    await page.goto(`/register/staff/users/${c.cartographer_id}`);
    await expect(page.getByRole('checkbox', { name: 'Cartographer' })).toBeChecked();

    await page.setViewportSize({ width: 320, height: 700 });
    await page.goto('/register/staff/cartographer');
    await expect(page.getByRole('heading', { name: 'Cartographer' })).toBeVisible();
    const width = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(width).toBeLessThanOrEqual(320);
  });
});
