import { beforeEach, describe, expect, it } from "vitest";
import {
  actionPatch,
  profileSnapshot,
  resolveStartIndex,
  useStore,
} from "./store";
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
    ready: false,
  });
});

describe("Пользовательские действия", () => {
  it("сохраняет и снимает сохранение с корректными событиями", () => {
    useStore.getState().act("card_saved", "venus");
    expect(useStore.getState().saved).toEqual(["venus"]);
    expect(useStore.getState().events.at(-1)).toMatchObject({
      name: "card_saved",
      id: "venus",
    });
    useStore.getState().act("card_saved", "venus");
    expect(useStore.getState().saved).toEqual([]);
    expect(useStore.getState().events.at(-1)?.name).toBe("card_unsaved");
  });
  it("переключает лайк и не дублирует скрытие или просмотр", () => {
    const store = useStore.getState();
    store.act("card_liked", "venus");
    store.act("card_liked", "venus");
    expect(useStore.getState().liked).toEqual([]);
    expect(useStore.getState().events.map((e) => e.name)).toEqual([
      "card_liked",
      "card_unliked",
    ]);
    store.act("hidden", "mug");
    store.act("hidden", "mug");
    store.act("card_viewed", "venus");
    store.act("card_viewed", "venus");
    expect(useStore.getState().hidden).toEqual(["mug"]);
    expect(useStore.getState().seen).toEqual(["venus"]);
    expect(useStore.getState().events.filter((e) => e.name === "hidden")).toHaveLength(2);
  });
  it("записывает время чтения и аналитические события", () => {
    const patch = actionPatch(
      { saved: [], liked: [], seen: [], hidden: [], events: [] },
      "reading_time",
      "venus",
      12,
      1000,
    );
    expect(patch.events).toEqual([
      { name: "reading_time", id: "venus", at: 1000, seconds: 12 },
    ]);
    useStore.getState().act("card_read", "venus");
    expect(useStore.getState().events.at(-1)?.name).toBe("card_read");
  });
  it("ограничивает число heartbeat-событий чтения и сохраняет секунды", () => {
    const events = Array.from({ length: 300 }, (_, i) => ({
      name: "reading_time",
      id: "venus",
      at: i + 1,
      seconds: 10,
    }));
    const patch = actionPatch(
      { saved: [], liked: [], seen: [], hidden: [], events, archivedSeconds: 0 },
      "reading_time",
      "venus",
      10,
      999,
    );
    expect(patch.events?.filter((e) => e.name === "reading_time")).toHaveLength(300);
    expect(patch.events?.[0]).toMatchObject({ name: "reading_time", at: 2 });
    expect(patch.events?.at(-1)).toMatchObject({ name: "reading_time", at: 999 });
    expect(patch.archivedSeconds).toBe(10);
  });
  it("держит общий предел событий и архивирует вытесненное время", () => {
    const events = Array.from({ length: 4000 }, (_, i) => ({
      name: "card_viewed",
      id: "venus",
      at: i + 1,
      ...(i === 0 ? { seconds: 7 } : {}),
    }));
    events[0].name = "reading_time";
    const patch = actionPatch(
      { saved: [], liked: [], seen: [], hidden: [], events, archivedSeconds: 50 },
      "card_liked",
      "venus",
      undefined,
      9999,
    );
    expect(patch.events).toHaveLength(4000);
    expect(patch.events?.[0]).toMatchObject({ name: "card_viewed", at: 2 });
    expect(patch.archivedSeconds).toBe(57);
  });
});

describe("Сохранение профиля", () => {
  it("сериализует профиль без функций и запоминает последнюю карточку", () => {
    useStore.setState({
      index: 1,
      saved: ["venus"],
      theme: "dark",
      ready: true,
    });
    const snapshot = profileSnapshot(useStore.getState());
    expect(snapshot).not.toHaveProperty("act");
    expect(snapshot).not.toHaveProperty("set");
    expect(snapshot).not.toHaveProperty("ready");
    expect(snapshot.lastCard).toBe("octopus");
    expect(JSON.parse(JSON.stringify(snapshot)).lastCard).toBe("octopus");
  });
  it("восстанавливает позицию: прямая ссылка важнее последней карточки", () => {
    const snapshot = { index: 5, lastCard: "mug" };
    expect(resolveStartIndex(snapshot, "venus")).toBe(0);
    expect(resolveStartIndex(snapshot)).toBe(resolveStartIndex({ index: 0, lastCard: "mug" }));
    expect(resolveStartIndex(undefined)).toBe(0);
    expect(resolveStartIndex({ index: 99999 })).toBe(cards.length - 1);
  });
});
