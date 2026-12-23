import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const root = "http://127.0.0.1:4173";

async function violations(page: import("@playwright/test").Page) {
  const result = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa"])
    .analyze();
  return result.violations.map((item) => ({
    id: item.id,
    help: item.help,
    nodes: item.nodes.slice(0, 3).map((node) => node.target.join(" ")),
  }));
}

test("лента и разделы проходят axe без нарушений WCAG A/AA", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(root);
  await expect(page.locator("[data-current=true] h1")).toBeVisible();
  expect(await violations(page)).toEqual([]);
  await page.getByRole("button", { name: "Настройки", exact: true }).last().click();
  await page.waitForTimeout(450);
  expect(await violations(page)).toEqual([]);
  await page.getByRole("button", { name: "Конфиденциальность и данные" }).click();
  await expect(page.getByRole("heading", { name: "Конфиденциальность и данные" })).toBeVisible();
  expect(await violations(page)).toEqual([]);
  await page.getByRole("button", { name: "Закрыть" }).click();
  for (const name of ["Темы", "Сохранённое", "Профиль"]) {
    await page.getByRole("navigation").getByRole("button", { name: new RegExp(name) }).click();
    expect(await violations(page), name).toEqual([]);
  }
});

test("меню карточки управляется клавиатурой", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(root);
  const more = page.getByRole("button", { name: "Ещё действия" });
  await more.click();
  const menu = page.getByRole("menu");
  await expect(menu).toBeVisible();
  await expect(menu.getByRole("menuitem").first()).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(menu.getByRole("menuitem").nth(1)).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(menu.getByRole("menuitem").first()).toBeFocused();
  await page.keyboard.press("End");
  await expect(menu.getByRole("menuitem").last()).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(more).toBeFocused();
});

test("админ-панель проходит axe", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(root + "/admin");
  await expect(page.getByRole("heading", { name: /Админ-панель/ })).toBeVisible();
  expect(await violations(page)).toEqual([]);
  await page.getByRole("tab", { name: /Источники ленты/ }).click();
  expect(await violations(page)).toEqual([]);
  await page.getByRole("tab", { name: /Импорт и экспорт/ }).click();
  expect(await violations(page)).toEqual([]);
});
