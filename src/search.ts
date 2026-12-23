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

export interface HighlightPart {
  text: string;
  match: boolean;
}

/** Splits text into parts for safe <mark> highlighting; handles е/ё equivalence. */
export function highlightParts(text: string, query: string): HighlightPart[] {
  const tokens = normalizeSearch(query).split(" ").filter(Boolean);
  if (!tokens.length) return [{ text, match: false }];
  const escaped = tokens.map((token) =>
    token
      .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
      .replace(/[её]/g, "[её]"),
  );
  let pattern: RegExp;
  try {
    pattern = new RegExp("(" + escaped.join("|") + ")", "gi");
  } catch {
    return [{ text, match: false }];
  }
  const parts: HighlightPart[] = [];
  let last = 0;
  for (const found of text.matchAll(pattern)) {
    const index = found.index ?? 0;
    if (index > last) parts.push({ text: text.slice(last, index), match: false });
    parts.push({ text: found[0], match: true });
    last = index + found[0].length;
  }
  if (last < text.length) parts.push({ text: text.slice(last), match: false });
  return parts.length ? parts : [{ text, match: false }];
}

const endings = [
  "иями", "ями", "ами", "ого", "его", "ому", "ему", "ыми", "ими",
  "ой", "ей", "ий", "ый", "ая", "яя", "ое", "ее", "ые", "ие", "ую",
  "юю", "ов", "ев", "ах", "ях", "ом", "ем", "ам", "ям", "у", "ю",
  "а", "я", "ы", "и", "е", "о", "ь",
];

export function stemWord(word: string) {
  const normalized = word.toLowerCase().replaceAll("ё", "е");
  if (normalized.length <= 4) return normalized;
  for (const ending of endings) {
    if (normalized.endsWith(ending) && normalized.length - ending.length >= 3)
      return normalized.slice(0, -ending.length);
  }
  return normalized;
}

export function matchesQuery(card: ContentCard, query: string) {
  const needle = normalizeSearch(query);
  if (!needle) return true;
  const haystack = searchText(card);
  return needle.split(" ").every((word) => {
    const normalized = word.replaceAll("ё", "е");
    if (haystack.includes(normalized)) return true;
    const stem = stemWord(normalized);
    return stem.length >= 3 && haystack.includes(stem);
  });
}
