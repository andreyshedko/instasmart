import { baseCards, baseIds, setPublishedCards } from "./catalog";
import { normalizeCard, type ContentCard, type RawContentCard } from "./content";
import { sanitizeRawCard, type KnownCard } from "./ingest";

const ADMIN_KEY = "curious.adminContent";
const FEED_KEY = "curious.feedCards";
const REMOTE_KEY = "curious.remoteCards";

export interface AdminContent {
  cards: RawContentCard[];
  deleted: string[];
}

export interface CachedFeedCard {
  card: RawContentCard;
  sourceId: string;
  sourceName?: string;
  fetchedAt: number;
  status?: "pending" | "approved" | "rejected";
}

function storage() {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = storage()?.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown) {
  const store = storage();
  if (!store) return;
  try {
    store.setItem(key, JSON.stringify(value));
  } catch {
    throw Error("Не удалось сохранить данные локально: превышен лимит хранилища");
  }
}

export function readAdminContent(): AdminContent {
  const data = readJson<unknown>(ADMIN_KEY, null);
  if (!data || typeof data !== "object" || Array.isArray(data))
    return { cards: [], deleted: [] };
  const record = data as Record<string, unknown>;
  return {
    cards: Array.isArray(record.cards)
      ? record.cards.filter(
          (item): item is RawContentCard =>
            typeof item === "object" && item !== null && !Array.isArray(item),
        )
      : [],
    deleted: Array.isArray(record.deleted)
      ? [...new Set(record.deleted.filter((id): id is string => typeof id === "string"))]
      : [],
  };
}

export function readFeedCache(): CachedFeedCard[] {
  const data = readJson<unknown>(FEED_KEY, []);
  if (!Array.isArray(data)) return [];
  return data.filter(
    (item): item is CachedFeedCard =>
      typeof item === "object" &&
      item !== null &&
      typeof (item as CachedFeedCard).card === "object" &&
      (item as CachedFeedCard).card !== null,
  );
}

export function readRemoteCards(): RawContentCard[] | undefined {
  const data = readJson<unknown>(REMOTE_KEY, null);
  if (!Array.isArray(data) || !data.length) return undefined;
  return data.filter(
    (item): item is RawContentCard =>
      typeof item === "object" && item !== null && !Array.isArray(item),
  );
}

export function saveRemoteCards(list: RawContentCard[]) {
  writeJson(REMOTE_KEY, list);
  applyLocalContent();
}

export function clearRemoteCards() {
  try {
    storage()?.removeItem(REMOTE_KEY);
  } catch {
    /* ignore */
  }
  applyLocalContent();
}

/** Rebuilds the public in-memory catalog from base/server + admin edits + cached feed cards. */
export function applyLocalContent() {
  const admin = readAdminContent();
  const deleted = new Set(admin.deleted);
  let sourceBase: readonly ContentCard[] = baseCards;
  const remoteRaw = readRemoteCards();
  if (remoteRaw?.length) {
    const remoteCards: ContentCard[] = [];
    // Все id из серверного каталога известны заранее: иначе первая же карточка
    // не находит relatedCardIds и отбрасывается вместе со всем каталогом.
    const remoteKnown: KnownCard[] = [
      ...baseCards.map((card) => ({ id: card.id, category: card.category })),
      ...remoteRaw
        .filter(
          (raw) =>
            typeof raw?.id === "string" &&
            typeof raw?.category === "string" &&
            raw.id.length > 0,
        )
        .map((raw) => ({ id: raw.id, category: raw.category })),
    ];
    for (const raw of remoteRaw) {
      try {
        const clean = sanitizeRawCard(raw, remoteKnown, { allowDraft: true });
        if (clean.verificationStatus !== "verified") continue;
        const normalized = normalizeCard(clean);
        const index = remoteCards.findIndex((card) => card.id === normalized.id);
        if (index >= 0) remoteCards[index] = normalized;
        else remoteCards.push(normalized);
      } catch {
        /* skip malformed remote card */
      }
    }
    if (remoteCards.length) sourceBase = remoteCards;
  }
  const known: ContentCard[] = sourceBase.filter((card) => !deleted.has(card.id));
  for (const raw of admin.cards) {
    try {
      const clean = sanitizeRawCard(raw, known, { allowDraft: true });
      const normalized = normalizeCard(clean);
      const index = known.findIndex((card) => card.id === normalized.id);
      if (clean.verificationStatus !== "verified") {
        // A draft override hides the published base card until it is verified again.
        if (index >= 0) known.splice(index, 1);
        continue;
      }
      if (index >= 0) known[index] = normalized;
      else known.push(normalized);
    } catch {
      /* Invalid local admin card is ignored by the public catalog. */
    }
  }
  for (const entry of readFeedCache()) {
    if (entry.status === "pending" || entry.status === "rejected") continue;
    try {
      const clean = sanitizeRawCard(entry.card, known, { trustSource: true });
      const normalized = normalizeCard(clean);
      if (normalized.verificationStatus !== "verified") continue;
      if (!known.some((card) => card.id === normalized.id)) known.push(normalized);
    } catch {
      /* Invalid cached feed card is skipped. */
    }
  }
  setPublishedCards(known);
}

export function saveAdminContent(next: AdminContent) {
  writeJson(ADMIN_KEY, next);
  applyLocalContent();
}

export function upsertAdminCard(card: RawContentCard) {
  const current = readAdminContent();
  const existing = current.cards.find((item) => item.id === card.id);
  const now = new Date().toISOString();
  const stamped: RawContentCard = {
    ...card,
    createdAt: card.createdAt ?? existing?.createdAt ?? now,
    updatedAt: now,
  };
  const cards = current.cards.some((item) => item.id === card.id)
    ? current.cards.map((item) => (item.id === card.id ? stamped : item))
    : [...current.cards, stamped];
  saveAdminContent({
    cards,
    deleted: current.deleted.filter((id) => id !== card.id),
  });
}

export function resetBaseCard(id: string) {
  const current = readAdminContent();
  saveAdminContent({
    cards: current.cards.filter((item) => item.id !== id),
    deleted: current.deleted.filter((item) => item !== id),
  });
}

export function deleteCatalogCard(id: string) {
  const current = readAdminContent();
  const wasAdmin = current.cards.some((item) => item.id === id);
  // Скрываем карточку из любого источника (база, сервер, лента), чтобы она
  // действительно исчезала из списка и не возвращалась после обновления каталога.
  const deleted = [...new Set([...current.deleted, id])];
  saveAdminContent({
    cards: current.cards.filter((item) => item.id !== id),
    deleted,
  });
  const feed = readFeedCache();
  if (feed.some((entry) => entry.card.id === id)) {
    writeJson(FEED_KEY, feed.filter((entry) => entry.card.id !== id));
    applyLocalContent();
  }
  return wasAdmin;
}

export function resetAdminContent() {
  saveAdminContent({ cards: [], deleted: [] });
}

export function appendFeedCache(entries: CachedFeedCard[]) {
  const current = readFeedCache();
  const ids = new Set(current.map((entry) => entry.card.id));
  const next = [...current];
  let added = 0;
  let pending = 0;
  for (const entry of entries) {
    if (ids.has(entry.card.id)) continue;
    ids.add(entry.card.id);
    const card =
      entry.card.createdAt || entry.card.publishedAt
        ? entry.card
        : {
            ...entry.card,
            createdAt: new Date(entry.fetchedAt || Date.now()).toISOString(),
          };
    next.push({ ...entry, card });
    if (entry.status === "pending") pending++;
    else if (entry.status !== "rejected") added++;
  }
  writeJson(FEED_KEY, next);
  applyLocalContent();
  return { added, pending };
}

export function approveFeedCard(id: string) {
  const next = readFeedCache().map((entry) =>
    entry.card.id === id ? { ...entry, status: "approved" as const } : entry,
  );
  writeJson(FEED_KEY, next);
  applyLocalContent();
}

export function rejectFeedCard(id: string) {
  const next = readFeedCache().filter((entry) => entry.card.id !== id);
  writeJson(FEED_KEY, next);
  applyLocalContent();
}

export function pendingFeedCards() {
  return readFeedCache().filter((entry) => entry.status === "pending");
}

export function clearFeedCache() {
  const store = storage();
  try {
    store?.removeItem(FEED_KEY);
  } catch {
    /* ignore */
  }
  applyLocalContent();
}
