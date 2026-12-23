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
  const subject = process.env.VAPID_SUBJECT || "mailto:admin@lyubopytno.local";
  webpush.setVapidDetails(subject, publicKey, privateKey);
  return { publicKey, privateKey, subject };
}

export function createApp({ pool, vapid, githubFetch, illustrationFetch }) {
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
  app.use((req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("Access-Control-Allow-Origin", req.headers.origin || "*");
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
    res.setHeader("Access-Control-Allow-Methods", "GET,POST,PUT,DELETE,OPTIONS");
    if (req.method === "OPTIONS") return res.sendStatus(204);
    next();
  });

  const auth = requireAuth(pool);
  const admin = requireAuth(pool, "admin");
  const ghFetch = githubFetch ?? globalThis.fetch.bind(globalThis);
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
      pool.query("SELECT id, data FROM cards"),
    ]);
    const deleted = new Set(deletedRows.rows.map((row) => row.id));
    const overrides = new Map(cardRows.rows.map((row) => [row.id, row.data]));
    const result = [];
    const seen = new Set();
    for (const base of baseCards) {
      if (deleted.has(base.id)) continue;
      seen.add(base.id);
      const override = overrides.get(base.id);
      if (override) {
        if (override.verificationStatus === "verified") result.push(override);
      } else if (base.verificationStatus === "verified") result.push(base);
    }
    for (const [id, override] of overrides) {
      if (seen.has(id) || deleted.has(id)) continue;
      if (override.verificationStatus === "verified") result.push(override);
    }
    return result;
  }

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true, service: "lyubopytno-api", time: new Date().toISOString() });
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
        "User-Agent": "lyubopytno",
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
      res.status(201).json({ token, user: { id: String(user.id), email: user.email, role: user.role } });
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/auth/login", async (req, res, next) => {
    try {
      const email = normalizeEmail(req.body?.email);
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

  app.get("/api/auth/me", auth, (req, res) => {
    res.json({ user: { id: String(req.user.id), email: req.user.email, role: req.user.role } });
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
      const now = Date.now();
      const bucket = (errorBuckets.get(ip) ?? []).filter((time) => now - time < 60_000);
      if (bucket.length >= 60) return res.status(429).json({ error: "Слишком много сообщений" });
      bucket.push(now);
      errorBuckets.set(ip, bucket);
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

  app.post("/api/admin/push/test", admin, async (req, res, next) => {
    try {
      const title = String(req.body?.title ?? "Любопытно").slice(0, 120);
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
            JSON.stringify({ title, body, url: "/" }),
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
      const body = req.body ?? {};
      const card = {
        title: String(body.title ?? "").trim().slice(0, 300),
        content: String(body.content ?? "").trim().slice(0, 2000),
        category: String(body.category ?? "").trim().slice(0, 100),
        color: String(body.color ?? "").trim().slice(0, 30),
        legend: String(body.legend ?? "").trim().slice(0, 200),
      };
      if (!card.title) return res.status(400).json({ error: "Нужен заголовок карточки" });
      const image = await findIllustration(card, {
        fetchImpl: illustrationFetch,
        deepseekKey: process.env.DEEPSEEK_API_KEY,
        deepseekModel: process.env.DEEPSEEK_MODEL,
        deepseekUrl: process.env.DEEPSEEK_API_URL,
      });
      res.json({ image });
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
      if (baseIds.has(id))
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
      const [users, subscriptions, errors, cardsCount, sourcesCount] = await Promise.all([
        pool.query("SELECT count(*)::int AS count FROM users"),
        pool.query("SELECT count(*)::int AS count FROM push_subscriptions"),
        pool.query("SELECT count(*)::int AS count FROM client_errors"),
        pool.query("SELECT count(*)::int AS count FROM cards"),
        pool.query("SELECT count(*)::int AS count FROM feed_sources"),
      ]);
      const published = await mergedCards();
      res.json({
        users: users.rows[0].count,
        pushSubscriptions: subscriptions.rows[0].count,
        clientErrors: errors.rows[0].count,
        cardOverrides: cardsCount.rows[0].count,
        feedSources: sourcesCount.rows[0].count,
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
      const html = template
        .replace(/<title>.*?<\/title>/, `<title>${escape(card.title)} · Любопытно</title>`)
        .replace("</head>", meta + '<script>window.__CURIOUS_API__=true</script></head>');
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
    console.log(`API «Любопытно» запущен на http://localhost:${port}`);
    console.log("Вход в админку: через GitHub OAuth (/admin), задайте GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET и ADMIN_GITHUB_LOGINS");
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
