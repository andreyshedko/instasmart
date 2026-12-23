import { describe, it, expect } from "vitest";
import cards from "./content.json";
import {
  validateContent,
  CARD_TYPES,
  CATEGORIES,
} from "../scripts/content-schema.mjs";
import { normalizeCard, estimateReadingSeconds, type RawContentCard } from "./content";
import { rank, weights } from "./store";

const copy = () => structuredClone(cards) as RawContentCard[];

describe("Редакционный каталог", () => {
  it("проходит полную проверку схемы", () => {
    const result = validateContent(copy());
    expect(result.published).toBeGreaterThanOrEqual(120);
    expect(result.categories).toBe(CATEGORIES.length);
    expect(result.types).toBe(CARD_TYPES.length);
  });
  it("уникальные идентификаторы и обязательные поля", () => {
    expect(new Set(cards.map((c) => c.id)).size).toBe(cards.length);
    for (const c of cards) {
      expect(c.title.length).toBeGreaterThan(15);
      expect(c.content.length).toBeGreaterThan(100);
      expect(new URL(c.url).protocol).toBe("https:");
    }
  });
  it("отклоняет повтор id, битую связь, неверный url и викторину", () => {
    const duplicate = copy();
    duplicate[1].id = duplicate[0].id;
    expect(() => validateContent(duplicate)).toThrow(/Повтор идентификатора/);

    const brokenLink = copy();
    brokenLink[0].relatedCardIds = ["missing-card"];
    expect(() => validateContent(brokenLink)).toThrow(/relatedCardIds/);

    const insecure = copy();
    insecure[0].url = "http://example.com";
    expect(() => validateContent(insecure)).toThrow(/url/);

    const badQuiz = copy();
    const quiz = badQuiz.find((card) => card.type === "quiz")!;
    quiz.correct = 99;
    expect(() => validateContent(badQuiz)).toThrow(/quiz/);

    const missing = copy();
    missing[0].title = "";
    expect(() => validateContent(missing)).toThrow(/title/);

    const duplicateText = copy();
    duplicateText[1].content = duplicateText[0].content;
    expect(() => validateContent(duplicateText)).toThrow(/повтор текста/);

    const unknownCategory = copy();
    unknownCategory[0].category = "Неизвестная тема";
    expect(() => validateContent(unknownCategory)).toThrow(/category/);
  });
  it("нормализует модель карточки для интерфейса", () => {
    const raw = copy()[0];
    const card = normalizeCard(raw);
    expect(card.slug).toBe(card.id);
    expect(card.extendedContent).toBe(raw.detail);
    expect(card.sources[0]).toMatchObject({ title: raw.source, url: raw.url });
    expect(card.estimatedReadingSeconds).toBe(estimateReadingSeconds(raw.content));
    expect(card.image?.license).toBeTruthy();
    const quiz = copy().find((item) => item.type === "quiz")!;
    expect(normalizeCard(quiz).quiz?.correctAnswerIndex).toBe(quiz.correct);
  });
  it("просмотренные идут после новых", () => {
    expect(rank(cards, ["venus"], [])[0].id).not.toBe("venus");
  });
  it("скрытые исключаются", () => {
    expect(rank(cards, [], ["venus"]).some((c) => c.id === "venus")).toBe(false);
  });
  it("сигналы имеют заданные веса", () => {
    expect(weights.saved).toBe(5);
    expect(weights.shared).toBe(5);
    expect(weights.liked).toBe(3);
    expect(weights.expanded).toBe(3);
    expect(weights.source).toBe(2);
    expect(weights.read).toBe(2);
    expect(weights.skipped).toBe(-1);
    expect(weights.hidden).toBe(-5);
  });
});
