import { CATEGORIES, estimateReadingSeconds, type RawContentCard } from "./content";
import { cards } from "./catalog";
import { sanitizeRawCard, type KnownCard } from "./ingest";
import { appendFeedCache, type CachedFeedCard } from "./localContent";
import { isDuplicateCard } from "./moderation";
import usedFeedSources from "./usedFeedSources.json";

export type FeedOrder = "newest" | "oldest" | "shortest" | "random";

export interface FeedSourceParams {
  limit: number;
  minReadingSeconds: number;
  maxReadingSeconds: number;
  includeTags: string[];
  excludeTags: string[];
  maxAgeDays: number;
  order: FeedOrder;
  cooldownMinutes: number;
}

export interface FeedSource {
  id: string;
  name: string;
  url: string;
  category: string;
  enabled: boolean;
  kind?: "json" | "reference";
  moderation?: "auto" | "manual";
  params: FeedSourceParams;
}

export interface FeedSourceMeta {
  lastFetchedAt: number;
  lastStatus: "ok" | "error";
  lastMessage: string;
  lastAdded: number;
  lastRejected: number;
}

export const DEFAULT_FEED_PARAMS: FeedSourceParams = {
  limit: 8,
  minReadingSeconds: 0,
  maxReadingSeconds: 40,
  includeTags: [],
  excludeTags: [],
  maxAgeDays: 0,
  order: "newest",
  cooldownMinutes: 15,
};

const SOURCES_KEY = "curious.feedSources";
const META_KEY = "curious.feedMeta";
const ORDERS: FeedOrder[] = ["newest", "oldest", "shortest", "random"];

function store() {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = store()?.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown) {
  try {
    store()?.setItem(key, JSON.stringify(value));
  } catch {
    throw Error("Не удалось сохранить настройки источников");
  }
}

function tagList(value: unknown) {
  if (!Array.isArray(value)) return [];
  return [
    ...new Set(
      value
        .filter((item): item is string => typeof item === "string")
        .map((item) => item.trim().toLowerCase())
        .filter(Boolean),
    ),
  ];
}

export function sanitizeSourceParams(input: unknown): FeedSourceParams {
  const raw = (typeof input === "object" && input !== null
    ? input
    : {}) as Record<string, unknown>;
  const number = (value: unknown, fallback: number, min: number, max: number) =>
    typeof value === "number" && Number.isFinite(value)
      ? Math.min(max, Math.max(min, Math.round(value)))
      : fallback;
  return {
    limit: number(raw.limit, DEFAULT_FEED_PARAMS.limit, 1, 30),
    minReadingSeconds: number(
      raw.minReadingSeconds,
      DEFAULT_FEED_PARAMS.minReadingSeconds,
      0,
      40,
    ),
    maxReadingSeconds: number(
      raw.maxReadingSeconds,
      DEFAULT_FEED_PARAMS.maxReadingSeconds,
      15,
      40,
    ),
    includeTags: tagList(raw.includeTags),
    excludeTags: tagList(raw.excludeTags),
    maxAgeDays: number(raw.maxAgeDays, DEFAULT_FEED_PARAMS.maxAgeDays, 0, 3650),
    order: ORDERS.includes(raw.order as FeedOrder)
      ? (raw.order as FeedOrder)
      : DEFAULT_FEED_PARAMS.order,
    cooldownMinutes: number(
      raw.cooldownMinutes,
      DEFAULT_FEED_PARAMS.cooldownMinutes,
      0,
      10080,
    ),
  };
}

const categories = new Set<string>(CATEGORIES);

export function normalizeFeedSource(input: unknown): FeedSource | null {
  if (typeof input !== "object" || input === null) return null;
  const raw = input as Record<string, unknown>;
  const id = typeof raw.id === "string" ? raw.id.trim() : "";
  const name = typeof raw.name === "string" ? raw.name.trim() : "";
  const url = typeof raw.url === "string" ? raw.url.trim() : "";
  const category = typeof raw.category === "string" ? raw.category.trim() : "";
  if (!id || !name || !url || !categories.has(category)) return null;
  try {
    const parsed = new URL(url);
    if (!["http:", "https:"].includes(parsed.protocol)) return null;
  } catch {
    return null;
  }
  return {
    id,
    name,
    url,
    category,
    enabled: raw.enabled !== false,
    kind: raw.kind === "reference" ? "reference" : "json",
    moderation: raw.moderation === "manual" ? "manual" : "auto",
    params: sanitizeSourceParams(raw.params),
  };
}

export function defaultUsedSources(): FeedSource[] {
  return (usedFeedSources as unknown[])
    .map(normalizeFeedSource)
    .filter((source): source is FeedSource => source !== null);
}

export function readFeedSources(): FeedSource[] {
  const data = readJson<unknown>(SOURCES_KEY, null);
  if (data === null || data === undefined) return defaultUsedSources();
  if (!Array.isArray(data)) return defaultUsedSources();
  return data
    .map(normalizeFeedSource)
    .filter((source): source is FeedSource => source !== null);
}

export function saveFeedSources(sources: FeedSource[]) {
  writeJson(SOURCES_KEY, sources);
}

export function readFeedMeta(): Record<string, FeedSourceMeta> {
  const data = readJson<unknown>(META_KEY, {});
  return data && typeof data === "object" && !Array.isArray(data)
    ? (data as Record<string, FeedSourceMeta>)
    : {};
}

export function saveFeedMeta(meta: Record<string, FeedSourceMeta>) {
  writeJson(META_KEY, meta);
}

export function newFeedSourceId() {
  return (
    "src-" +
    Date.now().toString(36) +
    "-" +
    Math.random().toString(36).slice(2, 7)
  );
}

/** Filters and orders sanitized cards according to source parameters. */
export function applyFeedParams(
  list: readonly RawContentCard[],
  params: FeedSourceParams,
  now = Date.now(),
  random = Math.random,
): RawContentCard[] {
  const include = params.includeTags.map((tag) => tag.toLowerCase());
  const exclude = new Set(params.excludeTags.map((tag) => tag.toLowerCase()));
  const filtered = list.filter((card) => {
    const seconds = estimateReadingSeconds(card.content);
    if (params.minReadingSeconds > 0 && seconds < params.minReadingSeconds)
      return false;
    if (params.maxReadingSeconds > 0 && seconds > params.maxReadingSeconds)
      return false;
    const tags = card.tags.map((tag) => tag.toLowerCase());
    if (include.length && !tags.some((tag) => include.includes(tag))) return false;
    if (tags.some((tag) => exclude.has(tag))) return false;
    if (params.maxAgeDays > 0) {
      const timestamp = Date.parse(card.publishedAt ?? card.createdAt ?? "");
      if (!Number.isFinite(timestamp)) return false;
      if (now - timestamp > params.maxAgeDays * 86_400_000) return false;
    }
    return true;
  });
  const time = (card: RawContentCard) =>
    Date.parse(card.publishedAt ?? card.createdAt ?? "") || 0;
  if (params.order === "newest") filtered.sort((a, b) => time(b) - time(a));
  if (params.order === "oldest") filtered.sort((a, b) => time(a) - time(b));
  if (params.order === "shortest")
    filtered.sort(
      (a, b) =>
        estimateReadingSeconds(a.content) - estimateReadingSeconds(b.content),
    );
  if (params.order === "random") {
    for (let i = filtered.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [filtered[i], filtered[j]] = [filtered[j], filtered[i]];
    }
  }
  return filtered.slice(0, params.limit);
}

export interface SourceFetchResult {
  cards: RawContentCard[];
  rejected: number;
  total: number;
}

/**
 * Fetches a JSON feed ({cards: [...]} or an array) and validates every card.
 * The source category overrides the card category; params filter the batch.
 */
export async function fetchFeedSource(
  source: FeedSource,
  options: {
    known?: readonly KnownCard[];
    fetchImpl?: typeof fetch;
    now?: number;
    timeoutMs?: number;
  } = {},
): Promise<SourceFetchResult> {
  const parsedUrl = new URL(source.url);
  if (!["http:", "https:"].includes(parsedUrl.protocol))
    throw Error("URL источника должен начинаться с http:// или https://");
  const doFetch = options.fetchImpl ?? fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 8000);
  let response: Response;
  try {
    response = await doFetch(source.url, {
      signal: controller.signal,
      headers: { Accept: "application/json" },
    });
  } finally {
    clearTimeout(timer);
  }
  if (!response.ok) throw Error("Источник ответил кодом " + response.status);
  let data: unknown;
  try {
    data = await response.json();
  } catch {
    throw Error("Источник вернул не JSON");
  }
  const list = Array.isArray(data)
    ? data
    : typeof data === "object" &&
        data !== null &&
        Array.isArray((data as Record<string, unknown>).cards)
      ? ((data as Record<string, unknown>).cards as unknown[])
      : null;
  if (!list) throw Error("Ожидался массив карточек или объект { cards: […] }");
  const known: KnownCard[] = [
    ...(options.known ?? cards.map((card) => ({ id: card.id, category: card.category }))),
  ];
  const seen = new Set(known.map((card) => card.id));
  const accepted: RawContentCard[] = [];
  const existing = cards.map((card) => ({
    id: card.id,
    title: card.title,
    content: card.content,
  }));
  let rejected = 0;
  for (const item of list) {
    try {
      const prepared =
        typeof item === "object" && item !== null && !Array.isArray(item)
          ? { ...(item as Record<string, unknown>), category: source.category }
          : item;
      const clean = sanitizeRawCard(prepared, known, { trustSource: true });
      if (seen.has(clean.id) || isDuplicateCard(clean, existing)) {
        if (!seen.has(clean.id)) rejected++;
        continue;
      }
      seen.add(clean.id);
      known.push({ id: clean.id, category: clean.category });
      existing.push({ id: clean.id, title: clean.title, content: clean.content });
      accepted.push(clean);
    } catch {
      rejected++;
    }
  }
  const filtered = applyFeedParams(
    accepted,
    source.params,
    options.now ?? Date.now(),
  );
  return { cards: filtered, rejected, total: list.length };
}

/** Fetches one source on demand (admin "Проверить") and caches accepted cards. */
export async function checkAndCacheSource(
  source: FeedSource,
  options: { fetchImpl?: typeof fetch; now?: number } = {},
) {
  if (source.kind === "reference")
    throw Error("Это справочный URL из карточек, а не JSON-лента. Замените URL и тип источника.");
  const now = options.now ?? Date.now();
  const meta = readFeedMeta();
  try {
    const result = await fetchFeedSource(source, {
      fetchImpl: options.fetchImpl,
      now,
    });
    meta[source.id] = {
      lastFetchedAt: now,
      lastStatus: "ok",
      lastMessage: `Получено ${result.cards.length} из ${result.total}`,
      lastAdded: result.cards.length,
      lastRejected: result.rejected,
    };
    saveFeedMeta(meta);
    const cached = result.cards.length
      ? appendFeedCache(
          result.cards.map((card) => ({
            card,
            sourceId: source.id,
            sourceName: source.name,
            fetchedAt: now,
            status: source.moderation === "manual" ? "pending" : "approved",
          })),
        )
      : { added: 0, pending: 0 };
    return { result, added: cached.added, pending: cached.pending };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Ошибка загрузки";
    meta[source.id] = {
      lastFetchedAt: now,
      lastStatus: "error",
      lastMessage: message,
      lastAdded: 0,
      lastRejected: 0,
    };
    saveFeedMeta(meta);
    throw error;
  }
}

export function sourceSummary(source: FeedSource) {
  const p = source.params;
  const parts = [`до ${p.limit} карточек`, `чтение ${p.minReadingSeconds}–${p.maxReadingSeconds} с`];
  if (p.includeTags.length) parts.push("теги: " + p.includeTags.join(", "));
  if (p.excludeTags.length) parts.push("исключить: " + p.excludeTags.join(", "));
  if (p.maxAgeDays) parts.push(`не старше ${p.maxAgeDays} дн.`);
  parts.push(
    { newest: "сначала новые", oldest: "сначала старые", shortest: "сначала короткие", random: "случайно" }[p.order],
  );
  parts.push(`пауза ${p.cooldownMinutes} мин`);
  return parts.join(" · ");
}

let inFlight: Promise<LoadMoreResult> | null = null;

export interface LoadMoreResult {
  added: number;
  pending: number;
  cards: RawContentCard[];
  offline: boolean;
  errors: string[];
  sourcesChecked: number;
  rejected: number;
}

export interface LoadMoreOptions {
  preferred?: string[];
  force?: boolean;
  category?: string;
  maxSources?: number;
  online?: boolean;
  fetchImpl?: typeof fetch;
  now?: number;
}

/**
 * Called when the feed is nearly exhausted. Picks enabled sources (preferred
 * categories and least recently checked first), fetches them and caches valid
 * cards locally so they stay available offline afterwards.
 */
export async function loadMoreCards(
  options: LoadMoreOptions = {},
): Promise<LoadMoreResult> {
  if (inFlight) return inFlight;
  inFlight = runLoadMore(options).finally(() => {
    inFlight = null;
  });
  return inFlight;
}

async function runLoadMore(options: LoadMoreOptions): Promise<LoadMoreResult> {
  const offline =
    options.online === false ||
    (typeof navigator !== "undefined" && navigator.onLine === false);
  if (offline)
    return {
      added: 0,
      pending: 0,
      cards: [],
      offline: true,
      errors: ["Нет подключения к интернету"],
      sourcesChecked: 0,
      rejected: 0,
    };
  const all = readFeedSources().filter(
    (source) =>
      source.enabled &&
      source.kind !== "reference" &&
      (!options.category || source.category === options.category),
  );
  if (!all.length)
    return {
      added: 0,
      pending: 0,
      cards: [],
      offline: false,
      errors: [],
      sourcesChecked: 0,
      rejected: 0,
    };
  const now = options.now ?? Date.now();
  const meta = readFeedMeta();
  const available = all.filter((source) => {
    if (options.force) return true;
    const last = meta[source.id]?.lastFetchedAt ?? 0;
    return now - last >= source.params.cooldownMinutes * 60_000;
  });
  if (!available.length)
    return {
      added: 0,
      pending: 0,
      cards: [],
      offline: false,
      errors: [],
      sourcesChecked: 0,
      rejected: 0,
    };
  const preferred = new Set(options.preferred ?? []);
  available.sort((a, b) => {
    const preferredDiff =
      Number(preferred.has(b.category)) - Number(preferred.has(a.category));
    if (preferredDiff) return preferredDiff;
    return (meta[a.id]?.lastFetchedAt ?? 0) - (meta[b.id]?.lastFetchedAt ?? 0);
  });
  const selected = available.slice(0, Math.max(1, options.maxSources ?? 4));
  const known: KnownCard[] = cards.map((card) => ({
    id: card.id,
    category: card.category,
  }));
  const settled = await Promise.allSettled(
    selected.map((source) =>
      fetchFeedSource(source, {
        known,
        fetchImpl: options.fetchImpl,
        now,
      }),
    ),
  );
  const merged: CachedFeedCard[] = [];
  const ids = new Set<string>();
  const errors: string[] = [];
  let rejected = 0;
  settled.forEach((result, index) => {
    const source = selected[index];
    if (result.status === "fulfilled") {
      rejected += result.value.rejected;
      meta[source.id] = {
        lastFetchedAt: now,
        lastStatus: "ok",
        lastMessage: `Получено ${result.value.cards.length} из ${result.value.total}`,
        lastAdded: result.value.cards.length,
        lastRejected: result.value.rejected,
      };
      for (const card of result.value.cards) {
        if (ids.has(card.id)) continue;
        ids.add(card.id);
        merged.push({
          card,
          sourceId: source.id,
          sourceName: source.name,
          fetchedAt: now,
          status: source.moderation === "manual" ? "pending" : "approved",
        });
      }
    } else {
      const message =
        result.reason instanceof Error ? result.reason.message : "Ошибка загрузки";
      errors.push(source.name + ": " + message);
      meta[source.id] = {
        lastFetchedAt: now,
        lastStatus: "error",
        lastMessage: message,
        lastAdded: 0,
        lastRejected: 0,
      };
    }
  });
  saveFeedMeta(meta);
  const cached = merged.length
    ? appendFeedCache(merged)
    : { added: 0, pending: 0 };
  return {
    added: cached.added,
    pending: cached.pending,
    cards: merged.map((entry) => entry.card),
    offline: false,
    errors,
    sourcesChecked: selected.length,
    rejected,
  };
}
