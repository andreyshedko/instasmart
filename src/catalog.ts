import content from "./content.json";
import {
  normalizeCard,
  type RawContentCard,
  type ContentCard,
} from "./content";

export type { ContentCard } from "./content";

/** Read-only content access. A future API repository can implement the same contract. */
export interface CatalogRepository {
  published(): readonly ContentCard[];
  byId(id: string): ContentCard | undefined;
  bySlug(slug: string): ContentCard | undefined;
}

const base = (content as RawContentCard[])
  .filter((card) => card.verificationStatus === "verified")
  .map(normalizeCard);

/** Built-in editorial catalog, never mutated by admin edits or feed loading. */
export const baseCards: readonly ContentCard[] = base;
export const baseIds = new Set(base.map((card) => card.id));

const byId = new Map<string, ContentCard>();
const bySlugMap = new Map<string, ContentCard>();
export const cards: ContentCard[] = [];
export const topics: string[] = [];

function rebuild(list: readonly ContentCard[]) {
  cards.splice(0, cards.length, ...list);
  byId.clear();
  bySlugMap.clear();
  for (const card of cards) {
    byId.set(card.id, card);
    bySlugMap.set(card.slug, card);
  }
  const nextTopics = [...new Set(cards.map((card) => card.category))].sort(
    (a, b) => a.localeCompare(b, "ru"),
  );
  topics.splice(0, topics.length, ...nextTopics);
}

rebuild(base);

/** Replaces the published in-memory catalog (admin edits + cached feeds + base). */
export function setPublishedCards(list: readonly ContentCard[]) {
  rebuild(list);
}

export const catalog: CatalogRepository = {
  published: () => cards,
  byId: (id) => byId.get(id),
  bySlug: (slug) => bySlugMap.get(slug),
};
