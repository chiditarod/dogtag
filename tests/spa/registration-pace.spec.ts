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
}

let seeded: Seed<Credentials>;

async function openRace(page: Page) {
  const { operator, raceId } = seeded.credentials;
  await page.goto('/register/login');
  await page.getByLabel('Email', { exact: true }).fill(operator.email);
  await page.getByLabel('Password', { exact: true }).fill(operator.password);
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page.getByRole('link', { name: 'My teams' })).toBeVisible();
  await page.goto(`/register/staff/races/${raceId}`);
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
      // Cell 0 is the trend sparkline; the four counts follow it.
      const created = pace(page).getByRole('row', { name: /^Created/ });
      const finalized = pace(page).getByRole('row', { name: /^Finalized/ });
      await expect(created.getByRole('cell').nth(1)).toHaveText('1');
      await expect(created.getByRole('cell').nth(2)).toHaveText('3');
      await expect(created.getByRole('cell').nth(3)).toHaveText('6');
      await expect(created.getByRole('cell').nth(4)).toHaveText('8');
      await expect(finalized.getByRole('cell').nth(1)).toHaveText('0');
      await expect(finalized.getByRole('cell').nth(2)).toHaveText('2');
      await expect(finalized.getByRole('cell').nth(3)).toHaveText('4');
      await expect(finalized.getByRole('cell').nth(4)).toContainText('5');
      await expect(finalized.getByRole('cell').nth(4)).toContainText('of 150');
      await expect(page.getByText('2 newbie teams')).toBeVisible();
      await expect(page.getByText('(40% of finalized)')).toBeVisible();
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
  });
});
