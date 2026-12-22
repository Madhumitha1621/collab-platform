import { expect, test } from '@playwright/test';
import { E2E } from '../playwright.config';
import { api, seedTeam, signedInPage } from './fixtures';

test('an API outage does not sign the user out', async ({ browser }) => {
  const team = await seedTeam();
  const ada = await signedInPage(browser, team.owner);

  await ada.route(E2E.api, (route) => route.abort());
  await ada.reload();
  await expect(ada.getByRole('alert')).toContainText("You're still signed in");

  await ada.unroute(E2E.api);
  await ada.getByRole('button', { name: 'Try again' }).click();
  await expect(ada.getByRole('link', { name: 'Product team' })).toBeVisible();
});

test('a revoked session returns to the login page', async ({ browser }) => {
  const team = await seedTeam();
  const ada = await signedInPage(browser, team.owner);
  const token = await ada.evaluate(() => localStorage.getItem('collab.token'));
  await api('mutation { logout }', {}, token!);
  await ada.reload();
  await expect(ada.getByRole('button', { name: 'Log in' })).toBeVisible();
});

test('a failed document does not affect the next one opened', async ({ browser }) => {
  const team = await seedTeam('Reachable doc');
  const ada = await signedInPage(browser, team.owner);
  await ada.goto('/d/00000000-0000-4000-8000-000000000000');
  await expect(ada.getByText('Document not found')).toBeVisible();
  await ada.getByLabel('Search documents').fill('reachable');
  await ada.getByRole('option').filter({ hasText: 'Reachable doc' }).click();
  await expect(ada.getByRole('heading', { name: 'Reachable doc' })).toBeVisible();
});
