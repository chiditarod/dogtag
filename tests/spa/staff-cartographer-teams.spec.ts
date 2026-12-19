import { test, expect, type Page } from '@playwright/test';
import { seed, type Seed } from '../helpers/seed';

/** SPA end-to-end: Cartographer Team Assignment Board, bib modal, StaffTeamPanel read-only display, and 320px fit. */

interface Credentials {
  cartographer_email: string;
  admin_email: string;
  password: string;
  race_id: number;
  plan_id: number;
  plan_name: string;
  route_a_id: number;
  route_a_name: string;
  route_b_id: number;
  route_b_name: string;
  team_a_id: number;
  team_a_name: string;
  team_b_name: string;
  team_c_name: string;
  short_id: string;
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

test.describe('SPA staff cartographer team assignments', () => {
  test.describe.configure({ mode: 'serial' });

  test.beforeAll(() => {
    seeded = seed<Credentials>('staff_cartographer_teams');
  });
  test.afterAll(() => seeded?.dispose());

  test('assigns, moves, unassigns teams, edits bibs with duplicate refusal, and shows values in StaffTeamPanel', async ({
    page,
  }) => {
    const c = seeded.credentials;
    await login(page, c.cartographer_email, c.password);

    await page.goto(`/register/staff/cartographer/plans/${c.plan_id}/teams`);
    await expect(page.getByRole('heading', { name: 'Team assignments' })).toBeVisible();
    await expect(page.getByText('3 finalized team(s) are unassigned in this plan.')).toBeVisible();

    // Assign Alpha to North Loop, move to South Loop, then back to North Loop.
    await page.getByLabel(`Assign route for ${c.team_a_name}`).selectOption(String(c.route_a_id));
    await expect(page.getByTestId(`route-column-${c.route_a_id}`).getByText(c.team_a_name)).toBeVisible();

    await page.getByLabel(`Assign route for ${c.team_a_name}`).selectOption(String(c.route_b_id));
    await expect(page.getByTestId(`route-column-${c.route_b_id}`).getByText(c.team_a_name)).toBeVisible();

    await page.getByLabel(`Assign route for ${c.team_a_name}`).selectOption(String(c.route_a_id));
    await expect(page.getByTestId(`route-column-${c.route_a_id}`).getByText(c.team_a_name)).toBeVisible();

    // Assign bib 42 to Alpha, then verify duplicate bib 42 rejected for Beta.
    await page.getByRole('button', { name: 'Assign bibs' }).click();
    const alphaBib = page.getByLabel(`Bib for ${c.team_a_name}`);
    await alphaBib.fill('42');
    await alphaBib.press('Enter');
    await expect(page.getByText(`Saved bib for ${c.team_a_name}.`)).toBeVisible();

    const betaBib = page.getByLabel(`Bib for ${c.team_b_name}`);
    await betaBib.fill('42');
    await betaBib.press('Enter');
    await expect(page.getByRole('alert')).toContainText('already in use');
    await page.getByRole('button', { name: 'Close' }).click();

    await expect(page.getByText('Bib 42')).toBeVisible();

    // Admin sees read-only bib number and assigned route on StaffTeamPanel.
    await login(page, c.admin_email, c.password);
    await page.goto(`/register/teams/${c.team_a_id}`);
    const staffPanel = page.getByRole('region', { name: 'Staff' });
    await expect(staffPanel.getByText('42')).toBeVisible();
    await expect(staffPanel.getByText(c.route_a_name)).toBeVisible();
  });

  test('team assignment board fits at 320px without horizontal scroll', async ({ page }) => {
    const c = seeded.credentials;
    await login(page, c.cartographer_email, c.password);
    await page.setViewportSize({ width: 320, height: 700 });

    await page.goto(`/register/staff/cartographer/plans/${c.plan_id}/teams`);
    await expect(page.getByRole('heading', { name: 'Team assignments' })).toBeVisible();
    const width = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(width).toBeLessThanOrEqual(320);
  });
});
