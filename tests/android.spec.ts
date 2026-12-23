import { devices, expect, test } from "@playwright/test";

const root = "http://127.0.0.1:4173";
test.use({ ...devices["Pixel 5"] });

test("Android (Pixel 5): лайк и сохранение на мобильном профиле", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.goto(root);
  await expect(page.locator("[data-current=true] h1")).toContainText("Венере");
  await page.getByRole("button", { name: "Нравится" }).click();
  await expect(page.getByRole("button", { name: "Нравится" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.getByRole("button", { name: "Сохранить", exact: true }).click();
  await page.waitForTimeout(350);
  await page.reload();
  await expect(page.getByRole("button", { name: "Сохранено", exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(errors).toEqual([]);
});
