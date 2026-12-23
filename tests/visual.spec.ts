import { expect, test } from "@playwright/test";

const root = "http://127.0.0.1:4173";
const types: Array<[string, string]> = [
  ["venus", "fact"],
  ["octopus", "science"],
  ["theseus", "thought"],
  ["pins", "book"],
  ["alice", "quote"],
  ["record", "history"],
  ["mug", "effect"],
  ["two-coins", "quiz"],
];

test.describe("Визуальные регрессии", () => {
  test.use({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });
  for (const [id, type] of types) {
    test("карточка типа " + type, async ({ page }) => {
      await page.goto(root + "/card/" + id);
      await page.evaluate(() => document.fonts.ready);
      const card = page.locator('[data-current="true"]');
      await expect(card.locator("h1")).toBeVisible();
      await expect(card).toHaveScreenshot(`type-${type}.png`, {
        animations: "disabled",
        maxDiffPixelRatio: 0.05,
      });
    });
  }
  test("desktop главная", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(root + "/card/venus");
    await page.evaluate(() => document.fonts.ready);
    await expect(page.locator("[data-current=true] h1")).toBeVisible();
    await expect(page).toHaveScreenshot("desktop-feed.png", {
      animations: "disabled",
      maxDiffPixelRatio: 0.05,
    });
  });
});
