/**
 * Live Google Maps check for Cartographer (Geocoding, Distance Matrix, Static
 * Maps, and Route PDF). Credentials come from target.cartographer (never an
 * admin) and the test skips unless E2E_CHECK_GOOGLE_MAPS=1 is set:
 *
 *   npm run e2e:staging:maps
 *   E2E_TARGET=staging E2E_CHECK_GOOGLE_MAPS=1 npx playwright test --project=live -g "Google Maps"
 */
import { test, expect, type Page } from '@playwright/test';
import { randomUUID } from 'crypto';
import { loggedInRoles } from './admin-forms';
import { fillSecret } from './fill-secret';
import { target } from './run';

interface JobPayload {
  id: number;
  status: 'pending' | 'running' | 'completed' | 'failed';
  message: string | null;
  metadata?: Record<string, unknown>;
}

async function csrfToken(page: Page): Promise<string> {
  const res = await page.request.get('/api/v1/csrf');
  expect(res.status(), 'GET /api/v1/csrf').toBe(200);
  const body = (await res.json()) as { token: string };
  return body.token;
}

async function pollJob(page: Page, jobId: number, timeoutMs = 60_000): Promise<JobPayload> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const res = await page.request.get(`/api/v1/staff/cartographer/jobs/${jobId}`);
    expect(res.status(), `GET job ${jobId}`).toBe(200);
    const job = (await res.json()) as JobPayload;
    if (job.status === 'completed') return job;
    if (job.status === 'failed') {
      throw new Error(`Cartographer job ${jobId} failed: ${job.message ?? 'unknown error'}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 1_000));
  }
  throw new Error(`Timed out waiting for Cartographer job ${jobId} after ${timeoutMs}ms`);
}

async function cleanupStep(name: string, step: () => Promise<unknown>): Promise<void> {
  try {
    await step();
  } catch (error) {
    console.warn(
      `google-maps.live cleanup step "${name}" failed: ${error instanceof Error ? error.message : 'unknown error'}`,
    );
  }
}

test.describe('Google Maps', () => {
  test.skip(!target.checkGoogleMaps, 'E2E_CHECK_GOOGLE_MAPS=1 is not set');

  test('exercises real Google Geocoding, Distance Matrix, Static Maps, and Route PDF', async ({ page }) => {
    const cartographer = target.cartographer;
    expect(cartographer, 'target.cartographer must be configured').not.toBeNull();

    const run = randomUUID().replace(/-/g, '').slice(0, 8);
    let loggedIn = false;
    let planId: number | null = null;
    let locAId: number | null = null;
    let locBId: number | null = null;

    try {
      // 1. Least-privilege :cartographer login and RBAC isolation.
      await page.goto('/register/login');
      await fillSecret(page.getByLabel('Email', { exact: true }), cartographer!.email);
      await fillSecret(page.getByLabel('Password', { exact: true }), cartographer!.password);
      await page.getByRole('button', { name: 'Log in', exact: true }).click();
      await expect(page.getByRole('button', { name: 'Log out', exact: true })).toBeVisible();
      loggedIn = true;

      const roles = await loggedInRoles(page);
      expect(roles, 'cartographer login roles').toContain('cartographer');
      expect(roles, 'cartographer login roles').not.toContain('admin');
      expect(roles, 'cartographer login roles').not.toContain('operator');
      expect(roles, 'cartographer login roles').not.toContain('refunder');

      const usersRes = await page.request.get('/api/v1/staff/users');
      expect(usersRes.status(), 'cartographer cannot read staff users').toBe(403);

      const token = await csrfToken(page);
      const jsonHeaders = { 'X-CSRF-Token': token, 'Content-Type': 'application/json' };

      // 2. Real Google Geocoding via PlaceSearch UI (expects real ZIP 60607, not mock 60601).
      const locAName = `E2E GMap Start ${run}`;
      await page.goto('/register/staff/cartographer/locations/new');
      await page.getByLabel('Search address').fill('235 N Ashland Ave, Chicago, IL 60607');
      await page.getByRole('button', { name: 'Search' }).click();
      await page.getByRole('button', { name: /235 N Ashland.*60607/i }).first().click();

      await expect(page.getByLabel('ZIP code')).toHaveValue('60607');
      await page.getByLabel('Name').fill(locAName);
      await page.getByRole('button', { name: 'Create location' }).click();
      await expect(page).toHaveURL(/\/register\/staff\/cartographer\/locations\/(\d+)$/);
      locAId = Number(page.url().match(/\/locations\/(\d+)$/)![1]);

      const locARes = await page.request.get(`/api/v1/staff/cartographer/locations/${locAId}`);
      expect(locARes.status()).toBe(200);
      const locA = (await locARes.json()) as { geocoded: boolean; lat: number; lng: number };
      expect(locA.geocoded).toBe(true);
      expect(locA.lat).toBeGreaterThanOrEqual(41.88);
      expect(locA.lat).toBeLessThanOrEqual(41.89);
      expect(locA.lng).toBeGreaterThanOrEqual(-87.68);
      expect(locA.lng).toBeLessThanOrEqual(-87.65);

      // 3. Real Google Batch Geocode Worker.
      const locBName = `E2E GMap Finish ${run}`;
      const createBRes = await page.request.post('/api/v1/staff/cartographer/locations', {
        headers: jsonHeaders,
        data: {
          location: {
            name: locBName,
            street_address: '1758 W Grand Ave',
            city: 'Chicago',
            state: 'IL',
            zip: '60622',
            country: 'USA',
            max_capacity: 200,
            ideal_capacity: 150,
            lat: null,
            lng: null,
          },
        },
      });
      expect(createBRes.status(), 'create ungeocoded location').toBe(201);
      locBId = ((await createBRes.json()) as { id: number }).id;

      const geoJobRes = await page.request.post('/api/v1/staff/cartographer/operations/geocode', {
        headers: jsonHeaders,
        data: { location_ids: [locBId] },
      });
      expect(geoJobRes.status(), 'enqueue geocode job').toBe(202);
      await pollJob(page, ((await geoJobRes.json()) as { id: number }).id);

      const locBRes = await page.request.get(`/api/v1/staff/cartographer/locations/${locBId}`);
      expect(locBRes.status()).toBe(200);
      const locB = (await locBRes.json()) as { geocoded: boolean; lat: number; lng: number };
      expect(locB.geocoded).toBe(true);
      expect(locB.lat).toBeGreaterThanOrEqual(41.885);
      expect(locB.lat).toBeLessThanOrEqual(41.896);
      expect(locB.lng).toBeGreaterThanOrEqual(-87.68);
      expect(locB.lng).toBeLessThanOrEqual(-87.66);

      // 4. Real Google Distance Matrix Worker.
      const racesRes = await page.request.get('/api/v1/staff/cartographer/races');
      expect(racesRes.status()).toBe(200);
      const races = ((await racesRes.json()) as { races: { id: number }[] }).races;
      expect(races.length, 'at least one race exists').toBeGreaterThan(0);

      const planRes = await page.request.post('/api/v1/staff/cartographer/route_plans', {
        headers: jsonHeaders,
        data: {
          route_plan: {
            race_id: races[0].id,
            name: `E2E GMap Plan ${run}`,
            num_stops: 0,
            start_id: locAId,
            finish_id: locBId,
            location_ids: [locAId, locBId],
            min_total_distance: 0.1,
            max_total_distance: 5,
            min_leg_distance: 0.1,
            max_leg_distance: 5,
            distance_unit: 'mi',
            extra_timecards: 0,
            blank_checkin_cards: 0,
          },
        },
      });
      expect(planRes.status(), 'create route plan').toBe(201);
      planId = ((await planRes.json()) as { id: number }).id;

      const legsJobRes = await page.request.post('/api/v1/staff/cartographer/operations/generate_legs', {
        headers: jsonHeaders,
        data: { route_plan_id: planId },
      });
      expect(legsJobRes.status(), 'enqueue generate_legs job').toBe(202);
      await pollJob(page, ((await legsJobRes.json()) as { id: number }).id);

      const legsRes = await page.request.get(`/api/v1/staff/cartographer/legs?route_plan_id=${planId}`);
      expect(legsRes.status()).toBe(200);
      const legs = ((await legsRes.json()) as { legs: { distance: number }[] }).legs;
      expect(legs).toHaveLength(2);
      for (const leg of legs) {
        expect(leg.distance).toBeGreaterThanOrEqual(600);
        expect(leg.distance).toBeLessThanOrEqual(1500);
      }

      // 5. Real Google Static Maps proxy, DB cache, and Route PDF.
      const routeName = `E2E GMap Direct ${run}`;
      const routeRes = await page.request.post(`/api/v1/staff/cartographer/route_plans/${planId}/routes`, {
        headers: jsonHeaders,
        data: { route: { name: routeName, location_ids: [], selected: true } },
      });
      expect(routeRes.status(), 'create direct custom route').toBe(201);
      const routeId = ((await routeRes.json()) as { id: number }).id;

      await page.goto(`/register/staff/cartographer/plans/${planId}/routes/${routeId}`);
      const mapImg = page.getByRole('img', { name: new RegExp(`Map of ${routeName}`) });
      await expect(mapImg).toBeVisible();
      await expect
        .poll(() => mapImg.evaluate((el) => (el as HTMLImageElement).naturalWidth), { timeout: 20_000 })
        .toBeGreaterThan(100);

      const mapUrl = `/api/v1/staff/cartographer/route_plans/${planId}/routes/${routeId}/map_image`;
      const firstMap = await page.request.get(mapUrl);
      const secondMap = await page.request.get(mapUrl);
      for (const mapRes of [firstMap, secondMap]) {
        expect(mapRes.status()).toBe(200);
        expect(mapRes.headers()['content-type']).toContain('image/jpeg');
        expect(mapRes.headers()['x-content-type-options']).toBe('nosniff');
      }
      const firstBytes = await firstMap.body();
      const secondBytes = await secondMap.body();
      expect(firstBytes.subarray(0, 3).toString('hex')).toBe('ffd8ff');
      expect(firstBytes.byteLength).toBeGreaterThan(10_000);
      expect(secondBytes.byteLength).toBe(firstBytes.byteLength);

      const pdfJobRes = await page.request.post(`/api/v1/staff/cartographer/route_plans/${planId}/exports`, {
        headers: jsonHeaders,
        data: { export_type: 'route_pdf' },
      });
      expect(pdfJobRes.status(), 'enqueue route_pdf job').toBe(202);
      const pdfJob = await pollJob(page, ((await pdfJobRes.json()) as { id: number }).id);
      const exportId = Number(pdfJob.metadata?.export_id);
      expect(exportId).toBeGreaterThan(0);

      const downloadRes = await page.request.get(`/api/v1/staff/cartographer/exports/${exportId}/download`);
      expect(downloadRes.status()).toBe(200);
      expect(downloadRes.headers()['content-type']).toContain('application/pdf');
      const pdfBytes = await downloadRes.body();
      expect(pdfBytes.subarray(0, 4).toString()).toBe('%PDF');
      expect(pdfBytes.byteLength).toBeGreaterThan(20_000);
    } finally {
      if (loggedIn) {
        const cleanHeaders: Record<string, string> = {};
        await cleanupStep('fetch csrf', async () => {
          cleanHeaders['X-CSRF-Token'] = await csrfToken(page);
        });
        if (planId !== null) {
          await cleanupStep(`delete route_plan ${planId}`, async () => {
            const res = await page.request.delete(`/api/v1/staff/cartographer/route_plans/${planId}`, {
              headers: cleanHeaders,
            });
            if (res.status() !== 204 && res.status() !== 404) {
              throw new Error(`HTTP ${res.status()}`);
            }
          });
        }
        if (locAId !== null) {
          await cleanupStep(`delete location ${locAId}`, async () => {
            const res = await page.request.delete(`/api/v1/staff/cartographer/locations/${locAId}`, {
              headers: cleanHeaders,
            });
            if (res.status() !== 204 && res.status() !== 404) {
              throw new Error(`HTTP ${res.status()}`);
            }
          });
        }
        if (locBId !== null) {
          await cleanupStep(`delete location ${locBId}`, async () => {
            const res = await page.request.delete(`/api/v1/staff/cartographer/locations/${locBId}`, {
              headers: cleanHeaders,
            });
            if (res.status() !== 204 && res.status() !== 404) {
              throw new Error(`HTTP ${res.status()}`);
            }
          });
        }
      }
    }
  });
});
