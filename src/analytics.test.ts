import { expect, it } from "vitest";
import { readingStats } from "./analytics";

it("рассчитывает недельные чтения и возвраты по локальным календарным дням", () => {
  const start = new Date(2026, 0, 1, 23, 55).getTime(),
    next = new Date(2026, 0, 2, 0, 10).getTime();
  const stats = readingStats(
    [
      { at: start, id: "", name: "session_started" },
      { at: next, id: "", name: "session_started" },
      { at: next, id: "venus", name: "card_read" },
    ],
    next,
  );
  expect(stats.week.at(-1)?.reads).toBe(1);
  expect(stats.uniqueRead).toBe(1);
  expect(stats.retention.map((r) => r.value)).toEqual([true, null, null]);
});

it("считает просмотры, сохранения, распространения, время и категории", () => {
  const now = new Date(2026, 0, 10, 12, 0).getTime();
  const stats = readingStats(
    [
      { at: now, id: "", name: "session_started" },
      { at: now, id: "venus", name: "card_viewed" },
      { at: now, id: "venus", name: "card_saved" },
      { at: now, id: "venus", name: "card_shared" },
      { at: now, id: "venus", name: "reading_time", seconds: 25 },
      { at: now, id: "venus", name: "card_read" },
      { at: now, id: "venus", name: "card_read" },
      { at: now, id: "octopus", name: "card_viewed" },
    ],
    now,
  );
  expect(stats.views).toBe(2);
  expect(stats.uniqueViews).toBe(2);
  expect(stats.uniqueRead).toBe(1);
  expect(stats.reads).toBe(2);
  expect(stats.saves).toBe(1);
  expect(stats.shares).toBe(1);
  expect(stats.seconds).toBe(25);
  expect(stats.sessions).toBe(1);
  expect(stats.categories[0]).toEqual(["Космос", 1]);
  expect(stats.retention.map((r) => r.value)).toEqual([null, null, null]);
});

it("считает среднюю длительность завершённых сессий", () => {
  const now = Date.now();
  const stats = readingStats(
    [
      { at: now, id: "", name: "session_started" },
      { at: now, id: "", name: "session_ended", seconds: 90 },
      { at: now, id: "", name: "session_ended", seconds: 30 },
    ],
    now,
  );
  expect(stats.averageSessionSeconds).toBe(60);
  expect(readingStats([], now).averageSessionSeconds).toBeNull();
});

it("показывает дату будущей проверки возврата и готовность метрики", () => {
  const first = new Date(2026, 0, 10, 12, 0).getTime();
  const stats = readingStats(
    [{ at: first, id: "", name: "session_started" }],
    first,
  );
  const d1 = stats.retention[0];
  expect(d1.ready).toBe(false);
  expect(d1.value).toBeNull();
  expect(d1.day).not.toBeNull();
  const later = readingStats(
    [{ at: first, id: "", name: "session_started" }],
    first + 86_400_000,
  );
  expect(later.retention[0].ready).toBe(true);
  expect(later.retention[0].value).toBe(false);
  expect(readingStats([], first).retention.every((r) => r.day === null)).toBe(true);
});

it("учитывает секунды чтения, вытесненные при ротации событий", () => {
  const stats = readingStats(
    [{ at: Date.now(), id: "venus", name: "reading_time", seconds: 15 }],
    Date.now(),
    120,
  );
  expect(stats.seconds).toBe(135);
});
