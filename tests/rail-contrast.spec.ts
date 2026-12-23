import { expect, test, type Locator, type Page } from "@playwright/test";

async function contrast(locator: Locator, backgroundTarget: "self" | "app" | "parent") {
  return locator.evaluate((element, mode) => {
    const parse = (value: string) => {
      const channels = value.match(/[\d.]+/g)!.map(Number);
      return channels.slice(0, 3);
    };
    const luminance = (rgb: number[]) => {
      const [r, g, b] = rgb.map((value) => {
        const c = value / 255;
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const foreground = luminance(parse(getComputedStyle(element).color));
    let backgroundElement: Element = element;
    if (mode === "app") backgroundElement = document.querySelector(".app")!;
    if (mode === "parent") backgroundElement = element.parentElement!;
    if (mode === "self") backgroundElement = element;
    const background = luminance(parse(getComputedStyle(backgroundElement).backgroundColor));
    return (Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05);
  }, backgroundTarget);
}

async function setTheme(page: Page, name: "Тёмное" | "Светлое") {
  await page.getByRole("button", { name: "Настройки", exact: true }).click();
  await page.getByRole("button", { name, exact: true }).click();
  await page.getByRole("button", { name: "Закрыть" }).click();
}

for (const theme of ["Тёмное", "Светлое"] as const) {
  test("правые подсказки тем читаемы: " + theme, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("http://127.0.0.1:4173");
    await setTheme(page, theme);
    const eyebrow = page.locator(".topic-suggest .eyebrow");
    await expect(eyebrow).toBeVisible();
    expect(await contrast(eyebrow, "app")).toBeGreaterThanOrEqual(4.5);
    const buttons = page.locator(".topic-suggest button");
    for (let i = 0; i < (await buttons.count()); i++) {
      const button = buttons.nth(i);
      expect(await contrast(button, "app")).toBeGreaterThanOrEqual(4.5);
      const icon = button.locator(".topic-icon svg");
      expect(await contrast(icon, "parent")).toBeGreaterThanOrEqual(4.5);
      const arrow = button.locator(":scope > svg:last-child");
      expect(await contrast(arrow, "app")).toBeGreaterThanOrEqual(3);
    }
  });
}
