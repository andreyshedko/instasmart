import type { CardImage, RawContentCard } from "./content";
import type { FeedSource } from "./feed";
import { isNativeApp, PUBLIC_APP_URL } from "./native";

const API_BASE = (
  import.meta.env.VITE_API_URL ||
  (isNativeApp() ? PUBLIC_APP_URL : "")
).replace(/\/$/, "");
const TOKEN_KEY = "curious.sessionToken";

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export function getToken() {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setToken(token: string | null) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    /* storage is optional */
  }
}

declare global {
  interface Window {
    __CURIOUS_API__?: boolean;
  }
}

declare const __CURIOUS_ON_VERCEL__: boolean;

export function serverEnabled() {
  return (
    Boolean(API_BASE) ||
    (typeof window !== "undefined" && Boolean(window.__CURIOUS_API__)) ||
    (typeof __CURIOUS_ON_VERCEL__ !== "undefined" && Boolean(__CURIOUS_ON_VERCEL__))
  );
}

export function apiConfigured() {
  return serverEnabled();
}

export async function apiRequest<T>(
  path: string,
  options: {
    method?: string;
    body?: unknown;
    auth?: boolean;
    timeoutMs?: number;
  } = {},
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 8000);
  const headers: Record<string, string> = { Accept: "application/json" };
  if (options.body !== undefined) headers["Content-Type"] = "application/json";
  const token = options.auth === false ? null : getToken();
  if (token) headers.Authorization = "Bearer " + token;
  const method = options.method ?? "GET";
  // Уникальный параметр для GET обходит старый кэш service worker'а с /api.
  const requestPath =
    method === "GET"
      ? path + (path.includes("?") ? "&" : "?") + "_t=" + Date.now()
      : path;
  let response: Response;
  try {
    response = await fetch(API_BASE + requestPath, {
      method,
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: controller.signal,
      cache: "no-store",
    });
  } catch {
    throw new ApiError("Сервер недоступен. Проверьте подключение.", 0);
  } finally {
    clearTimeout(timer);
  }
  const contentType = response.headers.get("content-type") || "";
  if (!contentType.includes("application/json")) {
    throw new ApiError("API не настроен или вернул неожиданный ответ.", response.status);
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new ApiError(
      typeof data.error === "string" ? data.error : "Ошибка запроса (" + response.status + ")",
      response.status,
    );
  }
  return data as T;
}

export interface ApiUser {
  id: string;
  email: string;
  role: "user" | "admin";
  name?: string;
  provider?: string;
}

export interface SocialProvider {
  id: string;
  label: string;
}

export function socialStartUrl(provider: string, redirect = "/") {
  return (
    API_BASE +
    "/api/auth/oauth/" +
    encodeURIComponent(provider) +
    "/start?redirect=" +
    encodeURIComponent(redirect)
  );
}

export function githubStartUrl(redirect = "/admin") {
  return (
    API_BASE +
    "/api/auth/github/start?redirect=" +
    encodeURIComponent(redirect)
  );
}

export const api = {
  health: () => apiRequest<{ ok: boolean }>("/api/health", { auth: false, timeoutMs: 3000 }),
  socialProviders: () =>
    apiRequest<{ providers: SocialProvider[]; callbackUrls?: Record<string, string> }>(
      "/api/auth/social/providers",
      { auth: false, timeoutMs: 5000 },
    ),
  githubStatus: () =>
    apiRequest<{ enabled: boolean; callbackUrl?: string }>("/api/auth/github/status", {
      auth: false,
      timeoutMs: 5000,
    }),
  register: (email: string, password: string) =>
    apiRequest<{ token: string; user: ApiUser }>("/api/auth/register", {
      method: "POST",
      body: { email, password },
      auth: false,
    }),
  login: (email: string, password: string) =>
    apiRequest<{ token: string; user: ApiUser }>("/api/auth/login", {
      method: "POST",
      body: { email, password },
      auth: false,
    }),
  logout: () => apiRequest<{ ok: boolean }>("/api/auth/logout", { method: "POST" }),
  deleteAccount: () => apiRequest<{ ok: boolean }>("/api/account", { method: "DELETE" }),
  forgotPassword: (email: string) =>
    apiRequest<{ ok: boolean }>("/api/auth/forgot-password", {
      method: "POST",
      body: { email },
      auth: false,
    }),
  resetPassword: (token: string, password: string) =>
    apiRequest<{ ok: boolean }>("/api/auth/reset-password", {
      method: "POST",
      body: { token, password },
      auth: false,
    }),
  me: () => apiRequest<{ user: ApiUser }>("/api/auth/me"),
  getProfile: () =>
    apiRequest<{ data: Record<string, unknown> | null; revision: number; updatedAt: string | null }>(
      "/api/profile",
    ),
  putProfile: (data: unknown, baseRevision?: number) =>
    apiRequest<{ revision: number; updatedAt: string }>("/api/profile", {
      method: "PUT",
      body: { data, ...(baseRevision !== undefined ? { baseRevision } : {}) },
    }),
  content: () =>
    apiRequest<{ cards: RawContentCard[]; count: number; version: number }>("/api/content", {
      auth: false,
      timeoutMs: 5000,
    }),
  feedSources: () =>
    apiRequest<FeedSource[]>("/api/feed-sources", { auth: false, timeoutMs: 5000 }),
  postError: (payload: {
    message: string;
    stack?: string;
    url?: string;
    context?: Record<string, unknown>;
  }) =>
    apiRequest<{ ok: boolean }>("/api/errors", {
      method: "POST",
      body: { ...payload, url: payload.url ?? location.href },
      timeoutMs: 4000,
    }),
  pushPublicKey: () => apiRequest<{ publicKey: string }>("/api/push/public-key", { auth: false }),
  subscribePush: (subscription: PushSubscriptionJSON) =>
    apiRequest<{ ok: boolean }>("/api/push/subscribe", {
      method: "POST",
      body: { subscription },
    }),
  unsubscribePush: (endpoint: string) =>
    apiRequest<{ ok: boolean }>("/api/push/unsubscribe", {
      method: "POST",
      body: { endpoint },
    }),
  adminIllustration: (card: {
    title: string;
    category: string;
    content?: string;
    detail?: string;
    color?: string;
    legend?: string;
    variant?: number;
    mode?: "auto" | "pick" | "generate";
    excludeUrls?: string[];
  }) =>
    apiRequest<{ image: CardImage }>("/api/admin/illustration", {
      method: "POST",
      body: card,
      timeoutMs: 25_000,
    }),
  adminStats: () =>
    apiRequest<{
      users: number;
      pushSubscriptions: number;
      clientErrors: number;
      cardOverrides: number;
      feedSources: number;
      pendingCards?: number;
      publishedCards: number;
    }>("/api/admin/stats"),
  adminCards: () =>
    apiRequest<
      Array<{
        raw: RawContentCard;
        origin: string;
        deleted: boolean;
        published: boolean;
      }>
    >("/api/admin/cards"),
  adminApproveCard: (id: string) =>
    apiRequest<{ card: RawContentCard }>(
      "/api/admin/cards/" + encodeURIComponent(id) + "/approve",
      { method: "POST" },
    ),
  adminSaveCard: (card: RawContentCard) =>
    apiRequest<{ card: RawContentCard }>("/api/admin/cards/" + encodeURIComponent(card.id), {
      method: "PUT",
      body: card,
    }),
  adminDeleteCard: (id: string) =>
    apiRequest<{ ok: boolean }>("/api/admin/cards/" + encodeURIComponent(id), {
      method: "DELETE",
    }),
  adminRestoreCard: (id: string) =>
    apiRequest<{ ok: boolean }>("/api/admin/cards/" + encodeURIComponent(id) + "/restore", {
      method: "POST",
    }),
  adminSources: () => apiRequest<FeedSource[]>("/api/admin/sources"),
  adminSaveSource: (source: FeedSource) =>
    apiRequest<{ source: FeedSource }>("/api/admin/sources/" + encodeURIComponent(source.id), {
      method: "PUT",
      body: source,
    }),
  adminDeleteSource: (id: string) =>
    apiRequest<{ ok: boolean }>("/api/admin/sources/" + encodeURIComponent(id), {
      method: "DELETE",
    }),
  adminErrors: () =>
    apiRequest<
      Array<{
        id: string;
        message: string;
        stack: string | null;
        url: string | null;
        user_agent: string | null;
        created_at: string;
      }>
    >("/api/admin/errors"),
  adminTestPush: (title?: string, body?: string) =>
    apiRequest<{ sent: number; failed: number; total: number }>("/api/admin/push/test", {
      method: "POST",
      body: { title, body },
    }),
  adminImage: async (url: string) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12_000);
    const token = getToken();
    try {
      const response = await fetch(
        API_BASE + "/api/admin/image?url=" + encodeURIComponent(url),
        {
          headers: token ? { Authorization: "Bearer " + token } : {},
          signal: controller.signal,
        },
      );
      if (!response.ok) throw new ApiError("Не удалось загрузить иллюстрацию", response.status);
      return await response.blob();
    } finally {
      clearTimeout(timer);
    }
  },
  adminIngest: () =>
    apiRequest<{
      added: number;
      pending: number;
      rejected: number;
      skipped: number;
      errors: number;
      activeSources: number;
      totalSources: number;
      auto?: {
        added: number;
        pending: number;
        rejected: number;
        skipped: number;
        error?: string;
      };
    }>("/api/admin/ingest", { method: "POST" }),
};
