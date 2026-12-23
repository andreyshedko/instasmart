import { describe, expect, it } from "vitest";
import { recommend } from "./recommend";
import { feedMix, reviewConfig } from "./recommendationConfig";
import { dueReview } from "./review";
import cards from "./content.json";

const state = { index: 0, saved: [], liked: [], hidden: [], events: [] };

describe("Рекомендательный алгоритм", () => {
  it("показывает новый материал до повтора", () => {
    expect(
      recommend({ ...state, events: [{ name: "card_viewed", id: "octopus", at: 10 }] }),
    ).toBe(2);
  });
  it("исключает скрытые карточки во всех режимах", () => {
    const hidden = cards.slice(1, -1).map((card) => card.id);
    expect(recommend({ ...state, hidden }, true)).toBe(cards.length - 1);
  });
  it("после исчерпания возвращает самый давний просмотр", () => {
    const events = cards.map((card, index) => ({
      id: card.id,
      name: "card_viewed",
      at: 100 - index,
    }));
    expect(recommend({ ...state, events })).toBe(cards.length - 1);
  });
  it("выбранные темы получают приоритет в персональной доле", () => {
    const index = recommend({ ...state, preferred: ["Книги"] }, false, () => 0.1);
    expect(cards[index].category).toBe("Книги");
  });
  it("соблюдает смесь 60/25/15 из конфигурации", () => {
    expect(feedMix.interests + feedMix.adjacent + feedMix.surprise).toBeCloseTo(1);
    const preferred = { ...state, preferred: ["Книги"] };
    const best = recommend(preferred, false, () => feedMix.interests - 0.01);
    expect(cards[best].category).toBe("Книги");
    const adjacent = recommend(preferred, false, () => feedMix.interests + 0.01);
    expect(cards[adjacent].category).not.toBe("Книги");
    const surprise = recommend(preferred, false, () => 0.99);
    expect(surprise).toBeGreaterThan(0);
    expect(surprise).toBeLessThan(cards.length);
  });
  it("не показывает три карточки одной категории подряд", () => {
    const active = cards[0];
    expect(active.category).toBe("Космос");
    const index = recommend({
      ...state,
      events: [
        { name: "card_viewed", id: "venus", at: 2 },
        { name: "card_viewed", id: "cepheid", at: 1 },
      ],
    });
    expect(cards[index].category).not.toBe(active.category);
  });
  it("режим «Удиви меня» игнорирует предпочтения и расширяет разнообразие", () => {
    const index = recommend({ ...state, preferred: ["Книги"] }, true, () => 0);
    expect(cards[index].category).not.toBe("Книги");
    expect(cards[index].category).not.toBe("Космос");
  });
  it("ограничивает последовательность выбранной темой", () => {
    const index = recommend(state, false, () => 0.1, "Технологии");
    expect(cards[index].category).toBe("Технологии");
  });
  it("сброс персонализации перестаёт учитывать старые сигналы", () => {
    const resetAt = Date.now();
    const before = recommend({ ...state, saved: ["pins"] }, false, () => 0);
    expect(cards[before].category).toBe("Книги");
    const after = recommend(
      { ...state, saved: ["pins"], resetAt, events: [{ name: "card_saved", id: "pins", at: resetAt - 1 }] },
      false,
      () => 0,
    );
    expect(cards[after].id).toBe(cards[1].id);
  });
  it("учитывает свежую реакцию после сброса", () => {
    const resetAt = Date.now();
    const after = recommend(
      {
        ...state,
        resetAt,
        saved: ["pins"],
        events: [{ name: "card_saved", id: "pins", at: resetAt + 10 }],
      },
      false,
      () => 0,
    );
    expect(cards[after].category).toBe("Книги");
  });
});

describe("Повторение прочитанного", () => {
  it("для повторения нужны сутки и 20 просмотров, переключатель отключает вопросы", () => {
    const read = { name: "card_read", id: "theseus", at: 10 };
    const view = { name: "card_viewed", id: "venus", at: 20 };
    const events = [read, ...Array(20).fill(view)];
    expect(reviewConfig.minViewsBetween).toBe(20);
    expect(reviewConfig.minAgeMs).toBe(86400000);
    expect(dueReview(events, true, 86400010)).toBe("theseus");
    expect(dueReview(events, false, 86400010)).toBeUndefined();
    expect(dueReview(events, true, 100)).toBeUndefined();
    expect(dueReview(events.slice(0, -1), true, 86400010)).toBeUndefined();
    expect(
      dueReview([...events, { ...read, name: "review_shown" }], true, 86400010),
    ).toBeUndefined();
  });
});
