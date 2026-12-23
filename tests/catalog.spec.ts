import { expect, test } from "@playwright/test";
import cards from "../src/content.json" with { type: "json" };

test("все опубликованные URL ведут на карточку и обе версии изображения", async ({
  request,
}) => {
  for (const card of cards) {
    const root = "http://127.0.0.1:4173";
    const html = await request.get(root + "/card/" + card.id + "/");
    expect(await html.text()).toContain(
      'property="og:url" content="http://localhost:5173/card/' + card.id + '"',
    );
    for (const h of [1350, 1920]) {
      const asset = await request.head(
        root + "/share/" + card.id + "-" + h + ".png",
      );
      expect(asset.headers()["content-type"]).toContain("image/png");
    }
  }
});

test("настройка интересов переживает перезагрузку и сброс сохраняет закладки", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("http://127.0.0.1:4173/card/simpson");
  await expect(page.locator("[data-current=true] h1")).toContainText(
    "лидировать",
  );
  await page.getByRole("button", { name: "Сохранить", exact: true }).click();
  await page
    .getByRole("button", { name: "Настройки", exact: true })
    .last()
    .click();
  await page.getByRole("button", { name: "История", exact: true }).click();
  await page.reload();
  await page
    .getByRole("button", { name: "Настройки", exact: true })
    .last()
    .click();
  await expect(
    page.getByRole("button", { name: "История", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Сбросить рекомендации" }).click();
  await expect(
    page.getByRole("button", { name: "История", exact: true }),
  ).toHaveAttribute("aria-pressed", "false");
  await page.getByRole("button", { name: "Закрыть", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Сохранено", exact: true }),
  ).toBeVisible();
});

for(const width of [390,1440]){
  test('Размер текста применяется и сохраняется, экран '+width,async({page})=>{
    await page.setViewportSize({width,height:900})
    await page.goto('http://127.0.0.1:4173/card/venus')
    const body=page.locator('[data-current=true] .card-copy p').first()
    const size=()=>body.evaluate(el=>parseFloat(getComputedStyle(el).fontSize))
    await expect.poll(size).toBe(18)
    await page.getByRole('button',{name:'Настройки',exact:true}).last().click()
    await page.getByRole('button',{name:'Увеличить текст'}).click()
    await expect(page.locator('.font-preview output')).toHaveText('110%')
    await page.getByRole('slider',{name:'Размер текста'}).fill('2')
    await expect.poll(size).toBe(36)
    await page.reload()
    await expect.poll(size).toBe(36)
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)
    await page.getByRole('button',{name:'Чуть глубже'}).click()
    await expect(page.getByRole('dialog').locator('p').first()).toHaveCSS('font-size','36px')
  })
}
