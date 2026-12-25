import type { Event } from "./store";
import { reviewConfig } from "./recommendationConfig";

export function dueReview(events: Event[], enabled: boolean, now = Date.now()) {
  if (!enabled) return;
  const views = events.filter((e) => e.name === "card_viewed");
  const lastReview = events.map((e) => e.name).lastIndexOf("review_shown");
  if (
    events
      .slice(lastReview + 1)
      .filter((e) => e.name === "card_viewed").length < reviewConfig.minViewsBetween
  )
    return;
  const reviewed = new Set(
    events.filter((e) => e.name === "review_shown").map((e) => e.id),
  );
  return events.find(
    (e) =>
      e.name === "card_read" &&
      now - e.at >= reviewConfig.minAgeMs &&
      e.id !== views[views.length - 1]?.id &&
      !reviewed.has(e.id),
  )?.id;
}
