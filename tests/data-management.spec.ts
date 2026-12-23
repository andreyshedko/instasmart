import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";

const root = "http://127.0.0.1:4173";

test("коллекцию можно переименовать и удалить, фильтр следует за ней", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(root + "/card/mug");
  await expect(page.locator("[data-current=true] h1")).toContainText("кружка");
  await page.getByRole("button", { name: "Чуть глубже" }).click();
  await page.getByRole("button", { name: "В коллекцию" }).click();
  await page.getByPlaceholder("Название коллекции").fill("Для обсуждения");
  await page.getByRole("button", { name: "Создать", exact: true }).click();
  await expect(page.getByRole("checkbox", { name: "Для обсуждения" })).toBeChecked();
  await page.getByRole("button", { name: "Закрыть" }).click();

  await page.getByRole("navigation").getByRole("button", { name: /Сохранённое/ }).click();
  const filter = page.getByRole("button", { name: "Для обсуждения" });
  await filter.click();
  await expect(filter).toHaveClass(/chosen/);
  await expect(page.locator(".list-card")).toContainText("кружка");

  await page.getByRole("button", { name: "Создать коллекцию" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Переименовать Для обсуждения" }).click();
  await dialog
    .getByLabel("Новое название коллекции Для обсуждения")
    .fill("Важное");
  await dialog.getByRole("button", { name: "Сохранить название Для обсуждения" }).click();
  await expect(dialog.getByRole("button", { name: "Переименовать Важное" })).toBeVisible();
  await dialog.getByRole("button", { name: "Закрыть" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Важное", exact: true })).toHaveClass(/chosen/);
  await expect(page.locator(".list-card")).toContainText("кружка");

  await page.getByRole("button", { name: "Создать коллекцию" }).click();
  await dialog.getByRole("button", { name: "Удалить Важное" }).click();
  await expect(dialog.getByRole("button", { name: "Переименовать Важное" })).toHaveCount(0);
  await dialog.getByRole("button", { name: "Вернуть" }).click();
  await expect(dialog.getByRole("button", { name: "Переименовать Важное" })).toBeVisible();
  await dialog.getByRole("button", { name: "Удалить Важное" }).click();
  await expect(dialog.getByRole("button", { name: "Переименовать Важное" })).toHaveCount(0);
  await dialog.getByRole("button", { name: "Закрыть" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Важное", exact: true })).toHaveCount(0);
  await expect(page.locator(".list-card")).toContainText("кружка");
});

test("профиль экспортируется и восстанавливается после очистки данных", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(root + "/card/venus");
  await expect(page.locator("[data-current=true] h1")).toContainText("Венере");
  await page.getByRole("button", { name: "Сохранить", exact: true }).click();
  await page.getByRole("button", { name: "Настройки", exact: true }).click();
  await page.getByRole("button", { name: "Тёмное", exact: true }).click();
  await page.getByRole("button", { name: "Закрыть" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");

  await page.getByRole("navigation").getByRole("button", { name: "Профиль" }).click();
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Экспорт профиля JSON" }).click(),
  ]);
  expect(download.suggestedFilename()).toBe("curious-profile.json");
  const path = await download.path();
  if (!path) throw new Error("Нет файла резервной копии");
  const backup = JSON.parse(await readFile(path, "utf8"));
  expect(backup.app).toBe("lyubopytno");
  expect(backup.profile.saved).toContain("venus");
  expect(backup.profile.theme).toBe("dark");

  await page.getByRole("button", { name: "Настройки", exact: true }).click();
  await page.getByRole("button", { name: "Очистить локальные данные" }).click();
  await page.getByRole("button", { name: "Удалить данные" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await expect(page.locator("nav small")).toHaveCount(0);

  await page.locator('input[type="file"]').setInputFiles(path);
  await expect(page.getByRole("status").filter({ hasText: "Профиль восстановлен" })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.getByRole("navigation").getByRole("button", { name: /Сохранённое/ }).click();
  await expect(page.locator(".list-card")).toContainText("Венере");
});
