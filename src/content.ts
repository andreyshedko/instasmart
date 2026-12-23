/** Normalized content model used by the UI. Raw editorial JSON is adapted here. */
export type CardType =
  | "fact"
  | "book"
  | "effect"
  | "quote"
  | "thought"
  | "history"
  | "science"
  | "quiz"
  | "myth"
  | "comparison"
  | "tip"
  | "paradox"
  | "connection";

export type VerificationStatus = "draft" | "verified" | "needs_review";

export interface ContentSource {
  title: string;
  url: string;
  author?: string;
  publishedAt?: string;
}

export interface CardImage {
  url: string;
  alt: string;
  author?: string;
  license?: string;
  sourceUrl?: string;
  kind?: "original" | "stock" | "ai";
}

export interface ContentQuiz {
  question: string;
  options: string[];
  correctAnswerIndex: number;
  explanation: string;
}

export interface ContentCard {
  id: string;
  slug: string;
  type: CardType;
  category: string;
  tags: string[];
  title: string;
  subtitle?: string;
  content: string;
  extendedContent: string;
  image?: CardImage;
  author?: string;
  bookTitle?: string;
  sources: ContentSource[];
  estimatedReadingSeconds: number;
  quiz?: ContentQuiz;
  relatedCardIds: string[];
  verificationStatus: VerificationStatus;
  createdAt: string;
  updatedAt: string;
  publishedAt?: string;
  /** Presentation extensions for the built-in editorial artwork. */
  color: string;
  legend?: string;
  illustration: string;
}

/** Shape of an entry in src/content.json before normalization. */
export interface RawContentCard {
  id: string;
  type: CardType;
  category: string;
  title: string;
  subtitle?: string;
  content: string;
  detail: string;
  url: string;
  source: string;
  author?: string;
  bookTitle?: string;
  color: string;
  tags: string[];
  legend?: string;
  verificationStatus: VerificationStatus;
  relatedCardIds: string[];
  options?: string[];
  correct?: number;
  createdAt?: string;
  updatedAt?: string;
  publishedAt?: string;
  sources?: ContentSource[];
  image?: CardImage;
}

export const CARD_TYPES: CardType[] = [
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
] as const;

export const CARD_COLORS = [
  "peach",
  "blue",
  "green",
  "rose",
  "sand",
  "lavender",
] as const;

export const WORDS_PER_SECOND = 2.5;
export const DEFAULT_CONTENT_DATE = "2026-12-21T00:00:00.000Z";

/** Converts a normalized public card back into the editorial JSON shape for admin editing. */
export function toRawCard(card: ContentCard): RawContentCard {
  const source = card.sources[0];
  return {
    id: card.id,
    type: card.type,
    category: card.category,
    title: card.title,
    ...(card.subtitle ? { subtitle: card.subtitle } : {}),
    content: card.content,
    detail: card.extendedContent,
    url: source?.url ?? "",
    source: source?.title ?? "",
    ...(card.author ? { author: card.author } : {}),
    ...(card.bookTitle ? { bookTitle: card.bookTitle } : {}),
    color: card.color,
    tags: [...card.tags],
    ...(card.legend ? { legend: card.legend } : {}),
    verificationStatus: card.verificationStatus,
    relatedCardIds: [...card.relatedCardIds],
    ...(card.image?.url ? { image: { ...card.image } } : {}),
    ...(card.publishedAt ? { publishedAt: card.publishedAt } : {}),
    ...(card.quiz
      ? {
          options: [...card.quiz.options],
          correct: card.quiz.correctAnswerIndex,
        }
      : {}),
  };
}

export function estimateReadingSeconds(text: string) {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(15, Math.round(words / WORDS_PER_SECOND));
}

export function normalizeCard(raw: RawContentCard): ContentCard {
  const sources: ContentSource[] =
    raw.sources?.length
      ? raw.sources
      : [
          {
            title: raw.source,
            url: raw.url,
            ...(raw.author ? { author: raw.author } : {}),
          },
        ];
  const quiz =
    (raw.type === "quiz" || raw.type === "myth") && raw.options && typeof raw.correct === "number"
      ? {
          question: raw.title,
          options: raw.options,
          correctAnswerIndex: raw.correct,
          explanation: raw.detail,
        }
      : undefined;
  return {
    id: raw.id,
    slug: raw.id,
    type: raw.type,
    category: raw.category,
    tags: raw.tags,
    title: raw.title,
    ...(raw.subtitle ? { subtitle: raw.subtitle } : {}),
    content: raw.content,
    extendedContent: raw.detail,
    image: raw.image ?? {
      url: "",
      alt: `Карточка «${raw.title}»`,
      author: "Редакция «Любопытно»",
      license: "Оригинальная визуальная композиция проекта",
      kind: "original",
    },
    ...(raw.author ? { author: raw.author } : {}),
    ...(raw.bookTitle ? { bookTitle: raw.bookTitle } : {}),
    sources,
    estimatedReadingSeconds: estimateReadingSeconds(raw.content),
    ...(quiz ? { quiz } : {}),
    relatedCardIds: raw.relatedCardIds,
    verificationStatus: raw.verificationStatus,
    createdAt: raw.createdAt ?? raw.publishedAt ?? DEFAULT_CONTENT_DATE,
    updatedAt: raw.updatedAt ?? DEFAULT_CONTENT_DATE,
    ...(raw.publishedAt ? { publishedAt: raw.publishedAt } : {}),
    color: raw.color,
    ...(raw.legend ? { legend: raw.legend } : {}),
    illustration: raw.legend ? "legend" : raw.id,
  };
}
