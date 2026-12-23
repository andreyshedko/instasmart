/**
 * Tunable feed configuration. Kept separate from the algorithm so product
 * experiments do not require touching the recommendation logic.
 */
export const recommendationWeights = {
  saved: 5,
  shared: 5,
  liked: 3,
  expanded: 3,
  source: 2,
  read: 2,
  skipped: -1,
  hidden: -5,
  topicSelected: 2,
} as const;

/** Personal feed mix: 60% interests, 25% adjacent/new topics, 15% surprise. */
export const feedMix = {
  interests: 0.6,
  adjacent: 0.25,
  surprise: 0.15,
} as const;

export const reviewConfig = {
  minAgeMs: 24 * 60 * 60 * 1000,
  minViewsBetween: 20,
} as const;
