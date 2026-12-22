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

test('home shows recent documents and new workspaces open straight away', async ({ browser }) => {
  const team = await seedTeam('Quarterly report');
  const ada = await signedInPage(browser, team.owner);
  await expect(ada.locator('.recent').getByRole('link', { name: 'Quarterly report' })).toBeVisible();
  await ada.getByPlaceholder('New workspace name').fill('Design');
  await ada.getByRole('button', { name: 'Create workspace' }).click();
  await expect(ada.getByRole('heading', { name: 'Design' })).toBeVisible();
  await expect(ada.getByText('No documents yet')).toBeVisible();
});

test('renaming uses a dialog that can be cancelled and rejects blank names', async ({ browser }) => {
  const team = await seedTeam();
  const ada = await signedInPage(browser, team.owner);
  await ada.goto(`/w/${team.workspaceId}`);
  const open = () => ada.getByRole('button', { name: 'Rename workspace' }).click();
  const dialog = ada.getByRole('dialog');

  await open();
  await expect(dialog.getByLabel('Workspace name')).toBeFocused();
  await ada.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);

  await open();
  await dialog.getByLabel('Workspace name').fill('   ');
  await dialog.getByRole('button', { name: 'Rename', exact: true }).click();
  await expect(dialog).toContainText('Enter a value');
  await dialog.getByLabel('Workspace name').fill('Growth team');
  await ada.keyboard.press('Enter');
  await expect(ada.getByRole('heading', { name: 'Growth team' })).toBeVisible();
  await expect(ada.getByText('Workspace renamed')).toBeVisible();
});

test('removing a member asks first', async ({ browser }) => {
  const team = await seedTeam();
  const ada = await signedInPage(browser, team.owner);
  await ada.goto(`/w/${team.workspaceId}`);
  await ada.getByRole('button', { name: 'Remove Cy Viewer' }).click();
  await ada.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
  await expect(ada.getByLabel('Role for Cy Viewer')).toBeVisible();
  await ada.getByRole('button', { name: 'Remove Cy Viewer' }).click();
  await ada.getByRole('dialog').getByRole('button', { name: 'Remove member' }).click();
  await expect(ada.getByLabel('Role for Cy Viewer')).toHaveCount(0);
});
