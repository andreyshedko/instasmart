import type { ContentCard } from "./content";

export function normalizeSearch(value: string) {
  return value.toLowerCase().replaceAll("ё", "е").replace(/\s+/g, " ").trim();
}

export function searchText(card: ContentCard) {
  return normalizeSearch(
    [
      card.title,
      card.content,
      card.extendedContent,
      card.category,
      ...card.tags,
      ...card.sources.map((source) => source.title),
    ].join(" "),
  );
}

export function matchesQuery(card: ContentCard, query: string) {
  const needle = normalizeSearch(query);
  if (!needle) return true;
  const haystack = searchText(card);
  return needle
    .split(" ")
    .every((word) => haystack.includes(word.replaceAll("ё", "е")));
}
