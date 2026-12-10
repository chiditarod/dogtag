import { test, expect, type Page } from '@playwright/test';
import { fillSecret } from '../e2e/fill-secret';
import { seed, type Seed } from '../helpers/seed';

/**
 * SPA end-to-end: the team page's "Pick your team captain" banner. It shows the owner a
 * captainless team that has racers, explains the captain on hover or from the keyboard,
 * and goes away once a racer is made captain. A team with no racers gets no banner.
 */

interface Credentials {
  owner_email: string;
  owner_password: string;
  pick_team_id: number;
  pick_racer_name: string;
  tip_team_id: number;
  empty_team_id: number;
}

const TIP = 'What is a team captain?';
const TIP_BODY = 'The captain is the one racer the organizers contact directly about the team';

let seeded: Seed<Credentials>;

async function openTeam(page: Page, teamId: number) {
  const c = seeded.credentials;
  await page.goto('/register/login');
  await page.getByLabel('Email', { exact: true }).fill(c.owner_email);
  await fillSecret(page.getByLabel('Password', { exact: true }), c.owner_password);
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page).not.toHaveURL(/\/register\/login/);
  await page.goto(`/register/teams/${teamId}`);
  // The racers card is on every team page, so it marks the page as loaded.
  await expect(page.getByRole('group', { name: 'Racers' })).toBeVisible();
}

test.describe('SPA racers: captain reminder', () => {
  test.beforeAll(() => {
    seeded = seed<Credentials>('captain_reminder');
  });
  test.afterAll(() => seeded.dispose());

  test('a team with no racers has no reminder', async ({ page }) => {
    await openTeam(page, seeded.credentials.empty_team_id);
    await expect(page.getByTestId('captain-reminder')).toHaveCount(0);
  });

  test('the info icon explains the captain on hover and from the keyboard', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await openTeam(page, seeded.credentials.tip_team_id);
    const banner = page.getByTestId('captain-reminder');
    const icon = banner.getByRole('button', { name: TIP });
    const blurb = page.getByRole('dialog', { name: TIP });

    await test.step('The banner shows its heading', async () => {
      await expect(banner.getByRole('heading', { name: 'Pick your team captain' })).toBeVisible();
      await expect(blurb).toHaveCount(0);
    });

    await test.step('Hovering opens the blurb without moving focus; leaving closes it', async () => {
      await icon.hover();
      await expect(blurb).toContainText(TIP_BODY);
      await expect(icon).not.toBeFocused();
      await expect(blurb).not.toBeFocused();
      await page.mouse.move(0, 0);
      await expect(blurb).toHaveCount(0);
    });

    await test.step('Tab reaches the icon, Enter opens the blurb and Escape closes it', async () => {
      // Clicking the heading sets where sequential focus navigation starts.
      await banner.getByRole('heading', { name: 'Pick your team captain' }).click();
      await page.keyboard.press('Tab');
      await expect(icon).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(blurb).toContainText(TIP_BODY);
      await page.keyboard.press('Escape');
      await expect(blurb).toHaveCount(0);
      await expect(icon).toBeFocused();
    });
  });

  test('at 320px the reminder fits with no horizontal scroll', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 });
    await openTeam(page, seeded.credentials.tip_team_id);
    const banner = page.getByTestId('captain-reminder');
    await expect(banner).toBeVisible();

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    const box = (await banner.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(320);
    const iconBox = (await banner.getByRole('button', { name: TIP }).boundingBox())!;
    expect(iconBox.x + iconBox.width).toBeLessThanOrEqual(box.x + box.width);
  });

  test('making a racer captain removes the reminder, also after a reload', async ({ page }) => {
    const c = seeded.credentials;
    await openTeam(page, c.pick_team_id);
    const banner = page.getByTestId('captain-reminder');
    const racers = page.getByRole('group', { name: 'Racers' });

    await expect(banner).toBeVisible();
    await racers.getByRole('button', { name: `Make ${c.pick_racer_name} captain` }).click();
    await expect(page.getByTestId('captain-star')).toHaveCount(1);
    await expect(banner).toHaveCount(0);

    await page.reload();
    await expect(racers.getByText(c.pick_racer_name, { exact: true })).toBeVisible();
    await expect(page.getByTestId('captain-star')).toHaveCount(1);
    await expect(banner).toHaveCount(0);
  });
});
