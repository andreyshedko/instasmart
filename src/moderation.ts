import type { RawContentCard } from "./content";

/** Normalizes title and body for duplicate detection across sources/admin/catalog. */
export function contentFingerprint(card: Pick<RawContentCard, "title" | "content">) {
  const normalize = (value: string) =>
    value.toLowerCase().replaceAll("ё", "е").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  return normalize(card.title) + "|" + normalize(card.content);
}

export function titleFingerprint(title: string) {
  return title.toLowerCase().replaceAll("ё", "е").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

export function bodyFingerprint(content: string) {
  return content.toLowerCase().replaceAll("ё", "е").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

export function isDuplicateCard(
  candidate: Pick<RawContentCard, "id" | "title" | "content">,
  existing: ReadonlyArray<
    Pick<RawContentCard, "id" | "title" | "content">
  >,
) {
  const title = titleFingerprint(candidate.title);
  const body = bodyFingerprint(candidate.content);
  return existing.some((card) => {
    if (card.id === candidate.id) return false;
    return (
      titleFingerprint(card.title) === title ||
      bodyFingerprint(card.content) === body
    );
  });
}
