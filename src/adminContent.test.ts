import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { catalog } from "./catalog";
import { baseCards, baseIds } from "./catalog";
import { toRawCard, type RawContentCard } from "./content";
import {
  applyLocalContent,
  deleteCatalogCard,
  readAdminContent,
  resetAdminContent,
  resetBaseCard,
  saveRemoteCards,
  upsertAdminCard,
} from "./localContent";
import { readRemoteCards } from "./localContent";
import { saveFeedSources, readFeedMeta } from "./feed";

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

function adminCard(overrides: Partial<RawContentCard> = {}): RawContentCard {
  return {
    ...toRawCard(baseCards[0]),
    id: "admin-card",
    title: "Новая карточка из локальной админки",
    ...overrides,
  };
}

beforeEach(() => {
  vi.stubGlobal("localStorage", mockStorage());
  applyLocalContent();
});

afterEach(() => {
  resetAdminContent();
  saveFeedSources([]);
  localStorage.clear();
  applyLocalContent();
  vi.unstubAllGlobals();
});

describe("Локальные правки админки", () => {
  it("добавляет проверенную карточку в публичный каталог", () => {
    upsertAdminCard(adminCard());
    expect(catalog.byId("admin-card")?.title).toContain("локальной админки");
    expect(readAdminContent().cards).toHaveLength(1);
  });
  it("черновик поверх базовой карточки скрывает её и возвращается после сброса", () => {
    const base = toRawCard(baseCards[0]);
    upsertAdminCard({ ...base, verificationStatus: "draft", title: "Черновик вместо базовой" });
    expect(catalog.byId(base.id)).toBeUndefined();
    resetBaseCard(base.id);
    expect(catalog.byId(base.id)?.title).toBe(baseCards[0].title);
  });
  it("скрывает и восстанавливает базовую карточку", () => {
    const id = baseCards[0].id;
    expect(baseIds.has(id)).toBe(true);
    deleteCatalogCard(id);
    expect(catalog.byId(id)).toBeUndefined();
    resetBaseCard(id);
    expect(catalog.byId(id)).toBeTruthy();
  });
  it("удаляет серверную карточку из локального списка", () => {
    const remote = { ...adminCard({ id: "remote-delete", title: "Серверная для удаления" }), relatedCardIds: [] };
    saveRemoteCards([remote]);
    expect(catalog.byId("remote-delete")).toBeTruthy();
    deleteCatalogCard("remote-delete");
    expect(catalog.byId("remote-delete")).toBeUndefined();
  });
  it("загружает серверный каталог с новыми карточками", () => {
    const remote = { ...adminCard({ id: "remote-card", title: "Серверная карточка" }), relatedCardIds: [] };
    saveRemoteCards([remote]);
    expect(catalog.byId("remote-card")?.title).toBe("Серверная карточка");
    expect(readRemoteCards()).toHaveLength(1);
  });
  it("удаляет добавленную локальную карточку", () => {
    upsertAdminCard(adminCard());
    deleteCatalogCard("admin-card");
    expect(catalog.byId("admin-card")).toBeUndefined();
    expect(readAdminContent().cards).toHaveLength(0);
  });
  it("игнорирует повреждённые локальные данные", () => {
    localStorage.setItem("curious.adminContent", "{broken");
    expect(readAdminContent()).toEqual({ cards: [], deleted: [] });
    localStorage.setItem("curious.feedMeta", "[]");
    expect(readFeedMeta()).toEqual({});
  });
});
