import { create } from "zustand";
import { openDB } from "idb";
import type { AnalyticsProvider } from "./analytics";
import { readCollections, type Collection } from "./collectionData";
import { catalog, cards } from "./catalog";
import { recommendationWeights } from "./recommendationConfig";
import { analyticsConfig } from "./analyticsConfig";

export const weights = recommendationWeights;

export type Event = { name: string; id: string; at: number; seconds?: number };
export type State = {
  collections: Collection[];
  preferred: string[];
  resetAt: number;
  saved: string[];
  liked: string[];
  seen: string[];
  hidden: string[];
  events: Event[];
  archivedSeconds: number;
  theme: string;
  size: number;
  repeats: boolean;
  index: number;
  ready: boolean;
  act: (name: string, id: string, seconds?: number) => void;
  set: (p: Partial<State>) => void;
};
export type StoredProfile = Omit<State, "act" | "set" | "ready"> & {
  lastCard?: string;
};

const actionCollections: Record<
  string,
  "saved" | "liked" | "seen" | "hidden"
> = {
  card_saved: "saved",
  card_liked: "liked",
  card_viewed: "seen",
  hidden: "hidden",
};

type ActionState = Pick<
  State,
  "saved" | "liked" | "seen" | "hidden" | "events"
> & { archivedSeconds?: number };

/** Caps event storage, folding dropped reading-time heartbeats into summary seconds. */
export function trimEvents(events: Event[], archivedSeconds: number) {
  let archived = archivedSeconds;
  let reading = 0;
  for (const event of events) if (event.name === "reading_time") reading++;
  if (reading > analyticsConfig.maxReadingTimeEvents) {
    let toDrop = reading - analyticsConfig.maxReadingTimeEvents;
    events = events.filter((event) => {
      if (event.name === "reading_time" && toDrop > 0) {
        toDrop--;
        archived += event.seconds ?? 0;
        return false;
      }
      return true;
    });
  }
  if (events.length > analyticsConfig.maxEvents) {
    const overflow = events.length - analyticsConfig.maxEvents;
    for (const event of events.slice(0, overflow))
      if (event.name === "reading_time") archived += event.seconds ?? 0;
    events = events.slice(overflow);
  }
  return { events, archivedSeconds: archived };
}

/** Pure action reducer: toggles collections and appends an analytics event. */
export function actionPatch(
  state: ActionState,
  name: string,
  id: string,
  seconds: number | undefined,
  now: number,
): Partial<ActionState> {
  const key = actionCollections[name];
  const patch: Partial<ActionState> = {};
  let eventName = name;
  if (key) {
    const present = state[key].includes(id);
    if (!present) patch[key] = [...state[key], id];
    else if (key === "saved" || key === "liked") {
      patch[key] = state[key].filter((value) => value !== id);
      eventName = key === "saved" ? "card_unsaved" : "card_unliked";
    }
  }
  const previousArchive = state.archivedSeconds ?? 0;
  const trimmed = trimEvents(
    [
      ...state.events,
      { name: eventName, id, at: now, ...(seconds ? { seconds } : {}) },
    ],
    previousArchive,
  );
  patch.events = trimmed.events;
  if (trimmed.archivedSeconds !== previousArchive)
    patch.archivedSeconds = trimmed.archivedSeconds;
  return patch;
}

/** Serializable profile snapshot for IndexedDB or a future sync backend. */
export function profileSnapshot(state: State): StoredProfile {
  const { act, set, ready, ...snapshot } = state;
  void act;
  void set;
  void ready;
  return { ...snapshot, lastCard: cards[state.index]?.id };
}

export function resolveStartIndex(
  snapshot: Pick<StoredProfile, "index" | "lastCard"> | undefined,
  linkedId?: string,
) {
  const requested =
    catalog.byId(linkedId ?? "") ?? catalog.byId(snapshot?.lastCard ?? "");
  return requested
    ? cards.indexOf(requested)
    : Math.max(0, Math.min(snapshot?.index ?? 0, cards.length - 1));
}

const db =
  typeof indexedDB === "undefined"
    ? null
    : openDB("curious", 1, {
        upgrade(db) {
          db.createObjectStore("state");
        },
      });
// Read the display preference synchronously so the first frame uses the chosen size.
const sizeKey = "curious.textSize";
function readTextSize(): number | undefined {
  try {
    const value = Number(localStorage.getItem(sizeKey));
    return value >= 0.9 && value <= 2 ? value : undefined;
  } catch {
    return undefined;
  }
}
// A reload can interrupt IndexedDB between bookmarking a card and filing it.
const libraryKey = "curious.library";
const profileKey = "curious.profile";
function readProfileMirror(): StoredProfile | undefined {
  try {
    const data = JSON.parse(localStorage.getItem(profileKey) ?? "null");
    if (data && typeof data === "object" && !Array.isArray(data))
      return data as StoredProfile;
  } catch {
    /* IndexedDB remains the primary source. */
  }
  return undefined;
}
function readLibrary():
  | Pick<State, "collections" | "saved">
  | undefined {
  try {
    const data = JSON.parse(localStorage.getItem(libraryKey) ?? "null");
    if (Array.isArray(data?.collections) && Array.isArray(data?.saved))
      return { collections: data.collections, saved: data.saved };
  } catch {
    /* Use the IndexedDB copy when local storage is unavailable. */
  }
}
export const useStore = create<State>((set, get) => ({
  collections: [],
  preferred: [],
  resetAt: 0,
  saved: [],
  liked: [],
  seen: [],
  hidden: [],
  events: [],
  archivedSeconds: 0,
  theme: "system",
  size: readTextSize() ?? 1,
  repeats: true,
  index: 0,
  ready: false,
  set,
  act(name, id, seconds) {
    set(actionPatch(get(), name, id, seconds, Date.now()));
  },
}));
export const localAnalytics: AnalyticsProvider = {
  track: (name, id, seconds) => useStore.getState().act(name, id, seconds),
};
const syncedKeys = [
  "collections",
  "preferred",
  "resetAt",
  "saved",
  "liked",
  "seen",
  "hidden",
  "events",
  "archivedSeconds",
  "theme",
  "size",
  "repeats",
] as const;
let applyingRemote = false;
const syncChannel =
  typeof window !== "undefined" && typeof BroadcastChannel !== "undefined"
    ? new BroadcastChannel("curious-sync")
    : null;
if (syncChannel) {
  syncChannel.onmessage = (event: MessageEvent) => {
    const patch = event.data?.patch as Partial<State> | undefined;
    if (event.data?.type !== "profile" || !patch) return;
    applyingRemote = true;
    useStore.setState(patch);
    applyingRemote = false;
  };
}
useStore.subscribe((state, previous) => {
  if (applyingRemote) return;
  if (state.size !== previous.size) {
    try {
      localStorage.setItem(sizeKey, String(state.size));
    } catch {
      /* IndexedDB is the fallback. */
    }
  }
  if (state.ready && syncChannel) {
    const patch: Record<string, unknown> = {};
    for (const key of syncedKeys)
      if (state[key] !== previous[key]) patch[key] = state[key];
    if (Object.keys(patch).length)
      syncChannel.postMessage({ type: "profile", patch });
  }
  if (!state.ready || !db) return;
  if (state.collections !== previous.collections || state.saved !== previous.saved) {
    try {
      localStorage.setItem(
        libraryKey,
        JSON.stringify({ collections: state.collections, saved: state.saved }),
      );
    } catch {
      /* IndexedDB is the fallback when the synchronous write fails. */
    }
  }
  try {
    localStorage.setItem(profileKey, JSON.stringify(profileSnapshot(state)));
  } catch {
    /* IndexedDB is the fallback when local storage is full. */
  }
  void db
    .then((d) => d.put("state", profileSnapshot(state), "profile"))
    .catch(() => {});
});
if (db) {
  void db
    .then((d) => d.get("state", "profile"))
    .then((snapshot: StoredProfile | undefined) => {
      const mirror = readProfileMirror();
      const source = mirror ?? snapshot;
      const linked = location.pathname.match(/^\/card\/([^/]+)/)?.[1];
      const index = resolveStartIndex(source, linked);
      useStore.setState({
        ...snapshot,
        ...source,
        size: readTextSize() ?? source?.size ?? 1,
        archivedSeconds: source?.archivedSeconds ?? 0,
        collections: source?.collections ?? readCollections(),
        ...readLibrary(),
        index,
        ready: true,
      });
    })
    .catch(() => useStore.setState({ ready: true }));
}
export function rank<T extends { id: string; category: string }>(
  cards: readonly T[],
  seen: string[],
  hidden: string[],
) {
  return cards
    .filter((c) => !hidden.includes(c.id))
    .sort((a, b) => Number(seen.includes(a.id)) - Number(seen.includes(b.id)));
}
