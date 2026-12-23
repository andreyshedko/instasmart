import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { catalog, cards } from "./catalog";
import {
  applyLocalContent,
  approveFeedCard,
  clearFeedCache,
  pendingFeedCards,
  readFeedCache,
  rejectFeedCard,
} from "./localContent";
import { sanitizeRawCard } from "./ingest";
import {
  DEFAULT_FEED_PARAMS,
  applyFeedParams,
  checkAndCacheSource,
  fetchFeedSource,
  loadMoreCards,
  normalizeFeedSource,
  readFeedMeta,
  readFeedSources,
  saveFeedSources,
  type FeedSource,
} from "./feed";
import type { RawContentCard } from "./content";

function mockStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() { return map.size; },
    clear: () => map.clear(),
    getItem: (key) => map.get(key) ?? null,
    key: (index) => [...map.keys()][index] ?? null,
    removeItem: (key) => { map.delete(key); },
    setItem: (key, value) => { map.set(key, String(value)); },
  };
}

function sample(overrides: Partial<RawContentCard> = {}): RawContentCard {
  return {
    id: "feed-card",
    type: "fact",
    category: "Космос",
    title: "Далёкая звезда мерцает с необычным ритмом",
    content:
      "Астрономы заметили, что далёкая звезда меняет яркость с необычным ритмом. Наблюдения помогают проверить модель её внешних слоёв и понять, как светимость меняется со временем.",
    detail:
      "Подробное объяснение тестового факта нужно для проверки загрузки карточек из внешнего источника.",
    url: "https://example.org/star",
    source: "Example · Astronomy",
    color: "blue",
    tags: ["космос", "звёзды"],
    verificationStatus: "verified",
    relatedCardIds: [],
    ...overrides,
  };
}

function source(overrides: Partial<FeedSource> = {}): FeedSource {
  return {
    id: "src-1",
    name: "Космическая лента",
    url: "https://example.org/feed.json",
    category: "Космос",
    enabled: true,
    params: { ...DEFAULT_FEED_PARAMS },
    ...overrides,
  };
}

function jsonResponse(cards: unknown[]) {
  return new Response(JSON.stringify({ cards }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

beforeEach(() => {
  vi.stubGlobal("localStorage", mockStorage());
  applyLocalContent();
});

afterEach(() => {
  clearFeedCache();
  saveFeedSources([]);
  localStorage.clear();
  applyLocalContent();
  vi.unstubAllGlobals();
});

describe("Валидация карточек из источников", () => {
  it("нормализует карточку и подбирает связанные", () => {
    const clean = sanitizeRawCard(sample(), [{ id: "venus", category: "Космос" }], {
      trustSource: true,
    });
    expect(clean.category).toBe("Космос");
    expect(clean.relatedCardIds).toEqual(["venus"]);
    expect(clean.verificationStatus).toBe("verified");
  });
  it("отклоняет неверные поля, http-ссылки и черновики из внешних источников", () => {
    expect(() => sanitizeRawCard(sample({ id: "Плохой ID" }), [], { trustSource: true })).toThrow(/slug/);
    expect(() => sanitizeRawCard(sample({ url: "http://example.org" }), [], { trustSource: true })).toThrow(/https/);
    expect(() => sanitizeRawCard(sample({ category: "Неизвестно" }), [], { trustSource: true })).toThrow(/категория/);
    expect(() => sanitizeRawCard(sample({ verificationStatus: "draft" }), [], { trustSource: true })).toThrow(/проверенные/);
    expect(() => sanitizeRawCard(sample({ type: "quiz", options: ["один"], correct: 0 }), [{ id: "venus", category: "Космос" }], { trustSource: true })).toThrow(/викторины/);
  });
  it("отбрасывает слишком длинный основной текст", () => {
    const long = Array.from({ length: 120 }, () => "слово").join(" ");
    expect(() => sanitizeRawCard(sample({ content: long }), [], { trustSource: true })).toThrow(/длинный/);
  });
});

describe("Параметры источников", () => {
  it("фильтрует по времени чтения, тегам и возрасту, затем сортирует и ограничивает", () => {
    const short = sample({ id: "short", content: Array(22).fill("слово").join(" "), tags: ["наука"], publishedAt: "2026-01-02" });
    const long = sample({ id: "long", content: Array(80).fill("слово").join(" "), tags: ["космос"], publishedAt: "2026-01-05" });
    const fresh = sample({ id: "fresh", content: Array(30).fill("слово").join(" "), tags: ["космос", "наука"], publishedAt: "2026-01-10" });
    const now = Date.parse("2026-01-11T00:00:00Z");
    const byTag = applyFeedParams([short, long, fresh], {
      ...DEFAULT_FEED_PARAMS,
      includeTags: ["космос"],
      excludeTags: ["исключить"],
      limit: 1,
      order: "newest",
    }, now);
    expect(byTag.map((c) => c.id)).toEqual(["fresh"]);
    const shortest = applyFeedParams([short, long, fresh], {
      ...DEFAULT_FEED_PARAMS,
      order: "shortest",
      limit: 10,
    }, now);
    expect(shortest[0].id).toBe("short");
    const recent = applyFeedParams([short, long, fresh], {
      ...DEFAULT_FEED_PARAMS,
      maxAgeDays: 3,
    }, now);
    expect(recent.map((c) => c.id)).toEqual(["fresh"]);
    const excludes = applyFeedParams([short, fresh], {
      ...DEFAULT_FEED_PARAMS,
      excludeTags: ["наука"],
    }, now);
    expect(excludes.map((c) => c.id)).toEqual([]);
  });
  it("по умолчанию содержит справочные URL из существующих карточек", async () => {
    const seeded = readFeedSources();
    expect(seeded.length).toBeGreaterThanOrEqual(68);
    expect(new Set(seeded.map((item) => item.category)).size).toBe(16);
    expect(seeded.every((item) => item.kind === "reference" && !item.enabled)).toBe(true);
    const blocked = await loadMoreCards({ force: true });
    expect(blocked.sourcesChecked).toBe(0);
    await expect(checkAndCacheSource(seeded[0])).rejects.toThrow(/справочный/);
    saveFeedSources([]);
    expect(readFeedSources()).toEqual([]);
  });
  it("нормализует настройки источника", () => {
    const normalized = normalizeFeedSource({
      id: "x",
      name: "Лента",
      url: "https://example.org/x.json",
      category: "Наука",
      params: { limit: 999, order: "bad", includeTags: [" Тег ", "тег"], maxAgeDays: -3 },
    });
    expect(normalized?.params.limit).toBe(30);
    expect(normalized?.params.order).toBe("newest");
    expect(normalized?.params.includeTags).toEqual(["тег"]);
    expect(normalized?.params.maxAgeDays).toBe(0);
    expect(normalizeFeedSource({ id: "x", name: "n", url: "ftp://x", category: "Наука" })).toBeNull();
    expect(normalizeFeedSource({ id: "x", name: "n", url: "https://x", category: "Другое" })).toBeNull();
  });
});

describe("Загрузка из источников", () => {
  it("загружает JSON, назначает категорию источника и отбрасывает невалидные карточки", async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse([
        { ...sample({ id: "feed-space", category: "Наука" }) },
        { ...sample({ id: "feed-draft", verificationStatus: "draft" }) },
        { id: "broken" },
      ]),
    ) as unknown as typeof fetch;
    const result = await fetchFeedSource(source(), {
      known: [{ id: "venus", category: "Космос" }],
      fetchImpl,
      now: Date.parse("2026-01-11"),
    });
    expect(result.total).toBe(3);
    expect(result.rejected).toBe(2);
    expect(result.cards).toHaveLength(1);
    expect(result.cards[0]).toMatchObject({ id: "feed-space", category: "Космос" });
    expect(result.cards[0].relatedCardIds).toEqual(["venus"]);
  });

  it("показывает ошибку при плохом ответе источника", async () => {
    const fetchImpl = vi.fn(async () => new Response("nope", { status: 500 })) as unknown as typeof fetch;
    await expect(fetchFeedSource(source(), { fetchImpl })).rejects.toThrow(/500/);
    const badJson = vi.fn(async () => new Response("not json", { status: 200 })) as unknown as typeof fetch;
    await expect(fetchFeedSource(source(), { fetchImpl: badJson })).rejects.toThrow(/не JSON/);
  });

  it("добавляет карточки в каталог, кэширует их и работает офлайн", async () => {
    saveFeedSources([source()]);
    expect(readFeedSources()).toHaveLength(1);
    const offline = await loadMoreCards({ online: false });
    expect(offline).toMatchObject({ added: 0, offline: true });
    const fetchImpl = vi.fn(async () => jsonResponse([sample({ id: "feed-space" })])) as unknown as typeof fetch;
    const now = Date.parse("2026-01-11T00:00:00Z");
    const first = await loadMoreCards({ fetchImpl, now });
    expect(first.added).toBe(1);
    expect(catalog.byId("feed-space")?.category).toBe("Космос");
    expect(readFeedCache()).toHaveLength(1);
    expect(readFeedMeta()["src-1"]?.lastStatus).toBe("ok");
    expect(catalog.byId("feed-space")?.id).toBe("feed-space");
    expect(cards.some((card) => card.id === "feed-space")).toBe(true);
    const cooldown = await loadMoreCards({ fetchImpl, now: now + 60_000 });
    expect(cooldown.sourcesChecked).toBe(0);
    const duplicate = await loadMoreCards({ fetchImpl, now: now + 20 * 60_000, force: true });
    expect(duplicate.added).toBe(0);
    // Reload simulation: cached card is restored from localStorage.
    applyLocalContent();
    expect(catalog.byId("feed-space")).toBeTruthy();
    clearFeedCache();
    expect(catalog.byId("feed-space")).toBeUndefined();
  });

  it("источник с ручной модерацией складывает карточки в очередь до одобрения", async () => {
    saveFeedSources([source({ moderation: "manual" })]);
    const fetchImpl = vi.fn(async () =>
      jsonResponse([
        sample({ id: "moderated-card" }),
        sample({
          id: "moderated-second",
          title: "Вторая карточка для ручной модерации",
          content:
            "Другой текст карточки, который тоже должен попасть в очередь модерации и не появиться в публичной ленте до решения редактора.",
        }),
      ]),
    ) as unknown as typeof fetch;
    const result = await loadMoreCards({ fetchImpl, force: true });
    expect(result.added).toBe(0);
    expect(result.pending).toBe(2);
    expect(catalog.byId("moderated-card")).toBeUndefined();
    expect(pendingFeedCards()).toHaveLength(2);
    approveFeedCard("moderated-card");
    expect(catalog.byId("moderated-card")?.title).toBeTruthy();
    expect(pendingFeedCards()).toHaveLength(1);
    rejectFeedCard("moderated-second");
    expect(pendingFeedCards()).toHaveLength(0);
    expect(catalog.byId("moderated-second")).toBeUndefined();
  });

  it("проверка одного источника сохраняет статус и уведомляет об ошибке", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse([sample({ id: "feed-one" })])) as unknown as typeof fetch;
    const { result, added } = await checkAndCacheSource(source(), { fetchImpl });
    expect(result.cards).toHaveLength(1);
    expect(added).toBe(1);
    expect(readFeedMeta()["src-1"]?.lastAdded).toBe(1);
    const failing = vi.fn(async () => new Response("", { status: 404 })) as unknown as typeof fetch;
    await expect(checkAndCacheSource(source(), { fetchImpl: failing })).rejects.toThrow(/404/);
    expect(readFeedMeta()["src-1"]?.lastStatus).toBe("error");
  });
});
