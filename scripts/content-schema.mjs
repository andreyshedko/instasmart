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

export const COLORS = ["peach", "blue", "green", "rose", "sand", "lavender"];
export const VERIFICATION_STATUSES = ["draft", "verified", "needs_review"];

export function readingSeconds(content) {
  const words = content.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(15, Math.round(words / 2.5));
}

/**
 * Validates the editorial JSON catalog. Throws an Error with a card id and
 * field name on the first problem, so both the build and unit tests can use it.
 */
export function validateContent(cards) {
  if (!Array.isArray(cards)) throw Error("Каталог должен быть массивом");
  const types = new Set(CARD_TYPES);
  const categories = new Set(CATEGORIES);
  const ids = new Set(cards.map((card) => card.id));
  const titles = new Set();
  const bodies = new Set();
  const fail = (card, message) => {
    throw Error((card?.id ?? "каталог") + " · " + message);
  };
  if (ids.size !== cards.length) throw Error("Повтор идентификатора");

  for (const card of cards) {
    const check = (condition, field) => {
      if (!condition) fail(card, field);
    };
    check(/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(card.id ?? ""), "slug");
    check(types.has(card.type), "type");
    check(categories.has(card.category), "category");
    for (const field of ["title", "content", "detail", "category", "source"])
      check(typeof card[field] === "string" && card[field].trim(), field);
    check(!titles.has(card.title), "повтор заголовка");
    titles.add(card.title);
    check(!bodies.has(card.content), "повтор текста");
    bodies.add(card.content);
    check(COLORS.includes(card.color), "color");
    check(
      VERIFICATION_STATUSES.includes(card.verificationStatus),
      "статус публичной карточки",
    );
    let url;
    try {
      url = new URL(card.url);
    } catch {
      check(false, "url");
    }
    check(url?.protocol === "https:", "url");
    check(
      Array.isArray(card.tags) &&
        card.tags.length > 0 &&
        card.tags.every((tag) => typeof tag === "string" && tag.trim()) &&
        new Set(card.tags).size === card.tags.length,
      "tags",
    );
    check(
      Array.isArray(card.relatedCardIds) &&
        card.relatedCardIds.length > 0 &&
        new Set(card.relatedCardIds).size === card.relatedCardIds.length &&
        card.relatedCardIds.every(
          (id) => id !== card.id && ids.has(id),
        ),
      "relatedCardIds",
    );
    if (card.author !== undefined)
      check(typeof card.author === "string" && card.author.trim(), "author");
    if (card.bookTitle !== undefined)
      check(
        typeof card.bookTitle === "string" && card.bookTitle.trim(),
        "bookTitle",
      );
    if (card.legend !== undefined)
      check(typeof card.legend === "string" && card.legend.trim(), "legend");
    if (card.type === "quiz" || card.type === "myth")
      check(
        Array.isArray(card.options) &&
          card.options.length >= 2 &&
          new Set(card.options).size === card.options.length &&
          card.options.every(
            (option) => typeof option === "string" && option.trim(),
          ) &&
          Number.isInteger(card.correct) &&
          card.correct >= 0 &&
          card.correct < card.options.length,
        "quiz",
      );
    const seconds = readingSeconds(card.content);
    check(seconds >= 15 && seconds <= 40, "время чтения 15–40 секунд");
  }

  const published = cards.filter(
    (card) => card.verificationStatus === "verified",
  );
  if (published.length < 120)
    throw Error("Опубликованных карточек должно быть не меньше 120");
  if (published.some((card) => !types.has(card.type) || !categories.has(card.category)))
    throw Error("Некорректный тип или категория");
  const categorySet = new Set(published.map((card) => card.category));
  for (const category of CATEGORIES)
    if (!categorySet.has(category)) throw Error("Нет категории: " + category);
  const typeSet = new Set(published.map((card) => card.type));
  for (const type of CARD_TYPES)
    if (!typeSet.has(type)) throw Error("Нет типа карточки: " + type);
  return {
    total: cards.length,
    published: published.length,
    categories: categorySet.size,
    types: typeSet.size,
  };
}
