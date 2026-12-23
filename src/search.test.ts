import { describe, expect, it } from "vitest";
import { cards } from "./catalog";
import { highlightParts, matchesQuery, normalizeSearch } from "./search";

describe("Поиск по карточкам", () => {
  it("нормализует регистр, ё и пробелы", () => {
    expect(normalizeSearch("  ЁЖИК   в тумане ")).toBe("ежик в тумане");
  });
  it("находит карточку по заголовку, описанию, тегу и источнику", () => {
    const card = cards[0];
    expect(matchesQuery(card, card.title.slice(0, 12).toLowerCase())).toBe(true);
    expect(matchesQuery(card, "венецианский")).toBe(false);
    const withYo = cards.find((c) => c.title.includes("Венере"))!;
    expect(matchesQuery(withYo, "венере")).toBe(true);
    expect(matchesQuery(withYo, "венерический")).toBe(false);
  });
  it("находит слова с разными окончаниями", () => {
    const venus = cards.find((card) => card.id === "venus")!;
    expect(matchesQuery(venus, "Венера")).toBe(true);
    expect(matchesQuery(venus, "планеты")).toBe(true);
    expect(matchesQuery(venus, "вращения")).toBe(true);
    expect(matchesQuery(venus, "абракадабра")).toBe(false);
  });
  it("подсвечивает совпадения и учитывает е/ё", () => {
    const parts = highlightParts("На Венере год проходит быстрее", "венере год");
    expect(parts.filter((part) => part.match).map((part) => part.text)).toEqual([
      "Венере",
      "год",
    ]);
    expect(highlightParts("Всё страньше", "все").some((part) => part.match)).toBe(true);
    expect(highlightParts("Текст", "")).toEqual([{ text: "Текст", match: false }]);
  });
  it("ищет по нескольким словам и тегам", () => {
    const venus = cards.find((card) => card.id === "venus")!;
    expect(matchesQuery(venus, "венера орбиты")).toBe(true);
    expect(matchesQuery(venus, "NASA")).toBe(true);
    expect(matchesQuery(venus, "несуществующееслово")).toBe(false);
    expect(matchesQuery(venus, "   ")).toBe(true);
  });
});
