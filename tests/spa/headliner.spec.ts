import { execSync } from 'child_process';
import { test, expect, type Locator, type Page } from '@playwright/test';
import { seed, type Seed } from '../helpers/seed';

/**
 * Headliner: a pinned race that has not opened gets the big countdown hero above the list, other
 * upcoming races get a small countdown, the page flips by itself when the race opens (no reload) to a
 * full-width banner over an "Other races" list, and staff can pin a different race.
 */

interface Credentials {
  short_id: string;
  operator_email: string;
  password: string;
  headliner_name: string;
  later_name: string;
  second_name: string;
  second_id: number;
  open_name: string;
}

let seeded: Seed<Credentials>;

const hero = (page: Page, name: string) => page.getByRole('region', { name, exact: true });
const tile = (page: Page, name: string): Locator =>
  page.getByRole('listitem').filter({ has: page.getByRole('heading', { level: 2, name, exact: true }) });

async function login(page: Page, email: string, password: string) {
  await page.goto('/register/login');
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page.getByRole('link', { name: 'My teams' })).toBeVisible();
}

test.describe('SPA headliner countdown', () => {
  // The pinned race opens 75 seconds after the seed runs, so the steps below run in order.
  test.describe.configure({ mode: 'serial', timeout: 150_000 });

  test.beforeAll(() => {
    seeded = seed<Credentials>('headliner');
  });
  test.afterAll(() => {
    // Leave no pinned test race behind: a pinned open race would sort first on every later spec's page.
    execSync(
      `bundle exec rails runner 'Race.where("name LIKE ?", "Race ${seeded.credentials.short_id}%").update_all(featured: false)'`,
      { stdio: 'inherit' },
    );
    seeded.dispose();
  });

  test('shows the hero with four stars and a countdown on the other upcoming race', async ({ page }) => {
    const c = seeded.credentials;
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/register');

    const card = hero(page, c.headliner_name);
    await expect(card).toBeVisible();
    const timer = card.getByRole('timer', { name: 'Time until registration opens' });
    for (const unit of ['days', 'hours', 'minutes', 'seconds']) {
      await expect(timer.getByText(unit, { exact: true })).toBeVisible();
    }
    await expect(card.getByText(/^Registration opens /)).toBeVisible();

    await test.step('The hero stands in for the headliner tile, with its who-registered link', async () => {
      await expect(tile(page, c.headliner_name)).toHaveCount(0);
      await expect(card.getByRole('link', { name: "See who's registered" })).toBeVisible();
    });

    await test.step('The logo stands beside the stars, not on top of them', async () => {
      const logo = await card.locator('img').boundingBox();
      const stars = await timer.boundingBox();
      expect(logo && stars && logo.x + logo.width <= stars.x + 1).toBe(true);
    });

    await test.step('A long race name stays clear of the logo', async () => {
      const overlaps = await card.evaluate((el) => {
        const logo = el.querySelector('img')!.getBoundingClientRect();
        const range = document.createRange();
        range.selectNodeContents(el.querySelector('h2')!);
        return [...range.getClientRects()].some(
          (r) => r.left < logo.right && r.right > logo.left && r.top < logo.bottom && r.bottom > logo.top,
        );
      });
      expect(overlaps).toBe(false);
    });

    await test.step('Other upcoming races get a small countdown', async () => {
      const later = tile(page, c.later_name);
      await expect(later.getByRole('timer')).toContainText('to go');
      await expect(later.getByText(/^Opens /)).toBeVisible();
      await expect(later.getByText('Closed', { exact: true })).toHaveCount(0);
    });
  });

  test('fits a 320px screen with the logo above the title', async ({ page }) => {
    const c = seeded.credentials;
    await page.setViewportSize({ width: 320, height: 800 });
    await page.goto('/register');

    const card = hero(page, c.headliner_name);
    await expect(card).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);

    const logo = await card.locator('img').boundingBox();
    const title = await card.getByRole('heading', { level: 2 }).boundingBox();
    expect(logo && title && logo.y + logo.height <= title.y + 1).toBe(true);
  });

  test('switches to the race list by itself when registration opens', async ({ page }) => {
    const c = seeded.credentials;
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/register');
    await expect(hero(page, c.headliner_name)).toBeVisible();

    // No reload: the countdown reaches zero, asks the server, and the page changes.
    // (The banner is a region with the same name, so wait for the countdown itself to go.)
    const countdown = hero(page, c.headliner_name).getByRole('timer', { name: 'Time until registration opens' });
    await expect(countdown).toBeHidden({ timeout: 120_000 });

    // The opened headliner becomes a full-width banner, with no "Headliner" label, and the list
    // below it is headed "Other races".
    const banner = hero(page, c.headliner_name);
    await expect(banner).toBeVisible();
    await expect(banner.getByText('Headliner', { exact: true })).toHaveCount(0);
    await expect(banner.getByRole('link', { name: 'Start a team' })).toBeVisible();
    await expect(tile(page, c.headliner_name)).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Other races' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Choose your race' })).toHaveCount(0);

    await test.step('The banner is wider than a race tile', async () => {
      const wide = await banner.boundingBox();
      const other = await tile(page, c.open_name).boundingBox();
      expect(wide && other && wide.width > other.width * 1.4).toBe(true);
    });

    await test.step('It fits a 320px screen with no sideways scroll', async () => {
      await page.setViewportSize({ width: 320, height: 800 });
      await expect(banner.getByRole('heading', { level: 2 })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    });
  });

  test('staff can pin another race, which unpins the first', async ({ page }) => {
    const c = seeded.credentials;
    await page.setViewportSize({ width: 1280, height: 900 });
    await login(page, c.operator_email, c.password);

    await page.goto(`/register/staff/races/${c.second_id}/edit`);
    const pin = page.getByRole('checkbox', { name: 'Pin as headliner' });
    await expect(pin).not.toBeChecked();
    await pin.check();
    await page.getByRole('button', { name: 'Save race' }).click();
    await expect(page).toHaveURL(new RegExp(`/register/staff/races/${c.second_id}$`));

    await page.goto('/register/staff/races');
    const row = (name: string) => page.getByRole('row').filter({ hasText: name });
    await expect(row(c.second_name).getByText('Headliner', { exact: true })).toBeVisible();
    await expect(row(c.headliner_name).getByText('Headliner', { exact: true })).toHaveCount(0);

    await test.step('Unpin it again so no test race stays pinned', async () => {
      await page.goto(`/register/staff/races/${c.second_id}/edit`);
      await page.getByRole('checkbox', { name: 'Pin as headliner' }).uncheck();
      await page.getByRole('button', { name: 'Save race' }).click();
      await expect(page).toHaveURL(new RegExp(`/register/staff/races/${c.second_id}$`));
      await page.goto('/register/staff/races');
      await expect(page.getByText('Headliner', { exact: true })).toHaveCount(0);
    });
  });
});
