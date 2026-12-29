import express from "express";
import * as webpush from "web-push";
import baseCards from "../src/content.json" with { type: "json" };
import usedFeedSources from "../src/usedFeedSources.json" with { type: "json" };
import { readFile, stat } from "node:fs/promises";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { createPool, initDb } from "./db.mjs";
import {
  createSession,
  createToken,
  hashPassword,
  hashToken,
  optionalAuth,
  requireAuth,
  verifyPassword,
} from "./auth.mjs";
import { CATEGORIES, normalizeSource, validateCard } from "./validate.mjs";
import { renderSharePng } from "./share.mjs";
import { findIllustration } from "./illustration.mjs";
import { ingestSources } from "./ingest.mjs";
import { generateAutoCards } from "./autogen.mjs";
import { generateReferenceCards } from "./reference.mjs";
import { looksRussian } from "./translate.mjs";
import {
  SOCIAL_PROVIDERS,
  exchangeSocialCode,
  pkceChallenge,
  socialAuthorizeUrl,
  socialConfig,
} from "./social.mjs";

const rootDir = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const distDir = path.join(rootDir, "dist");
const baseIds = new Set(baseCards.map((card) => card.id));

function normalizeEmail(value) {
  return String(value ?? "").trim().toLowerCase();
}

function validEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254;
}

export async function ensureUsedSources(pool) {
  for (const source of usedFeedSources) {
    await pool.query(
      "INSERT INTO feed_sources (id, data) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING",
      [source.id, source],
    );
  }
  return usedFeedSources.length;
}

export async function ensureVapid(pool) {
  const readSetting = async (key) => {
    const result = await pool.query("SELECT value FROM settings WHERE key = $1", [key]);
    return result.rows[0]?.value ?? null;
  };
  let publicKey = process.env.VAPID_PUBLIC_KEY || (await readSetting("vapid_public"));
  let privateKey = process.env.VAPID_PRIVATE_KEY || (await readSetting("vapid_private"));
  if (!publicKey || !privateKey) {
    const generated = webpush.generateVAPIDKeys();
    publicKey = generated.publicKey;
    privateKey = generated.privateKey;
    for (const [key, value] of [["vapid_public", publicKey], ["vapid_private", privateKey]]) {
      await pool.query(
        "INSERT INTO settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value",
        [key, value],
      );
    }
  }
  const subject = process.env.VAPID_SUBJECT || "mailto:admin@umlenta.app";
  webpush.setVapidDetails(subject, publicKey, privateKey);
  return { publicKey, privateKey, subject };
}

export function createApp({ pool, vapid, githubFetch, socialFetch, illustrationFetch, mailer, sourceFetch, autoFetch, imageProxyFetch }) {
  const app = express();
  async function sendAppHtml(res, file) {
    try {
      let html = await readFile(file, "utf8");
      html = html.replace("</head>", '<script>window.__CURIOUS_API__=true</script></head>');
      res.type("html").send(html);
    } catch {
      res.status(404).send("Not found");
    }
  }
  app.disable("x-powered-by");
  app.set("trust proxy", 1);
  app.use(express.json({ limit: "2mb" }));
  function allowedOrigin(origin) {
    if (!origin) return null;
    const configured = (process.env.ALLOWED_ORIGINS || "")
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);
    const appOrigin = process.env.APP_URL ? new URL(process.env.APP_URL).origin : "";
    const allowed = new Set([
      ...configured,
      appOrigin,
      "capacitor://localhost",
      "https://localhost",
      "http://localhost:5173",
      "http://127.0.0.1:5173",
      "http://localhost:4173",
      "http://127.0.0.1:4173",
    ]);
    try {
      const parsed = new URL(origin);
      if (["localhost", "127.0.0.1"].includes(parsed.hostname)) return origin;
    } catch {
      return null;
    }
    return allowed.has(origin) ? origin : null;
  }
  app.use((req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    if (req.path.startsWith("/api/")) res.setHeader("Cache-Control", "no-store");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; font-src 'self'; connect-src 'self' https:; media-src 'self' https:; worker-src 'self' blob:; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
    );
    const origin = allowedOrigin(req.headers.origin);
    if (origin) {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Vary", "Origin");
      res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
      res.setHeader("Access-Control-Allow-Methods", "GET,POST,PUT,DELETE,OPTIONS");
    }
    if (req.method === "OPTIONS") return res.sendStatus(origin ? 204 : 403);
    next();
  });

  const auth = requireAuth(pool);
  const admin = requireAuth(pool, "admin");
  const ghFetch = githubFetch ?? globalThis.fetch.bind(globalThis);
  const socialReqFetch = socialFetch ?? globalThis.fetch.bind(globalThis);
  function appOrigin(req) {
    return (process.env.APP_URL || `${req.protocol}://${req.get("host")}`).replace(/\/$/, "");
  }
  function githubConfig() {
    const rawClientId = (process.env.GITHUB_CLIENT_ID || "").trim();
    const rawSecret = (process.env.GITHUB_CLIENT_SECRET || "").trim();
    const clientId = /^your_/i.test(rawClientId) ? "" : rawClientId;
    const clientSecret = /^your_/i.test(rawSecret) ? "" : rawSecret;
    return {
      clientId,
      clientSecret,
      allowed: (process.env.ADMIN_GITHUB_LOGINS || process.env.GITHUB_ADMIN_USERS || "")
        .split(",")
        .map((login) => login.trim().toLowerCase())
        .filter(Boolean),
      authorizeUrl: process.env.GITHUB_AUTHORIZE_URL || "https://github.com/login/oauth/authorize",
      tokenUrl: process.env.GITHUB_TOKEN_URL || "https://github.com/login/oauth/access_token",
      apiBase: (process.env.GITHUB_API_BASE || "https://api.github.com").replace(/\/$/, ""),
    };
  }

  async function mergedCards() {
    const [deletedRows, cardRows] = await Promise.all([
      pool.query("SELECT id FROM deleted_cards"),
      pool.query("SELECT id, data, updated_at FROM cards"),
    ]);
    const deleted = new Set(deletedRows.rows.map((row) => row.id));
    const overrides = new Map(
      cardRows.rows.map((row) => [
        row.id,
        { data: row.data, updatedAt: row.updated_at?.toISOString?.() ?? null },
      ]),
    );
    const withDate = (card, updatedAt) =>
      card.createdAt || card.publishedAt || !updatedAt
        ? card
        : { ...card, createdAt: updatedAt };
    const result = [];
    const seen = new Set();
    for (const base of baseCards) {
      if (deleted.has(base.id)) continue;
      seen.add(base.id);
      const override = overrides.get(base.id);
      if (override) {
        if (override.data.verificationStatus === "verified")
          result.push(withDate(override.data, override.updatedAt));
      } else if (base.verificationStatus === "verified") result.push(base);
    }
    for (const [id, override] of overrides) {
      if (seen.has(id) || deleted.has(id)) continue;
      if (override.data.verificationStatus === "verified")
        result.push(withDate(override.data, override.updatedAt));
    }
    return result;
  }

  async function purgeForeignPendingCards() {
    const rows = await pool.query("SELECT id, data FROM cards");
    let removed = 0;
    for (const row of rows.rows) {
      const card = row.data;
      const id = String(row.id ?? "");
      const isAuto = id.startsWith("wiki-") || id.startsWith("ref-");
      const truncated =
        isAuto &&
        (String(card?.title ?? "").endsWith("…") ||
          String(card?.content ?? "").endsWith("…") ||
          String(card?.detail ?? "").endsWith("…"));
      const pendingForeign =
        card?.verificationStatus === "needs_review" &&
        !looksRussian(String(card?.title ?? "") + " " + String(card?.content ?? ""));
      if (!truncated && !pendingForeign) continue;
      await pool.query("DELETE FROM cards WHERE id = $1", [row.id]);
      if (truncated) {
        // Обрезанные автогенерацией карточки не помечаем удалёнными — cron
        // пересоздаст их с полным текстом.
        await pool.query("DELETE FROM deleted_cards WHERE id = $1", [row.id]);
      } else {
        await pool.query(
          "INSERT INTO deleted_cards (id) VALUES ($1) ON CONFLICT (id) DO NOTHING",
          [row.id],
        );
      }
      removed++;
    }
    return removed;
  }

  async function runIngest() {
    const purgedForeign = await purgeForeignPendingCards().catch(() => 0);
    const summary = await ingestSources({
      pool,
      mergedCards,
      fetchImpl: sourceFetch ?? globalThis.fetch.bind(globalThis),
    });
    const fetcher = autoFetch ?? globalThis.fetch.bind(globalThis);
    let wiki = { added: 0, pending: 0, rejected: 0, skipped: 0, details: [] };
    let reference = { pending: 0, rejected: 0, skipped: 0, byCategory: {}, details: [] };
    // Википедия и справочные источники по категориям работают параллельно,
    // чтобы уложиться в лимит времени serverless-функции.
    const [wikiResult, referenceResult] = await Promise.allSettled([
      generateAutoCards({ pool, mergedCards, fetchImpl: fetcher }),
      generateReferenceCards({ pool, mergedCards, fetchImpl: fetcher }),
    ]);
    if (wikiResult.status === "fulfilled") wiki = wikiResult.value;
    else wiki.error = wikiResult.reason instanceof Error ? wikiResult.reason.message : String(wikiResult.reason);
    if (referenceResult.status === "fulfilled") reference = referenceResult.value;
    else reference.error = referenceResult.reason instanceof Error ? referenceResult.reason.message : String(referenceResult.reason);
    const auto = {
      added: 0,
      pending: (wiki.pending ?? 0) + (reference.pending ?? 0),
      rejected: (wiki.rejected ?? 0) + (reference.rejected ?? 0),
      skipped: (wiki.skipped ?? 0) + (reference.skipped ?? 0),
      details: [...(wiki.details ?? []), ...(reference.details ?? [])],
      wiki,
      reference,
      ...(wiki.error || reference.error
        ? { error: wiki.error || reference.error }
        : {}),
    };
    return { ...summary, auto, purgedForeign, ok: summary.ok && !auto.error };
  }

  async function rateLimit(key, limit, windowSeconds) {
    try {
      const result = await pool.query(
        `INSERT INTO rate_limits (key, window_start, count) VALUES ($1, now(), 1)
         ON CONFLICT (key) DO UPDATE SET
           count = CASE WHEN rate_limits.window_start <= now() - ($2 * interval '1 second') THEN 1 ELSE rate_limits.count + 1 END,
           window_start = CASE WHEN rate_limits.window_start <= now() - ($2 * interval '1 second') THEN now() ELSE rate_limits.window_start END
         RETURNING count`,
        [key, windowSeconds],
      );
      return result.rows[0].count <= limit;
    } catch {
      return true;
    }
  }
  function clientIp(req) {
    return (req.ip || req.socket?.remoteAddress || "unknown").toString();
  }

  async function sendMail({ to, subject, text }) {
    if (typeof mailer === "function") {
      await mailer({ to, subject, text });
      return true;
    }
    const key = process.env.RESEND_API_KEY;
    if (!key) return false;
    try {
      const response = await ghFetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
        body: JSON.stringify({
          from: process.env.MAIL_FROM || "УмЛента <onboarding@resend.dev>",
          to,
          subject,
          text,
        }),
      });
      return response.ok;
    } catch {
      return false;
    }
  }
  async function createEmailToken(userId, type, ttlMinutes) {
    const token = createToken();
    await pool.query(
      "INSERT INTO email_tokens (token_hash, user_id, type, expires_at) VALUES ($1, $2, $3, now() + ($4 * interval '1 minute'))",
      [hashToken(token), userId, type, ttlMinutes],
    );
    return token;
  }

  function appleAppSiteAssociation(_req, res) {
    const teamId = String(process.env.APPLE_TEAM_ID || "").trim();
    const bundleId = String(process.env.APPLE_BUNDLE_ID || "ru.umlenta.app").trim();
    if (!teamId)
      return res.status(404).json({ error: "APPLE_TEAM_ID не настроен" });
    res.type("application/json").send(
      JSON.stringify({
        applinks: {
          details: [
            {
              appIDs: [`${teamId}.${bundleId}`],
              components: [
                { "/": "/card/*", comment: "Карточки УмЛенты" },
                { "/": "/", comment: "Лента УмЛенты" },
              ],
            },
          ],
        },
      }),
    );
  }
  app.get("/.well-known/apple-app-site-association", appleAppSiteAssociation);
  app.get("/apple-app-site-association", appleAppSiteAssociation);
  app.get("/.well-known/assetlinks.json", (_req, res) => {
    const fingerprints = String(process.env.ANDROID_CERT_SHA256 || "")
      .split(",")
      .map((value) => value.trim().toUpperCase())
      .filter(Boolean);
    const packageName = String(
      process.env.ANDROID_PACKAGE_NAME || "ru.umlenta.app",
    ).trim();
    if (!fingerprints.length)
      return res.status(404).json({ error: "ANDROID_CERT_SHA256 не настроен" });
    res.type("application/json").send(
      JSON.stringify([
        {
          relation: ["delegate_permission/common.handle_all_urls"],
          target: {
            namespace: "android_app",
            package_name: packageName,
            sha256_cert_fingerprints: fingerprints,
          },
        },
      ]),
    );
  });

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true, service: "umlenta-api", time: new Date().toISOString() });
  });

  app.get("/api/content", async (_req, res, next) => {
    try {
      const cards = await mergedCards();
      res.json({ cards, count: cards.length, version: Date.now() });
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/feed-sources", async (_req, res, next) => {
    try {
      const result = await pool.query("SELECT data FROM feed_sources ORDER BY id");
      res.json(result.rows.map((row) => row.data).filter((source) => source.enabled !== false));
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/auth/social/providers", (req, res) => {
    const origin = appOrigin(req);
    const providers = [];
    const callbackUrls = {};
    for (const provider of SOCIAL_PROVIDERS) {
      const cfg = socialConfig(provider.id, origin);
      if (!cfg?.enabled) continue;
      providers.push({ id: provider.id, label: provider.label });
      callbackUrls[provider.id] = cfg.callbackUrl;
    }
    res.json({ providers, callbackUrls });
  });

  app.get("/api/auth/oauth/:provider/start", async (req, res, next) => {
    try {
      const providerId = String(req.params.provider ?? "").toLowerCase();
      const cfg = socialConfig(providerId, appOrigin(req));
      if (!cfg?.enabled)
        return res.status(503).json({ error: "Вход через эту соцсеть не настроен" });
      let redirect =
        typeof req.query.redirect === "string" ? req.query.redirect : "/";
      if (
        !redirect.startsWith("/") ||
        redirect.startsWith("//") ||
        redirect.startsWith("/admin")
      )
        redirect = "/";
      const state = createToken();
      const codeVerifier = cfg.id === "vk" ? createToken() : null;
      await pool.query(
        "INSERT INTO oauth_states (state_hash, provider, redirect, code_verifier, expires_at) VALUES ($1, $2, $3, $4, now() + interval '10 minutes')",
        [hashToken(state), cfg.id, redirect, codeVerifier],
      );
      const url = socialAuthorizeUrl(cfg, {
        state,
        redirectUri: cfg.callbackUrl,
        codeChallenge: codeVerifier ? pkceChallenge(codeVerifier) : undefined,
      });
      res.redirect(url);
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/auth/oauth/:provider/callback", async (req, res) => {
    const providerId = String(req.params.provider ?? "").toLowerCase();
    const fail = (reason = "error") => {
      const target = new URL("/", appOrigin(req));
      target.searchParams.set("oauth", reason);
      target.searchParams.set("provider", providerId);
      res.redirect(target.pathname + target.search);
    };
    try {
      const cfg = socialConfig(providerId, appOrigin(req));
      if (!cfg?.enabled) return fail("unavailable");
      const code = typeof req.query.code === "string" ? req.query.code : "";
      const state = typeof req.query.state === "string" ? req.query.state : "";
      if (!code || !state) return fail();
      const stateResult = await pool.query(
        "SELECT redirect, code_verifier FROM oauth_states WHERE state_hash = $1 AND provider = $2 AND expires_at > now()",
        [hashToken(state), cfg.id],
      );
      if (!stateResult.rows.length) return fail();
      const row = stateResult.rows[0];
      await pool.query("DELETE FROM oauth_states WHERE state_hash = $1", [hashToken(state)]);
      const profile = await exchangeSocialCode(cfg, {
        code,
        codeVerifier: row.code_verifier,
        deviceId: typeof req.query.device_id === "string" ? req.query.device_id : "",
        state,
        redirectUri: cfg.callbackUrl,
        fetchImpl: socialReqFetch,
      });
      let user = (
        await pool.query(
          "SELECT id, email, role FROM users WHERE oauth_provider = $1 AND oauth_subject = $2",
          [cfg.id, profile.subject],
        )
      ).rows[0];
      if (!user) {
        if (profile.email) {
          const byEmail = (
            await pool.query("SELECT id, email, role FROM users WHERE email = $1", [
              profile.email,
            ])
          ).rows[0];
          if (byEmail) {
            if (byEmail.role === "admin") return fail("admin");
            await pool.query(
              "UPDATE users SET oauth_provider = $1, oauth_subject = $2, oauth_name = $3, oauth_avatar = $4, email_verified = email_verified OR $5 WHERE id = $6",
              [
                cfg.id,
                profile.subject,
                profile.name,
                profile.avatar,
                profile.emailVerified,
                byEmail.id,
              ],
            );
            user = byEmail;
          }
        }
        if (!user) {
          const email =
            profile.email || `${cfg.id}-${profile.subject}@users.umlenta.app`;
          const created = await pool.query(
            "INSERT INTO users (email, password_hash, oauth_provider, oauth_subject, oauth_name, oauth_avatar, email_verified) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id, email, role",
            [
              email,
              hashPassword(createToken()),
              cfg.id,
              profile.subject,
              profile.name,
              profile.avatar,
              profile.emailVerified || Boolean(profile.email),
            ],
          );
          user = created.rows[0];
        }
      } else {
        if (user.role === "admin") return fail("admin");
        await pool.query(
          "UPDATE users SET oauth_name = $1, oauth_avatar = $2 WHERE id = $3 AND (oauth_name IS DISTINCT FROM $1 OR oauth_avatar IS DISTINCT FROM $2)",
          [profile.name, profile.avatar, user.id],
        );
      }
      const session = await createSession(pool, user.id);
      const redirectTo =
        typeof row.redirect === "string" &&
        row.redirect.startsWith("/") &&
        !row.redirect.startsWith("//")
          ? row.redirect
          : "/";
      const target = new URL(redirectTo, appOrigin(req));
      target.searchParams.set("oauth", "success");
      target.searchParams.set("provider", cfg.id);
      target.hash = "token=" + encodeURIComponent(session);
      res.redirect(target.pathname + target.search + target.hash);
    } catch (error) {
      console.error("OAuth вход через соцсеть:", error);
      return fail();
    }
  });

  app.get("/api/auth/github/status", (req, res) => {
    const cfg = githubConfig();
    const callbackUrl =
      process.env.GITHUB_CALLBACK_URL || appOrigin(req) + "/api/auth/github/callback";
    res.json({
      enabled: Boolean(cfg.clientId && cfg.clientSecret && cfg.allowed.length),
      callbackUrl,
      allowedUsers: cfg.allowed.length,
    });
  });

  app.get("/api/auth/github/start", async (req, res, next) => {
    try {
      const cfg = githubConfig();
      if (!cfg.clientId || !cfg.clientSecret)
        return res.status(503).json({ error: "GitHub OAuth не настроен" });
      if (!cfg.allowed.length)
        return res.status(503).json({ error: "Не задан список администраторов ADMIN_GITHUB_LOGINS" });
      const redirect =
        typeof req.query.redirect === "string" &&
        req.query.redirect.startsWith("/") &&
        !req.query.redirect.startsWith("//")
          ? req.query.redirect
          : "/admin";
      const state = createToken();
      await pool.query(
        "INSERT INTO oauth_states (state_hash, provider, redirect, expires_at) VALUES ($1, 'github', $2, now() + interval '10 minutes')",
        [hashToken(state), redirect],
      );
      const redirectUri =
        process.env.GITHUB_CALLBACK_URL || appOrigin(req) + "/api/auth/github/callback";
      const url = new URL(cfg.authorizeUrl);
      url.searchParams.set("client_id", cfg.clientId);
      url.searchParams.set("redirect_uri", redirectUri);
      url.searchParams.set("scope", "read:user user:email");
      url.searchParams.set("state", state);
      res.redirect(url.toString());
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/auth/github/callback", async (req, res, next) => {
    try {
      const cfg = githubConfig();
      const code = typeof req.query.code === "string" ? req.query.code : "";
      const state = typeof req.query.state === "string" ? req.query.state : "";
      if (!code || !state) return res.redirect("/admin?github=error");
      const stateResult = await pool.query(
        "SELECT redirect FROM oauth_states WHERE state_hash = $1 AND provider = 'github' AND expires_at > now()",
        [hashToken(state)],
      );
      if (!stateResult.rows.length) return res.redirect("/admin?github=error");
      const redirectTo = stateResult.rows[0].redirect;
      await pool.query("DELETE FROM oauth_states WHERE state_hash = $1", [hashToken(state)]);
      const redirectUri =
        process.env.GITHUB_CALLBACK_URL || appOrigin(req) + "/api/auth/github/callback";
      const tokenResponse = await ghFetch(cfg.tokenUrl, {
        method: "POST",
        headers: { Accept: "application/json", "Content-Type": "application/json" },
        body: JSON.stringify({
          client_id: cfg.clientId,
          client_secret: cfg.clientSecret,
          code,
          redirect_uri: redirectUri,
        }),
      });
      if (!tokenResponse.ok) return res.redirect("/admin?github=error");
      const tokenData = await tokenResponse.json();
      if (!tokenData.access_token) return res.redirect("/admin?github=error");
      const headers = {
        Authorization: "Bearer " + tokenData.access_token,
        Accept: "application/vnd.github+json",
        "User-Agent": "umlenta",
      };
      const userResponse = await ghFetch(cfg.apiBase + "/user", { headers });
      if (!userResponse.ok) return res.redirect("/admin?github=error");
      const ghUser = await userResponse.json();
      const login = String(ghUser.login || "").toLowerCase();
      if (!login || !cfg.allowed.includes(login))
        return res.redirect("/admin?github=denied");
      let email =
        typeof ghUser.email === "string" && ghUser.email
          ? ghUser.email.toLowerCase()
          : "";
      if (!email) {
        try {
          const emailsResponse = await ghFetch(cfg.apiBase + "/user/emails", { headers });
          if (emailsResponse.ok) {
            const emails = await emailsResponse.json();
            if (Array.isArray(emails)) {
              const primary =
                emails.find((item) => item.primary && item.verified) ??
                emails.find((item) => item.verified);
              if (primary?.email) email = String(primary.email).toLowerCase();
            }
          }
        } catch {
          /* fallback to noreply email */
        }
      }
      if (!email) email = login + "@users.noreply.github.com";
      let user = (
        await pool.query("SELECT id, email, role FROM users WHERE github_id = $1", [
          ghUser.id,
        ])
      ).rows[0];
      if (!user) {
        const byEmail = await pool.query("SELECT id, email, role FROM users WHERE email = $1", [
          email,
        ]);
        if (byEmail.rows.length) {
          user = byEmail.rows[0];
          await pool.query(
            "UPDATE users SET github_id = $1, github_login = $2, role = 'admin' WHERE id = $3",
            [ghUser.id, login, user.id],
          );
        } else {
          const created = await pool.query(
            "INSERT INTO users (email, password_hash, role, github_id, github_login) VALUES ($1, $2, 'admin', $3, $4) RETURNING id, email, role",
            [email, hashPassword(createToken()), ghUser.id, login],
          );
          user = created.rows[0];
        }
      } else {
        await pool.query(
          "UPDATE users SET github_login = $1, role = 'admin' WHERE id = $2",
          [login, user.id],
        );
      }
      const session = await createSession(pool, user.id);
      const separator = redirectTo.includes("#") ? "&" : "#";
      res.redirect(redirectTo + separator + "token=" + encodeURIComponent(session));
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/auth/register", async (req, res, next) => {
    try {
      const email = normalizeEmail(req.body?.email);
      if (!(await rateLimit("register:" + clientIp(req), 20, 600)))
        return res.status(429).json({ error: "Слишком много попыток. Попробуйте позже." });
      const password = String(req.body?.password ?? "");
      if (!validEmail(email)) return res.status(400).json({ error: "Некорректный email" });
      if (password.length < 8)
        return res.status(400).json({ error: "Пароль должен быть не короче 8 символов" });
      const existing = await pool.query("SELECT id FROM users WHERE email = $1", [email]);
      if (existing.rows.length)
        return res.status(409).json({ error: "Пользователь уже зарегистрирован" });
      const created = await pool.query(
        "INSERT INTO users (email, password_hash) VALUES ($1, $2) RETURNING id, email, role",
        [email, hashPassword(password)],
      );
      const user = created.rows[0];
      const token = await createSession(pool, user.id);
      const verifyToken = await createEmailToken(user.id, "verify", 60 * 24);
      const origin = appOrigin(req);
      const sent = await sendMail({
        to: email,
        subject: "Подтвердите email в «УмЛента»",
        text: "Здравствуйте! Подтвердите email: " + origin + "/api/auth/verify-email?token=" + verifyToken,
      });
      res.status(201).json({ token, user: { id: String(user.id), email: user.email, role: user.role }, verificationSent: sent });
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/auth/login", async (req, res, next) => {
    try {
      const email = normalizeEmail(req.body?.email);
      if (!(await rateLimit("login:" + clientIp(req), 30, 600)))
        return res.status(429).json({ error: "Слишком много попыток входа. Попробуйте позже." });
      const password = String(req.body?.password ?? "");
      const found = await pool.query(
        "SELECT id, email, role, password_hash FROM users WHERE email = $1",
        [email],
      );
      const user = found.rows[0];
      if (!user || !verifyPassword(password, user.password_hash))
        return res.status(401).json({ error: "Неверный email или пароль" });
      if (user.role === "admin")
        return res.status(403).json({ error: "Администратор входит через GitHub" });
      const token = await createSession(pool, user.id);
      res.json({ token, user: { id: String(user.id), email: user.email, role: user.role } });
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/auth/verify-email", async (req, res, next) => {
    try {
      const token = typeof req.query.token === "string" ? req.query.token : "";
      if (!token) return res.status(400).type("text").send("Нет токена подтверждения");
      const found = await pool.query(
        "SELECT user_id FROM email_tokens WHERE token_hash = $1 AND type = 'verify' AND expires_at > now()",
        [hashToken(token)],
      );
      if (!found.rows.length) return res.status(400).type("text").send("Ссылка недействительна или истекла");
      await pool.query("UPDATE users SET email_verified = true WHERE id = $1", [found.rows[0].user_id]);
      await pool.query("DELETE FROM email_tokens WHERE token_hash = $1", [hashToken(token)]);
      res.redirect((process.env.APP_URL || appOrigin(req)) + "/?email=verified");
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/auth/forgot-password", async (req, res, next) => {
    try {
      const email = normalizeEmail(req.body?.email);
      if (!(await rateLimit("forgot:" + clientIp(req), 10, 600)))
        return res.status(429).json({ error: "Слишком много запросов. Попробуйте позже." });
      const found = await pool.query("SELECT id, email FROM users WHERE email = $1", [email]);
      if (found.rows.length) {
        const user = found.rows[0];
        const token = await createEmailToken(user.id, "reset", 60);
        const origin = appOrigin(req);
        await sendMail({
          to: user.email,
          subject: "Восстановление пароля в «УмЛента»",
          text: "Ссылка для смены пароля действует час: " + origin + "/reset-password?token=" + token,
        });
      }
      res.json({ ok: true });
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/auth/reset-password", async (req, res, next) => {
    try {
      const token = String(req.body?.token ?? "");
      const password = String(req.body?.password ?? "");
      if (password.length < 8)
        return res.status(400).json({ error: "Пароль должен быть не короче 8 символов" });
      const found = await pool.query(
        "SELECT user_id FROM email_tokens WHERE token_hash = $1 AND type = 'reset' AND expires_at > now()",
        [hashToken(token)],
      );
      if (!found.rows.length)
        return res.status(400).json({ error: "Ссылка недействительна или истекла" });
      const userId = found.rows[0].user_id;
      await pool.query("UPDATE users SET password_hash = $1 WHERE id = $2", [
        hashPassword(password),
        userId,
      ]);
      await pool.query("DELETE FROM sessions WHERE user_id = $1", [userId]);
      await pool.query("DELETE FROM email_tokens WHERE user_id = $1", [userId]);
      res.json({ ok: true });
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/auth/logout", auth, async (req, res, next) => {
    try {
      const header = req.headers.authorization || "";
      const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
      if (token) await pool.query("DELETE FROM sessions WHERE token_hash = $1", [hashToken(token)]);
      res.json({ ok: true });
    } catch (error) {
      next(error);
    }
  });

  app.delete("/api/account", auth, async (req, res, next) => {
    try {
      const userId = req.user.id;
      await pool.query("DELETE FROM push_subscriptions WHERE user_id = $1", [userId]);
      await pool.query("DELETE FROM users WHERE id = $1", [userId]);
      res.json({ ok: true });
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/auth/me", auth, (req, res) => {
    res.json({
      user: {
        id: String(req.user.id),
        email: req.user.email,
        role: req.user.role,
        ...(req.user.oauth_name ? { name: req.user.oauth_name } : {}),
        ...(req.user.oauth_provider ? { provider: req.user.oauth_provider } : {}),
      },
    });
  });

  app.get("/api/profile", auth, async (req, res, next) => {
    try {
      const result = await pool.query(
        "SELECT data, revision, updated_at FROM profiles WHERE user_id = $1",
        [req.user.id],
      );
      const row = result.rows[0];
      res.json(
        row
          ? { data: row.data, revision: row.revision, updatedAt: row.updated_at }
          : { data: null, revision: 0, updatedAt: null },
      );
    } catch (error) {
      next(error);
    }
  });

  app.put("/api/profile", auth, async (req, res, next) => {
    try {
      if (!req.body?.data || typeof req.body.data !== "object" || Array.isArray(req.body.data))
        return res.status(400).json({ error: "Нужен объект data" });
      const baseRevision = req.body?.baseRevision;
      if (typeof baseRevision === "number" && Number.isInteger(baseRevision)) {
        const current = await pool.query(
          "SELECT data, revision, updated_at FROM profiles WHERE user_id = $1",
          [req.user.id],
        );
        const currentRevision = current.rows[0]?.revision ?? 0;
        if (currentRevision !== baseRevision) {
          return res.status(409).json({
            error: "Профиль изменён на другом устройстве",
            conflict: true,
            revision: currentRevision,
            data: current.rows[0]?.data ?? null,
            updatedAt: current.rows[0]?.updated_at ?? null,
          });
        }
      }
      const result = await pool.query(
        `INSERT INTO profiles (user_id, data, revision) VALUES ($1, $2, 1)
         ON CONFLICT (user_id) DO UPDATE SET data = EXCLUDED.data, revision = profiles.revision + 1, updated_at = now()
         RETURNING revision, updated_at`,
        [req.user.id, req.body.data],
      );
      res.json({ revision: result.rows[0].revision, updatedAt: result.rows[0].updated_at });
    } catch (error) {
      next(error);
    }
  });

  const errorBuckets = new Map();
  app.post("/api/errors", optionalAuth(pool), async (req, res, next) => {
    try {
      const ip = req.ip || "unknown";
      if (!(await rateLimit("errors:" + ip, 60, 60)))
        return res.status(429).json({ error: "Слишком много сообщений" });
      const message = String(req.body?.message ?? "").trim().slice(0, 2000);
      if (!message) return res.status(400).json({ error: "Нужно сообщение об ошибке" });
      const result = await pool.query(
        `INSERT INTO client_errors (message, stack, url, user_agent, context, user_id)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [
          message,
          String(req.body?.stack ?? "").slice(0, 8000),
          String(req.body?.url ?? "").slice(0, 1000),
          String(req.headers["user-agent"] ?? "").slice(0, 500),
          req.body?.context && typeof req.body.context === "object" ? req.body.context : null,
          req.user?.id ?? null,
        ],
      );
      res.status(201).json({ ok: true, id: String(result.rows[0].id) });
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/push/public-key", (_req, res) => {
    res.json({ publicKey: vapid.publicKey });
  });

  app.post("/api/push/subscribe", optionalAuth(pool), async (req, res, next) => {
    try {
      const subscription = req.body?.subscription;
      if (
        !subscription ||
        typeof subscription.endpoint !== "string" ||
        !subscription.endpoint.startsWith("https://")
      )
        return res.status(400).json({ error: "Некорректная подписка" });
      await pool.query(
        `INSERT INTO push_subscriptions (endpoint, subscription, user_id)
         VALUES ($1, $2, $3)
         ON CONFLICT (endpoint) DO UPDATE SET subscription = EXCLUDED.subscription, user_id = EXCLUDED.user_id`,
        [subscription.endpoint, subscription, req.user?.id ?? null],
      );
      res.status(201).json({ ok: true });
    } catch (error) {
      next(error);
    }
  });

  function dueReviewId(data, now = Date.now()) {
    if (!data || typeof data !== "object" || data.repeats === false) return null;
    const events = Array.isArray(data.events) ? data.events : [];
    const views = events.filter((event) => event.name === "card_viewed");
    const lastReview = events.map((event) => event.name).lastIndexOf("review_shown");
    if (events.slice(lastReview + 1).filter((event) => event.name === "card_viewed").length < 20)
      return null;
    const reviewed = new Set(
      events.filter((event) => event.name === "review_shown").map((event) => event.id),
    );
    const lastViewed = views.at(-1)?.id;
    const due = events.find(
      (event) =>
        event.name === "card_read" &&
        typeof event.at === "number" &&
        now - event.at >= 86_400_000 &&
        event.id !== lastViewed &&
        !reviewed.has(event.id),
    );
    return due?.id ?? null;
  }

  app.get("/api/cron/cards", async (req, res, next) => {
    try {
      const secret = process.env.CRON_SECRET || "";
      if (!secret) return res.status(503).json({ error: "CRON_SECRET не настроен" });
      if (req.headers.authorization !== "Bearer " + secret)
        return res.status(401).json({ error: "Неверный секрет cron" });
      const summary = await runIngest();
      res.json(summary);
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/cron/push", async (req, res, next) => {
    try {
      const secret = process.env.CRON_SECRET || "";
      if (!secret) return res.status(503).json({ error: "CRON_SECRET не настроен" });
      if (req.headers.authorization !== "Bearer " + secret)
        return res.status(401).json({ error: "Неверный секрет cron" });
      const [cards, profiles, subscriptions] = await Promise.all([
        mergedCards(),
        pool.query("SELECT user_id, data FROM profiles"),
        pool.query("SELECT id, subscription, user_id FROM push_subscriptions WHERE user_id IS NOT NULL"),
      ]);
      const cardById = new Map(cards.map((card) => [card.id, card]));
      const profileByUser = new Map(profiles.rows.map((row) => [String(row.user_id), row.data]));
      const byUser = new Map();
      for (const row of subscriptions.rows) {
        const key = String(row.user_id);
        if (!byUser.has(key)) byUser.set(key, []);
        byUser.get(key).push(row);
      }
      const now = Date.now();
      let sent = 0;
      let failed = 0;
      let skipped = 0;
      for (const [userId, rows] of byUser) {
        const data = profileByUser.get(userId);
        const dueId = dueReviewId(data, now);
        const card = dueId ? cardById.get(dueId) : null;
        if (!card) {
          skipped += rows.length;
          continue;
        }
        const payload = JSON.stringify({
          title: "Вспомнить прочитанное",
          body: card.title,
          url: "/card/" + card.id,
          icon: "/brand/icon-white-192.png",
          badge: "/brand/icon-white-192.png",
        });
        let delivered = false;
        for (const row of rows) {
          try {
            await webpush.sendNotification(row.subscription, payload);
            sent++;
            delivered = true;
          } catch (error) {
            failed++;
            if (error?.statusCode === 404 || error?.statusCode === 410)
              await pool.query("DELETE FROM push_subscriptions WHERE id = $1", [row.id]);
          }
        }
        if (delivered) {
          const events = Array.isArray(data.events) ? data.events : [];
          await pool.query("UPDATE profiles SET data = jsonb_set(data, '{events}', $1::jsonb), updated_at = now(), revision = revision + 1 WHERE user_id = $2", [
            JSON.stringify([...events, { name: "review_shown", id: card.id, at: now }]),
            userId,
          ]);
        }
      }
      res.json({ sent, failed, skipped, total: subscriptions.rows.length });
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/push/unsubscribe", optionalAuth(pool), async (req, res, next) => {
    try {
      const endpoint = typeof req.body?.endpoint === "string" ? req.body.endpoint : "";
      if (!endpoint) return res.status(400).json({ error: "Нужен endpoint подписки" });
      await pool.query("DELETE FROM push_subscriptions WHERE endpoint = $1", [endpoint]);
      res.json({ ok: true });
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/admin/push/test", admin, async (req, res, next) => {
    try {
      const title = String(req.body?.title ?? "УмЛента").slice(0, 120);
      const body = String(req.body?.body ?? "Проверка уведомлений: новая идея уже ждёт в ленте.").slice(0, 300);
      const rows = (
        await pool.query("SELECT id, subscription FROM push_subscriptions")
      ).rows;
      let sent = 0;
      let failed = 0;
      for (const row of rows) {
        try {
          await webpush.sendNotification(
            row.subscription,
            JSON.stringify({
              title,
              body,
              url: "/",
              icon: "/brand/icon-white-192.png",
              badge: "/brand/icon-white-192.png",
            }),
          );
          sent++;
        } catch (error) {
          failed++;
          if (error?.statusCode === 404 || error?.statusCode === 410)
            await pool.query("DELETE FROM push_subscriptions WHERE id = $1", [row.id]);
        }
      }
      res.json({ sent, failed, total: rows.length });
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/admin/illustration", admin, async (req, res, next) => {
    try {
      if (!(await rateLimit("illustration:" + req.user.id, 60, 600)))
        return res.status(429).json({ error: "Слишком много запросов иллюстраций" });
      const body = req.body ?? {};
      const card = {
        title: String(body.title ?? "").trim().slice(0, 300),
        content: String(body.content ?? "").trim().slice(0, 2000),
        detail: String(body.detail ?? "").trim().slice(0, 2000),
        category: String(body.category ?? "").trim().slice(0, 100),
        color: String(body.color ?? "").trim().slice(0, 30),
        legend: String(body.legend ?? "").trim().slice(0, 200),
      };
      if (!card.title) return res.status(400).json({ error: "Нужен заголовок карточки" });
      const variant = Math.min(50, Math.max(0, Math.round(Number(body.variant) || 0)));
      const excludeUrls = Array.isArray(body.excludeUrls)
        ? body.excludeUrls.filter((value) => typeof value === "string").slice(0, 200)
        : [];
      const mode = body.mode === "generate" ? "generate" : body.mode === "auto" ? "auto" : "pick";
      const image = await findIllustration(card, {
        fetchImpl: illustrationFetch,
        deepseekKey: process.env.DEEPSEEK_API_KEY,
        deepseekModel: process.env.DEEPSEEK_MODEL,
        deepseekUrl: process.env.DEEPSEEK_API_URL,
        variant,
        skipStock: mode === "generate",
        skipGeneration: mode === "pick",
        excludeUrls,
      });
      if (!image) {
        return res.status(404).json({
          error:
            mode === "pick"
              ? "Подходящее фото в Openverse не найдено. Нажмите «Сгенерировать», чтобы создать иллюстрацию."
              : "Не удалось подобрать иллюстрацию",
        });
      }
      res.json({ image });
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/admin/image", admin, async (req, res, next) => {
    try {
      const raw = String(req.query.url || "").trim();
      let parsed;
      try {
        parsed = new URL(raw);
      } catch {
        return res.status(400).json({ error: "Некорректный URL изображения" });
      }
      if (parsed.protocol !== "https:")
        return res.status(400).json({ error: "Разрешены только https-изображения" });
      const host = parsed.hostname.toLowerCase();
      const ipv4 = host.match(/^172\.(\d+)\./);
      if (
        host === "localhost" ||
        host.endsWith(".local") ||
        host === "::1" ||
        host === "[::1]" ||
        /^(127\.|10\.|192\.168\.|169\.254\.|0\.0\.0\.0$)/.test(host) ||
        (ipv4 && Number(ipv4[1]) >= 16 && Number(ipv4[1]) <= 31)
      )
        return res.status(400).json({ error: "Локальные и приватные адреса запрещены" });
      if (!(await rateLimit("image-proxy:" + req.user.id, 120, 600)))
        return res.status(429).json({ error: "Слишком много загрузок изображений" });
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      let response;
      try {
        response = await (imageProxyFetch ?? globalThis.fetch)(parsed.href, {
          signal: controller.signal,
          headers: {
            Accept: "image/*",
            "User-Agent": "UmLentaBot/1.0 (https://umlenta.app)",
          },
        });
      } finally {
        clearTimeout(timer);
      }
      if (!response.ok)
        return res.status(502).json({ error: "Сайт изображения ответил кодом " + response.status });
      const type = response.headers.get("content-type") || "";
      if (!type.startsWith("image/"))
        return res.status(415).json({ error: "URL не является изображением" });
      if (Number(response.headers.get("content-length") || 0) > 6_000_000)
        return res.status(413).json({ error: "Изображение больше 6 МБ" });
      const buffer = Buffer.from(await response.arrayBuffer());
      if (buffer.length > 6_000_000)
        return res.status(413).json({ error: "Изображение больше 6 МБ" });
      res.setHeader("Content-Type", type.split(";")[0]);
      res.setHeader("Cache-Control", "private, max-age=300");
      res.send(buffer);
    } catch (error) {
      if (error?.name === "AbortError") return res.status(504).json({ error: "Сайт изображения не ответил вовремя" });
      next(error);
    }
  });

  app.post("/api/admin/ingest", admin, async (req, res, next) => {
    try {
      if (!(await rateLimit("ingest:" + req.user.id, 6, 600)))
        return res.status(429).json({ error: "Слишком много запусков импорта" });
      const summary = await runIngest();
      res.json(summary);
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/admin/cards", admin, async (_req, res, next) => {
    try {
      const [deletedRows, cardRows] = await Promise.all([
        pool.query("SELECT id FROM deleted_cards"),
        pool.query("SELECT id, data FROM cards"),
      ]);
      const deleted = new Set(deletedRows.rows.map((row) => row.id));
      const overrides = new Map(cardRows.rows.map((row) => [row.id, row.data]));
      const rows = [];
      for (const base of baseCards) {
        const override = overrides.get(base.id);
        rows.push({
          raw: override ?? base,
          origin: override ? "admin" : "base",
          deleted: !override && deleted.has(base.id),
          published: baseCards.some((c) => c.id === base.id)
            ? override
              ? override.verificationStatus === "verified"
              : !deleted.has(base.id)
            : false,
        });
      }
      for (const [id, override] of overrides) {
        if (baseIds.has(id)) continue;
        rows.push({
          raw: override,
          origin: "admin",
          deleted: false,
          published: override.verificationStatus === "verified" && !deleted.has(id),
        });
      }
      res.json(rows);
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/admin/cards/:id/approve", admin, async (req, res, next) => {
    try {
      const id = req.params.id;
      const result = await pool.query(
        `UPDATE cards
         SET data = jsonb_set(data, '{verificationStatus}', '"verified"'::jsonb),
             updated_at = now(), updated_by = $2
         WHERE id = $1
         RETURNING id, data`,
        [id, req.user.id],
      );
      if (!result.rowCount)
        return res.status(404).json({ error: "Карточка не найдена" });
      await pool.query("DELETE FROM deleted_cards WHERE id = $1", [id]);
      res.json({ card: result.rows[0].data });
    } catch (error) {
      next(error);
    }
  });

  app.put("/api/admin/cards/:id", admin, async (req, res, next) => {
    try {
      const id = req.params.id;
      const [deletedRows, cardRows] = await Promise.all([
        pool.query("SELECT id FROM deleted_cards WHERE id <> $1", [id]),
        pool.query("SELECT id, data FROM cards WHERE id <> $1", [id]),
      ]);
      const known = [
        ...baseCards.filter((card) => card.id !== id && !deletedRows.rows.some((r) => r.id === card.id)),
        ...cardRows.rows.map((row) => row.data),
      ];
      const card = validateCard({ ...req.body, id }, known);
      await pool.query(
        `INSERT INTO cards (id, data, updated_by, updated_at) VALUES ($1, $2, $3, now())
         ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_by = EXCLUDED.updated_by, updated_at = now()`,
        [id, card, req.user.id],
      );
      await pool.query("DELETE FROM deleted_cards WHERE id = $1", [id]);
      res.json({ card });
    } catch (error) {
      if (error instanceof Error && !error.status) return res.status(400).json({ error: error.message });
      next(error);
    }
  });

  app.delete("/api/admin/cards/:id", admin, async (req, res, next) => {
    try {
      const id = req.params.id;
      await pool.query("DELETE FROM cards WHERE id = $1", [id]);
      // Помечаем удалённую карточку, чтобы cron/источники не добавили её снова.
      await pool.query(
        "INSERT INTO deleted_cards (id) VALUES ($1) ON CONFLICT (id) DO NOTHING",
        [id],
      );
      res.json({ ok: true });
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/admin/cards/:id/restore", admin, async (req, res, next) => {
    try {
      const id = req.params.id;
      await pool.query("DELETE FROM cards WHERE id = $1", [id]);
      await pool.query("DELETE FROM deleted_cards WHERE id = $1", [id]);
      res.json({ ok: true });
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/admin/sources", admin, async (_req, res, next) => {
    try {
      const result = await pool.query("SELECT data FROM feed_sources ORDER BY id");
      res.json(result.rows.map((row) => row.data));
    } catch (error) {
      next(error);
    }
  });

  app.put("/api/admin/sources/:id", admin, async (req, res, next) => {
    try {
      const source = normalizeSource({ ...req.body, id: req.params.id });
      await pool.query(
        `INSERT INTO feed_sources (id, data, updated_at) VALUES ($1, $2, now())
         ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = now()`,
        [source.id, source],
      );
      res.json({ source });
    } catch (error) {
      if (error instanceof Error && !error.status) return res.status(400).json({ error: error.message });
      next(error);
    }
  });

  app.delete("/api/admin/sources/:id", admin, async (req, res, next) => {
    try {
      await pool.query("DELETE FROM feed_sources WHERE id = $1", [req.params.id]);
      res.json({ ok: true });
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/admin/errors", admin, async (req, res, next) => {
    try {
      const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 50));
      const result = await pool.query(
        "SELECT id, message, stack, url, user_agent, context, created_at FROM client_errors ORDER BY id DESC LIMIT $1",
        [limit],
      );
      res.json(result.rows);
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/admin/stats", admin, async (_req, res, next) => {
    try {
      const [users, subscriptions, errors, cardsCount, sourcesCount, pendingCount] = await Promise.all([
        pool.query("SELECT count(*)::int AS count FROM users"),
        pool.query("SELECT count(*)::int AS count FROM push_subscriptions"),
        pool.query("SELECT count(*)::int AS count FROM client_errors"),
        pool.query("SELECT count(*)::int AS count FROM cards"),
        pool.query("SELECT count(*)::int AS count FROM feed_sources"),
        pool.query("SELECT count(*)::int AS count FROM cards WHERE data->>'verificationStatus' = 'needs_review'"),
      ]);
      const published = await mergedCards();
      res.json({
        users: users.rows[0].count,
        pushSubscriptions: subscriptions.rows[0].count,
        clientErrors: errors.rows[0].count,
        cardOverrides: cardsCount.rows[0].count,
        feedSources: sourcesCount.rows[0].count,
        pendingCards: pendingCount.rows[0].count,
        publishedCards: published.length,
      });
    } catch (error) {
      next(error);
    }
  });

  // Dynamic OG pages and share PNGs for server-managed cards.
  app.get("/card/:id", async (req, res, next) => {
    try {
      const id = req.params.id;
      const staticFile = path.join(distDir, "card", id, "index.html");
      if (existsSync(staticFile)) return sendAppHtml(res, staticFile);
      const card = (await mergedCards()).find((item) => item.id === id);
      if (!card) return next();
      const templatePath = path.join(distDir, "index.html");
      const template = existsSync(templatePath)
        ? await readFile(templatePath, "utf8")
        : '<!doctype html><html lang="ru"><head><meta charset="utf-8"><title></title></head><body><div id="root"></div></body></html>';
      const origin = (process.env.APP_URL || `${req.protocol}://${req.get("host")}`).replace(/\/$/, "");
      const escape = (value) =>
        String(value).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
      const meta = [
        ["og:title", card.title],
        ["og:description", card.content],
        ["og:type", "article"],
        ["og:url", origin + "/card/" + id],
        ["og:image", origin + "/share/" + id + "-1350.png"],
      ]
        .map(([key, value]) => `<meta property="${key}" content="${escape(value)}"/>`)
        .join("");
      const cleanTemplate = template.replace(
        /<meta\s+(?:property|name)="(?:og:[^"]+|twitter:[^"]+|description)"[^>]*>\s*/g,
        "",
      );
      const html = cleanTemplate
        .replace(/<title>.*?<\/title>/, `<title>${escape(card.title)} · УмЛента</title>`)
        .replace("</head>", meta + '<script>window.__CURIOUS_API__=true</script></head>');
      res.setHeader("Cache-Control", "public, max-age=0, s-maxage=300");
      res.type("html").send(html);
    } catch (error) {
      next(error);
    }
  });

  app.get("/share/:file", async (req, res, next) => {
    try {
      const match = /^([a-z0-9-]+)-(1080|1350|1920)\.png$/.exec(req.params.file);
      if (!match) return next();
      const staticFile = path.join(distDir, "share", req.params.file);
      if (existsSync(staticFile)) return res.sendFile(staticFile);
      const card = (await mergedCards()).find((item) => item.id === match[1]);
      if (!card) return next();
      const origin = process.env.APP_URL || `${req.protocol}://${req.get("host")}`;
      const png = await renderSharePng(card, Number(match[2]), origin);
      res.setHeader("Cache-Control", "public, max-age=600, s-maxage=3600");
      res.type("image/png").send(png);
    } catch (error) {
      next(error);
    }
  });

  app.get(["/", "/index.html"], async (_req, res) => {
    const index = path.join(distDir, "index.html");
    if (existsSync(index)) return sendAppHtml(res, index);
    res.status(404).type("text").send("Frontend не собран. Выполните npm run build.");
  });

  for (const [route, file] of [
    ["/admin", "admin/index.html"],
    ["/admin/", "admin/index.html"],
    ["/privacy", "privacy/index.html"],
    ["/privacy/", "privacy/index.html"],
    ["/terms", "terms/index.html"],
    ["/terms/", "terms/index.html"],
    ["/account-deletion", "account-deletion/index.html"],
    ["/account-deletion/", "account-deletion/index.html"],
    ["/delete-account", "account-deletion/index.html"],
    ["/delete-account/", "account-deletion/index.html"],
    ["/reset-password", "reset-password/index.html"],
    ["/reset-password/", "reset-password/index.html"],
  ]) {
    app.get(route, async (_req, res) => {
      const target = path.join(distDir, file);
      if (existsSync(target)) return sendAppHtml(res, target);
      res.status(404).type("text").send("Страница не собрана");
    });
  }

  if (existsSync(distDir)) {
    app.use(express.static(distDir, { extensions: ["html"] }));
  }

  app.use(async (req, res, next) => {
    if (req.path.startsWith("/api/")) return res.status(404).json({ error: "Не найдено" });
    if (req.method !== "GET") return next();
    const index = path.join(distDir, "index.html");
    if (existsSync(index)) return sendAppHtml(res, index);
    res
      .status(404)
      .type("text")
      .send("Frontend не собран. Выполните npm run build, затем запустите сервер снова.");
  });

  app.use((error, _req, res, _next) => {
    console.error(error);
    res.status(500).json({ error: "Внутренняя ошибка сервера" });
  });

  return app;
}

async function main() {
  const pool = createPool();
  await initDb(pool);
  await ensureUsedSources(pool);
  const vapid = await ensureVapid(pool);
  const app = createApp({ pool, vapid });
  const port = Number(process.env.PORT || 8787);
  app.listen(port, () => {
    console.log(`API «УмЛента» запущен на http://localhost:${port}`);
    console.log("Вход в админку: через GitHub OAuth (/admin), задайте GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET и ADMIN_GITHUB_LOGINS");
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
