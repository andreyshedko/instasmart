import { expect, test } from "@playwright/test";

const root = "http://127.0.0.1:4173";

async function waitForController(page: import("@playwright/test").Page) {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller)
      await new Promise((resolve) =>
        navigator.serviceWorker.addEventListener("controllerchange", resolve, {
          once: true,
        }),
      );
  });
}

test("PNG для шаринга доступен офлайн после первого открытия", async ({
  page,
  context,
}) => {
  await page.goto(root);
  await waitForController(page);
  await page.evaluate(async () => {
    const response = await fetch("/share/venus-1920.png");
    await response.blob();
  });
  await context.setOffline(true);
  const cached = await page.evaluate(async () => {
    const response = await fetch("/share/venus-1920.png");
    return {
      ok: response.ok,
      type: response.headers.get("content-type"),
      size: (await response.blob()).size,
    };
  });
  expect(cached.ok).toBe(true);
  expect(cached.type).toContain("image/png");
  expect(cached.size).toBeGreaterThan(1000);
  await context.setOffline(false);
});

test("событие нового service worker показывает баннер обновления", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const listeners: Record<string, Array<() => void>> = {};
    const fake = {
      controller: {},
      addEventListener(type: string, fn: () => void) {
        (listeners[type] ||= []).push(fn);
      },
      removeEventListener(type: string, fn: () => void) {
        listeners[type] = (listeners[type] || []).filter((item) => item !== fn);
      },
      register: async () => ({ waiting: null }),
    };
    Object.defineProperty(navigator, "serviceWorker", {
      value: fake,
      configurable: true,
    });
    (window as unknown as { __swUpdate: () => void }).__swUpdate = () =>
      (listeners.controllerchange || []).forEach((fn) => fn());
  });
  await page.goto(root);
  await expect(page.locator("[data-current=true] h1")).toBeVisible();
  await page.evaluate(() =>
    (window as unknown as { __swUpdate: () => void }).__swUpdate(),
  );
  const banner = page.locator(".update-banner");
  await expect(banner).toBeVisible();
  await expect(banner).toContainText("Доступна новая версия приложения");
  await banner.getByRole("button", { name: "Позже" }).click();
  await expect(banner).toHaveCount(0);
});
