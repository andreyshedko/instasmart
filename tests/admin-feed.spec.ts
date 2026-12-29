import { expect, test } from "@playwright/test";
import contentCards from "../src/content.json" with { type: "json" };

const root = "http://127.0.0.1:4173";

test("админка: карточку можно создать, отредактировать и удалить", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(root + "/admin");
  await expect(page.getByRole("heading", { name: /Админ-панель/ })).toBeVisible();
  await page.getByRole("button", { name: "Новая карточка" }).click();
  const form = page.locator(".admin-form");
  await form.getByLabel("ID (slug)").fill("admin-test-card");
  await form.getByLabel("Категория").selectOption("Наука");
  await form.getByLabel("Заголовок").fill("Тестовая карточка из локальной админки");
  await form
    .getByLabel(/Основной текст/)
    .fill(
      "Короткий тестовый материал из админки помогает проверить, что новая карточка появляется в ленте и открывается по прямой ссылке без пересборки приложения.",
    );
  await form
    .getByLabel("Подробное объяснение")
    .fill("Подробное объяснение тестовой карточки для проверки сохранения в локальном каталоге.");
  await form.getByLabel("Название источника").fill("Локальная редакция");
  await form.getByLabel("URL источника (https)").fill("https://example.org/admin");
  await form.getByLabel(/Теги/).fill("тест, админка");
  await form.getByRole("button", { name: "Сгенерировать" }).click();
  await expect(form.locator(".admin-image-preview")).toBeVisible();
  await form.getByRole("button", { name: "Сохранить карточку" }).click();
  await expect(page.locator(".admin-toast")).toContainText("Карточка сохранена");
  await expect(page.locator(".admin-row").filter({ hasText: "Тестовая карточка из локальной админки" })).toBeVisible();

  await page.goto(root + "/card/admin-test-card");
  await expect(page.locator("[data-current=true] h1")).toContainText(
    "Тестовая карточка из локальной админки",
  );
  const illustration = page.locator("[data-current=true] img.card-image");
  await expect(illustration).toBeVisible();
  expect(await illustration.getAttribute("src")).toMatch(/^data:image\/svg\+xml/);
  await page.getByRole("button", { name: "Поделиться", exact: true }).first().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("button", { name: "Сохранить картинку" })).toBeVisible();
  const [imageDownload] = await Promise.all([
    page.waitForEvent("download"),
    dialog.getByRole("button", { name: "Сохранить картинку" }).click(),
  ]);
  expect(imageDownload.suggestedFilename()).toBe("admin-test-card-1920.png");
  await page.getByRole("button", { name: "Закрыть" }).click();

  await page.goto(root + "/admin");
  const row = page.locator(".admin-row").filter({ hasText: "Тестовая карточка из локальной админки" });
  await row.getByRole("button", { name: "Редактировать" }).click();
  const editForm = page.locator(".admin-form");
  await editForm.getByLabel("Заголовок").fill("Обновлённая карточка админки");
  await editForm.getByRole("button", { name: "Сохранить карточку" }).click();
  await expect(page.locator(".admin-row").filter({ hasText: "Обновлённая карточка админки" })).toBeVisible();
  const updated = page.locator(".admin-row").filter({ hasText: "Обновлённая карточка админки" });
  await updated.getByRole("button", { name: "Удалить" }).click();
  await expect(page.locator(".admin-row").filter({ hasText: "Обновлённая карточка админки" })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("админка: источник категории загружает карточку и она работает офлайн", async ({
  page,
  context,
}) => {
  await page.route("https://feeds.example/space.json", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: { "Access-Control-Allow-Origin": "*" },
      body: JSON.stringify({
        cards: [
          {
            id: "feed-admin-test",
            type: "fact",
            title: "Источник ленты принёс карточку о далёкой звезде",
            content:
              "Внешний источник вернул короткий материал о далёкой звезде. Приложение проверило поля, назначило категорию из настроек источника и сохранило карточку локально, чтобы она открывалась без сети.",
            detail:
              "Карточка загружена через админку из JSON-ленты и сохранена в локальном кэше браузера.",
            url: "https://example.org/feed-star",
            source: "Example · Feed",
            tags: ["космос", "звёзды"],
            color: "blue",
            relatedCardIds: ["venus"],
          },
        ],
      }),
    });
  });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(root + "/admin");
  await page.getByRole("tab", { name: /Источники ленты/ }).click();
  const group = page
    .locator(".admin-source-group")
    .filter({ has: page.getByRole("heading", { name: /^Космос/ }) });
  await group.getByRole("button", { name: "Добавить источник" }).click();
  const form = page.locator(".admin-form");
  await form.getByLabel("Название").fill("Космическая лента");
  await form.getByLabel(/URL источника/).fill("https://feeds.example/space.json");
  await form.getByLabel("Лимит карточек за загрузку").fill("5");
  await form.getByRole("button", { name: "Сохранить источник" }).click();
  await expect(page.locator(".admin-toast")).toContainText("Источник сохранён");
  const sourceRow = page.locator(".admin-source").filter({ hasText: "Космическая лента" });
  await expect(sourceRow).toBeVisible();
  await sourceRow.getByRole("button", { name: "Проверить и загрузить" }).click();
  await expect(page.locator(".admin-toast")).toContainText("получено 1");
  await expect(sourceRow.locator(".admin-meta")).toContainText("Последняя проверка");
  await page.getByRole("tab", { name: /Карточки/ }).click();
  await expect(
    page.locator(".admin-stats div").filter({ hasText: "загружено из лент" }).locator("strong"),
  ).toHaveText("1");

  await page.goto(root + "/card/feed-admin-test");
  await expect(page.locator("[data-current=true] h1")).toContainText(
    "Источник ленты принёс карточку",
  );
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller)
      await new Promise((resolve) =>
        navigator.serviceWorker.addEventListener("controllerchange", resolve, {
          once: true,
        }),
      );
  });
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator("[data-current=true] h1")).toContainText(
    "Источник ленты принёс карточку",
  );
  await context.setOffline(false);
});

test("при исчерпании ленты карточка автоматически подгружается из источника", async ({
  page,
}) => {
  await page.route("https://feeds.example/auto.json", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: { "Access-Control-Allow-Origin": "*" },
      body: JSON.stringify({
        cards: [
          {
            id: "feed-auto-test",
            type: "fact",
            title: "Автоматически подгруженная карточка после конца ленты",
            content:
              "Когда пользователь долистал все доступные карточки, приложение обратилось к настроенному источнику категории, проверило ответ и добавило новую карточку в конец ленты без перезагрузки.",
            detail:
              "Карточка получена автоматически при исчерпании непросмотренных материалов и сохранена в локальном кэше.",
            url: "https://example.org/auto",
            source: "Example · Auto feed",
            tags: ["космос", "лента"],
            color: "green",
            relatedCardIds: ["venus"],
          },
        ],
      }),
    });
  });
  await page.addInitScript(() => {
    localStorage.setItem(
      "curious.feedSources",
      JSON.stringify([
        {
          id: "auto-source",
          name: "Автолента",
          url: "https://feeds.example/auto.json",
          category: "Космос",
          enabled: true,
          params: {
            limit: 5,
            minReadingSeconds: 0,
            maxReadingSeconds: 40,
            includeTags: [],
            excludeTags: [],
            maxAgeDays: 0,
            order: "newest",
            cooldownMinutes: 15,
          },
        },
      ]),
    );
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(root);
  await expect(page.locator("[data-current=true] h1")).toContainText("Венере");
  await page.getByRole("navigation").getByRole("button", { name: "Профиль" }).click();
  const backup = {
    app: "lyubopytno",
    version: 1,
    profile: {
      hidden: contentCards.map((card) => card.id),
      saved: [],
      liked: [],
      seen: [],
      events: [],
      collections: [],
      preferred: [],
      theme: "system",
      size: 1,
      repeats: true,
      index: 0,
      lastCard: "venus",
      archivedSeconds: 0,
    },
  };
  await page.locator('input[type="file"]').setInputFiles({
    name: "profile.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(backup)),
  });
  await expect(
    page.getByRole("status").filter({ hasText: "Профиль восстановлен" }),
  ).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(() =>
        JSON.parse(localStorage.getItem("curious.feedCards") ?? "[]").length,
      ),
    )
    .toBe(1);
  await page.getByRole("navigation").getByRole("button", { name: "Лента" }).click();
  await expect(page.locator("[data-current=true] h1")).toBeVisible();
  await expect(page.locator(".viewport .snap-panel:nth-child(3) h1")).toContainText(
    "Автоматически подгруженная карточка",
  );
  await page.keyboard.press("ArrowDown");
  await expect(page.locator("[data-current=true] h1")).toContainText(
    "Автоматически подгруженная карточка",
  );
});

test("админка: список карточек разбит на страницы", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(root + "/admin");
  await expect(page.locator(".admin-row")).toHaveCount(20);
  await expect(page.locator(".admin-pagination")).toContainText(/Показано 1–20 из/);
  const firstTitle = await page.locator(".admin-row h3").first().textContent();
  await page.locator(".admin-pages").getByRole("button", { name: "Вперёд" }).click();
  await expect(page.locator('.admin-pages button[aria-current="page"]')).toHaveText("2");
  await expect(page.locator(".admin-row h3").first()).not.toHaveText(firstTitle || "");
  await page.getByLabel("Карточек на странице").selectOption("50");
  await expect(page.locator(".admin-row")).toHaveCount(50);
  await expect(page.locator('.admin-pages button[aria-current="page"]')).toHaveText("1");
  await page.getByLabel("Поиск по карточкам").fill("венер");
  await expect(page.locator(".admin-row")).toHaveCount(1);
});
