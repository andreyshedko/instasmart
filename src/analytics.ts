import { catalog } from "./catalog";
import type { Event } from "./store";

export interface AnalyticsProvider {
  track(name: string, id: string, seconds?: number): void;
}

function localDay(at: number) {
  const d = new Date(at);
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000;
}

export function readingStats(
  events: Event[],
  now = Date.now(),
  archivedSeconds = 0,
) {
  const today = localDay(now);
  const week = Array.from({ length: 7 }, (_, i) => ({
    day: today - 6 + i,
    reads: 0,
  }));
  const viewed = new Set<string>(),
    read = new Set<string>(),
    categories = new Map<string, number>(),
    days = new Set<number>();
  let views = 0,
    reads = 0,
    saves = 0,
    shares = 0,
    sessions = 0,
    seconds = Math.max(0, archivedSeconds),
    sessionSeconds = 0,
    endedSessions = 0;
  for (const event of events) {
    const day = localDay(event.at);
    if (event.name === "session_started") {
      days.add(day);
      sessions++;
    }
    if (event.name === "session_ended") {
      sessionSeconds += event.seconds ?? 0;
      endedSessions++;
    }
    if (event.name === "active_second") seconds++;
    if (event.name === "reading_time") seconds += event.seconds ?? 0;
    if (event.name === "card_saved") saves++;
    if (event.name === "card_shared") shares++;
    if (event.name === "card_read") {
      read.add(event.id);
      reads++;
      const bucket = week[day - (today - 6)];
      if (bucket) bucket.reads++;
    }
    if (event.name === "card_viewed") {
      viewed.add(event.id);
      views++;
      const category = catalog.byId(event.id)?.category;
      if (category)
        categories.set(category, (categories.get(category) ?? 0) + 1);
    }
  }
  const first = days.size ? Math.min(...days) : null;
  return {
    views,
    reads,
    saves,
    shares,
    sessions,
    seconds,
    uniqueRead: read.size,
    uniqueViews: viewed.size,
    week,
    categories: [...categories].sort((a, b) => b[1] - a[1]),
    averageSessionSeconds: endedSessions
      ? Math.round(sessionSeconds / endedSessions)
      : null,
    retention: [1, 7, 30].map((offset) => {
      const day = first === null ? null : first + offset;
      return {
        offset,
        day,
        ready: day !== null && today >= day,
        value: day === null || today < day ? null : days.has(day),
      };
    }),
  };
}
