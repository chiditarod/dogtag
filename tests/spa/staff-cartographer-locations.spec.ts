import { test, expect, type Locator, type Page } from '@playwright/test';
import { seed, type Seed } from '../helpers/seed';

/** SPA end-to-end: Cartographer dashboard, locations CRUD, mock geocoding, and delete refusal. */

interface Credentials {
  cartographer_email: string;
  password: string;
  race_name: string;
  ungeocoded_id: number;
  ungeocoded_name: string;
  locked_id: number;
  locked_name: string;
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

const versionOf = (src: string | null) => Number(new URL(src ?? '', 'http://localhost').searchParams.get('v'));

async function expectLoaded(image: Locator) {
  await image.scrollIntoViewIfNeeded();
  await expect(image).toBeVisible();
  await expect
    .poll(() => image.evaluate((el) => (el as HTMLImageElement).naturalWidth))
    .toBeGreaterThan(0);
}

test.describe('SPA staff cartographer locations', () => {
  test.describe.configure({ mode: 'serial' });

  test.beforeAll(() => {
    seeded = seed<Credentials>('staff_cartographer_locations');
  });
  test.afterAll(() => seeded?.dispose());

  test('dashboard shows stats and Dogtag races, and geocodes missing locations', async ({ page }) => {
    const c = seeded.credentials;
    await login(page, c.cartographer_email, c.password);

    await page.goto('/register/staff/cartographer');
    await expect(page.getByRole('heading', { name: 'Cartographer' })).toBeVisible();
    await expect(page.getByText(c.race_name)).toBeVisible();

    await page.getByRole('button', { name: 'Geocode missing locations' }).click();
    await expect(page.getByText('Completed')).toBeVisible();
    await expect(page.getByText(/Geocoded \d+ location/)).toBeVisible();
  });

  test('creates via PlaceSearch, edits, deletes unreferenced location, and refuses deleting referenced location', async ({
    page,
  }) => {
    const c = seeded.credentials;
    await login(page, c.cartographer_email, c.password);

    await page.goto('/register/staff/cartographer/locations/new');
    await page.getByLabel('Search address').fill(`Test Location Created ${c.short_id}`);
    await page.getByRole('button', { name: 'Search' }).click();
    await page.getByRole('button', { name: new RegExp(`Test Location Created ${c.short_id}`) }).click();

    await expect(page.getByLabel('ZIP code')).toHaveValue('60601');
    await page.getByRole('button', { name: 'Create location' }).click();
    await expect(page.getByRole('heading', { name: `Test Location Created ${c.short_id}` })).toBeVisible();

    await page.getByRole('link', { name: 'Edit' }).click();
    const renamed = `Test Location Renamed ${c.short_id}`;
    await page.getByLabel('Name').fill(renamed);
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByRole('heading', { name: renamed })).toBeVisible();

    await page.getByRole('button', { name: 'Delete location' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
    await expect(page).toHaveURL(/\/register\/staff\/cartographer\/locations$/);

    // Referenced location refuses deletion with a clear message.
    await page.goto(`/register/staff/cartographer/locations/${c.locked_id}`);
    await expect(page.getByRole('heading', { name: c.locked_name })).toBeVisible();
    await page.getByRole('button', { name: 'Delete location' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
    await expect(page.getByRole('alert')).toContainText('cannot be deleted');
  });

  test('location detail previews load, and Refresh previews advances the cache-buster', async ({ page }) => {
    const c = seeded.credentials;
    await login(page, c.cartographer_email, c.password);

    await page.goto(`/register/staff/cartographer/locations/${c.locked_id}`);
    await expect(page.getByRole('heading', { name: c.locked_name })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Location visuals' })).toBeVisible();

    const areaMap = page.getByRole('img', { name: `Area map of ${c.locked_name}` });
    const streetView = page.getByRole('img', { name: `Street View of ${c.locked_name}` });
    await expectLoaded(areaMap);
    await expectLoaded(streetView);

    const mapBefore = await areaMap.getAttribute('src');
    const streetBefore = await streetView.getAttribute('src');
    expect(mapBefore).toMatch(/[?&]v=\d+/);
    expect(streetBefore).toMatch(/[?&]v=\d+/);

    const refreshed = page.waitForResponse(
      (response) =>
        response.request().method() === 'POST' &&
        new RegExp(`/api/v1/staff/cartographer/locations/${c.locked_id}/refresh_images$`).test(
          new URL(response.url()).pathname,
        ) &&
        response.ok(),
    );
    await page.getByRole('button', { name: 'Refresh previews' }).click();
    await refreshed;

    await expect.poll(async () => versionOf(await areaMap.getAttribute('src'))).toBeGreaterThan(versionOf(mapBefore));
    await expect
      .poll(async () => versionOf(await streetView.getAttribute('src')))
      .toBeGreaterThan(versionOf(streetBefore));
    await expectLoaded(areaMap);
    await expectLoaded(streetView);
    await expect(page.getByRole('alert')).toHaveCount(0);
  });

  test('locations and dashboard fit at 320px without horizontal scroll', async ({ page }) => {
    const c = seeded.credentials;
    await login(page, c.cartographer_email, c.password);
    await page.setViewportSize({ width: 320, height: 700 });

    for (const path of ['/register/staff/cartographer', '/register/staff/cartographer/locations']) {
      await page.goto(path);
      await expect(page.getByRole('heading', { name: 'Cartographer' })).toBeVisible();
      const width = await page.evaluate(() => document.documentElement.scrollWidth);
      expect(width).toBeLessThanOrEqual(320);
    }

    await page.goto(`/register/staff/cartographer/locations/${c.locked_id}`);
    await expect(page.getByRole('heading', { name: c.locked_name })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Location visuals' })).toBeVisible();
    await expectLoaded(page.getByRole('img', { name: `Area map of ${c.locked_name}` }));
    await expectLoaded(page.getByRole('img', { name: `Street View of ${c.locked_name}` }));
    const detailWidth = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(detailWidth).toBeLessThanOrEqual(320);
  });
});
