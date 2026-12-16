import { test, expect, type Page } from '@playwright/test';
import { seed, type Seed } from '../helpers/seed';

/**
 * SPA end-to-end: the Registration pace card and the newbie line on the staff race page.
 *
 * Seeded (`test_seeds:registration_pace`): an open race (limit 150) opened 10 days ago with 8 teams:
 * created 1 / 3 / 6 / 8 and finalized 0 / 2 / 4 / 5 over the last hour / day / week / in total,
 * 2 finalized newbie teams (one by staff override) and 1 unfinalized newbie team.
 */

interface Credentials {
  operator: { email: string; password: string };
  raceId: number;
  raceName: string;
  closedRaceId: number;
}

let seeded: Seed<Credentials>;

async function openRace(page: Page, which: 'open' | 'closed' = 'open') {
  const { operator, raceId, closedRaceId } = seeded.credentials;
  await page.goto('/register/login');
  await page.getByLabel('Email', { exact: true }).fill(operator.email);
  await page.getByLabel('Password', { exact: true }).fill(operator.password);
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page.getByRole('link', { name: 'My teams' })).toBeVisible();
  await page.goto(`/register/staff/races/${which === 'closed' ? closedRaceId : raceId}`);
  await expect(page.getByRole('region', { name: 'Registration pace' })).toBeVisible();
}

const pace = (page: Page) => page.getByRole('region', { name: 'Registration pace' });

test.describe('SPA registration pace', () => {
  test.beforeAll(() => {
    seeded = seed<Credentials>('registration_pace');
  });
  test.afterAll(() => seeded?.dispose());

  test.describe('desktop', () => {
    test.use({ viewport: { width: 1280, height: 900 } });

    test('shows pace and newbie teams', async ({ page }) => {
      await openRace(page);
      // Read each count by its column header, so the sparkline cell's position does not matter.
      const headers = await pace(page).getByRole('columnheader').allInnerTexts();
      const column = (name: string) => headers.findIndex((h) => h.trim().startsWith(name));
      const rowCells = (name: RegExp) => pace(page).getByRole('row', { name }).getByRole('cell');
      const created = rowCells(/^Created/);
      const finalized = rowCells(/^Finalized/);
      const lastCell = (cells: typeof created, header: string) => cells.nth(column(header) - 1);
      // The first header (measure) has no cell: row headers are not cells, so the cell index is one less.
      expect(column('Last hour')).toBeGreaterThan(0);
      await expect(lastCell(created, 'Last hour')).toHaveText('1');
      await expect(lastCell(created, 'Last day')).toHaveText('3');
      await expect(lastCell(created, 'Last week')).toHaveText('6');
      await expect(lastCell(created, 'Total')).toHaveText('8');
      await expect(lastCell(finalized, 'Last hour')).toHaveText('0');
      await expect(lastCell(finalized, 'Last day')).toHaveText('2');
      await expect(lastCell(finalized, 'Last week')).toHaveText('4');
      await expect(lastCell(finalized, 'Total')).toContainText('5');
      await expect(lastCell(finalized, 'Total')).toContainText('of 150');
      const teams = page.getByRole('region', { name: 'Teams', exact: true });
      await expect(teams.getByText('2 newbie teams')).toBeVisible();
      await expect(teams.getByText('(40% of finalized)')).toBeVisible();
    });

    test('switches the chart period', async ({ page }) => {
      await openRace(page);
      const group = pace(page).getByRole('radiogroup', { name: 'Chart period' });
      await expect(group.getByRole('radio', { name: 'Last day' })).toBeChecked();
      await group.getByRole('radio', { name: 'Since opening' }).click();
      await expect(group.getByRole('radio', { name: 'Since opening' })).toBeChecked();
      await expect(
        pace(page).getByRole('img', { name: 'Since opening: 8 teams created, 5 finalized. Team limit 150.' }),
      ).toBeVisible();
    });
  });

  test.describe('a closed race', () => {
    test.use({ viewport: { width: 1280, height: 900 } });

    test('opens on the full run, from opening to final edits', async ({ page }) => {
      await openRace(page, 'closed');
      const group = pace(page).getByRole('radiogroup', { name: 'Chart period' });
      await expect(group.getByRole('radio', { name: 'Full run' })).toBeChecked();
      await expect(group.getByRole('radio', { name: 'Since opening' })).toHaveCount(0);
      await expect(pace(page).getByRole('img', { name: /^Full run, .* to .*: 3 teams created, 2 finalized\./ })).toBeVisible();
      await expect(pace(page).getByText('Registration closed')).toBeVisible();
      await expect(pace(page).getByText('Lines show the running total each day.')).toBeVisible();

      await group.getByRole('radio', { name: 'Last day' }).click();
      await expect(pace(page).getByText('Each bar counts the teams created or finalized in one hour.')).toBeVisible();
    });
  });

  test.describe('320px', () => {
    test.use({ viewport: { width: 320, height: 800 } });

    test('fits a 320px screen in light and dark', async ({ page }) => {
      await openRace(page);
      const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= 320);
      expect(await fits()).toBe(true);

      await page.evaluate(() => localStorage.setItem('dogtag:theme', 'dark'));
      await page.reload();
      await expect(pace(page)).toBeVisible();
      await expect(page.locator('html')).toHaveClass(/dark/);
      expect(await fits()).toBe(true);
    });

    test('fits a closed race, its close label inside the chart', async ({ page }) => {
      await openRace(page, 'closed');
      await expect(pace(page).getByRole('radiogroup', { name: 'Chart period' }).getByRole('radio', { name: 'Full run' })).toBeChecked();
      const label = pace(page).getByText('Registration closed');
      await expect(label).toBeVisible();
      await expect(pace(page).getByText('Lines show the running total each day.')).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= 320)).toBe(true);

      const chart = await pace(page).getByRole('img', { name: /^Full run/ }).boundingBox();
      const box = await label.boundingBox();
      expect(chart && box).toBeTruthy();
      expect(box!.x).toBeGreaterThanOrEqual(chart!.x);
      expect(box!.x + box!.width).toBeLessThanOrEqual(chart!.x + chart!.width);
    });
  });
});
