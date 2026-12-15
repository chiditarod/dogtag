import { test, expect, type Page } from '@playwright/test';
import { seed, type Seed } from '../helpers/seed';

/**
 * SPA end-to-end: an admin deletes several teams of a race from Who's registered, then deletes the emptied race.
 *
 * Seeded credentials (`test_seeds:admin_delete_teams`, all @example.com, one shared password):
 *   admin_email     an admin: sees Select teams and deletes
 *   operator_email  an operator: never sees Select teams
 *   race_a_*        a race with an unpaid and a finalized team (deletable) and a team holding an unrefunded
 *                   $75 payment (paid_*), which cannot be ticked
 *   race_b_*        a race of three deletable teams (b_team_names: unpaid, refunded and kept, refunded and
 *                   reopened)
 */

interface Credentials {
  admin_email: string;
  operator_email: string;
  password: string;
  short: string;
  race_a_id: number;
  race_a_name: string;
  unpaid_name: string;
  finalized_name: string;
  paid_id: number;
  paid_name: string;
  race_b_id: number;
  race_b_name: string;
  b_team_names: string[];
}

async function login(page: Page, email: string, password: string) {
  await page.goto('/register/login');
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page.getByRole('link', { name: 'My teams' })).toBeVisible();
}

const registeredTab = (page: Page, n: number) => page.getByRole('tab', { name: `Registered (${n})` });
const registeringTab = (page: Page, n: number) => page.getByRole('tab', { name: `Still registering (${n})` });
const teamRow = (page: Page, name: string) => page.getByRole('row').filter({ hasText: name });
const tickBox = (page: Page, name: string) => page.getByRole('checkbox', { name: `Select ${name}`, exact: true });
const toolbar = (page: Page) => page.getByRole('group', { name: 'Selected teams' });
const deletePhrase = (n: number) => (n === 1 ? 'DELETE 1 TEAM' : `DELETE ${n} TEAMS`);

const noSidewaysScroll = async (page: Page, width: number) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);

/** Walks both dialogs: review the listed teams, refuse a wrong phrase, then delete with the right one. */
async function deleteSelected(page: Page, names: string[], width: number) {
  const n = names.length;
  await toolbar(page).getByRole('button', { name: `Delete selected (${n})` }).click();

  const review = page.getByRole('dialog', { name: `Delete ${n} teams?` });
  await expect(review).toBeVisible();
  const listed = review.getByRole('list', { name: 'Teams to delete' }).getByRole('listitem');
  await expect(listed).toHaveCount(n);
  for (const name of names) await expect(listed.filter({ hasText: name })).toHaveCount(1);
  await noSidewaysScroll(page, width);
  await review.getByRole('button', { name: 'Continue' }).click();

  const confirm = page.getByRole('dialog', { name: `Delete ${n} teams permanently` });
  await expect(confirm).toBeVisible();
  const phrase = confirm.getByLabel(`Type ${deletePhrase(n)} to confirm`);
  const deleteButton = confirm.getByRole('button', { name: `Delete ${n} teams`, exact: true });
  await phrase.fill(deletePhrase(n + 1));
  await expect(deleteButton).toBeDisabled();
  await phrase.fill(deletePhrase(n).toLowerCase());
  await expect(deleteButton).toBeEnabled();
  await noSidewaysScroll(page, width);
  await deleteButton.click();

  await expect(confirm).toBeHidden();
  await expect(page.getByRole('status').filter({ hasText: `Deleted ${n} teams.` })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Select teams' })).toBeVisible();
}

for (const width of [1280, 320]) {
  test.describe(`SPA admin team deletion at ${width}px`, () => {
    test.use({ viewport: { width, height: 800 } });
    // The admin empties race A, then race B, then deletes race B.
    test.describe.configure({ mode: 'serial' });

    let seeded: Seed<Credentials>;
    test.beforeAll(() => {
      seeded = seed<Credentials>('admin_delete_teams');
    });
    test.afterAll(() => seeded.dispose());

    test('an operator sees the list but no Select teams', async ({ page }) => {
      const c = seeded.credentials;
      await login(page, c.operator_email, c.password);
      await page.goto(`/register/races/${c.race_a_id}/registrations`);
      await expect(registeredTab(page, 1)).toBeVisible();
      await expect(registeringTab(page, 2)).toBeVisible();
      await expect(page.getByRole('button', { name: 'Select teams' })).toHaveCount(0);
      await expect(page.getByRole('checkbox')).toHaveCount(0);
    });

    test('an admin deletes two teams of a race; the team holding a payment cannot be ticked', async ({ page }) => {
      const c = seeded.credentials;
      await login(page, c.admin_email, c.password);
      await page.goto(`/register/races/${c.race_a_id}/registrations`);
      await expect(registeredTab(page, 1)).toBeVisible();

      await page.getByRole('button', { name: 'Select teams' }).click();
      await expect(toolbar(page)).toContainText('No teams selected');
      await registeringTab(page, 2).click();

      // The paid team: a disabled box that says why, and a link to its payments.
      const paidBox = tickBox(page, c.paid_name);
      await expect(paidBox).toBeDisabled();
      await expect(paidBox).toHaveAccessibleDescription('Paid $75, refund first');
      const paidRow = teamRow(page, c.paid_name);
      await expect(paidRow.getByText('Paid $75, refund first')).toBeVisible();
      const paymentsLink = paidRow.getByRole('link', { name: `Payments for ${c.paid_name}` });
      await expect(paymentsLink).toHaveAttribute(
        'href',
        `/register/staff/payments?race_id=${c.race_a_id}&team_id=${c.paid_id}&status=all`,
      );
      await noSidewaysScroll(page, width);

      // Select all on this tab skips the paid team; the finalized team is ticked on the other tab.
      await toolbar(page).getByRole('button', { name: 'Select all shown' }).click();
      await expect(toolbar(page)).toContainText('1 team selected');
      await expect(toolbar(page)).toContainText('1 skipped: refund its payments first.');
      await expect(tickBox(page, c.unpaid_name)).toBeChecked();
      await expect(paidBox).not.toBeChecked();
      await registeredTab(page, 1).click();
      await tickBox(page, c.finalized_name).check();
      await expect(toolbar(page)).toContainText('2 teams selected');
      await noSidewaysScroll(page, width);

      await deleteSelected(page, [c.unpaid_name, c.finalized_name], width);

      await expect(registeredTab(page, 0)).toBeVisible();
      await expect(registeringTab(page, 1)).toBeVisible();
      await registeringTab(page, 1).click();
      await expect(teamRow(page, c.paid_name)).toBeVisible();
      for (const name of [c.unpaid_name, c.finalized_name]) {
        await expect(teamRow(page, name)).toHaveCount(0);
      }

      // Still gone after a reload, and the paid team is still there.
      await page.reload();
      await expect(registeredTab(page, 0)).toBeVisible();
      await expect(registeringTab(page, 1)).toBeVisible();
      await noSidewaysScroll(page, width);
    });

    test('an admin empties a race of deletable teams, goes Back to the race and deletes it', async ({ page }) => {
      const c = seeded.credentials;
      await login(page, c.admin_email, c.password);

      // The race still has teams, so it cannot be deleted yet (and its page is now cached).
      await page.goto(`/register/staff/races/${c.race_b_id}`);
      await expect(page.getByRole('heading', { name: c.race_b_name })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Delete race' })).toBeDisabled();

      // In-app navigation keeps the query cache, so Back below shows whether the delete refreshed it.
      await page.getByRole('link', { name: "Who's registered" }).click();
      await expect(page).toHaveURL(new RegExp(`/register/races/${c.race_b_id}/registrations`));
      await expect(registeredTab(page, 0)).toBeVisible();
      await registeringTab(page, 3).click();
      await page.getByRole('button', { name: 'Select teams' }).click();
      await toolbar(page).getByRole('button', { name: 'Select all shown' }).click();
      await expect(toolbar(page)).toContainText('3 teams selected');
      await expect(toolbar(page)).not.toContainText('skipped');

      await deleteSelected(page, c.b_team_names, width);
      await expect(registeringTab(page, 0)).toBeVisible();

      await page.goBack();
      await expect(page).toHaveURL(new RegExp(`/register/staff/races/${c.race_b_id}$`));
      await expect(page.getByRole('heading', { name: c.race_b_name })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Delete race' })).toBeEnabled();
      await noSidewaysScroll(page, width);
      await page.getByRole('button', { name: 'Delete race' }).click();
      const dialog = page.getByRole('dialog');
      await expect(dialog).toContainText(`Delete ${c.race_b_name}?`);
      await dialog.getByRole('button', { name: 'Delete race' }).click();

      await expect(page).toHaveURL(/\/register\/staff\/races$/);
      await expect(page.getByRole('link', { name: c.race_b_name })).toHaveCount(0);
      await expect(page.getByRole('link', { name: c.race_a_name })).toBeVisible();
    });
  });
}
