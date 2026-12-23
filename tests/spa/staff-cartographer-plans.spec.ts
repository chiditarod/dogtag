import { test, expect, type Locator, type Page } from '@playwright/test';
import { seed, type Seed } from '../helpers/seed';

/** SPA end-to-end: Cartographer route plans list kit and form, auto-activation, the three-tab plan workspace (generate, balance, custom route, exports), route detail, and 320px fit. */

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

const root = '/register/staff/cartographer';
const widthOf = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth);

const isSticky = (button: Locator) =>
  button.evaluate((el) => {
    for (let node: HTMLElement | null = el; node; node = node.parentElement) {
      if (getComputedStyle(node).position === 'sticky') return true;
    }
    return false;
  });

test.describe('SPA staff cartographer route plans', () => {
  test.describe.configure({ mode: 'serial' });

  test.beforeAll(() => {
    seeded = seed<Credentials>('staff_cartographer_plans');
  });
  test.afterAll(() => seeded?.dispose());

  test('Route Plans list kit: search, Race and Status selects, chips and Clear all', async ({ page }) => {
    const c = seeded.credentials;
    await login(page, c.cartographer_email, c.password);

    await page.goto(`${root}/plans?race_id=${c.race_id}`);
    await expect(page.getByRole('heading', { name: 'Route plans', exact: true })).toBeVisible();
    const table = page.getByRole('table', { name: 'Route plans' });
    await expect(table.getByText(c.plan_name)).toBeVisible();

    // The Race select follows the URL and shows a chip with the race name.
    const race = page.getByLabel('Race', { exact: true });
    await expect(race).toHaveValue(String(c.race_id));
    const chips = page.getByRole('list', { name: 'Active filters' });
    await expect(chips.getByText(c.race_name)).toBeVisible();

    // Status: the seeded plan is inactive.
    const status = page.getByLabel('Status', { exact: true });
    await expect(status.locator('option')).toHaveText(['All', 'Active', 'Inactive']);
    await status.selectOption('active');
    await expect(page.getByText('No route plans match your filters.')).toBeVisible();
    await expect(chips.getByText('Active')).toBeVisible();
    await status.selectOption('inactive');
    await expect(table.getByText(c.plan_name)).toBeVisible();

    await page.getByRole('searchbox', { name: 'Search route plans' }).fill('no such plan');
    await expect(page.getByText('No route plans match your filters.')).toBeVisible();
    await expect(chips.getByText('Search: no such plan')).toBeVisible();

    await page.getByRole('button', { name: 'Remove filter Search: no such plan' }).click();
    await expect(table.getByText(c.plan_name)).toBeVisible();
    await page.getByRole('button', { name: 'Clear all' }).click();
    await expect(page.getByRole('list', { name: 'Active filters' })).toHaveCount(0);
    await expect(race).toHaveValue('');
    await expect(page).not.toHaveURL(/race_id=|status=|q=/);
  });

  test('plan form defaults to the earliest upcoming race, copies a previous plan, auto-activates the first plan and switches activation on duplicate', async ({
    page,
  }) => {
    const c = seeded.credentials;
    await login(page, c.cartographer_email, c.password);

    // Smart default: with no ?race_id the form picks the earliest race still to come.
    const raceList = await page.request.get('/api/v1/staff/cartographer/races');
    expect(raceList.ok()).toBe(true);
    const { races } = (await raceList.json()) as { races: { id: number; race_datetime: string | null }[] };
    const upcoming = races
      .filter((race) => race.race_datetime && Date.parse(race.race_datetime) >= Date.now())
      .sort((a, b) => Date.parse(a.race_datetime!) - Date.parse(b.race_datetime!));
    await page.goto(`${root}/plans/new`);
    await expect(page.getByRole('heading', { name: 'New route plan', exact: true })).toBeVisible();
    await expect(page.getByLabel('Race', { exact: true })).toHaveValue(String(upcoming[0].id));

    // From this race's list, New route plan keeps the race and offers "Start faster from a previous plan".
    await page.goto(`${root}/plans?race_id=${c.race_id}`);
    await page.getByRole('link', { name: 'New route plan' }).click();
    await expect(page).toHaveURL(new RegExp(`/plans/new\\?race_id=${c.race_id}$`));
    await expect(page.getByLabel('Race', { exact: true })).toHaveValue(String(c.race_id));

    const createdName = `E2E Plan ${c.short_id}`;
    const create = page.getByRole('button', { name: 'Create route plan' });
    expect(await isSticky(create)).toBe(true);
    await expect(page.getByText('Unsaved changes')).toHaveCount(0);

    const startFrom = page.getByLabel('Start faster from a previous plan');
    await startFrom.selectOption({ label: `${c.plan_name} (${c.race_name})` });
    await expect(page.getByText(`Copied the rules and pool from ${c.plan_name}.`)).toBeVisible();
    await expect(page.getByLabel('Stops', { exact: true })).toHaveValue('2');
    await expect(page.getByLabel('Start location')).toHaveValue(String(c.start_id));
    await expect(page.getByLabel('Finish location')).toHaveValue(String(c.finish_id));
    await expect(page.getByText('4 selected')).toBeVisible();
    await expect(page.getByText('Unsaved changes')).toBeVisible();

    await page.getByLabel('Plan name').fill(createdName);
    await create.click();

    // The race had no active plan, so the first plan created through the UI is active at once.
    await expect(page.getByRole('heading', { name: createdName })).toBeVisible();
    await expect(page.getByText('Active', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Activate' })).toHaveCount(0);

    // Edit: the sticky Save bar stays disabled until something changes.
    await page.getByRole('link', { name: 'Edit', exact: true }).click();
    const save = page.getByRole('button', { name: 'Save changes' });
    await expect(save).toBeDisabled();
    expect(await isSticky(save)).toBe(true);
    await page.getByLabel('Plan name').fill(`${createdName} x`);
    await expect(save).toBeEnabled();
    await expect(page.getByText('Unsaved changes')).toBeVisible();
    await page.getByLabel('Plan name').fill(createdName);
    await expect(save).toBeDisabled();
    await page.goBack();
    await expect(page.getByRole('heading', { name: createdName })).toBeVisible();

    // Duplicate (on the Setup tab) starts inactive; Activate moves the badge over to the copy.
    await page.getByRole('tab', { name: 'Setup & Pool' }).click();
    await page.getByRole('button', { name: 'Duplicate' }).click();
    await expect(page.getByRole('heading', { name: `Copy of ${createdName}` })).toBeVisible();
    await expect(page.getByText('Inactive', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Activate' }).click();
    await expect(page.getByText('Active', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Activate' })).toHaveCount(0);

    await page.goto(`${root}/plans?race_id=${c.race_id}`);
    const rowFor = (name: string) => page.getByRole('row').filter({ has: page.getByText(name, { exact: true }) });
    await expect(rowFor(`Copy of ${createdName}`).getByText('Active', { exact: true })).toBeVisible();
    await expect(rowFor(createdName).getByText('Inactive', { exact: true })).toBeVisible();
  });

  test('plan workspace: Setup, one-click Generate routes with ranking, balanced pick, matrix, route list, custom route and route detail', async ({
    page,
  }) => {
    const c = seeded.credentials;
    await login(page, c.cartographer_email, c.password);

    // With no routes yet the plan opens on Setup & Pool.
    await page.goto(`${root}/plans/${c.plan_id}`);
    await expect(page.getByRole('heading', { name: c.plan_name })).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Setup & Pool' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('heading', { name: 'Plan rules' })).toBeVisible();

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

    // One Generate routes job geocodes, measures legs, builds and ranks; nothing else to press first.
    await page.getByRole('tab', { name: 'Routes & Balance' }).click();
    await expect(page).toHaveURL(/tab=routes/);
    await expect(page.getByRole('button', { name: /Rank routes/ })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Generate plan legs|Generate legs/ })).toHaveCount(0);
    await page.getByRole('button', { name: 'Generate routes' }).click();
    await expect(page.getByText('Completed')).toBeVisible();
    await expect(page.getByText(/Routes \(2\)/)).toBeVisible();

    // Every generated route already carries its rarity score.
    const routesTable = page.locator('table').filter({ has: page.getByRole('columnheader', { name: /Rarity/ }) });
    const rarityCells = routesTable.locator('tbody tr td:nth-child(4)');
    await expect(rarityCells).toHaveCount(2);
    for (const cell of await rarityCells.all()) await expect(cell).toHaveText(/^\d+(\.\d+)?$/);

    // The pick count starts at the suggestion (race team limit over the smallest checkpoint capacity, capped at the routes made).
    await expect(page.getByLabel('Routes to pick')).toHaveValue('2');
    await page.getByRole('button', { name: 'Pick 2 balanced routes' }).click();
    await expect(page.getByText('Selected 2 balanced routes.')).toBeVisible();
    await expect(page.getByRole('checkbox', { name: /^Select (?!all)/ }).first()).toBeChecked();

    // Checkpoint frequency matrix: scope select.
    const scope = page.getByLabel('Routes counted');
    await expect(scope).toHaveValue('selected');
    await scope.selectOption('all');
    await expect(scope).toHaveValue('all');
    await expect(page.getByRole('columnheader', { name: 'CP 1' })).toBeVisible();
    await scope.selectOption('selected');

    // Route list: Show select and proportional legs.
    const show = page.getByLabel('Show', { exact: true });
    await expect(show.locator('option')).toHaveText(['All routes', 'Selected only', 'Custom only']);
    await show.selectOption('selected');
    await expect(page.getByText('Showing 2 of 2 routes').first()).toBeVisible();
    await show.selectOption('custom');
    await expect(page.getByText('No routes match this search.')).toBeVisible();
    await show.selectOption('all');
    await page.getByLabel('Proportional legs').check();
    await expect(page.getByText(/1\.0+ mi/).first()).toBeVisible();

    // Custom route.
    await page.getByRole('button', { name: 'Create custom route' }).click();
    await expect(page.getByText('Direct start-to-finish leg available.')).toBeVisible();
    await page.getByLabel('Route name (optional)').fill(`Direct E2E ${c.short_id}`);
    await page.getByRole('button', { name: 'Create route' }).click();

    await expect(page.getByRole('link', { name: `Direct E2E ${c.short_id}` })).toBeVisible();
    await show.selectOption('custom');
    await expect(page.getByText('Showing 1 of 3 routes').first()).toBeVisible();
    await page.getByRole('link', { name: `Direct E2E ${c.short_id}` }).click();

    // Route detail: map, clickable venue links and the Stop visuals filmstrip.
    await expect(page.getByRole('heading', { name: `Direct E2E ${c.short_id}` })).toBeVisible();
    const mapImg = page.getByRole('img', { name: new RegExp(`Direct E2E ${c.short_id}`) });
    await expect(mapImg).toBeVisible();
    await expect
      .poll(() => mapImg.evaluate((el) => (el as HTMLImageElement).naturalWidth))
      .toBeGreaterThan(0);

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

  test('Print & Exports tab shows readiness and makes a route sheet PDF', async ({ page }) => {
    const c = seeded.credentials;
    await login(page, c.cartographer_email, c.password);

    // With routes the plan opens on Routes & Balance.
    await page.goto(`${root}/plans/${c.plan_id}`);
    await expect(page.getByRole('heading', { name: c.plan_name })).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Routes & Balance' })).toHaveAttribute('aria-selected', 'true');

    await page.getByRole('tab', { name: 'Print & Exports' }).click();
    await expect(page).toHaveURL(/tab=exports/);
    await expect(page.getByRole('heading', { name: 'Print readiness' })).toBeVisible();
    await expect(page.getByText('Selected routes', { exact: true })).toBeVisible();
    await expect(page.getByText('Assigned teams', { exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Assign teams' })).toHaveAttribute('href', /\/plans\/\d+\/teams$/);

    // No print image yet: the readiness line jumps to Setup.
    await page.getByRole('button', { name: 'None: add one in Setup' }).click();
    await expect(page).toHaveURL(/tab=setup/);
    await expect(page.getByRole('tab', { name: 'Setup & Pool' })).toHaveAttribute('aria-selected', 'true');

    // Arrow keys move between tabs.
    await page.getByRole('tab', { name: 'Setup & Pool' }).focus();
    await page.keyboard.press('ArrowRight');
    await expect(page.getByRole('tab', { name: 'Print & Exports' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('heading', { name: 'PDF exports' })).toBeVisible();

    await page.getByRole('button', { name: 'Route sheets PDF' }).click();
    const download = page.getByRole('link', { name: /^Download .*\.pdf$/ });
    await expect(download).toBeVisible();
    const pdf = await page.request.get((await download.getAttribute('href'))!);
    expect(pdf.status()).toBe(200);
    expect((await pdf.body()).subarray(0, 4).toString()).toBe('%PDF');
  });

  test('route plans, every plan tab and route detail fit at 320px without horizontal scroll', async ({ page }) => {
    const c = seeded.credentials;
    await login(page, c.cartographer_email, c.password);
    await page.setViewportSize({ width: 320, height: 700 });

    await page.goto(`${root}/plans`);
    await expect(page.getByRole('heading', { name: 'Route plans', exact: true })).toBeVisible();
    expect(await widthOf(page)).toBeLessThanOrEqual(320);

    // Below sm the Race and Status selects live in the Filters sheet.
    await page.getByRole('button', { name: 'Filters', exact: true }).click();
    const sheet = page.getByRole('dialog', { name: 'Filter route plans' });
    await expect(sheet).toBeVisible();
    await sheet.getByLabel('Status', { exact: true }).selectOption('inactive');
    expect(await widthOf(page)).toBeLessThanOrEqual(320);
    await sheet.getByRole('button', { name: 'Done' }).click();
    await expect(page.getByRole('button', { name: 'Filters (1)' })).toBeVisible();
    expect(await widthOf(page)).toBeLessThanOrEqual(320);

    await page.goto(`${root}/plans/new?race_id=${c.race_id}`);
    await expect(page.getByRole('heading', { name: 'New route plan', exact: true })).toBeVisible();
    expect(await widthOf(page)).toBeLessThanOrEqual(320);

    for (const tab of ['routes', 'setup', 'exports']) {
      await page.goto(`${root}/plans/${c.plan_id}?tab=${tab}`);
      await expect(page.getByRole('heading', { name: c.plan_name })).toBeVisible();
      await expect(page.getByRole('tab', { selected: true })).toBeVisible();
      expect(await widthOf(page), `tab ${tab}`).toBeLessThanOrEqual(320);
    }

    // Route detail (created and renamed earlier in this serial suite), with a stop expanded.
    await page.goto(`${root}/plans/${c.plan_id}?tab=routes`);
    await expect(page.getByRole('heading', { name: c.plan_name })).toBeVisible();
    await page.getByRole('link', { name: `Renamed E2E ${c.short_id}` }).click();
    await expect(page.getByRole('heading', { name: `Renamed E2E ${c.short_id}` })).toBeVisible();
    await page.getByRole('button', { name: /^S / }).click();
    await expectLoaded(page.getByRole('img', { name: /^Area map of / }));
    await expectLoaded(page.getByRole('img', { name: /^Street View of / }));
    expect(await widthOf(page)).toBeLessThanOrEqual(320);
  });
});
