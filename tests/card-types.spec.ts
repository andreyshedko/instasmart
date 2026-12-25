import { expect, test } from "@playwright/test";

const root = "http://127.0.0.1:4173";

const newTypes = [
  {
    id: "myth-moon",
    eyebrow: "Миф или правда",
    title: "Луна не вращается вокруг своей оси?",
    legend: "Миф или правда?",
  },
  {
    id: "comparison-moon",
    eyebrow: "Сравнение величин",
    title: "Во сколько раз Луна дальше МКС?",
    legend: "400 км ↔ 384 400 км",
  },
  {
    id: "tip-memory",
    eyebrow: "Практический совет",
    title: "Как запомнить термин через личный пример?",
    legend: "Свой пример",
  },
  {
    id: "paradox-simpson",
    eyebrow: "Парадокс",
    title: "Почему средние могут обмануть, даже если каждая группа честная?",
    legend: "90% + 60% ≠ итог",
  },
  {
    id: "connection-soup",
    eyebrow: "Необычная связь",
    title: "Что общего у ложки супа и социологического опроса?",
    legend: "Ложка → кастрюля",
  },
];

for (const width of [390, 1440]) {
  test(`пять новых типов карточек отображаются на экране ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    for (const card of newTypes) {
      await page.goto(`${root}/card/${card.id}`);
      const current = page.locator("[data-current=true]");
      await expect(current.locator("h1"), card.id).toContainText(card.title);
      await expect(current.locator(".eyebrow"), card.id).toHaveText(card.eyebrow);
      await expect(current.locator(".legend-art"), card.id).toHaveText(card.legend);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        card.id,
      ).toBe(true);
    }
    expect(errors).toEqual([]);
  });
}

test("карточка «Миф или правда» проверяет ответ", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${root}/card/myth-moon`);
  const current = page.locator("[data-current=true]");
  await current.getByRole("button", { name: "Миф", exact: true }).click();
  await expect(current.getByRole("status")).toContainText("Верно!");
  await expect(current.getByRole("status")).toContainText("синхронное вращение");
});
