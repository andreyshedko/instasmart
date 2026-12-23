import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const root = "http://127.0.0.1:4173";

test("сохранение и тема синхронизируются между вкладками", async ({ context }) => {
  const first = await context.newPage();
  const second = await context.newPage();
  await Promise.all([first.goto(root), second.goto(root)]);
  await expect(first.locator("[data-current=true] h1")).toContainText("Венере");
  await expect(second.locator("[data-current=true] h1")).toContainText("Венере");
  await first
    .locator("[data-current=true]")
    .getByRole("button", { name: "Сохранить", exact: true })
    .click();
  await expect(
    second
      .locator("[data-current=true]")
      .getByRole("button", { name: "Сохранено", exact: true }),
  ).toBeVisible();
  await first.getByRole("button", { name: "Настройки", exact: true }).last().click();
  await first.getByRole("button", { name: "Тёмное", exact: true }).click();
  await first.getByRole("button", { name: "Закрыть" }).click();
  await expect(second.locator("html")).toHaveAttribute("data-theme", "dark");
});

test("профиль понятно объясняет возвраты D1/D7/D30", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(root);
  await page.getByRole("navigation").getByRole("button", { name: /Профиль/ }).click();
  await page.getByText("Статистика этого устройства").click();
  const details = page.locator(".profile-details");
  await expect(details).toContainText("Возвращение в приложение после первого запуска");
  await expect(details).toContainText("На следующий день");
  await expect(details).toContainText("Через неделю");
  await expect(details).toContainText("Через месяц");
  await expect(details).toContainText("проверим");
  await expect(details).toContainText("Возврат засчитывается");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("страница смены пароля открывается по ссылке из письма", async ({ page }) => {
  await page.goto(root + "/reset-password?token=test-token");
  await expect(page.getByRole("heading", { name: "Новый пароль" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Сменить пароль" })).toBeVisible();
  await page.getByLabel("Новый пароль").fill("password123");
  await page.getByLabel("Повторите пароль").fill("password456");
  await page.getByRole("button", { name: "Сменить пароль" }).click();
  await expect(page.getByRole("alert")).toContainText("Пароли не совпадают");
});

for (const [path, title] of [
  ["/privacy", "Политика конфиденциальности"],
  ["/terms", "Условия использования и источники"],
] as const) {
  test("правовая страница " + path, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(root + path);
    await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
    const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(result.violations).toEqual([]);
    await expect(page.getByRole("link", { name: "К ленте" })).toHaveAttribute("href", "/");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}
