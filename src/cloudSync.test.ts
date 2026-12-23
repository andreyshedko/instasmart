import { describe, expect, it } from "vitest";
import { mergeProfiles } from "./cloudSync";
import { contentFingerprint, isDuplicateCard, titleFingerprint } from "./moderation";
import type { RawContentCard } from "./content";

describe("Слияние профилей при синхронизации", () => {
  it("объединяет сохранения, коллекции и события без дублей", () => {
    const local = {
      saved: ["venus"],
      liked: ["mug"],
      collections: [{ name: "Космос", ids: ["venus"] }],
      events: [
        { name: "card_saved", id: "venus", at: 10 },
        { name: "card_viewed", id: "venus", at: 20 },
      ],
      theme: "dark",
      size: 1.2,
      index: 1,
    };
    const remote = {
      saved: ["mug", "venus"],
      liked: ["theseus"],
      seen: ["venus", "mug"],
      collections: [{ name: "Космос", ids: ["theseus"] }, { name: "Книги", ids: ["pins"] }],
      events: [
        { name: "card_saved", id: "venus", at: 10 },
        { name: "card_liked", id: "mug", at: 30 },
      ],
      theme: "light",
      size: 1,
      index: 5,
    };
    const merged = mergeProfiles(local, remote);
    expect(merged.saved?.sort()).toEqual(["mug", "venus"]);
    expect(merged.liked?.sort()).toEqual(["mug", "theseus"]);
    expect(merged.seen?.sort()).toEqual(["mug", "venus"]);
    expect(merged.collections).toEqual(
      expect.arrayContaining([
        { name: "Космос", ids: expect.arrayContaining(["venus", "theseus"]) },
        { name: "Книги", ids: ["pins"] },
      ]),
    );
    expect(merged.events?.filter((event) => event.name === "card_saved")).toHaveLength(1);
    expect(merged.events?.length).toBe(3);
    expect(merged.theme).toBe("dark");
    expect(merged.size).toBe(1.2);
    expect(merged.index).toBe(1);
  });
  it("на новом устройстве берёт удалённый профиль и отбрасывает мусор", () => {
    const merged = mergeProfiles(
      { saved: [], collections: [], events: [] },
      {
        saved: ["venus", "missing-id", 42],
        theme: "neon",
        size: 99,
        collections: [{ name: "A", ids: ["venus", "bad"] }],
        events: [{ name: "card_saved", id: "venus", at: 1 }, { name: "bad" }],
      },
    );
    expect(merged.saved).toEqual(["venus"]);
    expect(merged.theme).toBe("system");
    expect(merged.size).toBe(2);
    expect(merged.collections).toEqual([{ name: "A", ids: ["venus"] }]);
    expect(merged.events).toEqual([{ name: "card_saved", id: "venus", at: 1 }]);
  });
});

describe("Модерация дублей", () => {
  const base = {
    id: "a",
    title: "Почему небо синее?",
    content: "Короткий текст о рассеянии света в атмосфере.",
  } as RawContentCard;
  it("находит дубли по заголовку и тексту независимо от регистра и ё", () => {
    expect(titleFingerprint("Всё страньше!")).toBe("все страньше");
    expect(contentFingerprint(base)).toContain("почему небо синее");
    expect(isDuplicateCard({ ...base, id: "b", title: "почему небо синее" }, [base])).toBe(true);
    expect(
      isDuplicateCard({ ...base, id: "b", title: "Совсем другая тема", content: base.content }, [base]),
    ).toBe(true);
    expect(
      isDuplicateCard({ ...base, id: "b", title: "Совсем другая тема", content: "Другой текст." }, [base]),
    ).toBe(false);
    expect(isDuplicateCard({ ...base, id: "a" }, [base])).toBe(false);
  });
});
