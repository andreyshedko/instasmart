import { cards, topics } from "./catalog";
import type { State, StoredProfile, Event } from "./store";
import type { Collection } from "./collectionData";
import { analyticsConfig } from "./analyticsConfig";

export interface ProfileBackup {
  app: "lyubopytno";
  version: 1;
  exportedAt: string;
  profile: StoredProfile;
}

const cardIds = new Set(cards.map((card) => card.id));
const topicSet = new Set(topics);
const themes = new Set(["light", "dark", "system"]);

export function createProfileBackup(
  profile: StoredProfile,
  now = new Date(),
): ProfileBackup {
  return {
    app: "lyubopytno",
    version: 1,
    exportedAt: now.toISOString(),
    profile,
  };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stringList(value: unknown, allowed?: Set<string>) {
  if (!Array.isArray(value)) return undefined;
  const result: string[] = [];
  for (const item of value) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim();
    if (!trimmed) continue;
    if (allowed && !allowed.has(trimmed)) continue;
    if (!result.includes(trimmed)) result.push(trimmed);
  }
  return result;
}

function parseCollections(value: unknown): Collection[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const result: Collection[] = [];
  for (const item of value) {
    if (!isObject(item) || typeof item.name !== "string") continue;
    const name = item.name.trim().slice(0, 70);
    if (!name || result.some((collection) => collection.name === name)) continue;
    const ids = stringList(item.ids, cardIds) ?? [];
    result.push({ name, ids });
  }
  return result;
}

function parseEvents(value: unknown): Event[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const events: Event[] = [];
  for (const item of value) {
    if (!isObject(item)) continue;
    if (typeof item.name !== "string" || !item.name.trim()) continue;
    if (typeof item.id !== "string") continue;
    if (typeof item.at !== "number" || !Number.isFinite(item.at)) continue;
    const event: Event = { name: item.name, id: item.id, at: item.at };
    if (typeof item.seconds === "number" && Number.isFinite(item.seconds) && item.seconds > 0)
      event.seconds = item.seconds;
    events.push(event);
  }
  return events.slice(-analyticsConfig.maxEvents);
}

/** Validates an imported backup and returns a safe state patch. */
export function parseProfileBackup(input: unknown): Partial<State> {
  if (!isObject(input) || input.app !== "lyubopytno")
    throw new Error("Это не файл резервной копии «Любопытно»");
  if (input.version !== 1)
    throw new Error("Неподдерживаемая версия резервной копии");
  if (!isObject(input.profile)) throw new Error("В копии нет профиля");
  const p = input.profile;
  const patch: Partial<State> = {};
  const saved = stringList(p.saved, cardIds);
  if (saved) patch.saved = saved;
  const liked = stringList(p.liked, cardIds);
  if (liked) patch.liked = liked;
  const seen = stringList(p.seen, cardIds);
  if (seen) patch.seen = seen;
  const hidden = stringList(p.hidden, cardIds);
  if (hidden) patch.hidden = hidden;
  const preferred = stringList(p.preferred, topicSet);
  if (preferred) patch.preferred = preferred;
  const collections = parseCollections(p.collections);
  if (collections) patch.collections = collections;
  const events = parseEvents(p.events);
  if (events) patch.events = events;
  if (typeof p.theme === "string" && themes.has(p.theme)) patch.theme = p.theme;
  if (typeof p.size === "number" && Number.isFinite(p.size))
    patch.size = Math.min(2, Math.max(0.9, Math.round(p.size * 10) / 10));
  if (typeof p.repeats === "boolean") patch.repeats = p.repeats;
  if (typeof p.resetAt === "number" && Number.isFinite(p.resetAt) && p.resetAt >= 0)
    patch.resetAt = p.resetAt;
  if (
    typeof p.archivedSeconds === "number" &&
    Number.isFinite(p.archivedSeconds) &&
    p.archivedSeconds >= 0
  )
    patch.archivedSeconds = Math.floor(p.archivedSeconds);
  if (typeof p.lastCard === "string" && cardIds.has(p.lastCard)) {
    const index = cards.findIndex((card) => card.id === p.lastCard);
    if (index >= 0) patch.index = index;
  } else if (typeof p.index === "number" && Number.isFinite(p.index)) {
    patch.index = Math.max(0, Math.min(cards.length - 1, Math.floor(p.index)));
  }
  return patch;
}
