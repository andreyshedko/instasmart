import { expect, test, type Page } from '@playwright/test';

async function chooseTheme(page: Page, name: string) {
  await page.getByRole('button', { name: 'Настройки', exact: true }).last().click();
  const choice = page.getByRole('button', { name, exact: true });
  await choice.click();
  await expect(choice).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Закрыть' }).click();
}

async function expectPalette(page: Page, selectors: string[], dark: boolean) {
  for (const selector of selectors) {
    await expect.poll(() => page.locator(selector).first().evaluate(el => {
      const color = getComputedStyle(el).backgroundColor;
      const channels = color.match(/[\d.]+/g)!.map(Number);
      if (channels[3] === 0) return 'transparent';
      return channels.slice(0, 3).every(value => value < 128) ? 'dark' : 'light';
    }), { message: selector }).toBe(dark ? 'dark' : 'light');
  }
}

for (const width of [390, 1440]) {
  test('Оформление всех разделов переключается на месте, ширина ' + width, async ({page}) => {
    await page.setViewportSize({width, height:844});
    await page.emulateMedia({colorScheme:'light'});
    await page.goto('http://127.0.0.1:4173');
    await page.getByRole('button', {name:'Сохранить', exact:true}).click();
    const sections = [
      {name:'Темы', selectors:['.topic-grid button', '.topic-grid button.chosen', '.list-card']},
      {name:'Сохранённое', selectors:['.list-card', '.library select', '.library .pill']},
      {name:'Профиль', selectors:['.profile-stats > div', '.week-chart > div', '.library select']},
    ];
    for (const section of sections) {
      await page.getByRole('navigation').getByRole('button', {name:new RegExp(section.name)}).click();
      if (section.name === 'Темы') await page.locator('.topic-grid button').nth(1).click();
      const surfaces = ['.app', 'header', 'aside', '.library .search', ...section.selectors];
      await chooseTheme(page, 'Тёмное');
      await expectPalette(page, surfaces, true);
      await chooseTheme(page, 'Светлое');
      await expectPalette(page, surfaces, false);
    }
    await chooseTheme(page, 'Системное');
    await page.emulateMedia({colorScheme:'dark'});
    await expectPalette(page, ['.app', '.profile-stats > div'], true);
    await page.emulateMedia({colorScheme:'light'});
    await expectPalette(page, ['.app', '.profile-stats > div'], false);
    await chooseTheme(page, 'Тёмное');
    await page.reload();
    await page.getByRole('navigation').getByRole('button', {name:'Профиль'}).click();
    await expectPalette(page, ['.app', '.profile-stats > div'], true);
  });
}
