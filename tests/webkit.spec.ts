import { test, expect, devices } from "@playwright/test";
import cards from "../src/content.json" with { type: "json" };

test.use({ ...devices["iPhone 12"], browserName: "webkit" });

test("WebKit: восемь типов читаются при увеличенном тексте", async ({
  page,
}, info) => {
  const previews: string[] = [];
  for (const id of [
    "venus",
    "octopus",
    "theseus",
    "pins",
    "alice",
    "record",
    "mug",
    "monty",
  ]) {
    const card = cards.find((c) => c.id === id)!;
    await page.goto("http://127.0.0.1:4173/card/" + id + "/");
    const article = page.locator("[data-current=true] article");
    await expect(article.locator("h1")).toHaveText(card.title);
    if (id === "venus") {
      await page
        .getByRole("button", { name: "Настройки", exact: true })
        .last()
        .click();
      await page.getByRole("slider").fill("1.3");
      await page.getByRole("button", { name: "Закрыть" }).click();
      await expect(page.getByRole("dialog")).toHaveCount(0);
    }
    expect(
      await article.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    ).toBe(true);
    previews.push((await page.screenshot()).toString("base64"));
    await article.getByRole("button", { name: "Чуть глубже" }).click();
    await expect(
      page.getByRole("dialog").getByRole("heading", { name: card.title }),
    ).toBeVisible();
  }
  await page.setViewportSize({ width: 960, height: 1040 });
  await page.setContent(
    '<meta name="viewport" content="width=device-width, initial-scale=1"><style>*{box-sizing:border-box}body{margin:0;display:grid;grid-template-columns:repeat(4,1fr)}img{width:100%;display:block}</style>' +
      previews
        .map((src) => '<img src="data:image/png;base64,' + src + '">')
        .join(""),
  );
  await page.screenshot({
    path: info.outputPath("mobile-formats.png"),
    fullPage: true,
  });
});
