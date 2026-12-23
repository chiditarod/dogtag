import { test, expect, type Page } from '@playwright/test';
import { seed, type Seed } from '../helpers/seed';

/** SPA end-to-end: Cartographer Team Assignments board (drift banner, filters, Display popover, capacity, bibs, PDFs), StaffTeamPanel read-only display, and 320px fit. */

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
    const banner = page.getByTestId('drift-banner');
    await expect(banner.getByText('3 finalized team(s) are unassigned in this plan.')).toBeVisible();
    await expect(banner.getByRole('button', { name: 'Auto-assign 3 new team(s)' })).toBeVisible();

    // Decluttered toolbar: search, Show teams select, the race's filter field, and no view toggles in the bar.
    await expect(page.getByRole('searchbox', { name: 'Search teams' })).toBeVisible();
    const showTeams = page.getByLabel('Show teams');
    await expect(showTeams.locator('option')).toHaveText(['All teams', 'Rookies only', 'Split buddies', 'Unassigned only']);
    const themeFilter = page.getByLabel('cart_theme', { exact: true });
    await expect(themeFilter.locator('option')).toHaveText(['All', 'Pirates', 'Space']);
    await expect(page.getByLabel('Show route distance')).toHaveCount(0);

    // The dynamic filter field narrows the board and shows a chip.
    await themeFilter.selectOption('Pirates');
    await expect(page).toHaveURL(/f_cart_theme=Pirates/);
    await expect(page.getByText(c.team_c_name, { exact: true }).first()).toBeVisible();
    await expect(page.getByText(c.team_a_name, { exact: true })).toHaveCount(0);
    await expect(page.getByRole('list', { name: 'Active filters' }).getByText('cart_theme: Pirates')).toBeVisible();
    await page.getByRole('button', { name: 'Clear all' }).click();
    await expect(page.getByText(c.team_a_name, { exact: true }).first()).toBeVisible();
    await expect(page).not.toHaveURL(/f_cart_theme/);

    // Verify buddy chips, rookie badge, and cluster select before assigning.
    await expect(page.getByText('Other buddies: The Ghost Cart')).toBeVisible();
    await expect(page.getByText('Rookie', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Select cluster' }).first().click();
    await expect(page.getByText('Assign selected (2) to')).toBeVisible();

    await showTeams.selectOption('rookies');
    await expect(page.getByText(c.team_a_name, { exact: true }).first()).toBeVisible();
    await expect(page.getByText(c.team_b_name, { exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'Remove filter Rookies only' }).click();
    await expect(page.getByText(c.team_b_name, { exact: true }).first()).toBeVisible();

    // Assign Alpha to North Loop and Beta to South Loop so both are split buddies.
    await page.getByLabel(`Assign route for ${c.team_a_name}`).selectOption(String(c.route_a_id));
    await expect(page.getByTestId(`route-column-${c.route_a_id}`).getByText(c.team_a_name)).toBeVisible();
    await page.getByLabel(`Assign route for ${c.team_b_name}`).selectOption(String(c.route_b_id));
    await expect(page.getByTestId(`route-column-${c.route_b_id}`).getByText(c.team_b_name, { exact: true })).toBeVisible();
    await expect(page.getByText('Split buddy', { exact: true }).first()).toBeVisible();

    // The drift banner's split buddies pill filters the board to split teams (and back).
    const splitPill = page.getByRole('button', { name: /\d+ split buddies/ });
    await splitPill.click();
    await expect(splitPill).toHaveAttribute('aria-pressed', 'true');
    await expect(page).toHaveURL(/show=split/);
    await expect(page.getByText(c.team_c_name)).not.toBeVisible();
    await splitPill.click();
    await expect(page.getByText(c.team_c_name, { exact: true }).first()).toBeVisible();

    // The Show teams select does the same through the URL.
    await page.getByLabel('Show teams').selectOption('split');
    await expect(page.getByText(c.team_c_name)).not.toBeVisible();
    await page.getByRole('button', { name: 'Remove filter Split buddies' }).click();
    await expect(page.getByText(c.team_c_name, { exact: true }).first()).toBeVisible();

    // Unassign Beta, move Alpha to South Loop, then back to North Loop.
    await page.getByLabel(`Assign route for ${c.team_b_name}`).selectOption('');
    await expect(page.getByText('Split buddy', { exact: true })).toHaveCount(0);

    await page.getByLabel(`Assign route for ${c.team_a_name}`).selectOption(String(c.route_b_id));
    await expect(page.getByTestId(`route-column-${c.route_b_id}`).getByText(c.team_a_name)).toBeVisible();

    await page.getByLabel(`Assign route for ${c.team_a_name}`).selectOption(String(c.route_a_id));
    await expect(page.getByTestId(`route-column-${c.route_a_id}`).getByText(c.team_a_name)).toBeVisible();

    // One click on the banner's Auto-assign pulls Beta onto Alpha's route and balances Gamma onto South Loop.
    await expect(page.getByTestId('drift-banner').getByText('2 finalized team(s) are unassigned in this plan.')).toBeVisible();
    await page.getByTestId('drift-banner').getByRole('button', { name: 'Auto-assign 2 new team(s)' }).click();
    await expect(page.getByText(/Placed \d+ team\(s\)/)).toBeVisible();
    await expect(page.getByTestId(`route-column-${c.route_a_id}`).getByText(c.team_b_name, { exact: true })).toBeVisible();
    await expect(page.getByTestId('drift-banner').getByText(/finalized team\(s\) are unassigned/)).toHaveCount(0);

    // Capacity badges and route headings that link to the route page.
    await expect(page.getByTestId(`route-capacity-${c.route_a_id}`)).toHaveText(/^\d+\/\d+ cap$/);
    const routeLink = page.getByTestId(`route-column-${c.route_a_id}`).getByRole('link', { name: c.route_a_name });
    await expect(routeLink).toHaveAttribute('href', `/register/staff/cartographer/plans/${c.plan_id}/routes/${c.route_a_id}`);
    await routeLink.click();
    await expect(page).toHaveURL(new RegExp(`/plans/${c.plan_id}/routes/${c.route_a_id}$`));
    await expect(page.getByRole('heading', { name: c.route_a_name })).toBeVisible();
    await page.goBack();
    await expect(page.getByRole('heading', { name: 'Team assignments' })).toBeVisible();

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

    // Toggle Distance & Path, edit route name & notes inline, quick-unassign, and test bib auto-fill preview.
    await page.getByRole('button', { name: 'Display' }).click();
    const displayPanel = page.getByRole('dialog', { name: 'Display options' });
    await displayPanel.getByLabel('Show route distance').check();
    await displayPanel.getByLabel('Show stop path').check();
    await expect(page.getByText(/Board Pending/)).toHaveCount(0);
    await displayPanel.getByLabel('Show unfinalized teams').check();
    await page.keyboard.press('Escape');
    await expect(displayPanel).toBeHidden();
    await expect(page.getByText(/Board Pending/).first()).toBeVisible();
    await expect(page.getByText('Unfinalized', { exact: true }).first()).toBeVisible();
    const routeCol = page.locator(`[data-testid^="route-column-"]`).first();
    await expect(routeCol.getByText(/\bmi\b|\bkm\b/)).toBeVisible();
    await routeCol.getByRole('button', { name: 'Add notes' }).click();
    await routeCol.getByLabel('Add notes').fill('Board note check');
    await routeCol.getByRole('button', { name: 'Save' }).click();
    await expect(routeCol.getByRole('button', { name: 'Board note check' })).toBeVisible();

    await page.getByRole('button', { name: `Unassign ${c.team_a_name}` }).click();
    await expect(page.getByTestId('unassigned-tray').getByText(c.team_a_name)).toBeVisible();
    await page.getByLabel(`Assign route for ${c.team_a_name}`).selectOption({ label: c.route_a_name });
    await expect(routeCol.getByText(c.team_a_name)).toBeVisible();

    await page.getByRole('button', { name: 'Assign bibs' }).click();
    await page.getByLabel('Starting bib #').fill('200');
    const autoFillBtn = page.getByRole('button', { name: 'Auto-fill' });
    await autoFillBtn.hover();
    await expect(page.getByLabel(`Bib for ${c.team_a_name}`)).toHaveAttribute('data-preview', 'true');
    await expect(page.getByLabel(`Bib for ${c.team_a_name}`)).toHaveValue(/^20\d$/);
    await autoFillBtn.click();
    await expect(page.getByText(/Auto-filled \d+ bib\(s\) starting at #200\./)).toBeVisible();
    await page.getByLabel(`Bib for ${c.team_a_name}`).fill('42');
    await page.getByLabel(`Bib for ${c.team_a_name}`).press('Enter');
    await expect(page.getByText(`Saved bib for ${c.team_a_name}.`)).toBeVisible();
    await page.getByRole('button', { name: 'Close' }).click();

    // Generate Timecards PDF inline and verify the download link serves a real %PDF file.
    await page.getByRole('button', { name: 'About team name format' }).click();
    await expect(page.getByRole('dialog', { name: 'About team name format' })).toContainText('Library moves a leading');
    await page.keyboard.press('Escape');
    await page.getByLabel('Team name format', { exact: true }).selectOption('library');
    await page.getByRole('button', { name: 'Timecards PDF' }).click();
    const downloadLink = page.getByRole('link', { name: /Download route-plan-\d+-timecards\.pdf/ });
    await expect(downloadLink).toBeVisible();
    const href = await downloadLink.getAttribute('href');
    const pdfResponse = await page.request.get(href!);
    expect(pdfResponse.status()).toBe(200);
    expect(pdfResponse.headers()['content-type']).toContain('application/pdf');
    expect((await pdfResponse.body()).subarray(0, 4).toString()).toBe('%PDF');

    // Admin sees read-only bib number and assigned route on StaffTeamPanel.
    await login(page, c.admin_email, c.password);
    await page.goto(`/register/teams/${c.team_a_id}`);
    const staffPanel = page.getByRole('region', { name: 'Staff' });
    await expect(staffPanel.getByText('42', { exact: true })).toBeVisible();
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

    // Below sm the Show teams select sits in the Filters sheet.
    await page.getByRole('button', { name: 'Filters', exact: true }).click();
    const sheet = page.getByRole('dialog', { name: 'Filter teams' });
    await sheet.getByLabel('Show teams').selectOption('unassigned');
    await sheet.getByLabel('cart_theme', { exact: true }).selectOption('Space');
    const widthWithSheet = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(widthWithSheet).toBeLessThanOrEqual(320);
    await sheet.getByRole('button', { name: 'Done' }).click();
    await expect(page.getByRole('button', { name: 'Filters (2)' })).toBeVisible();
    await expect(page.getByRole('list', { name: 'Active filters' }).getByText('cart_theme: Space')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    await page.getByRole('button', { name: 'Display' }).click();
    await expect(page.getByRole('dialog', { name: 'Display options' })).toBeVisible();
    const widthWithPopover = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(widthWithPopover).toBeLessThanOrEqual(320);
  });
});
