export const CARD_TYPES: string[];
export const CATEGORIES: string[];
export const COLORS: string[];
export const VERIFICATION_STATUSES: string[];
export function readingSeconds(content: string): number;
export function validateContent(cards: unknown): {
  total: number;
  published: number;
  categories: number;
  types: number;
};
