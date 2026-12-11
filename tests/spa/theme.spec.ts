import { test, expect, type Page } from '@playwright/test';
import { seed, type Seed } from '../helpers/seed';

/**
 * The header's theme menu (top right) picks Light, Dark or System. The choice
 * is kept in localStorage and applied by index.html before the app loads, and
 * System follows the device setting live.
 */

interface Credentials {
  race_name: string;
  email: string;
  password: string;
}

const html = (page: Page) => page.locator('html');
const logo = (page: Page) => page.getByAltText('dogtag, CHIditarod registration');

async function pickTheme(page: Page, name: 'Light' | 'Dark' | 'System') {
  await page.getByRole('button', { name: /^Theme: / }).click();
  await page.getByRole('menuitemradio', { name }).click();
  await expect(page.getByRole('button', { name: `Theme: ${name}` })).toBeVisible();
}

test.describe('SPA theme menu', () => {
  let seeded: Seed<Credentials>;

  test.beforeAll(() => {
    seeded = seed<Credentials>('theme');
  });
  test.afterAll(() => seeded.dispose());

  test('Dark sticks across reloads and is set before the app runs', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto('/register');
    await expect(page.getByRole('heading', { name: seeded.credentials.race_name })).toBeVisible();
    await expect(html(page)).not.toHaveClass(/\bdark\b/);
    await expect(logo(page)).toHaveAttribute('src', /\/logo\.png$/);

    await pickTheme(page, 'Dark');
    await expect(html(page)).toHaveClass(/\bdark\b/);
    await expect(logo(page)).toHaveAttribute('src', /\/logo-dark\.png$/);
    const darkBackground = await page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor);
    expect(darkBackground).toBe('rgb(13, 25, 37)');

    // With the app's script blocked, only the inline script in index.html can set the class.
    await page.route('**/register/assets/*.js', (route) => route.abort());
    await page.reload();
    await expect(html(page)).toHaveClass(/\bdark\b/);
    await page.unroute('**/register/assets/*.js');

    await page.reload();
    await pickTheme(page, 'Light');
    await expect(html(page)).not.toHaveClass(/\bdark\b/);
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect(html(page)).not.toHaveClass(/\bdark\b/);
  });

  test('System follows the device setting while the page is open', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto('/register');
    await expect(page.getByRole('button', { name: 'Theme: System' })).toBeVisible();
    await expect(html(page)).toHaveClass(/\bdark\b/);

    await page.emulateMedia({ colorScheme: 'light' });
    await expect(html(page)).not.toHaveClass(/\bdark\b/);
    await expect(logo(page)).toHaveAttribute('src', /\/logo\.png$/);
  });

  test('the menu works from the keyboard', async ({ page }) => {
    await page.goto('/register');
    const button = page.getByRole('button', { name: 'Theme: System' });
    await button.focus();
    await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('menuitemradio', { name: 'System' })).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect(page.getByRole('menuitemradio', { name: 'Dark' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('menu')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Theme: Dark' })).toBeFocused();
    await expect(html(page)).toHaveClass(/\bdark\b/);

    await page.keyboard.press('Enter');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Theme: Dark' })).toBeFocused();
  });

  test('at 320px, logged in, the button sits top right and nothing scrolls sideways', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 });
    await page.goto('/register/login');
    await page.getByLabel('Email', { exact: true }).fill(seeded.credentials.email);
    await page.getByLabel('Password', { exact: true }).fill(seeded.credentials.password);
    await page.getByRole('button', { name: 'Log in' }).click();
    await expect(page.getByRole('heading', { name: 'My teams' })).toBeVisible();

    await pickTheme(page, 'Dark');
    const themeBox = (await page.getByRole('button', { name: 'Theme: Dark' }).boundingBox())!;
    const logoBox = (await logo(page).boundingBox())!;
    const menuBox = (await page.getByRole('navigation', { name: 'Account' }).boundingBox())!;
    expect(themeBox.x + themeBox.width).toBeLessThanOrEqual(320);
    expect(themeBox.x).toBeGreaterThan(logoBox.x + logoBox.width);
    expect(themeBox.y + themeBox.height).toBeLessThanOrEqual(menuBox.y + 1);

    await page.getByRole('button', { name: 'Theme: Dark' }).click();
    const dropdown = (await page.getByRole('menu', { name: 'Theme' }).boundingBox())!;
    expect(dropdown.x).toBeGreaterThanOrEqual(0);
    expect(dropdown.x + dropdown.width).toBeLessThanOrEqual(320);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  });
});
