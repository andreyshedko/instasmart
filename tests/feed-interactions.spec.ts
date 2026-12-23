import { expect, test } from "@playwright/test";

const root = "http://127.0.0.1:4173";

test("колесо мыши переключает одну карточку, двойной клик ставит лайк", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(root + "/card/venus");
  const heading = page.locator("[data-current=true] h1");
  await expect(heading).toContainText("Венере");
  const bounds = await page.locator(".viewport").boundingBox();
  if (!bounds) throw new Error("Лента скрыта");
  await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
  await page.mouse.wheel(0, 420);
  await expect(heading).not.toContainText("Венере");
  const second = await heading.innerText();
  await page.waitForTimeout(500);
  await expect(heading).toHaveText(second);
  await page.locator("[data-current=true] .cover-art").dblclick();
  await expect(
    page.locator("[data-current=true]").getByRole("button", { name: "Нравится" }),
  ).toHaveAttribute("aria-pressed", "true");
  expect(errors).toEqual([]);
});

test("меню карточки скрывает материал и переходит дальше", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(root + "/card/venus");
  const heading = page.locator("[data-current=true] h1");
  await expect(heading).toContainText("Венере");
  await page.getByRole("button", { name: "Ещё действия" }).click();
  await expect(page.getByRole("menu")).toBeVisible();
  await page.getByRole("menuitem", { name: "Не интересно" }).click();
  await expect(heading).not.toContainText("Венере");
  await page.getByRole("button", { name: "Чуть глубже", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.getByRole("dialog").getByText("Иллюстрация:")).toBeVisible();
  await page.getByRole("button", { name: "Закрыть" }).click();
});

test("поделиться: ссылка, Telegram и PNG, копирование в буфер", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(root + "/card/venus");
  await page.getByRole("button", { name: "Поделиться", exact: true }).first().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("Ссылка на карточку")).toHaveValue(
    root + "/card/venus",
  );
  await expect(dialog.getByRole("link", { name: /Telegram/ })).toHaveAttribute(
    "href",
    /t\.me\/share\/url/,
  );
  const imageLink = dialog.getByRole("link", { name: "Сохранить картинку" });
  await expect(imageLink).toHaveAttribute("href", "/share/venus-1920.png");
  await expect(dialog.getByRole("link", { name: /1080/ })).toHaveCount(0);
  await expect(dialog.getByText("Скачать карточку")).toHaveCount(0);
  await dialog.getByRole("button", { name: /Скопировать ссылку/ }).click();
  await expect(page.getByRole("status").filter({ hasText: "Ссылка скопирована" })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    root + "/card/venus",
  );
});

test("экспорт аналитики JSON и CSV доступен в админке", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(root + "/card/venus");
  await expect(page.locator("[data-current=true] h1")).toContainText("Венере");
  await page.getByRole("button", { name: "Сохранить", exact: true }).click();
  await page.waitForTimeout(400);
  await page.goto(root + "/admin");
  await page.getByRole("tab", { name: "Импорт и экспорт" }).click();
  const [json] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Экспорт аналитики JSON" }).click(),
  ]);
  expect(json.suggestedFilename()).toBe("curious-events.json");
  const jsonPath = await json.path();
  if (!jsonPath) throw new Error("Нет файла экспорта");
  const { readFile } = await import("node:fs/promises");
  const events = JSON.parse(await readFile(jsonPath, "utf8"));
  expect(events.some((e: { name: string }) => e.name === "session_started")).toBe(true);
  expect(events.some((e: { name: string; id: string }) => e.name === "card_saved" && e.id === "venus")).toBe(true);
  const [csv] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Экспорт CSV" }).click(),
  ]);
  expect(csv.suggestedFilename()).toBe("curious-events.csv");
  const csvPath = await csv.path();
  if (!csvPath) throw new Error("Нет файла экспорта");
  const text = await readFile(csvPath, "utf8");
  expect(text).toContain("name,id,at,seconds");
  expect(text).toContain('"card_saved","venus"');
});

test("двойное касание на сенсорном экране ставит лайк", async ({
  browser,
}) => {
  const { devices } = await import("@playwright/test");
  const context = await browser.newContext({ ...devices["iPhone 12"] });
  const page = await context.newPage();
  await page.goto(root + "/card/venus");
  const cover = page.locator("[data-current=true] .cover-art");
  const box = await cover.boundingBox();
  if (!box) throw new Error("Обложка не видна");
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForTimeout(80);
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  await expect(
    page.locator("[data-current=true]").getByRole("button", { name: "Нравится" }),
  ).toHaveAttribute("aria-pressed", "true");
  await context.close();
});

test("после переворота открывается именно показанная следующая карточка", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(root);
  await expect(page.locator("[data-current=true] h1")).toContainText("Венере");
  await page.getByRole("button", { name: "Удиви меня" }).click();
  await expect(page.locator("[data-current=true] h1")).toBeVisible();
  const followingTitle = await page
    .locator(".viewport .snap-panel:nth-child(3) h1")
    .innerText();
  await page.keyboard.press("ArrowDown");
  await expect(page.locator("[data-current=true] h1")).toHaveText(followingTitle);
  const nextFollowing = await page
    .locator(".viewport .snap-panel:nth-child(3) h1")
    .innerText();
  await page.keyboard.press("ArrowDown");
  await expect(page.locator("[data-current=true] h1")).toHaveText(nextFollowing);
});
