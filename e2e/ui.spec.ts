import { expect, test } from '@playwright/test';
import { seedTeam, signedInPage } from './fixtures';

test('the chosen theme applies and survives a reload', async ({ browser }) => {
  const team = await seedTeam();
  const ada = await signedInPage(browser, team.owner);
  await ada.getByRole('button', { name: /^Theme: system/ }).click();
  await ada.getByRole('button', { name: /^Theme: light/ }).click();
  await expect(ada.locator('html')).toHaveAttribute('data-theme', 'dark');
  await ada.reload();
  await expect(ada.getByRole('button', { name: /^Theme: dark/ })).toBeVisible();
  await expect(ada.locator('html')).toHaveAttribute('data-theme', 'dark');
});

test('pages fit a phone screen without sideways scrolling', async ({ browser }) => {
  const team = await seedTeam();
  const ada = await signedInPage(browser, team.owner);
  await ada.setViewportSize({ width: 360, height: 740 });
  for (const path of ['/', `/w/${team.workspaceId}`, `/d/${team.documentId}`]) {
    await ada.goto(path);
    await expect(ada.getByRole('heading', { level: 1 }).first()).toBeVisible();
    const overflow = await ada.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, path).toBe(0);
  }
});
