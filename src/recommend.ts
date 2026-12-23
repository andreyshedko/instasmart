import { cards, catalog } from "./catalog";
import type { Event } from "./store";
import {
  feedMix,
  recommendationWeights as weights,
} from "./recommendationConfig";

type Signals = {
  index: number;
  hidden: string[];
  saved: string[];
  liked: string[];
  events: Event[];
  preferred?: string[];
  resetAt?: number;
};

const eventWeights: Record<string, number> = {
  card_shared: weights.shared,
  card_expanded: weights.expanded,
  source_opened: weights.source,
  card_read: weights.read,
  card_skipped: weights.skipped,
};

export function recommend(
  state: Signals,
  surprise = false,
  random = Math.random,
  topic = "",
) {
  const active = cards[state.index];
  const lastView = new Map<string, number>();
  const affinity = new Map<string, number>();
  const add = (key: string, value: number) =>
    affinity.set(key, (affinity.get(key) ?? 0) + value);
  function signal(id: string, value: number) {
    const card = catalog.byId(id);
    if (!card) return;
    add(card.category, value);
    for (const tag of card.tags) add(tag, value / card.tags.length);
  }
  for (const category of state.preferred ?? []) add(category, weights.saved);
  const reset = state.resetAt ?? 0;
  for (const event of state.events) {
    if (event.name === "card_viewed")
      lastView.set(
        event.id,
        Math.max(lastView.get(event.id) ?? -Infinity, event.at),
      );
    if (event.at <= reset) continue;
    if (event.name === "topic_selected") add(event.id, weights.topicSelected);
    if (eventWeights[event.name]) signal(event.id, eventWeights[event.name]);
  }
  // Existing bookmarks survive a reset; only subsequent interactions personalise the feed again.
  const afterReset = (id: string, name: string) =>
    !reset ||
    state.events.some((e) => e.id === id && e.name === name && e.at > reset);
  for (const id of state.liked)
    if (afterReset(id, "card_liked")) signal(id, weights.liked);
  for (const id of state.saved)
    if (afterReset(id, "card_saved")) signal(id, weights.saved);
  for (const id of state.hidden) signal(id, weights.hidden);

  const eligible = cards.filter(
    (c) =>
      c.id !== active.id &&
      !state.hidden.includes(c.id) &&
      (!topic || c.category === topic),
  );
  if (!eligible.length) return state.index;
  const fresh = eligible.filter((c) => !lastView.has(c.id));
  let pool = fresh.length ? fresh : eligible;
  // The two most recently viewed distinct cards decide whether the category is
  // already repeating; never show three cards of the same category in a row.
  const recentCategories: string[] = [];
  const seenRecent = new Set<string>();
  for (const event of [...state.events]
    .filter((e) => e.name === "card_viewed")
    .sort((a, b) => b.at - a.at)) {
    if (seenRecent.has(event.id)) continue;
    seenRecent.add(event.id);
    const category = catalog.byId(event.id)?.category;
    if (category) recentCategories.push(category);
    if (recentCategories.length === 2) break;
  }
  if (
    recentCategories.length === 2 &&
    recentCategories.every((category) => category === active.category)
  ) {
    const different = pool.filter((c) => c.category !== active.category);
    if (different.length) pool = different;
  }
  const score = (c: (typeof cards)[number]) =>
    (affinity.get(c.category) ?? 0) +
    c.tags.reduce((sum, t) => sum + (affinity.get(t) ?? 0), 0) / c.tags.length;
  if (!fresh.length) {
    pool.sort((a, b) => lastView.get(a.id)! - lastView.get(b.id)!);
    return cards.indexOf(pool[0]);
  }
  if (surprise) {
    // Surprise mode ignores personal affinity and favours fresh categories.
    const recent = new Set(recentCategories);
    const diverse = pool.filter(
      (c) => !recent.has(c.category) && c.category !== active.category,
    );
    const candidates = diverse.length
      ? diverse
      : pool.filter((c) => c.category !== active.category);
    const finalPool = candidates.length ? candidates : pool;
    return cards.indexOf(
      finalPool[Math.floor(random() * finalPool.length)],
    );
  }
  if (!affinity.size) return cards.indexOf(pool[0]);
  const roll = random();
  if (roll < feedMix.interests) {
    pool.sort((a, b) => score(b) - score(a));
    return cards.indexOf(pool[0]);
  }
  if (roll < feedMix.interests + feedMix.adjacent) {
    const adjacent = pool.filter(
      (c) =>
        (affinity.get(c.category) ?? 0) <= 0 &&
        c.tags.some((t) => (affinity.get(t) ?? 0) > 0),
    );
    const newTopics = pool.filter((c) => !affinity.has(c.category));
    pool = adjacent.length ? adjacent : newTopics.length ? newTopics : pool;
  }
  return cards.indexOf(pool[Math.floor(random() * pool.length)]);
}
