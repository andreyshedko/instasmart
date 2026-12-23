export const CARD_TYPES = [
  "fact",
  "book",
  "effect",
  "quote",
  "thought",
  "history",
  "science",
  "quiz",
  "myth",
  "comparison",
  "tip",
  "paradox",
  "connection",
];
export const CATEGORIES = [
  "Психология",
  "Наука",
  "История",
  "Философия",
  "Бизнес",
  "Деньги и экономика",
  "Технологии",
  "Человеческий мозг",
  "Отношения",
  "Космос",
  "Биология и природа",
  "Искусство и культура",
  "Книги",
  "Практические знания",
  "Удивительные факты",
  "Логика и парадоксы",
];
export const CARD_COLORS = ["peach", "blue", "green", "rose", "sand", "lavender"];
const STATUSES = ["draft", "verified", "needs_review"];
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const text = (value) => (typeof value === "string" ? value.trim() : "");
const list = (value) =>
  Array.isArray(value)
    ? [...new Set(value.map(text).filter(Boolean))]
    : [];

export function readingSeconds(content) {
  const words = content.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(15, Math.round(words / 2.5));
}

export function validateCard(input, knownCards) {
  if (!input || typeof input !== "object" || Array.isArray(input))
    throw Error("Карточка должна быть объектом");
  const id = text(input.id);
  if (!SLUG.test(id)) throw Error("id должен быть slug");
  const type = text(input.type);
  if (!CARD_TYPES.includes(type)) throw Error("Неизвестный тип");
  const category = text(input.category);
  if (!CATEGORIES.includes(category)) throw Error("Неизвестная категория");
  const title = text(input.title);
  if (!title) throw Error("Нужен заголовок");
  const content = text(input.content);
  if (!content) throw Error("Нужен основной текст");
  const detail = text(input.detail);
  if (!detail) throw Error("Нужно подробное объяснение");
  const source = text(input.source);
  if (!source) throw Error("Нужен источник");
  const url = text(input.url);
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw Error("Некорректный URL");
  }
  if (parsed.protocol !== "https:") throw Error("URL должен быть https");
  if (readingSeconds(content) > 40) throw Error("Текст длиннее 40 секунд чтения");
  const status = text(input.verificationStatus) || "verified";
  if (!STATUSES.includes(status)) throw Error("Неверный статус");
  const color = text(input.color);
  if (color && !CARD_COLORS.includes(color)) throw Error("Неверный цвет");
  const tags = list(input.tags);
  if (!tags.length) throw Error("Нужен хотя бы один тег");
  const knownIds = new Set(knownCards.map((card) => card.id));
  let related = list(input.relatedCardIds).filter(
    (relatedId) => relatedId !== id && knownIds.has(relatedId),
  );
  if (!related.length) {
    const same = knownCards
      .filter((card) => card.id !== id && card.category === category)
      .slice(0, 2)
      .map((card) => card.id);
    const any = knownCards
      .filter((card) => card.id !== id)
      .slice(0, 2)
      .map((card) => card.id);
    related = same.length ? same : any;
  }
  if (!related.length) throw Error("Нужна связанная карточка");
  let image;
  if (input.image && typeof input.image === "object" && !Array.isArray(input.image)) {
    const imageUrl = text(input.image.url);
    if (
      imageUrl &&
      (imageUrl.startsWith("https://") ||
        imageUrl.startsWith("http://localhost") ||
        /^data:image\/(svg\+xml|png|jpeg|jpg|webp);/i.test(imageUrl))
    ) {
      if (imageUrl.length > 300000) throw Error("Слишком большая иллюстрация");
      const kind = text(input.image.kind);
      image = {
        url: imageUrl,
        alt: text(input.image.alt) || title,
        ...(text(input.image.author) ? { author: text(input.image.author) } : {}),
        ...(text(input.image.license) ? { license: text(input.image.license) } : {}),
        ...(text(input.image.sourceUrl) ? { sourceUrl: text(input.image.sourceUrl) } : {}),
        ...(kind ? { kind } : {}),
      };
    }
  }
  let options;
  let correct;
  if (type === "quiz" || type === "myth") {
    options = list(input.options);
    correct =
      typeof input.correct === "number" && Number.isInteger(input.correct)
        ? input.correct
        : undefined;
    if (options.length < 2 || correct === undefined || correct < 0 || correct >= options.length)
      throw Error("Некорректная викторина");
  }
  return {
    id,
    type,
    category,
    title,
    content,
    detail,
    url,
    source,
    color: color || "peach",
    tags,
    verificationStatus: status,
    relatedCardIds: related,
    ...(text(input.subtitle) ? { subtitle: text(input.subtitle) } : {}),
    ...(text(input.author) ? { author: text(input.author) } : {}),
    ...(text(input.bookTitle) ? { bookTitle: text(input.bookTitle) } : {}),
    ...(text(input.legend) ? { legend: text(input.legend) } : {}),
    ...(text(input.publishedAt) ? { publishedAt: text(input.publishedAt) } : {}),
    ...(image ? { image } : {}),
    ...(options ? { options, correct } : {}),
  };
}

export function normalizeSource(input) {
  if (!input || typeof input !== "object" || Array.isArray(input))
    throw Error("Источник должен быть объектом");
  const id = text(input.id);
  const name = text(input.name);
  const url = text(input.url);
  const category = text(input.category);
  if (!id || !name) throw Error("Нужны id и название");
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw Error("Некорректный URL источника");
  }
  if (!["http:", "https:"].includes(parsed.protocol)) throw Error("URL должен быть http/https");
  if (!CATEGORIES.includes(category)) throw Error("Неизвестная категория источника");
  const params = input.params && typeof input.params === "object" ? input.params : {};
  return {
    id,
    name,
    url,
    category,
    enabled: input.enabled !== false,
    kind: input.kind === "reference" ? "reference" : "json",
    moderation: input.moderation === "manual" ? "manual" : "auto",
    params: {
      limit: Number.isFinite(params.limit) ? Math.min(30, Math.max(1, Math.round(params.limit))) : 8,
      minReadingSeconds: Number.isFinite(params.minReadingSeconds)
        ? Math.min(40, Math.max(0, Math.round(params.minReadingSeconds)))
        : 0,
      maxReadingSeconds: Number.isFinite(params.maxReadingSeconds)
        ? Math.min(40, Math.max(15, Math.round(params.maxReadingSeconds)))
        : 40,
      includeTags: list(params.includeTags).map((tag) => tag.toLowerCase()),
      excludeTags: list(params.excludeTags).map((tag) => tag.toLowerCase()),
      maxAgeDays: Number.isFinite(params.maxAgeDays)
        ? Math.min(3650, Math.max(0, Math.round(params.maxAgeDays)))
        : 0,
      order: ["newest", "oldest", "shortest", "random"].includes(params.order)
        ? params.order
        : "newest",
      cooldownMinutes: Number.isFinite(params.cooldownMinutes)
        ? Math.min(10080, Math.max(0, Math.round(params.cooldownMinutes)))
        : 15,
    },
  };
}
