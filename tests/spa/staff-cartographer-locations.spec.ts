import { test, expect, type Locator, type Page } from '@playwright/test';
import { seed, type Seed } from '../helpers/seed';

/** SPA end-to-end: Cartographer dashboard (workflow bar, next step, geocode banner), Locations list kit and forms, mock geocoding, usage summary, location visuals, and 320px fit. */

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

const root = '/register/staff/cartographer';
const widthOf = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth);

test.describe('SPA staff cartographer locations', () => {
  test.describe.configure({ mode: 'serial' });

  test.beforeAll(() => {
    seeded = seed<Credentials>('staff_cartographer_locations');
  });
  test.afterAll(() => seeded?.dispose());

  test('Locations list kit: search, Status select, chips and Clear all', async ({ page }) => {
    const c = seeded.credentials;
    await login(page, c.cartographer_email, c.password);

    await page.goto(`${root}/locations`);
    await expect(page.getByRole('heading', { name: 'Locations', exact: true })).toBeVisible();
    const table = page.getByRole('table', { name: 'Locations' });
    await expect(table.getByText(c.ungeocoded_name)).toBeVisible();
    await expect(table.getByText(c.locked_name)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Geocode missing' })).toBeVisible();

    // Status select (inline from sm): a chip appears and the list narrows.
    const status = page.getByLabel('Status', { exact: true });
    await expect(status.locator('option')).toHaveText(['All', 'Geocoded', 'Needs geocoding']);
    await status.selectOption('missing');
    await expect(page).toHaveURL(/status=missing/);
    await expect(page.getByRole('list', { name: 'Active filters' }).getByText('Needs geocoding')).toBeVisible();
    await expect(table.getByText(c.ungeocoded_name)).toBeVisible();
    await expect(table.getByText(c.locked_name)).toHaveCount(0);

    await status.selectOption('geocoded');
    await expect(table.getByText(c.locked_name)).toBeVisible();
    await expect(table.getByText(c.ungeocoded_name)).toHaveCount(0);

    // Search narrows by name; its chip and the status chip both clear with Clear all.
    await page.getByRole('searchbox', { name: 'Search locations' }).fill(`Finish ${c.short_id}`);
    await expect(page).toHaveURL(/q=/);
    await expect(page.getByRole('list', { name: 'Active filters' }).getByText(`Search: Finish ${c.short_id}`)).toBeVisible();
    await expect(table.getByText(c.locked_name)).toHaveCount(0);
    await expect(table.getByText(`Test Location Finish ${c.short_id}`)).toBeVisible();

    await page.getByRole('button', { name: 'Clear all' }).click();
    await expect(page.getByRole('list', { name: 'Active filters' })).toHaveCount(0);
    await expect(table.getByText(c.ungeocoded_name)).toBeVisible();
    await expect(table.getByText(c.locked_name)).toBeVisible();
    await expect(page).not.toHaveURL(/status=|q=/);
  });

  test('dashboard: four-star workflow bar, next step, stats strip and the amber geocode banner', async ({ page }) => {
    const c = seeded.credentials;
    await login(page, c.cartographer_email, c.password);

    await page.goto(root);
    await expect(page.getByRole('heading', { name: 'Cartographer', exact: true })).toBeVisible();

    // Four stars: Venues, Routes, Teams & Bibs, Print Packets. Venues is not done while one venue lacks coordinates.
    const workflow = page.getByRole('region', { name: 'Cartographer workflow' });
    await expect(workflow.getByRole('link')).toHaveCount(4);
    for (const name of [/1\. Venues/, /2\. Routes/, /3\. Teams & Bibs/, /4\. Print Packets/]) {
      await expect(workflow.getByRole('link', { name })).toBeVisible();
    }
    await expect(workflow.locator('[data-stage="venues"]')).toHaveAttribute('data-done', 'false');

    // Collapse to one line; the choice survives a reload; expand again.
    await workflow.getByRole('button', { name: 'Hide workflow' }).click();
    await expect(workflow.getByRole('button', { name: 'Show workflow' })).toBeVisible();
    await expect(workflow.getByRole('link')).toHaveCount(0);
    await expect(workflow.getByText(/Workflow: \d of 4 stars ready/).first()).toBeVisible();
    await page.reload();
    await expect(page.getByRole('region', { name: 'Cartographer workflow' }).getByRole('button', { name: 'Show workflow' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Cartographer workflow' }).getByRole('link')).toHaveCount(0);
    await page.getByRole('button', { name: 'Show workflow' }).click();
    await expect(page.getByRole('region', { name: 'Cartographer workflow' }).getByRole('link')).toHaveCount(4);
    await page.reload();
    await expect(page.getByRole('region', { name: 'Cartographer workflow' }).getByRole('button', { name: 'Hide workflow' })).toBeVisible();

    // Navy next-step hero: geocoding comes first while a venue has no coordinates.
    const hero = page.locator('[data-tour="cartographer-next-step"]');
    await expect(hero).toHaveAttribute('data-step', 'geocode');
    await expect(hero.getByText('Recommended next step')).toBeVisible();
    await expect(hero.getByRole('heading', { name: 'Geocode your venues' })).toBeVisible();
    await expect(hero.getByRole('button', { name: 'Geocode venues' })).toBeVisible();

    // The 3-stat strip replaces the old Data preparation card; there is no global leg generator.
    const strip = page.getByRole('navigation', { name: 'Cartographer at a glance' });
    await expect(strip.getByRole('link')).toHaveCount(3);
    await expect(strip.getByRole('link', { name: /Venues/ })).toBeVisible();
    await expect(strip.getByRole('link', { name: /Active plan routes/ })).toBeVisible();
    await expect(strip.getByRole('link', { name: /Teams placed/ })).toBeVisible();
    await expect(page.getByText('Data preparation')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Generate missing legs|Generate legs/ })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Geocode missing locations' })).toHaveCount(0);
    await expect(page.getByText(c.race_name, { exact: true })).toBeVisible();

    // Amber banner shows only while a venue lacks coordinates; Geocode missing runs the job and the banner settles.
    await expect(page.getByText(/^\d+ venue\(s\) need coordinates$/)).toBeVisible();
    await page.getByRole('button', { name: 'Geocode missing', exact: true }).click();
    await expect(page.getByText('Completed')).toBeVisible();
    await expect(page.getByText(/Geocoded \d+ location/)).toBeVisible();
    await expect(page.getByText('Every venue has coordinates.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Geocode missing', exact: true })).toHaveCount(0);
    await expect(hero).not.toHaveAttribute('data-step', 'geocode');
    await expect(workflow.locator('[data-stage="venues"]')).toHaveAttribute('data-done', 'true');

    // After a reload nothing is left to geocode, so the banner is gone.
    await page.reload();
    await expect(page.getByRole('region', { name: 'Cartographer workflow' })).toBeVisible();
    await expect(page.getByText(/need coordinates|Every venue has coordinates/)).toHaveCount(0);
    await expect(page.locator('[data-tour="cartographer-next-step"]')).not.toHaveAttribute('data-step', 'geocode');
  });

  test('creates via PlaceSearch and by manual address (auto-geocoded), edits behind a sticky Save bar, deletes, and refuses deleting a used location', async ({
    page,
  }) => {
    const c = seeded.credentials;
    await login(page, c.cartographer_email, c.password);

    // PlaceSearch fills the address and coordinates.
    await page.goto(`${root}/locations/new`);
    await page.getByLabel('Search address').fill(`Test Location Created ${c.short_id}`);
    await page.getByRole('button', { name: 'Search' }).click();
    await page.getByRole('button', { name: new RegExp(`Test Location Created ${c.short_id}`) }).click();

    await expect(page.getByLabel('ZIP code', { exact: true })).toHaveValue('60601');
    await page.getByRole('button', { name: 'Create location' }).click();
    await expect(page.getByRole('heading', { name: `Test Location Created ${c.short_id}` })).toBeVisible();

    // A typed, complete address with no coordinates is geocoded when it is saved (MOCK_MAP).
    const manualName = `Test Location Manual ${c.short_id}`;
    await page.goto(`${root}/locations/new`);
    await page.getByLabel('Name', { exact: true }).fill(manualName);
    await page.getByLabel('Street address', { exact: true }).fill('233 S Wacker Dr');
    await page.getByLabel('City', { exact: true }).fill('Chicago');
    await page.getByLabel('State', { exact: true }).fill('IL');
    await page.getByLabel('ZIP code', { exact: true }).fill('60606');
    await expect(page.getByLabel('Latitude')).toHaveValue('');
    await page.getByRole('button', { name: 'Create location' }).click();
    await expect(page.getByRole('heading', { name: manualName })).toBeVisible();
    await expect(page.getByText('Not geocoded yet')).toHaveCount(0);
    await expect(page.getByText(/-?\d+\.\d+, -?\d+\.\d+/).first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Geocode now' })).toHaveCount(0);

    // Sticky Save bar: disabled until something changes, and pinned to the bottom of the form.
    await page.getByRole('link', { name: 'Edit', exact: true }).click();
    const save = page.getByRole('button', { name: 'Save changes' });
    await expect(save).toBeDisabled();
    await expect(page.getByText('Unsaved changes')).toHaveCount(0);
    expect(
      await save.evaluate((el) => {
        for (let node: HTMLElement | null = el; node; node = node.parentElement) {
          if (getComputedStyle(node).position === 'sticky') return true;
        }
        return false;
      }),
    ).toBe(true);
    const renamed = `Test Location Renamed ${c.short_id}`;
    await page.getByLabel('Name', { exact: true }).fill(renamed);
    await expect(page.getByText('Unsaved changes')).toBeVisible();
    await expect(save).toBeEnabled();
    await save.click();
    await expect(page.getByRole('heading', { name: renamed })).toBeVisible();

    await page.getByRole('button', { name: 'Delete location' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
    await expect(page).toHaveURL(/\/register\/staff\/cartographer\/locations$/);
    await expect(page.getByRole('table', { name: 'Locations' }).getByText(renamed)).toHaveCount(0);

    // Referenced location refuses deletion with a clear message.
    await page.goto(`${root}/locations/${c.locked_id}`);
    await expect(page.getByRole('heading', { name: c.locked_name })).toBeVisible();
    await page.getByRole('button', { name: 'Delete location' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
    await expect(page.getByRole('alert')).toContainText('cannot be deleted');
  });

  test('location detail shows the usage summary and its visuals, and Refresh previews advances the cache-buster', async ({
    page,
  }) => {
    const c = seeded.credentials;
    await login(page, c.cartographer_email, c.password);

    await page.goto(`${root}/locations/${c.locked_id}`);
    await expect(page.getByRole('heading', { name: c.locked_name })).toBeVisible();

    // Usage summary: the plans that use this venue (as links) and the measured walking legs.
    const usage = page.getByRole('region', { name: 'Where it is used' });
    await expect(usage).toBeVisible();
    const planChip = usage.getByRole('list', { name: 'Route plans using this location' }).getByRole('link', {
      name: new RegExp(`Plan ${c.short_id}`),
    });
    await expect(planChip).toHaveAttribute('href', /\/register\/staff\/cartographer\/plans\/\d+$/);
    await expect(usage.getByText(/\d+ walking legs? measured/)).toBeVisible();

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

    // The plan chip opens the plan.
    await planChip.click();
    await expect(page).toHaveURL(/\/register\/staff\/cartographer\/plans\/\d+/);
    await expect(page.getByRole('heading', { name: `Plan ${c.short_id}` })).toBeVisible();
  });

  test('dashboard, locations (with the mobile Filters sheet) and location detail fit at 320px', async ({ page }) => {
    const c = seeded.credentials;
    await login(page, c.cartographer_email, c.password);
    await page.setViewportSize({ width: 320, height: 700 });

    await page.goto(root);
    await expect(page.getByRole('region', { name: 'Cartographer workflow' })).toBeVisible();
    await expect(page.locator('[data-tour="cartographer-next-step"]')).toBeVisible();
    expect(await widthOf(page)).toBeLessThanOrEqual(320);

    await page.goto(`${root}/locations`);
    await expect(page.getByRole('heading', { name: 'Locations', exact: true })).toBeVisible();
    expect(await widthOf(page)).toBeLessThanOrEqual(320);

    // Below sm the Status select lives in the Filters sheet.
    await expect(page.getByLabel('Status', { exact: true })).toBeHidden();
    await page.getByRole('button', { name: 'Filters', exact: true }).click();
    const sheet = page.getByRole('dialog', { name: 'Filter locations' });
    await expect(sheet).toBeVisible();
    await sheet.getByLabel('Status', { exact: true }).selectOption('geocoded');
    expect(await widthOf(page)).toBeLessThanOrEqual(320);
    await sheet.getByRole('button', { name: 'Done' }).click();
    await expect(page.getByRole('button', { name: 'Filters (1)' })).toBeVisible();
    await expect(page.getByRole('list', { name: 'Active filters' }).getByText('Geocoded')).toBeVisible();
    expect(await widthOf(page)).toBeLessThanOrEqual(320);

    await page.goto(`${root}/locations/${c.locked_id}`);
    await expect(page.getByRole('heading', { name: c.locked_name })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Where it is used' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Location visuals' })).toBeVisible();
    await expectLoaded(page.getByRole('img', { name: `Area map of ${c.locked_name}` }));
    await expectLoaded(page.getByRole('img', { name: `Street View of ${c.locked_name}` }));
    expect(await widthOf(page)).toBeLessThanOrEqual(320);
  });
});
