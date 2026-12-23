/** Local analytics retention and session boundaries. */
export const analyticsConfig = {
  /** Hard cap for stored events; the oldest entries are rotated out. */
  maxEvents: 4000,
  /** Keep only the latest reading-time heartbeats; older seconds are folded. */
  maxReadingTimeEvents: 300,
  /** A hidden tab ends the session after this much inactivity. */
  sessionIdleMs: 30 * 60 * 1000,
} as const;
