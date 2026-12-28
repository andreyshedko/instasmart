import { createHash } from "node:crypto";

/** Соцсети для входа обычных пользователей. GitHub остаётся только для админки. */
export const SOCIAL_PROVIDERS = [
  {
    id: "yandex",
    label: "Яндекс ID",
    envPrefix: "YANDEX",
    authorizeUrl: "https://oauth.yandex.ru/authorize",
    tokenUrl: "https://oauth.yandex.ru/token",
    userInfoUrl: "https://login.yandex.ru/info?format=json",
  },
  {
    id: "vk",
    label: "ВКонтакте",
    envPrefix: "VK",
    authorizeUrl: "https://id.vk.ru/authorize",
    tokenUrl: "https://id.vk.ru/oauth2/auth",
    userInfoUrl: "https://id.vk.ru/oauth2/user_info",
  },
  {
    id: "google",
    label: "Google",
    envPrefix: "GOOGLE",
    authorizeUrl: "https://accounts.google.com/o/oauth2/v2/auth",
    tokenUrl: "https://oauth2.googleapis.com/token",
    userInfoUrl: "https://openidconnect.googleapis.com/v1/userinfo",
  },
];

function cleanEnv(value) {
  const trimmed = String(value ?? "").trim();
  return /^your_/i.test(trimmed) ? "" : trimmed;
}

export function socialConfig(providerId, appOrigin) {
  const provider = SOCIAL_PROVIDERS.find((item) => item.id === providerId);
  if (!provider) return null;
  const clientId = cleanEnv(process.env[provider.envPrefix + "_CLIENT_ID"]);
  const clientSecret = cleanEnv(process.env[provider.envPrefix + "_CLIENT_SECRET"]);
  const serviceToken = cleanEnv(process.env[provider.envPrefix + "_SERVICE_TOKEN"]);
  const callbackUrl =
    cleanEnv(process.env[provider.envPrefix + "_CALLBACK_URL"]) ||
    appOrigin + "/api/auth/oauth/" + provider.id + "/callback";
  return {
    ...provider,
    clientId,
    clientSecret,
    serviceToken,
    callbackUrl,
    enabled: Boolean(clientId && clientSecret),
  };
}

export function pkceChallenge(verifier) {
  return createHash("sha256").update(verifier).digest("base64url");
}

export function socialAuthorizeUrl(cfg, { state, redirectUri, codeChallenge }) {
  const url = new URL(cfg.authorizeUrl);
  url.searchParams.set("client_id", cfg.clientId);
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("state", state);
  if (cfg.id === "google") {
    url.searchParams.set("scope", "openid email profile");
    url.searchParams.set("prompt", "select_account");
  } else if (cfg.id === "vk") {
    url.searchParams.set("scope", "email");
    url.searchParams.set("code_challenge", codeChallenge);
    url.searchParams.set("code_challenge_method", "S256");
  }
  return url.toString();
}

async function readJson(response, label) {
  if (!response.ok) {
    const text = await response.text().catch(() => "");
    throw new Error(`${label}: HTTP ${response.status}${text ? " " + text.slice(0, 120) : ""}`);
  }
  return response.json();
}

function normalizeEmail(value) {
  const email = String(value ?? "").trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254 ? email : "";
}

export async function exchangeSocialCode(
  cfg,
  { code, codeVerifier, deviceId, state, redirectUri, fetchImpl = globalThis.fetch },
) {
  if (cfg.id === "google") {
    const tokenResponse = await fetchImpl(cfg.tokenUrl, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        client_id: cfg.clientId,
        client_secret: cfg.clientSecret,
        redirect_uri: redirectUri,
      }).toString(),
    });
    const tokenData = await readJson(tokenResponse, "Google token");
    if (!tokenData.access_token) throw new Error("Google: нет access_token");
    const infoResponse = await fetchImpl(cfg.userInfoUrl, {
      headers: { Authorization: "Bearer " + tokenData.access_token, Accept: "application/json" },
    });
    const info = await readJson(infoResponse, "Google userinfo");
    const subject = String(info.sub ?? "");
    if (!subject) throw new Error("Google: нет идентификатора пользователя");
    return {
      subject,
      email: normalizeEmail(info.email),
      emailVerified: info.email_verified !== false,
      name: String(info.name ?? "").slice(0, 120),
      avatar: typeof info.picture === "string" ? info.picture : "",
    };
  }

  if (cfg.id === "yandex") {
    const tokenResponse = await fetchImpl(cfg.tokenUrl, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        client_id: cfg.clientId,
        client_secret: cfg.clientSecret,
        redirect_uri: redirectUri,
      }).toString(),
    });
    const tokenData = await readJson(tokenResponse, "Яндекс token");
    if (!tokenData.access_token) throw new Error("Яндекс: нет access_token");
    const infoResponse = await fetchImpl(cfg.userInfoUrl, {
      headers: {
        Authorization: "OAuth " + tokenData.access_token,
        Accept: "application/json",
      },
    });
    const info = await readJson(infoResponse, "Яндекс userinfo");
    const subject = String(info.id ?? "");
    if (!subject) throw new Error("Яндекс: нет идентификатора пользователя");
    const email = normalizeEmail(
      info.default_email ?? (Array.isArray(info.emails) ? info.emails[0] : ""),
    );
    const avatar =
      info.is_avatar_empty === false && info.default_avatar_id
        ? "https://avatars.yandex.net/get-yapic/" + info.default_avatar_id + "/islands-200"
        : "";
    return {
      subject,
      email,
      emailVerified: Boolean(email),
      name: String(info.real_name ?? info.display_name ?? info.login ?? "").slice(0, 120),
      avatar,
    };
  }

  if (cfg.id === "vk") {
    const tokenResponse = await fetchImpl(cfg.tokenUrl, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        code_verifier: codeVerifier || "",
        redirect_uri: redirectUri,
        client_id: cfg.clientId,
        device_id: deviceId || "",
        ...(state ? { state } : {}),
        ...(cfg.serviceToken ? { service_token: cfg.serviceToken } : {}),
      }).toString(),
    });
    const tokenData = await readJson(tokenResponse, "VK ID token");
    if (!tokenData.access_token) throw new Error("VK ID: нет access_token");
    const infoResponse = await fetchImpl(cfg.userInfoUrl, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body: new URLSearchParams({
        client_id: cfg.clientId,
        access_token: tokenData.access_token,
      }).toString(),
    });
    const infoData = await readJson(infoResponse, "VK ID userinfo");
    const info = infoData?.user ?? infoData ?? {};
    const subject = String(info.user_id ?? tokenData.user_id ?? "");
    if (!subject) throw new Error("VK ID: нет идентификатора пользователя");
    const name = [info.first_name, info.last_name].filter(Boolean).join(" ").trim();
    return {
      subject,
      email: normalizeEmail(info.email),
      emailVerified: Boolean(normalizeEmail(info.email)),
      name: name.slice(0, 120),
      avatar: typeof info.avatar === "string" ? info.avatar : "",
    };
  }

  throw new Error("Неизвестный провайдер входа");
}
