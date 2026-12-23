import { expect, test } from "@playwright/test";

const root = "http://127.0.0.1:4173";
test.use({ browserName: "firefox" });

test("Firefox: лента, клавиатура и сохранение после перезагрузки", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(root);
  const heading = page.locator("[data-current=true] h1");
  await expect(heading).toContainText("Венере");
  await page.keyboard.press("ArrowDown");
  await expect(heading).not.toContainText("Венере");
  const second = await heading.innerText();
  await page
    .locator("[data-current=true]")
    .getByRole("button", { name: "Сохранить", exact: true })
    .click();
  await page.waitForTimeout(350);
  await page.reload();
  await expect(page.getByRole("button", { name: "Сохранено", exact: true })).toBeVisible();
  expect(await heading.innerText()).toBe(second);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(errors).toEqual([]);
});
