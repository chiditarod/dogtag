import { test, expect, type Locator, type Page } from '@playwright/test';
import { seed, type Seed } from '../helpers/seed';

/** SPA end-to-end: Cartographer route plans CRUD, operations, custom route, map proxy, and 320px fit. */

interface Credentials {
  cartographer_email: string;
  password: string;
  race_id: number;
  race_name: string;
  plan_id: number;
  plan_name: string;
  start_id: number;
  finish_id: number;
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

async function expectLoaded(image: Locator) {
  await image.scrollIntoViewIfNeeded();
  await expect(image).toBeVisible();
  await expect
    .poll(() => image.evaluate((el) => (el as HTMLImageElement).naturalWidth))
    .toBeGreaterThan(0);
}

const STOP_IMAGES = /^(Area map|Street View) of /;

test.describe('SPA staff cartographer route plans', () => {
  test.describe.configure({ mode: 'serial' });

  test.beforeAll(() => {
    seeded = seed<Credentials>('staff_cartographer_plans');
  });
  test.afterAll(() => seeded?.dispose());

  test('creates, activates, and duplicates a route plan', async ({ page }) => {
    const c = seeded.credentials;
    await login(page, c.cartographer_email, c.password);

    await page.goto(`/register/staff/cartographer/plans?race_id=${c.race_id}`);
    await expect(page.getByRole('table').getByText(c.plan_name)).toBeVisible();

    await page.getByRole('link', { name: 'New route plan' }).click();
    const createdName = `E2E Plan ${c.short_id}`;
    await page.getByLabel('Plan name').fill(createdName);
    await page.getByLabel('Stops').fill('2');
    await page.getByLabel('Start location').selectOption(String(c.start_id));
    await page.getByLabel('Finish location').selectOption(String(c.finish_id));
    await page.getByRole('button', { name: 'Select all' }).click();
    await page.getByRole('button', { name: 'Create route plan' }).click();

    await expect(page.getByRole('heading', { name: createdName })).toBeVisible();
    await page.getByRole('button', { name: 'Activate' }).click();
    await expect(page.getByText('Active', { exact: true })).toBeVisible();

    await page.getByRole('button', { name: 'Duplicate' }).click();
    await expect(page.getByRole('heading', { name: `Copy of ${createdName}` })).toBeVisible();
  });

  test('generates routes, ranks, auto-selects, creates custom route, and opens route detail with mock map', async ({
    page,
  }) => {
    const c = seeded.credentials;
    await login(page, c.cartographer_email, c.password);

    await page.goto(`/register/staff/cartographer/plans/${c.plan_id}`);
    await expect(page.getByRole('heading', { name: c.plan_name })).toBeVisible();

    // Upload a race default print image, confirm preview loads, then remove it.
    const tinyPng = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      'base64',
    );
    await page.getByLabel('Race default image').setInputFiles({
      name: 'race-crest.png',
      mimeType: 'image/png',
      buffer: tinyPng,
    });
    const logoImg = page.getByAltText(`${c.plan_name} logo`);
    await expect(logoImg).toBeVisible();
    await expect
      .poll(() => logoImg.evaluate((el) => (el as HTMLImageElement).naturalWidth))
      .toBeGreaterThan(0);
    await page.getByRole('button', { name: 'Remove race default' }).click();
    await expect(logoImg).toBeHidden();

    // One Generate routes job geocodes, measures legs, generates and ranks; there is no separate Rank step.
    await page.getByRole('tab', { name: 'Routes & Balance' }).click();
    await expect(page).toHaveURL(/tab=routes/);
    await expect(page.getByRole('button', { name: 'Rank routes' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Generate routes' }).click();
    await expect(page.getByText('Completed')).toBeVisible();
    await expect(page.getByText(/Routes \(2\)/)).toBeVisible();

    await page.getByLabel('Routes to pick').fill('1');
    await page.getByRole('button', { name: 'Pick 1 balanced routes' }).click();
    await expect(page.getByText('Selected 1 balanced routes.')).toBeVisible();

    await page.getByLabel('Proportional legs').check();
    await expect(page.getByText(/1\.0+ mi/).first()).toBeVisible();

    await page.getByRole('button', { name: 'Create custom route' }).click();
    await expect(page.getByText('Direct start-to-finish leg available.')).toBeVisible();
    await page.getByLabel('Route name (optional)').fill(`Direct E2E ${c.short_id}`);
    await page.getByRole('button', { name: 'Create route' }).click();

    await expect(page.getByRole('link', { name: `Direct E2E ${c.short_id}` })).toBeVisible();
    await page.getByRole('link', { name: `Direct E2E ${c.short_id}` }).click();

    await expect(page.getByRole('heading', { name: `Direct E2E ${c.short_id}` })).toBeVisible();
    const mapImg = page.getByRole('img', { name: new RegExp(`Direct E2E ${c.short_id}`) });
    await expect(mapImg).toBeVisible();
    await expect
      .poll(() => mapImg.evaluate((el) => (el as HTMLImageElement).naturalWidth))
      .toBeGreaterThan(0);

    // Each leg's venues link to their location pages.
    await expect(page.getByRole('table').getByRole('link').first()).toHaveAttribute(
      'href',
      /\/register\/staff\/cartographer\/locations\/\d+$/,
    );

    // Stop visuals start collapsed: no stop image is requested until a stop is picked.
    await expect(page.getByRole('heading', { name: 'Stop visuals' })).toBeVisible();
    const startPill = page.getByRole('button', { name: /^S / });
    const finishPill = page.getByRole('button', { name: /^F / });
    await expect(startPill).toBeVisible();
    await expect(finishPill).toBeVisible();
    await expect(page.getByText('Select a stop above to preview its map and Street View.')).toBeVisible();
    await expect(page.getByRole('img', { name: STOP_IMAGES })).toHaveCount(0);

    await startPill.click();
    await expect(startPill).toHaveAttribute('aria-pressed', 'true');
    const startName = (await startPill.innerText()).replace(/^S\s+/, '').trim();
    await expectLoaded(page.getByRole('img', { name: `Area map of ${startName}` }));
    await expectLoaded(page.getByRole('img', { name: `Street View of ${startName}` }));
    await expect(page.getByRole('link', { name: 'View location details' })).toHaveAttribute(
      'href',
      `/register/staff/cartographer/locations/${c.start_id}`,
    );

    await finishPill.click();
    await expect(finishPill).toHaveAttribute('aria-pressed', 'true');
    const finishName = (await finishPill.innerText()).replace(/^F\s+/, '').trim();
    expect(finishName).not.toEqual(startName);
    await expectLoaded(page.getByRole('img', { name: `Area map of ${finishName}` }));
    await expectLoaded(page.getByRole('img', { name: `Street View of ${finishName}` }));
    await expect(page.getByRole('img', { name: `Area map of ${startName}` })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'View location details' })).toHaveAttribute(
      'href',
      `/register/staff/cartographer/locations/${c.finish_id}`,
    );

    await page.getByRole('button', { name: 'Edit name' }).click();
    const renamed = `Renamed E2E ${c.short_id}`;
    await page.getByLabel('Edit name').fill(renamed);
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('heading', { name: renamed })).toBeVisible();
  });

  test('route plans and plan detail fit at 320px without horizontal scroll', async ({ page }) => {
    const c = seeded.credentials;
    await login(page, c.cartographer_email, c.password);
    await page.setViewportSize({ width: 320, height: 700 });

    for (const path of [
      '/register/staff/cartographer/plans',
      `/register/staff/cartographer/plans/${c.plan_id}`,
    ]) {
      await page.goto(path);
      await expect(page.getByRole('heading', { name: 'Cartographer' })).toBeVisible();
      const width = await page.evaluate(() => document.documentElement.scrollWidth);
      expect(width).toBeLessThanOrEqual(320);
    }

    // Route detail (created and renamed earlier in this serial suite), with a stop expanded.
    await page.goto(`/register/staff/cartographer/plans/${c.plan_id}`);
    await expect(page.getByRole('heading', { name: c.plan_name })).toBeVisible();
    await page.getByRole('link', { name: `Renamed E2E ${c.short_id}` }).click();
    await expect(page.getByRole('heading', { name: `Renamed E2E ${c.short_id}` })).toBeVisible();
    await page.getByRole('button', { name: /^S / }).click();
    await expectLoaded(page.getByRole('img', { name: /^Area map of / }));
    await expectLoaded(page.getByRole('img', { name: /^Street View of / }));
    const routeWidth = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(routeWidth).toBeLessThanOrEqual(320);
  });
});
