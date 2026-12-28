import { api, getToken, setToken, type ApiUser } from "./api";
import { analyticsConfig } from "./analyticsConfig";
import { useStore, profileSnapshot, type State, type Event } from "./store";
import { cards } from "./catalog";
import type { Collection } from "./collectionData";

const AUTH_EVENT = "curious-auth";
const routineEvents = new Set([
  "reading_time",
  "session_started",
  "session_ended",
  "review_shown",
]);
const cardIds = new Set(cards.map((card) => card.id));

const providerLabels: Record<string, string> = {
  yandex: "Яндекс ID",
  vk: "ВКонтакте",
  google: "Google",
};

let oauthNotice = "";
let oauthSyncPending = false;

export function getOAuthNotice() {
  return oauthNotice;
}

export function clearOAuthNotice() {
  oauthNotice = "";
}

export function takeOAuthSync() {
  const pending = oauthSyncPending;
  oauthSyncPending = false;
  return pending;
}

/** Забирает токен из адреса после возврата от соцсети и очищает URL. */
export function consumeOAuthCallback() {
  if (typeof window === "undefined") return;
  const params = new URLSearchParams(location.search);
  const result = params.get("oauth");
  if (!result) return;
  const provider = params.get("provider") || "";
  const label = providerLabels[provider] || "соцсеть";
  const hashMatch = /(?:^|[#&])token=([^&]+)/.exec(location.hash);
  if (result === "success" && hashMatch) {
    setToken(decodeURIComponent(hashMatch[1]));
    oauthNotice = "Вы вошли через " + label + ".";
    oauthSyncPending = true;
  } else if (result === "admin") {
    oauthNotice = "Аккаунт администратора входит только через GitHub.";
  } else if (result === "unavailable") {
    oauthNotice = "Вход через " + label + " пока не настроен.";
  } else {
    oauthNotice = "Не удалось войти через " + label + ". Попробуйте ещё раз.";
  }
  params.delete("oauth");
  params.delete("provider");
  history.replaceState(
    null,
    "",
    location.pathname + (params.toString() ? "?" + params.toString() : ""),
  );
  notifyAuthChange();
}

export function notifyAuthChange() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(AUTH_EVENT));
}

export function onAuthChange(listener: () => void) {
  window.addEventListener(AUTH_EVENT, listener);
  return () => window.removeEventListener(AUTH_EVENT, listener);
}

let syncing = false;
let lastRevision = 0;
let lastSyncAt: number | null = null;
let lastSyncError = "";

export function getSyncInfo() {
  return { syncing, lastSyncAt, lastSyncError };
}

function stringList(value: unknown, allowed?: Set<string>) {
  if (!Array.isArray(value)) return [];
  const result: string[] = [];
  for (const item of value) {
    if (typeof item !== "string" || !item.trim()) continue;
    if (allowed && !allowed.has(item)) continue;
    if (!result.includes(item)) result.push(item);
  }
  return result;
}

function sanitizeCollections(value: unknown): Collection[] {
  if (!Array.isArray(value)) return [];
  const result: Collection[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const source = item as Record<string, unknown>;
    const name = typeof source.name === "string" ? source.name.trim().slice(0, 70) : "";
    if (!name || result.some((collection) => collection.name === name)) continue;
    result.push({ name, ids: stringList(source.ids, cardIds) });
  }
  return result;
}

function sanitizeEvents(value: unknown): Event[] {
  if (!Array.isArray(value)) return [];
  const result: Event[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const event = item as Record<string, unknown>;
    if (typeof event.name !== "string" || typeof event.id !== "string") continue;
    if (typeof event.at !== "number" || !Number.isFinite(event.at)) continue;
    result.push({
      name: event.name,
      id: event.id,
      at: event.at,
      ...(typeof event.seconds === "number" ? { seconds: event.seconds } : {}),
    });
  }
  return result;
}

export function sanitizeProfilePatch(
  raw: unknown,
): Partial<State> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const source = raw as Record<string, unknown>;
  const patch: Partial<State> = {};
  if (Array.isArray(source.saved)) patch.saved = stringList(source.saved, cardIds);
  if (Array.isArray(source.liked)) patch.liked = stringList(source.liked, cardIds);
  if (Array.isArray(source.seen)) patch.seen = stringList(source.seen, cardIds);
  if (Array.isArray(source.hidden)) patch.hidden = stringList(source.hidden, cardIds);
  if (Array.isArray(source.preferred))
    patch.preferred = stringList(source.preferred);
  if (Array.isArray(source.collections))
    patch.collections = sanitizeCollections(source.collections);
  if (Array.isArray(source.events)) patch.events = sanitizeEvents(source.events);
  if (["light", "dark", "system"].includes(String(source.theme)))
    patch.theme = String(source.theme);
  if (typeof source.size === "number" && Number.isFinite(source.size))
    patch.size = Math.min(2, Math.max(0.9, Math.round(source.size * 10) / 10));
  if (typeof source.repeats === "boolean") patch.repeats = source.repeats;
  if (typeof source.resetAt === "number" && Number.isFinite(source.resetAt))
    patch.resetAt = Math.max(0, source.resetAt);
  if (typeof source.archivedSeconds === "number" && Number.isFinite(source.archivedSeconds))
    patch.archivedSeconds = Math.max(0, Math.floor(source.archivedSeconds));
  if (typeof source.index === "number" && Number.isFinite(source.index))
    patch.index = Math.max(0, Math.min(cards.length - 1, Math.floor(source.index)));
  return patch;
}

/** Merges local and remote profiles without losing saves/collections/history. */
export function mergeProfiles(
  local: Partial<State>,
  remote: Record<string, unknown> | null,
): Partial<State> {
  const remotePatch = sanitizeProfilePatch(remote ?? {});
  const localPatch = sanitizeProfilePatch(local);
  if (!remote) return localPatch;
  if (!Object.keys(remotePatch).length) return localPatch;
  const union = (a: string[] = [], b: string[] = []) => [...new Set([...a, ...b])];
  const localHasData = Boolean(
    localPatch.saved?.length ||
      localPatch.liked?.length ||
      localPatch.events?.length ||
      localPatch.collections?.length,
  );
  const collectionMap = new Map<string, Set<string>>();
  for (const collection of [
    ...(remotePatch.collections ?? []),
    ...(localPatch.collections ?? []),
  ]) {
    const ids = collectionMap.get(collection.name) ?? new Set<string>();
    for (const id of collection.ids) ids.add(id);
    collectionMap.set(collection.name, ids);
  }
  const eventsByKey = new Map<string, Event>();
  for (const event of [...(remotePatch.events ?? []), ...(localPatch.events ?? [])])
    eventsByKey.set(
      [event.name, event.id, event.at, event.seconds ?? ""].join("|"),
      event,
    );
  const events = [...eventsByKey.values()]
    .sort((a, b) => a.at - b.at)
    .slice(-analyticsConfig.maxEvents);
  const settingsSource = localHasData ? localPatch : remotePatch;
  return {
    ...remotePatch,
    ...localPatch,
    saved: union(localPatch.saved, remotePatch.saved),
    liked: union(localPatch.liked, remotePatch.liked),
    seen: union(localPatch.seen, remotePatch.seen),
    hidden: union(localPatch.hidden, remotePatch.hidden),
    preferred: union(localPatch.preferred, remotePatch.preferred),
    collections: [...collectionMap.entries()].map(([name, ids]) => ({
      name,
      ids: [...ids],
    })),
    events,
    theme: settingsSource.theme ?? remotePatch.theme ?? localPatch.theme ?? "system",
    size: settingsSource.size ?? remotePatch.size ?? localPatch.size ?? 1,
    repeats:
      settingsSource.repeats ?? remotePatch.repeats ?? localPatch.repeats ?? true,
    resetAt: Math.max(localPatch.resetAt ?? 0, remotePatch.resetAt ?? 0),
    archivedSeconds: Math.max(
      localPatch.archivedSeconds ?? 0,
      remotePatch.archivedSeconds ?? 0,
    ),
    index: settingsSource.index ?? remotePatch.index ?? localPatch.index ?? 0,
  };
}

export async function currentUser(): Promise<ApiUser | null> {
  if (!getToken()) return null;
  try {
    const result = await api.me();
    return result.user;
  } catch (error) {
    if (error && typeof error === "object" && "status" in error && error.status === 401)
      setToken(null);
    return null;
  }
}

export async function registerUser(email: string, password: string) {
  const result = await api.register(email, password);
  setToken(result.token);
  await syncProfileNow();
  notifyAuthChange();
  return result.user;
}

export async function loginUser(email: string, password: string) {
  const result = await api.login(email, password);
  setToken(result.token);
  await syncProfileNow();
  notifyAuthChange();
  return result.user;
}

export async function deleteAccount() {
  await api.deleteAccount();
  setToken(null);
  lastSyncAt = null;
  lastRevision = 0;
  notifyAuthChange();
}

export async function logoutUser() {
  try {
    await api.logout();
  } catch {
    /* local logout still works offline */
  }
  setToken(null);
  lastSyncAt = null;
  lastRevision = 0;
  notifyAuthChange();
}

export async function syncProfileNow() {
  if (!getToken() || syncing) return null;
  syncing = true;
  lastSyncError = "";
  try {
    const remote = await api.getProfile();
    const merged = mergeProfiles(profileSnapshot(useStore.getState()), remote.data);
    useStore.setState(merged);
    const result = await api.putProfile(
      profileSnapshot(useStore.getState()),
      remote.revision,
    );
    lastRevision = result.revision;
    lastSyncAt = Date.now();
    return { revision: result.revision, hadRemote: Boolean(remote.data) };
  } catch (error) {
    lastSyncError = error instanceof Error ? error.message : "Ошибка синхронизации";
    throw error;
  } finally {
    syncing = false;
    notifyAuthChange();
  }
}

async function pushLatest() {
  if (!getToken() || syncing) return;
  syncing = true;
  lastSyncError = "";
  try {
    const result = await api.putProfile(
      profileSnapshot(useStore.getState()),
      lastRevision,
    );
    lastRevision = result.revision;
    lastSyncAt = Date.now();
  } catch (error) {
    lastSyncError = error instanceof Error ? error.message : "Ошибка синхронизации";
    const status =
      error && typeof error === "object" && "status" in error
        ? Number(error.status)
        : 0;
    if (status === 409) {
      // Another device updated the profile: merge server changes and retry.
      syncing = false;
      try {
        await syncProfileNow();
      } catch {
        /* error already recorded */
      }
      return;
    }
  } finally {
    syncing = false;
    notifyAuthChange();
  }
}

const autoKeys = [
  "collections",
  "preferred",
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

let started = false;
export function startCloudAutoSync() {
  if (started) return;
  started = true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  useStore.subscribe((state, previous) => {
    if (!getToken() || syncing) return;
    const changed: string[] = [];
    for (const key of autoKeys) if (state[key] !== previous[key]) changed.push(key);
    if (!changed.length) return;
    if (changed.length === 1 && changed[0] === "events") {
      const last = state.events[state.events.length - 1];
      if (last && routineEvents.has(last.name)) return;
    }
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => void pushLatest(), 2500);
  });
  window.addEventListener("online", () => {
    if (getToken()) void syncProfileNow().catch(() => {});
  });
}
