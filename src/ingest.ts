import {
  CARD_TYPES,
  CATEGORIES,
  CARD_COLORS,
  estimateReadingSeconds,
  type CardType,
  type RawContentCard,
  type VerificationStatus,
} from "./content";

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const STATUSES: VerificationStatus[] = ["draft", "verified", "needs_review"];
const categories = new Set<string>(CATEGORIES);
const types = new Set<string>(CARD_TYPES);
const colors = new Set<string>(CARD_COLORS);

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function text(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}
function stringArray(value: unknown) {
  if (!Array.isArray(value)) return [];
  const result: string[] = [];
  for (const item of value) {
    const trimmed = text(item);
    if (trimmed && !result.includes(trimmed)) result.push(trimmed);
  }
  return result;
}

export interface KnownCard {
  id: string;
  category: string;
}

/**
 * Validates and sanitizes a card from admin input or a configured feed.
 * Throws an Error with a human-readable reason when the card is invalid.
 */
export function sanitizeRawCard(
  input: unknown,
  known: readonly KnownCard[],
  options: { allowDraft?: boolean; trustSource?: boolean } = {},
): RawContentCard {
  if (!isObject(input)) throw Error("Карточка должна быть объектом");
  const id = text(input.id);
  if (!SLUG.test(id)) throw Error("id должен быть в формате slug: латиница, цифры и дефисы");
  const type = text(input.type);
  if (!types.has(type)) throw Error("Неизвестный тип карточки");
  const category = text(input.category);
  if (!categories.has(category)) throw Error("Неизвестная категория");
  const title = text(input.title);
  if (!title) throw Error("Укажите заголовок");
  const contentText = text(input.content);
  if (!contentText) throw Error("Укажите основной текст");
  const detail = text(input.detail);
  if (!detail) throw Error("Укажите расширенное объяснение");
  const source = text(input.source);
  if (!source) throw Error("Укажите источник");
  const url = text(input.url);
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw Error("Ссылка на источник должна быть корректным URL");
  }
  if (parsed.protocol !== "https:") throw Error("Ссылка на источник должна начинаться с https://");
  const seconds = estimateReadingSeconds(contentText);
  if (seconds > 40) throw Error("Основной текст слишком длинный: чтение больше 40 секунд");

  const rawStatus = text(input.verificationStatus);
  let verificationStatus: VerificationStatus = "verified";
  if (STATUSES.includes(rawStatus as VerificationStatus)) {
    verificationStatus = rawStatus as VerificationStatus;
  } else if (rawStatus || !options.trustSource) {
    throw Error("Укажите корректный статус проверки");
  }
  if (!options.allowDraft && verificationStatus !== "verified")
    throw Error("В публичную ленту попадают только проверенные карточки");

  const color = text(input.color);
  if (color && !colors.has(color)) throw Error("Неизвестный цвет карточки");
  const tags = stringArray(input.tags);
  if (!tags.length) throw Error("Добавьте хотя бы один тег");

  const knownIds = new Set(known.map((card) => card.id));
  let related = stringArray(input.relatedCardIds).filter(
    (relatedId) => relatedId !== id && knownIds.has(relatedId),
  );
  if (!related.length) {
    const sameCategory = known
      .filter((card) => card.id !== id && card.category === category)
      .slice(0, 2)
      .map((card) => card.id);
    const fallback = known
      .filter((card) => card.id !== id)
      .slice(0, 2)
      .map((card) => card.id);
    related = sameCategory.length ? sameCategory : fallback;
  }
  if (!related.length) throw Error("Нужна хотя бы одна связанная карточка в каталоге");

  let optionsList: string[] | undefined;
  let correct: number | undefined;
  if (type === "quiz" || type === "myth") {
    optionsList = stringArray(input.options);
    correct =
      typeof input.correct === "number" && Number.isInteger(input.correct)
        ? input.correct
        : undefined;
    if (
      optionsList.length < 2 ||
      correct === undefined ||
      correct < 0 ||
      correct >= optionsList.length
    )
      throw Error("Для викторины нужны минимум два варианта и верный индекс");
  }

  let image: RawContentCard["image"];
  if (isObject(input.image)) {
    const imageUrl = text(input.image.url);
    const validUrl =
      imageUrl.startsWith("https://") ||
      imageUrl.startsWith("http://localhost") ||
      /^data:image\/(svg\+xml|png|jpeg|jpg|webp);/i.test(imageUrl);
    if (imageUrl && !validUrl) throw Error("URL иллюстрации должен быть https или SVG data URL");
    if (imageUrl.length > 300_000) throw Error("Слишком большая иллюстрация");
    if (imageUrl) {
      const kind = text(input.image.kind);
      image = {
        url: imageUrl,
        alt: text(input.image.alt) || title,
        ...(text(input.image.author) ? { author: text(input.image.author) } : {}),
        ...(text(input.image.license) ? { license: text(input.image.license) } : {}),
        ...(text(input.image.sourceUrl) ? { sourceUrl: text(input.image.sourceUrl) } : {}),
        ...(["original", "stock", "ai"].includes(kind)
          ? { kind: kind as "original" | "stock" | "ai" }
          : {}),
      };
    }
  }

  const sanitized: RawContentCard = {
    id,
    type: type as CardType,
    category,
    title,
    content: contentText,
    detail,
    url,
    source,
    color: color || "peach",
    tags,
    verificationStatus,
    relatedCardIds: related,
    ...(text(input.subtitle) ? { subtitle: text(input.subtitle) } : {}),
    ...(text(input.author) ? { author: text(input.author) } : {}),
    ...(text(input.bookTitle) ? { bookTitle: text(input.bookTitle) } : {}),
    ...(text(input.legend) ? { legend: text(input.legend) } : {}),
    ...(text(input.publishedAt) ? { publishedAt: text(input.publishedAt) } : {}),
    ...(text(input.createdAt) ? { createdAt: text(input.createdAt) } : {}),
    ...(text(input.updatedAt) ? { updatedAt: text(input.updatedAt) } : {}),
    ...(image ? { image } : {}),
    ...(optionsList ? { options: optionsList, correct } : {}),
  };
  return sanitized;
}
