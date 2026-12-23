import { devices, expect, test } from '@playwright/test';

test.use({ ...devices['iPhone 12'], browserName: 'webkit' });

test('iPhone WebKit: выбор оформления касанием в профиле', async ({page}) => {
  await page.emulateMedia({colorScheme:'light'});
  await page.goto(process.env.CURIOUS_TEST_URL ?? 'http://127.0.0.1:4173');
  await page.getByRole('navigation').getByRole('button', {name:'Профиль'}).tap();
  const panel = page.locator('.profile-stats > div').first();
  const light = await panel.evaluate(el => getComputedStyle(el).backgroundColor);
  const settings = page.getByRole('button', {name:'Настройки', exact:true});
  await settings.tap();
  await page.getByRole('button', {name:'Тёмное', exact:true}).tap();
  await page.getByRole('button', {name:'Закрыть'}).tap();
  await expect(page.locator('html')).toHaveCSS('color-scheme', 'dark');
  await expect(panel).not.toHaveCSS('background-color', light);
  await page.reload();
  await page.getByRole('navigation').getByRole('button', {name:'Профиль'}).tap();
  await expect(page.locator('html')).toHaveCSS('color-scheme', 'dark');
  await settings.tap();
  await page.getByRole('button', {name:'Светлое', exact:true}).tap();
  await page.getByRole('button', {name:'Закрыть'}).tap();
  await expect(panel).toHaveCSS('background-color', light);
});
