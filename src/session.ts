import { analyticsConfig } from "./analyticsConfig";

type Track = (name: string, id: string, seconds?: number) => void;

/**
 * Tracks sessions with an inactivity boundary: a tab hidden for longer than
 * sessionIdleMs ends the session; a shorter background pause resumes it.
 * The session_ended event carries the active duration in seconds.
 */
export function createSessionTracker(
  track: Track,
  idleMs: number = analyticsConfig.sessionIdleMs,
) {
  let startedAt: number | null = null;
  let hiddenAt: number | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const end = () => {
    if (startedAt === null) return;
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    const until = hiddenAt ?? Date.now();
    const seconds = Math.max(1, Math.round((until - startedAt) / 1000));
    startedAt = null;
    hiddenAt = null;
    track("session_ended", "", seconds);
  };

  const start = () => {
    if (startedAt !== null) return;
    startedAt = Date.now();
    hiddenAt = null;
    track("session_started", "");
  };

  return {
    start,
    end,
    onVisibility(hidden: boolean) {
      if (hidden) {
        hiddenAt = Date.now();
        if (timer !== undefined) clearTimeout(timer);
        timer = setTimeout(() => {
          if (hiddenAt !== null) end();
        }, idleMs);
      } else {
        if (timer !== undefined) clearTimeout(timer);
        timer = undefined;
        hiddenAt = null;
        if (startedAt === null) start();
      }
    },
  };
}
