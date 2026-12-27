import { expect, test, type Page, type Route } from "@playwright/test";
import type { RawContentCard } from "../src/content";

const root = "http://127.0.0.1:4173";
test.use({ serviceWorkers: "block" });

async function json(route: Route, body: unknown, status = 200) {
  await route.fulfill({
    status,
    contentType: "application/json",
    headers: { "Access-Control-Allow-Origin": "*" },
    body: JSON.stringify(body),
  });
}

async function mockPublicApi(page: Page) {
  await page.route("**/api/content**", (route) => json(route, { cards: [], count: 0, version: 1 }));
  await page.route("**/api/feed-sources**", (route) => json(route, []));
}

test("аккаунт: вход, синхронизация профиля и выход", async ({ page }) => {
  await mockPublicApi(page);
  let pushed: unknown = null;
  await page.route("**/api/auth/login", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    await json(route, {
      token: "test-token",
      user: { id: "1", email: "user@example.com", role: "user" },
    });
  });
  await page.route("**/api/auth/me**", (route) =>
    json(route, { user: { id: "1", email: "user@example.com", role: "user" } }),
  );
  await page.route("**/api/auth/logout", (route) => json(route, { ok: true }));
  await page.route("**/api/profile**", async (route) => {
    if (route.request().method() === "PUT") {
      pushed = route.request().postDataJSON();
      await json(route, { revision: 1, updatedAt: new Date().toISOString() });
    } else {
      await json(route, { data: null, revision: 0, updatedAt: null });
    }
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(root);
  await expect(page.locator("[data-current=true] h1")).toContainText("Венере");
  await page.getByRole("button", { name: "Настройки", exact: true }).last().click();
  await page.getByLabel("Email для аккаунта").fill("user@example.com");
  await page.getByLabel("Пароль для аккаунта").fill("password123");
  await page.getByRole("button", { name: "Войти", exact: true }).click();
  await expect(page.locator(".account-message")).toContainText("Вы вошли");
  await expect(page.locator(".account-status").first()).toContainText("user@example.com");
  expect(pushed).not.toBeNull();
  await page.getByRole("button", { name: "Выйти" }).click();
  await expect(page.locator(".account-message")).toContainText("Вы вышли");
  await expect(page.getByLabel("Email для аккаунта")).toBeVisible();
});

test("ошибки клиента отправляются на сервер мониторинга", async ({ page }) => {
  await mockPublicApi(page);
  let reported: { message?: string } | null = null;
  await page.route("**/api/errors**", async (route) => {
    reported = route.request().postDataJSON();
    await json(route, { ok: true, id: "1" }, 201);
  });
  await page.goto(root);
  await expect(page.locator("[data-current=true] h1")).toContainText("Венере");
  await page.evaluate(() => {
    window.dispatchEvent(
      new ErrorEvent("error", {
        message: "Тестовая ошибка из E2E",
        error: new Error("Тестовая ошибка из E2E"),
      }),
    );
  });
  await expect.poll(() => reported?.message).toBe("Тестовая ошибка из E2E");
});

test("админка: серверная вкладка показывает статистику, ошибки и push", async ({
  page,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem("curious.sessionToken", "admin-token");
  });
  await mockPublicApi(page);
  await page.route("**/api/auth/me**", (route) =>
    json(route, { user: { id: "2", email: "admin@example.com", role: "admin" } }),
  );
  await page.route("**/api/admin/stats**", (route) =>
    json(route, {
      users: 3,
      pushSubscriptions: 2,
      clientErrors: 1,
      cardOverrides: 1,
      feedSources: 2,
      publishedCards: 132,
    }),
  );
  await page.route("**/api/admin/errors**", (route) =>
    json(route, [
      {
        id: "1",
        message: "Ошибка из мобильного клиента",
        stack: "",
        url: "http://127.0.0.1:4173/",
        user_agent: "test",
        created_at: new Date().toISOString(),
      },
    ]),
  );
  await page.route("**/api/admin/cards**", (route) => json(route, []));
  await page.route("**/api/admin/push/test", (route) =>
    json(route, { sent: 1, failed: 0, total: 2 }),
  );
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(root + "/admin");
  await page.getByRole("tab", { name: "Сервер" }).click();
  await expect(page.locator(".admin-card").first()).toContainText("Пользователей: 3");
  await expect(page.locator(".admin-card").last()).toContainText("Ошибка из мобильного клиента");
  await page.getByRole("button", { name: "Тестовое push-уведомление" }).click();
  await expect(page.locator(".admin-notice").last()).toContainText("Push отправлен: 1");
});

test("в настройках есть блоки уведомлений и установки приложения", async ({ page }) => {
  await mockPublicApi(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(root);
  await page.getByRole("button", { name: "Настройки", exact: true }).last().click();
  await expect(page.getByRole("heading", { name: "Уведомления" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Установка приложения" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Аккаунт и синхронизация" })).toBeVisible();
});

test("серверная админка: вход через GitHub и токен из callback", async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as { __CURIOUS_API__?: boolean }).__CURIOUS_API__ = true;
  });
  await mockPublicApi(page);
  await page.route("**/api/auth/github/status**", (route) =>
    json(route, {
      enabled: true,
      callbackUrl: "https://instasmart.vercel.app/api/auth/github/callback",
    }),
  );
  await page.route("**/api/auth/me**", (route) => {
    const auth = route.request().headers().authorization ?? "";
    if (auth === "Bearer github-session-token")
      return json(route, {
        user: { id: "3", email: "gh@example.com", role: "admin" },
      });
    return json(route, { error: "Требуется вход" }, 401);
  });
  await page.route("**/api/auth/github/start**", (route) =>
    json(route, { ok: true }),
  );
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(root + "/admin");
  const githubLink = page.getByRole("link", { name: "Войти через GitHub" });
  await expect(githubLink).toBeVisible();
  await expect(githubLink).toHaveAttribute(
    "href",
    "/api/auth/github/start?redirect=%2Fadmin",
  );
  await expect(page.getByRole("heading", { name: "Вход в админку" })).toBeVisible();
  await expect(page.getByLabel("Email администратора")).toHaveCount(0);
  await expect(page.getByText(/Callback URL GitHub OAuth App/)).toBeVisible();

  await page.goto(root + "/admin#token=github-session-token");
  await page.reload();
  await expect(page.locator(".admin-tabs")).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("curious.sessionToken"))).toBe(
    "github-session-token",
  );
  await expect(page).not.toHaveURL(/token=/);
});

// Keep type import referenced for TS and future typed fixtures.
export type _Card = RawContentCard;
