import { beforeEach, describe, expect, it } from "vitest";
import { createProfileBackup, parseProfileBackup } from "./profileBackup";
import { profileSnapshot, useStore } from "./store";
import { analyticsConfig } from "./analyticsConfig";
import { cards } from "./catalog";

beforeEach(() => {
  useStore.setState({
    collections: [],
    preferred: [],
    resetAt: 0,
    saved: [],
    liked: [],
    seen: [],
    hidden: [],
    events: [],
    archivedSeconds: 0,
    theme: "system",
    size: 1,
    repeats: true,
    index: 0,
    ready: true,
  });
});

describe("Резервная копия профиля", () => {
  it("экспортирует и восстанавливает сохранения, коллекции, настройки и события", () => {
    useStore.setState({
      collections: [{ name: "Для обсуждения", ids: ["mug"] }],
      preferred: ["Книги"],
      saved: ["venus", "mug"],
      liked: ["theseus"],
      seen: ["venus"],
      hidden: ["record"],
      events: [
        { name: "card_saved", id: "venus", at: 10 },
        { name: "reading_time", id: "venus", at: 20, seconds: 12 },
      ],
      archivedSeconds: 300,
      theme: "dark",
      size: 1.4,
      repeats: false,
      resetAt: 5,
      index: 2,
    });
    const backup = createProfileBackup(
      profileSnapshot(useStore.getState()),
      new Date("2026-01-01T00:00:00.000Z"),
    );
    expect(backup).toMatchObject({
      app: "lyubopytno",
      version: 1,
      exportedAt: "2026-01-01T00:00:00.000Z",
    });
    const restored = parseProfileBackup(JSON.parse(JSON.stringify(backup)));
    expect(restored).toMatchObject({
      collections: [{ name: "Для обсуждения", ids: ["mug"] }],
      preferred: ["Книги"],
      saved: ["venus", "mug"],
      liked: ["theseus"],
      seen: ["venus"],
      hidden: ["record"],
      archivedSeconds: 300,
      theme: "dark",
      size: 1.4,
      repeats: false,
      resetAt: 5,
      index: 2,
    });
    expect(restored.events).toEqual(backup.profile.events);
  });
  it("отклоняет чужие и неподдерживаемые файлы", () => {
    expect(() => parseProfileBackup(null)).toThrow(/не файл/);
    expect(() => parseProfileBackup({ app: "other", version: 1 })).toThrow(
      /не файл/,
    );
    expect(() =>
      parseProfileBackup({ app: "lyubopytno", version: 2, profile: {} }),
    ).toThrow(/версия/);
    expect(() =>
      parseProfileBackup({ app: "lyubopytno", version: 1, profile: [] }),
    ).toThrow(/нет профиля/);
  });
  it("отбрасывает неизвестные карточки, темы, битые события и коллекции", () => {
    const restored = parseProfileBackup({
      app: "lyubopytno",
      version: 1,
      profile: {
        saved: ["venus", "missing", 42, "venus"],
        liked: ["nope"],
        preferred: ["Книги", "Неизвестная тема"],
        hidden: "bad",
        collections: [
          { name: "A", ids: ["venus", "missing"] },
          { name: "A", ids: ["mug"] },
          { name: "   ", ids: [] },
          { name: "B", ids: "bad" },
        ],
        events: [
          { name: "card_viewed", id: "venus", at: 10 },
          { name: "broken", id: "venus", at: "bad" },
          { name: "", id: "venus", at: 20 },
          { name: "reading_time", id: "venus", at: 30, seconds: -5 },
        ],
        theme: "neon",
        size: 99,
        repeats: "yes",
        resetAt: -1,
        archivedSeconds: -5,
        lastCard: "mug",
        index: 999,
      },
    });
    expect(restored.saved).toEqual(["venus"]);
    expect(restored.liked).toEqual([]);
    expect(restored.preferred).toEqual(["Книги"]);
    expect(restored.hidden).toBeUndefined();
    expect(restored.collections).toEqual([
      { name: "A", ids: ["venus"] },
      { name: "B", ids: [] },
    ]);
    expect(restored.events).toEqual([
      { name: "card_viewed", id: "venus", at: 10 },
      { name: "reading_time", id: "venus", at: 30 },
    ]);
    expect(restored.theme).toBeUndefined();
    expect(restored.size).toBe(2);
    expect(restored.repeats).toBeUndefined();
    expect(restored.resetAt).toBeUndefined();
    expect(restored.archivedSeconds).toBeUndefined();
    expect(restored.index).toBe(cards.findIndex((card) => card.id === "mug"));
  });
  it("ограничивает импортируемые события лимитом хранения", () => {
    const events = Array.from({ length: analyticsConfig.maxEvents + 25 }, (_, i) => ({
      name: "card_viewed",
      id: "venus",
      at: i,
    }));
    const restored = parseProfileBackup({
      app: "lyubopytno",
      version: 1,
      profile: { events },
    });
    expect(restored.events).toHaveLength(analyticsConfig.maxEvents);
    expect(restored.events?.[0].at).toBe(25);
  });
});
