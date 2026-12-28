import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { createPool, initDb } from "./db.mjs";
import { createApp, ensureUsedSources, ensureVapid } from "./index.mjs";

const pool = createPool(process.env.TEST_DATABASE_URL || "postgres://localhost/lyubopytno_test");
let server;
let base;
let adminToken;
let userToken;
let illustrationMode = "openverse";
let feedPayload = { cards: [] };
const sourceFetch = async () => Response.json(feedPayload);
const imageProxyFetch = async (url) => {
  if (String(url) === "https://images.example.org/photo.png") {
    const bytes = new Uint8Array([137, 80, 78, 71]);
    return new Response(bytes, {
      status: 200,
      headers: { "content-type": "image/png", "content-length": String(bytes.length) },
    });
  }
  return new Response("not found", { status: 404 });
};
let autoFeed = { feed: { dyk: [], onthisday: [] }, pages: {} };
const autoFetch = async (url) => {
  const target = String(url);
  if (target.includes("/feed/featured/")) return Response.json(autoFeed.feed);
  if (target === "https://ref.example.test/space") {
    return new Response(
      "<html><head><title>Space and stars | Test</title></head><body><article><h1>Space and stars</h1><p>Space is a vast expanse beyond Earth where planets, stars and galaxies are located. Observations of space help scientists test physical laws and understand the structure of the Universe.</p><p>Modern telescopes study light from distant objects and explain how stars and galaxies formed.</p></article></body></html>",
      { status: 200, headers: { "content-type": "text/html; charset=utf-8" } },
    );
  }
  if (target.includes("api.mymemory.translated.net/get")) {
    const q = new URL(target).searchParams.get("q") || "";
    const translatedText =
      q.length < 40
        ? "Космос и звёзды"
        : "Космос — это огромное пространство за пределами Земли, где находятся планеты, звёзды и галактики. Наблюдения за космосом помогают учёным проверять физические законы и понимать устройство Вселенной.";
    return Response.json({ responseData: { translatedText }, responseStatus: 200 });
  }
  if (target.includes("action=query")) {
    const title = new URL(target).searchParams.get("titles") || "";
    const page = autoFeed.pages[title];
    if (!page)
      return Response.json({ query: { pages: { "-1": { title, missing: true } } } });
    return Response.json({
      query: { pages: { "1": { title, extract: page.extract, fullurl: page.url } } },
    });
  }
  return new Response("not found", { status: 404 });
};
const sentMails = [];
const illustrationQueries = [];
const illustrationFetch = async (url) => {
  const target = String(url);
  if (target.includes("api.openverse.org")) {
    illustrationQueries.push(new URL(target).searchParams.get("q") || "");
    if (illustrationMode === "none" || (illustrationMode === "by" && target.includes("cc0")))
      return Response.json({ results: [] });
    if (illustrationMode === "flowers") {
      return Response.json({
        results: [
          {
            url: "https://images.example.org/flowers.jpg",
            title: "Beautiful flowers in garden",
            creator: "Test Photographer",
            license: "cc0",
            license_version: "1.0",
            width: 1200,
            height: 800,
            foreign_landing_url: "https://example.org/flowers",
          },
        ],
      });
    }
    if (illustrationMode === "multi") {
      return Response.json({
        results: [
          {
            url: "https://images.example.org/mug-1.jpg",
            title: "Coffee Mug Cup One",
            creator: "Test Photographer",
            license: "cc0",
            license_version: "1.0",
            width: 1200,
            height: 800,
            foreign_landing_url: "https://example.org/mug-1",
          },
          {
            url: "https://images.example.org/mug-2.jpg",
            title: "Coffee Mug Cup Two",
            creator: "Test Photographer",
            license: "cc0",
            license_version: "1.0",
            width: 1200,
            height: 800,
            foreign_landing_url: "https://example.org/mug-2",
          },
        ],
      });
    }
    if (illustrationMode === "mug") {
      return Response.json({
        results: [
          {
            url: "https://images.example.org/mug.jpg",
            title: "Coffee Mug Cup",
            creator: "Test Photographer",
            license: "cc0",
            license_version: "1.0",
            width: 1200,
            height: 800,
            foreign_landing_url: "https://example.org/mug",
          },
        ],
      });
    }
    return Response.json({
      results: [
        {
          url: "https://images.example.org/space-photo.jpg",
          title: "Space nebula photo",
          creator: "Test Photographer",
          license: illustrationMode === "by" ? "by" : "cc0",
          license_version: "4.0",
          width: 1200,
          height: 800,
          foreign_landing_url: "https://example.org/photo",
        },
      ],
    });
  }
  if (target.includes("api.deepseek.com")) {
    return Response.json({
      choices: [
        {
          message: {
            content:
              '<svg viewBox="0 0 480 300"><script>alert(1)</script><circle cx="200" cy="150" r="80" fill="#ffb28b"/></svg>',
          },
        },
      ],
    });
  }
  throw Error("Неожиданный запрос: " + target);
};

async function api(path, options = {}) {
  const headers = { Accept: "application/json", ...(options.headers ?? {}) };
  if (options.token) headers.Authorization = "Bearer " + options.token;
  if (options.body !== undefined) headers["Content-Type"] = "application/json";
  const response = await fetch(base + path, {
    method: options.method ?? "GET",
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const type = response.headers.get("content-type") || "";
  const data = type.includes("json") ? await response.json() : await response.text();
  return { status: response.status, data, headers: response.headers };
}

before(async () => {
  await initDb(pool);
  await pool.query(
    "TRUNCATE users RESTART IDENTITY CASCADE; TRUNCATE cards; TRUNCATE deleted_cards; TRUNCATE feed_sources; TRUNCATE ingest_runs; TRUNCATE push_subscriptions; TRUNCATE client_errors; TRUNCATE settings; TRUNCATE rate_limits;",
  );
  process.env.GITHUB_CLIENT_ID = "client-id";
  process.env.GITHUB_CLIENT_SECRET = "client-secret";
  process.env.ADMIN_GITHUB_LOGINS = "alloweduser";
  process.env.APP_URL = "http://admin.test";
  process.env.YANDEX_CLIENT_ID = "ya-client";
  process.env.YANDEX_CLIENT_SECRET = "ya-secret";
  process.env.VK_CLIENT_ID = "vk-client";
  process.env.VK_CLIENT_SECRET = "vk-secret";
  process.env.GOOGLE_CLIENT_ID = "google-client";
  process.env.GOOGLE_CLIENT_SECRET = "google-secret";
  const socialFetch = async (url, options = {}) => {
    const target = String(url);
    if (target.includes("oauth2.googleapis.com/token"))
      return Response.json({ access_token: "google-token" });
    if (target.includes("openidconnect.googleapis.com/v1/userinfo"))
      return Response.json({
        sub: "google-123",
        email: "social-google@example.com",
        email_verified: true,
        name: "Google User",
        picture: "https://example.org/google.png",
      });
    if (target.includes("oauth.yandex.ru/token"))
      return Response.json({ access_token: "yandex-token" });
    if (target.includes("login.yandex.ru/info"))
      return Response.json({
        id: "yandex-456",
        default_email: "social-yandex@example.com",
        real_name: "Яндекс Пользователь",
        is_avatar_empty: false,
        default_avatar_id: "avatar-1",
      });
    if (target.includes("id.vk.ru/oauth2/auth")) {
      const body = new URLSearchParams(String(options.body || ""));
      if (!body.get("code_verifier")) throw new Error("VK без code_verifier");
      return Response.json({ access_token: "vk-token", user_id: 789 });
    }
    if (target.includes("id.vk.ru/oauth2/user_info"))
      return Response.json({
        user: {
          user_id: 789,
          first_name: "Вк",
          last_name: "Пользователь",
          email: "social-vk@example.com",
          avatar: "https://example.org/vk.png",
        },
      });
    throw new Error("Неожиданный OAuth-запрос: " + target);
  };
  const vapid = await ensureVapid(pool);
  await ensureUsedSources(pool);
  const githubFetch = async (url, options = {}) => {
    const target = String(url);
    if (target.includes("/login/oauth/access_token")) {
      const body = JSON.parse(options.body || "{}");
      return Response.json({ access_token: "gh-" + body.code });
    }
    if (target.endsWith("/user")) {
      const auth = options.headers?.Authorization || "";
      if (auth.includes("gh-good"))
        return Response.json({ id: 777001, login: "AllowedUser", email: null });
      return Response.json({ id: 777002, login: "intruder", email: "intruder@example.com" });
    }
    if (target.endsWith("/user/emails")) {
      return Response.json([
        { email: "gh-admin@example.com", primary: true, verified: true },
      ]);
    }
    return new Response("not found", { status: 404 });
  };
  const app = createApp({
    pool,
    vapid,
    githubFetch,
    socialFetch,
    illustrationFetch,
    sourceFetch,
    autoFetch,
    imageProxyFetch,
    mailer: async (message) => {
      sentMails.push(message);
    },
  });
  await new Promise((resolve) => {
    server = app.listen(0, "127.0.0.1", resolve);
  });
  base = "http://127.0.0.1:" + server.address().port;
  const start = await fetch(base + "/api/auth/github/start", { redirect: "manual" });
  const state = new URL(start.headers.get("location")).searchParams.get("state");
  const callback = await fetch(
    base + "/api/auth/github/callback?code=good&state=" + state,
    { redirect: "manual" },
  );
  adminToken = decodeURIComponent(callback.headers.get("location").split("token=")[1]);
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  await pool.end();
});

test("health и публичный каталог", async () => {
  const health = await api("/api/health");
  assert.equal(health.status, 200);
  assert.equal(health.data.ok, true);
  const content = await api("/api/content");
  assert.equal(content.status, 200);
  assert.ok(content.data.count >= 132);
  assert.ok(content.data.cards.every((card) => card.verificationStatus === "verified"));
});

test("регистрация, вход, профиль и синхронизация", async () => {
  const short = await api("/api/auth/register", {
    method: "POST",
    body: { email: "u@test.local", password: "123" },
  });
  assert.equal(short.status, 400);

  const registered = await api("/api/auth/register", {
    method: "POST",
    body: { email: "user@test.local", password: "password123" },
  });
  assert.equal(registered.status, 201);
  userToken = registered.data.token;
  assert.equal(registered.data.user.role, "user");

  const duplicate = await api("/api/auth/register", {
    method: "POST",
    body: { email: "user@test.local", password: "password123" },
  });
  assert.equal(duplicate.status, 409);

  const me = await api("/api/auth/me", { token: userToken });
  assert.equal(me.data.user.email, "user@test.local");

  const empty = await api("/api/profile", { token: userToken });
  assert.equal(empty.data.revision, 0);

  const saved = await api("/api/profile", {
    method: "PUT",
    token: userToken,
    body: { data: { saved: ["venus"], theme: "dark" } },
  });
  assert.equal(saved.status, 200);
  assert.equal(saved.data.revision, 1);

  const updated = await api("/api/profile", {
    method: "PUT",
    token: userToken,
    body: { data: { saved: ["venus", "mug"], theme: "dark" } },
  });
  assert.equal(updated.data.revision, 2);

  const profile = await api("/api/profile", { token: userToken });
  assert.equal(profile.data.revision, 2);
  assert.deepEqual(profile.data.data.saved, ["venus", "mug"]);

  const conflict = await api("/api/profile", {
    method: "PUT",
    token: userToken,
    body: { data: { saved: ["venus"] }, baseRevision: 1 },
  });
  assert.equal(conflict.status, 409);
  assert.equal(conflict.data.revision, 2);
  assert.deepEqual(conflict.data.data.saved, ["venus", "mug"]);
  const retried = await api("/api/profile", {
    method: "PUT",
    token: userToken,
    body: { data: { saved: ["venus", "mug", "theseus"] }, baseRevision: 2 },
  });
  assert.equal(retried.status, 200);
  assert.equal(retried.data.revision, 3);

  const unauth = await api("/api/profile");
  assert.equal(unauth.status, 401);

  const logout = await api("/api/auth/logout", { method: "POST", token: userToken });
  assert.equal(logout.status, 200);
  const afterLogout = await api("/api/auth/me", { token: userToken });
  assert.equal(afterLogout.status, 401);

  const login = await api("/api/auth/login", {
    method: "POST",
    body: { email: "user@test.local", password: "password123" },
  });
  assert.equal(login.status, 200);
  userToken = login.data.token;
  const bad = await api("/api/auth/login", {
    method: "POST",
    body: { email: "user@test.local", password: "wrong-password" },
  });
  assert.equal(bad.status, 401);
});

test("подтверждение email и восстановление пароля", async () => {
  sentMails.length = 0;
  const registered = await api("/api/auth/register", {
    method: "POST",
    body: { email: "reset@test.local", password: "oldpassword" },
  });
  assert.equal(registered.status, 201);
  assert.equal(registered.data.verificationSent, true);
  const verifyMail = sentMails.find((mail) => mail.to === "reset@test.local");
  assert.ok(verifyMail);
  const verifyToken = verifyMail.text.match(/verify-email\?token=([a-f0-9]+)/)?.[1];
  assert.ok(verifyToken);
  const verified = await fetch(base + "/api/auth/verify-email?token=" + verifyToken, {
    redirect: "manual",
  });
  assert.equal(verified.status, 302);
  assert.match(verified.headers.get("location"), /\?email=verified$/);
  const flag = await pool.query("SELECT email_verified FROM users WHERE email = $1", [
    "reset@test.local",
  ]);
  assert.equal(flag.rows[0].email_verified, true);

  const unknown = await api("/api/auth/forgot-password", {
    method: "POST",
    body: { email: "nobody@test.local" },
  });
  assert.equal(unknown.status, 200);
  const forgot = await api("/api/auth/forgot-password", {
    method: "POST",
    body: { email: "reset@test.local" },
  });
  assert.equal(forgot.status, 200);
  const resetMail = sentMails.find((mail) => mail.subject.includes("Восстановление"));
  assert.ok(resetMail);
  const resetToken = resetMail.text.match(/reset-password\?token=([a-f0-9]+)/)?.[1];
  assert.ok(resetToken);

  const short = await api("/api/auth/reset-password", {
    method: "POST",
    body: { token: resetToken, password: "123" },
  });
  assert.equal(short.status, 400);
  const reset = await api("/api/auth/reset-password", {
    method: "POST",
    body: { token: resetToken, password: "newpassword123" },
  });
  assert.equal(reset.status, 200);
  const oldLogin = await api("/api/auth/login", {
    method: "POST",
    body: { email: "reset@test.local", password: "oldpassword" },
  });
  assert.equal(oldLogin.status, 401);
  const newLogin = await api("/api/auth/login", {
    method: "POST",
    body: { email: "reset@test.local", password: "newpassword123" },
  });
  assert.equal(newLogin.status, 200);
  const reused = await api("/api/auth/reset-password", {
    method: "POST",
    body: { token: resetToken, password: "anotherpassword" },
  });
  assert.equal(reused.status, 400);
});

test("админ: карточки, источники, динамические OG и PNG", async () => {
  const forbidden = await api("/api/admin/cards", { token: userToken });
  assert.equal(forbidden.status, 403);

  const draft = {
    id: "server-card",
    type: "fact",
    category: "Космос",
    title: "Серверная карточка для проверки API",
    content:
      "Серверная карточка проверяет, что админ может опубликовать материал, а клиент получить его через публичный API и открыть страницу с метаданными.",
    detail: "Подробное объяснение серверной карточки для интеграционного теста.",
    url: "https://example.org/server-card",
    source: "Example · API",
    color: "blue",
    tags: ["api", "тест"],
    verificationStatus: "verified",
    relatedCardIds: [],
  };
  const created = await api("/api/admin/cards/server-card", {
    method: "PUT",
    token: adminToken,
    body: draft,
  });
  assert.equal(created.status, 200);
  assert.equal(created.data.card.id, "server-card");
  assert.ok(created.data.card.relatedCardIds.length > 0);

  const invalid = await api("/api/admin/cards/bad", {
    method: "PUT",
    token: adminToken,
    body: { ...draft, id: "bad", url: "http://insecure" },
  });
  assert.equal(invalid.status, 400);

  const content = await api("/api/content");
  assert.ok(content.data.cards.some((card) => card.id === "server-card"));

  const page = await fetch(base + "/card/server-card");
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.match(html, /og:title/);
  assert.match(html, /Серверная карточка/);

  const image = await fetch(base + "/share/server-card-1350.png");
  assert.equal(image.status, 200);
  assert.match(image.headers.get("content-type") ?? "", /image\/png/);
  const bytes = Buffer.from(await image.arrayBuffer());
  assert.equal(bytes.readUInt32BE(16), 1080);
  assert.equal(bytes.readUInt32BE(20), 1350);

  const hidden = await api("/api/admin/cards/server-card", {
    method: "DELETE",
    token: adminToken,
  });
  assert.equal(hidden.status, 200);
  const afterDelete = await api("/api/content");
  assert.ok(!afterDelete.data.cards.some((card) => card.id === "server-card"));

  const restored = await api("/api/admin/cards/server-card/restore", {
    method: "POST",
    token: adminToken,
  });
  assert.equal(restored.status, 200);
  const baseDeleted = await api("/api/admin/cards/venus", {
    method: "DELETE",
    token: adminToken,
  });
  assert.equal(baseDeleted.status, 200);
  const noVenus = await api("/api/content");
  assert.ok(!noVenus.data.cards.some((card) => card.id === "venus"));
  await api("/api/admin/cards/venus/restore", { method: "POST", token: adminToken });
  const venusBack = await api("/api/content");
  assert.ok(venusBack.data.cards.some((card) => card.id === "venus"));

  const source = {
    id: "server-source",
    name: "Тестовая серверная лента",
    url: "https://example.org/feed.json",
    category: "Космос",
    enabled: true,
    params: { limit: 5 },
  };
  const savedSource = await api("/api/admin/sources/server-source", {
    method: "PUT",
    token: adminToken,
    body: source,
  });
  assert.equal(savedSource.status, 200);
  const publicSources = await api("/api/feed-sources");
  assert.equal(publicSources.data.length, 1);
  assert.equal(publicSources.data[0].params.limit, 5);

  const adminSources = await api("/api/admin/sources", { token: adminToken });
  assert.ok(adminSources.data.length >= 70);
  assert.ok(adminSources.data.some((item) => item.kind === "reference"));
  const stats = await api("/api/admin/stats", { token: adminToken });
  assert.ok(stats.data.feedSources >= 71);
  assert.ok(stats.data.publishedCards >= 132);

  await api("/api/admin/sources/server-source", { method: "DELETE", token: adminToken });
  const noSources = await api("/api/feed-sources");
  assert.equal(noSources.data.length, 0);
});

test("cron добавления карточек: источники, дубли и модерация", async () => {
  const baseCard = {
    type: "fact",
    category: "Космос",
    title: "Автоматическая карточка из cron-теста",
    content:
      "Эта карточка пришла из тестового JSON-источника и должна попасть на модерацию после запуска cron-задачи.",
    detail: "Подробное объяснение автоматической карточки для интеграционного теста импорта.",
    url: "https://example.org/cron-card",
    source: "Example · Cron",
    color: "blue",
    tags: ["cron", "автоимпорт"],
    relatedCardIds: [],
  };
  const source = {
    id: "cron-source",
    name: "Cron feed",
    url: "https://feeds.example.test/cards.json",
    category: "Космос",
    enabled: true,
    kind: "json",
    moderation: "auto",
    params: { limit: 8 },
  };
  const saved = await api("/api/admin/sources/cron-source", {
    method: "PUT",
    token: adminToken,
    body: source,
  });
  assert.equal(saved.status, 200);

  feedPayload = {
    cards: [
      { ...baseCard, id: "cron-card-1" },
      { ...baseCard, id: "cron-card-2" },
    ],
  };
  process.env.CRON_SECRET = "cron-test-secret";
  const denied = await api("/api/cron/cards");
  assert.equal(denied.status, 401);
  const run = await api("/api/cron/cards", {
    headers: { Authorization: "Bearer cron-test-secret" },
  });
  assert.equal(run.status, 200);
  assert.equal(run.data.added, 0);
  assert.equal(run.data.pending, 1);
  assert.ok(run.data.rejected >= 1);
  assert.equal(run.data.activeSources, 1);
  const content = await api("/api/content");
  assert.ok(!content.data.cards.some((card) => card.id === "cron-card-1"));
  assert.ok(!content.data.cards.some((card) => card.id === "cron-card-2"));

  const adminCards = await api("/api/admin/cards", { token: adminToken });
  const pending = adminCards.data.find((row) => row.raw.id === "cron-card-1");
  assert.ok(pending);
  assert.equal(pending.published, false);

  const second = await api("/api/cron/cards", {
    headers: { Authorization: "Bearer cron-test-secret" },
  });
  assert.equal(second.status, 200);
  assert.equal(second.data.pending, 0);

  const approved = await api("/api/admin/cards/cron-card-1/approve", {
    method: "POST",
    token: adminToken,
  });
  assert.equal(approved.status, 200);
  const contentAfterApprove = await api("/api/content");
  assert.ok(contentAfterApprove.data.cards.some((card) => card.id === "cron-card-1"));

  feedPayload = {
    cards: [
      {
        ...baseCard,
        id: "cron-pending-1",
        title: "Ещё одна карточка на модерации",
        content: "Текст карточки, которая должна попасть на модерацию, а не в публичную ленту.",
      },
    ],
  };
  const manualRun = await api("/api/cron/cards", {
    headers: { Authorization: "Bearer cron-test-secret" },
  });
  assert.equal(manualRun.status, 200);
  assert.equal(manualRun.data.added, 0);
  assert.equal(manualRun.data.pending, 1);
  const contentAfter = await api("/api/content");
  assert.ok(!contentAfter.data.cards.some((card) => card.id === "cron-pending-1"));
  const stats = await api("/api/admin/stats", { token: adminToken });
  assert.ok(stats.data.pendingCards >= 1);

  await api("/api/admin/cards/cron-card-1", { method: "DELETE", token: adminToken });
  await api("/api/admin/cards/cron-pending-1", { method: "DELETE", token: adminToken });
  await api("/api/admin/sources/cron-source", { method: "DELETE", token: adminToken });
  delete process.env.CRON_SECRET;
});

test("автодобавление из Википедии отправляет карточки на модерацию", async () => {
  process.env.CRON_SECRET = "cron-test-secret";
  const previousCount = process.env.AUTO_CARDS_PER_DAY;
  process.env.AUTO_CARDS_PER_DAY = "2";
  autoFeed = {
    feed: {
      dyk: [
        {
          text: "Тестовый факт: у осьминогов три сердца.",
          html: '<a href="https://ru.wikipedia.org/wiki/Осьминог">Осьминог</a>',
        },
        {
          text: "Тестовый факт: Венера вращается очень медленно.",
          html: '<a href="https://ru.wikipedia.org/wiki/Венера">Венера</a>',
        },
      ],
      onthisday: [],
    },
    pages: {
      "Осьминог": {
        extract:
          "Осьминоги — отряд головоногих моллюсков. У них три сердца и голубая кровь, а щупальца могут двигаться независимо друг от друга.",
        url: "https://ru.wikipedia.org/wiki/Осьминог",
      },
      "Венера": {
        extract:
          "Венера — вторая планета Солнечной системы. Она вращается вокруг оси очень медленно, а год на ней короче собственных суток.",
        url: "https://ru.wikipedia.org/wiki/Венера",
      },
      "Марс": {
        extract:
          "Марс — четвёртая планета от Солнца. На нём находится самый высокий вулкан Солнечной системы — Олимп.",
        url: "https://ru.wikipedia.org/wiki/Марс",
      },
    },
  };
  const response = await api("/api/cron/cards", {
    headers: { Authorization: "Bearer cron-test-secret" },
  });
  assert.equal(response.status, 200);
  assert.equal(response.data.auto.added, 0);
  assert.equal(response.data.auto.pending, 2);
  const pendingItems = (response.data.auto.wiki.details ?? []).filter(
    (item) => item.status === "pending",
  );
  assert.equal(pendingItems.length, 2);
  for (const item of pendingItems) {
    assert.ok(!String(item.title ?? "").endsWith("…"));
  }
  const content = await api("/api/content");
  assert.ok(pendingItems.every((item) => !content.data.cards.some((card) => card.id === item.id)));

  const adminCards = await api("/api/admin/cards", { token: adminToken });
  const firstPending = adminCards.data.find((row) => row.raw.id === pendingItems[0].id);
  assert.ok(firstPending);
  assert.equal(firstPending.published, false);
  const approved = await api("/api/admin/cards/" + pendingItems[0].id, {
    method: "PUT",
    token: adminToken,
    body: { ...firstPending.raw, verificationStatus: "verified" },
  });
  assert.equal(approved.status, 200);
  const contentPublished = await api("/api/content");
  assert.ok(contentPublished.data.cards.some((card) => card.id === pendingItems[0].id));

  const repeat = await api("/api/cron/cards", {
    headers: { Authorization: "Bearer cron-test-secret" },
  });
  assert.equal(repeat.data.auto.pending, 0);

  autoFeed.feed.dyk = [
    {
      text: "Тестовый факт: у Марса самый высокий вулкан.",
      html: '<a href="https://ru.wikipedia.org/wiki/Марс">Марс</a>',
    },
  ];
  const manual = await api("/api/admin/ingest", { method: "POST", token: adminToken });
  assert.equal(manual.status, 200);
  assert.equal(manual.data.auto.pending, 1);
  const manualItem = (manual.data.auto.wiki.details ?? []).find(
    (item) => item.status === "pending",
  );
  assert.ok(manualItem);

  for (const item of [pendingItems[0], pendingItems[1], manualItem]) {
    await api("/api/admin/cards/" + item.id, { method: "DELETE", token: adminToken });
  }
  autoFeed = { feed: { dyk: [], onthisday: [] }, pages: {} };
  if (previousCount === undefined) delete process.env.AUTO_CARDS_PER_DAY;
  else process.env.AUTO_CARDS_PER_DAY = previousCount;
  delete process.env.CRON_SECRET;
});

test("автодобавление берёт источники из каждой категории и отправляет на модерацию", async () => {
  process.env.CRON_SECRET = "cron-test-secret";
  const previousCount = process.env.AUTO_CARDS_PER_DAY;
  const previousPerCategory = process.env.AUTO_CARDS_PER_CATEGORY;
  process.env.AUTO_CARDS_PER_DAY = "0";
  process.env.AUTO_CARDS_PER_CATEGORY = "1";
  await pool.query("DELETE FROM feed_sources");
  await api("/api/admin/sources/ref-space", {
    method: "PUT",
    token: adminToken,
    body: {
      id: "ref-space",
      name: "Тестовый справочный источник",
      url: "https://ref.example.test/space",
      category: "Космос",
      enabled: false,
      kind: "reference",
      params: { limit: 5 },
    },
  });
  const run = await api("/api/cron/cards", {
    headers: { Authorization: "Bearer cron-test-secret" },
  });
  assert.equal(run.status, 200);
  assert.equal(run.data.auto.reference.pending, 1);
  assert.equal(run.data.auto.reference.byCategory["Космос"], "pending");
  const item = (run.data.auto.reference.details ?? []).find((d) => d.status === "pending");
  assert.ok(item);
  assert.equal(item.title, "Космос и звёзды");
  const content = await api("/api/content");
  assert.ok(!content.data.cards.some((card) => card.id === item.id));
  const adminCards = await api("/api/admin/cards", { token: adminToken });
  const row = adminCards.data.find((entry) => entry.raw.id === item.id);
  assert.ok(row);
  assert.equal(row.published, false);
  assert.equal(row.raw.verificationStatus, "needs_review");

  await api("/api/admin/cards/" + item.id, { method: "DELETE", token: adminToken });
  await pool.query("DELETE FROM feed_sources");
  await ensureUsedSources(pool);
  if (previousCount === undefined) delete process.env.AUTO_CARDS_PER_DAY;
  else process.env.AUTO_CARDS_PER_DAY = previousCount;
  if (previousPerCategory === undefined) delete process.env.AUTO_CARDS_PER_CATEGORY;
  else process.env.AUTO_CARDS_PER_CATEGORY = previousPerCategory;
  delete process.env.CRON_SECRET;
});

test("прокси изображений для обложек Reels доступен только админу", async () => {
  const url = "https://images.example.org/photo.png";
  const ok = await api("/api/admin/image?url=" + encodeURIComponent(url), {
    token: adminToken,
  });
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get("content-type"), "image/png");
  const forbidden = await api("/api/admin/image?url=" + encodeURIComponent(url), {
    token: userToken,
  });
  assert.equal(forbidden.status, 403);
  const http = await api(
    "/api/admin/image?url=" + encodeURIComponent("http://images.example.org/photo.png"),
    { token: adminToken },
  );
  assert.equal(http.status, 400);
  const local = await api(
    "/api/admin/image?url=" + encodeURIComponent("https://127.0.0.1/photo.png"),
    { token: adminToken },
  );
  assert.equal(local.status, 400);
  const notImage = await api(
    "/api/admin/image?url=" + encodeURIComponent("https://images.example.org/missing"),
    { token: adminToken },
  );
  assert.equal(notImage.status, 502);
});

test("удаление аккаунта и ограниченный CORS", async () => {
  const registered = await api("/api/auth/register", {
    method: "POST",
    body: { email: "delete-me@test.local", password: "password123" },
  });
  assert.equal(registered.status, 201);
  const token = registered.data.token;
  const cors = await fetch(base + "/api/health", { headers: { Origin: "https://evil.example" } });
  assert.equal(cors.headers.get("access-control-allow-origin"), null);
  const removed = await api("/api/account", { method: "DELETE", token });
  assert.equal(removed.status, 200);
  const after = await api("/api/auth/me", { token });
  assert.equal(after.status, 401);
});

test("CORS для Capacitor и deep-link файлы", async () => {
  for (const origin of ["capacitor://localhost", "https://localhost"]) {
    const res = await fetch(base + "/api/health", { headers: { Origin: origin } });
    assert.equal(res.headers.get("access-control-allow-origin"), origin);
  }
  delete process.env.APPLE_TEAM_ID;
  delete process.env.ANDROID_CERT_SHA256;
  assert.equal((await api("/.well-known/apple-app-site-association")).status, 404);
  assert.equal((await api("/.well-known/assetlinks.json")).status, 404);
  process.env.APPLE_TEAM_ID = "TEAM123456";
  process.env.ANDROID_CERT_SHA256 = "aa:bb:cc";
  try {
    const aasa = await api("/.well-known/apple-app-site-association");
    assert.equal(aasa.status, 200);
    assert.ok(aasa.headers.get("content-type").includes("application/json"));
    assert.deepEqual(aasa.data.applinks.details[0].appIDs, ["TEAM123456.ru.umlenta.app"]);
    const links = await api("/.well-known/assetlinks.json");
    assert.equal(links.status, 200);
    assert.equal(links.data[0].target.package_name, "ru.umlenta.app");
    assert.deepEqual(links.data[0].target.sha256_cert_fingerprints, ["AA:BB:CC"]);
  } finally {
    delete process.env.APPLE_TEAM_ID;
    delete process.env.ANDROID_CERT_SHA256;
  }
});

test("вход в админку через GitHub OAuth с allowlist", async () => {
  process.env.GITHUB_CLIENT_ID = "client-id";
  process.env.GITHUB_CLIENT_SECRET = "client-secret";
  process.env.ADMIN_GITHUB_LOGINS = "alloweduser";
  process.env.APP_URL = "http://admin.test";
  const status = await api("/api/auth/github/status");
  assert.equal(status.data.enabled, true);
  assert.equal(status.data.callbackUrl, "http://admin.test/api/auth/github/callback");

  const start = await fetch(base + "/api/auth/github/start?redirect=/admin", {
    redirect: "manual",
  });
  assert.equal(start.status, 302);
  const authorize = new URL(start.headers.get("location"));
  assert.equal(authorize.origin, "https://github.com");
  assert.equal(authorize.searchParams.get("client_id"), "client-id");
  assert.equal(
    authorize.searchParams.get("redirect_uri"),
    "http://admin.test/api/auth/github/callback",
  );
  const state = authorize.searchParams.get("state");
  assert.ok(state);

  const callback = await fetch(
    base + "/api/auth/github/callback?code=good&state=" + state,
    { redirect: "manual" },
  );
  assert.equal(callback.status, 302);
  const location = callback.headers.get("location");
  assert.match(location, /^\/admin#token=/);
  const githubToken = decodeURIComponent(location.split("token=")[1]);
  const me = await api("/api/auth/me", { token: githubToken });
  assert.equal(me.status, 200);
  assert.equal(me.data.user.role, "admin");
  assert.equal(me.data.user.email, "gh-admin@example.com");
  const stats = await api("/api/admin/stats", { token: githubToken });
  assert.equal(stats.status, 200);

  const startDenied = await fetch(base + "/api/auth/github/start", {
    redirect: "manual",
  });
  const stateDenied = new URL(startDenied.headers.get("location")).searchParams.get("state");
  const denied = await fetch(
    base + "/api/auth/github/callback?code=bad&state=" + stateDenied,
    { redirect: "manual" },
  );
  assert.equal(denied.headers.get("location"), "/admin?github=denied");

  const invalid = await fetch(
    base + "/api/auth/github/callback?code=good&state=invalid",
    { redirect: "manual" },
  );
  assert.equal(invalid.headers.get("location"), "/admin?github=error");

  const existingUser = await pool.query(
    "SELECT id FROM users WHERE github_login = 'alloweduser'",
  );
  assert.equal(existingUser.rows.length, 1);
  await pool.query("DELETE FROM oauth_states");
});

test("подбор иллюстрации: открытый источник, затем DeepSeek, затем локальная SVG", async () => {
  const forbidden = await api("/api/admin/illustration", {
    method: "POST",
    token: userToken,
    body: { title: "Тест", category: "Космос" },
  });
  assert.equal(forbidden.status, 403);

  illustrationMode = "openverse";
  process.env.DEEPSEEK_API_KEY = "test-deepseek-key";
  const stock = await api("/api/admin/illustration", {
    method: "POST",
    token: adminToken,
    body: { title: "Космос", category: "Космос", color: "blue", mode: "pick" },
  });
  assert.equal(stock.status, 200);
  assert.equal(stock.data.image.kind, "stock");
  assert.equal(stock.data.image.author, "Test Photographer");
  assert.equal(stock.data.image.license, "CC0");
  assert.equal(stock.data.image.sourceUrl, "https://example.org/photo");

  illustrationMode = "none";
  const none = await api("/api/admin/illustration", {
    method: "POST",
    token: adminToken,
    body: { title: "Космос", category: "Космос", mode: "pick" },
  });
  assert.equal(none.status, 404);
  assert.match(none.data.error, /Сгенерировать/);

  const ai = await api("/api/admin/illustration", {
    method: "POST",
    token: adminToken,
    body: { title: "Небо", category: "Космос", mode: "generate" },
  });
  assert.equal(ai.status, 200);
  assert.equal(ai.data.image.kind, "ai");
  assert.equal(ai.data.image.author, "DeepSeek");
  assert.match(ai.data.image.url, /^data:image\/svg\+xml/);
  assert.ok(!/<script/i.test(decodeURIComponent(ai.data.image.url)));

  delete process.env.DEEPSEEK_API_KEY;
  const local = await api("/api/admin/illustration", {
    method: "POST",
    token: adminToken,
    body: { title: "Небо", category: "Космос", mode: "generate" },
  });
  assert.equal(local.status, 200);
  assert.equal(local.data.image.kind, "original");
  assert.equal(local.data.image.author, "Редакция «УмЛента»");
  assert.match(local.data.image.url, /^data:image\/svg\+xml/);
  const nextLocal = await api("/api/admin/illustration", {
    method: "POST",
    token: adminToken,
    body: {
      title: "Небо",
      category: "Космос",
      mode: "generate",
      excludeUrls: [local.data.image.url],
    },
  });
  assert.equal(nextLocal.status, 200);
  assert.equal(nextLocal.data.image.kind, "original");
  assert.notEqual(nextLocal.data.image.url, local.data.image.url);

  illustrationMode = "flowers";
  const irrelevant = await api("/api/admin/illustration", {
    method: "POST",
    token: adminToken,
    body: { title: "Сколько стоит кружка, которая уже ваша?", category: "Практические знания", mode: "pick" },
  });
  assert.equal(irrelevant.status, 404);

  illustrationMode = "mug";
  const relevant = await api("/api/admin/illustration", {
    method: "POST",
    token: adminToken,
    body: { title: "Сколько стоит кружка, которая уже ваша?", category: "Практические знания", mode: "pick" },
  });
  assert.equal(relevant.status, 200);
  assert.equal(relevant.data.image.kind, "stock");
  assert.match(relevant.data.image.url, /mug\.jpg/);

  illustrationMode = "multi";
  const first = await api("/api/admin/illustration", {
    method: "POST",
    token: adminToken,
    body: { title: "Сколько стоит кружка, которая уже ваша?", category: "Практические знания", mode: "pick" },
  });
  assert.match(first.data.image.url, /mug-1\.jpg/);
  const second = await api("/api/admin/illustration", {
    method: "POST",
    token: adminToken,
    body: {
      title: "Сколько стоит кружка, которая уже ваша?",
      category: "Практические знания",
      mode: "pick",
      excludeUrls: ["https://images.example.org/mug-1.jpg"],
    },
  });
  assert.equal(second.status, 200);
  assert.match(second.data.image.url, /mug-2\.jpg/);

  illustrationMode = "none";
  illustrationQueries.length = 0;
  const cheese = await api("/api/admin/illustration", {
    method: "POST",
    token: adminToken,
    body: {
      title: "Чтобы ужин в сочельник стал проще и экономичнее, французы плавят головки швейцарского сыра",
      content: "Французы плавят сыр раклет.",
      category: "Деньги и экономика",
      mode: "pick",
    },
  });
  assert.equal(cheese.status, 404);
  assert.ok(illustrationQueries.includes("cheese"));
  assert.ok(!illustrationQueries.includes("coins money"));

  illustrationMode = "flowers";
  illustrationQueries.length = 0;
  const eclipse = await api("/api/admin/illustration", {
    method: "POST",
    token: adminToken,
    body: {
      title: "Почему новолуние случается чаще солнечного затмения?",
      category: "Удивительные факты",
      mode: "pick",
    },
  });
  assert.equal(eclipse.status, 404);
  assert.ok(illustrationQueries.some((query) => /eclipse/i.test(query)));

  process.env.DEEPSEEK_API_KEY = "test-deepseek-key";
  illustrationMode = "openverse";
  const generated = await api("/api/admin/illustration", {
    method: "POST",
    token: adminToken,
    body: { title: "Кружка", category: "Практические знания", mode: "generate" },
  });
  assert.equal(generated.status, 200);
  assert.equal(generated.data.image.kind, "ai");
  delete process.env.DEEPSEEK_API_KEY;
});

test("ошибки клиентов, push-подписка и мониторинг", async () => {
  const posted = await api("/api/errors", {
    method: "POST",
    token: userToken,
    body: { message: "Тестовая ошибка клиента", stack: "stack", context: { page: "/" } },
  });
  assert.equal(posted.status, 201);
  const invalid = await api("/api/errors", { method: "POST", body: { message: "" } });
  assert.equal(invalid.status, 400);

  const errors = await api("/api/admin/errors", { token: adminToken });
  assert.equal(errors.status, 200);
  assert.ok(errors.data.some((row) => row.message === "Тестовая ошибка клиента"));

  const key = await api("/api/push/public-key");
  assert.ok(key.data.publicKey.length > 20);

  const subscription = {
    endpoint: "https://push.example/subscription-1",
    keys: { p256dh: "test", auth: "test" },
  };
  const subscribed = await api("/api/push/subscribe", {
    method: "POST",
    token: userToken,
    body: { subscription },
  });
  assert.equal(subscribed.status, 201);
  const stats = await api("/api/admin/stats", { token: adminToken });
  assert.equal(stats.data.pushSubscriptions, 1);

  const emptyPush = await api("/api/admin/push/test", {
    method: "POST",
    token: adminToken,
    body: { title: "Тест" },
  });
  assert.equal(emptyPush.status, 200);
  assert.equal(emptyPush.data.total, 1);

  const cronUnauthorized = await api("/api/cron/push");
  assert.equal(cronUnauthorized.status, 503);
  process.env.CRON_SECRET = "cron-test-secret";
  const cronDenied = await api("/api/cron/push");
  assert.equal(cronDenied.status, 401);
  const cron = await api("/api/cron/push", {
    headers: { Authorization: "Bearer cron-test-secret" },
  });
  assert.equal(cron.status, 200);
  assert.equal(cron.data.total, 1);
  assert.equal(cron.data.sent, 0);
  delete process.env.CRON_SECRET;
});


test("вход через соцсети: Яндекс, VK ID и Google", async () => {
  const providers = await api("/api/auth/social/providers");
  assert.equal(providers.status, 200);
  assert.deepEqual(
    providers.data.providers.map((item) => item.id),
    ["yandex", "vk", "google"],
  );
  assert.equal(
    providers.data.callbackUrls.google,
    "http://admin.test/api/auth/oauth/google/callback",
  );

  // Google: start, callback, профиль.
  const googleStart = await fetch(
    base + "/api/auth/oauth/google/start?redirect=/",
    { redirect: "manual" },
  );
  assert.equal(googleStart.status, 302);
  const googleUrl = new URL(googleStart.headers.get("location"));
  assert.equal(googleUrl.origin, "https://accounts.google.com");
  assert.equal(googleUrl.searchParams.get("client_id"), "google-client");
  assert.equal(
    googleUrl.searchParams.get("redirect_uri"),
    "http://admin.test/api/auth/oauth/google/callback",
  );
  const googleCallback = await fetch(
    base +
      "/api/auth/oauth/google/callback?code=good&state=" +
      googleUrl.searchParams.get("state"),
    { redirect: "manual" },
  );
  assert.equal(googleCallback.status, 302);
  const googleRedirect = googleCallback.headers.get("location");
  assert.match(googleRedirect, /^\/\?oauth=success&provider=google#token=/);
  const googleToken = decodeURIComponent(googleRedirect.split("token=")[1]);
  const googleMe = await api("/api/auth/me", { token: googleToken });
  assert.equal(googleMe.status, 200);
  assert.equal(googleMe.data.user.email, "social-google@example.com");
  assert.equal(googleMe.data.user.name, "Google User");
  assert.equal(googleMe.data.user.provider, "google");

  // Повторный вход через Google не создаёт дубликат.
  const googleAgainStart = await fetch(
    base + "/api/auth/oauth/google/start",
    { redirect: "manual" },
  );
  const googleAgainCallback = await fetch(
    base +
      "/api/auth/oauth/google/callback?code=again&state=" +
      new URL(googleAgainStart.headers.get("location")).searchParams.get("state"),
    { redirect: "manual" },
  );
  const googleAgainToken = decodeURIComponent(
    googleAgainCallback.headers.get("location").split("token=")[1],
  );
  const googleAgainMe = await api("/api/auth/me", { token: googleAgainToken });
  assert.equal(googleAgainMe.data.user.id, googleMe.data.user.id);
  const googleUsers = await pool.query(
    "SELECT count(*)::int AS count FROM users WHERE email = 'social-google@example.com'",
  );
  assert.equal(googleUsers.rows[0].count, 1);

  // VK ID: PKCE и device_id.
  const vkStart = await fetch(base + "/api/auth/oauth/vk/start", {
    redirect: "manual",
  });
  const vkUrl = new URL(vkStart.headers.get("location"));
  assert.equal(vkUrl.origin, "https://id.vk.ru");
  assert.equal(vkUrl.searchParams.get("code_challenge_method"), "S256");
  assert.ok((vkUrl.searchParams.get("code_challenge") || "").length >= 40);
  const vkCallback = await fetch(
    base +
      "/api/auth/oauth/vk/callback?code=vk-code&device_id=device-1&state=" +
      vkUrl.searchParams.get("state"),
    { redirect: "manual" },
  );
  assert.equal(vkCallback.status, 302);
  const vkRedirect = vkCallback.headers.get("location");
  assert.match(vkRedirect, /^\/\?oauth=success&provider=vk#token=/);
  const vkToken = decodeURIComponent(vkRedirect.split("token=")[1]);
  const vkMe = await api("/api/auth/me", { token: vkToken });
  assert.equal(vkMe.status, 200);
  assert.equal(vkMe.data.user.email, "social-vk@example.com");
  assert.equal(vkMe.data.user.name, "Вк Пользователь");
  assert.equal(vkMe.data.user.provider, "vk");

  // Яндекс ID.
  const yandexStart = await fetch(base + "/api/auth/oauth/yandex/start", {
    redirect: "manual",
  });
  const yandexUrl = new URL(yandexStart.headers.get("location"));
  assert.equal(yandexUrl.origin, "https://oauth.yandex.ru");
  const yandexCallback = await fetch(
    base +
      "/api/auth/oauth/yandex/callback?code=ya-code&state=" +
      yandexUrl.searchParams.get("state"),
    { redirect: "manual" },
  );
  assert.equal(yandexCallback.status, 302);
  const yandexRedirect = yandexCallback.headers.get("location");
  assert.match(yandexRedirect, /^\/\?oauth=success&provider=yandex#token=/);
  const yandexToken = decodeURIComponent(yandexRedirect.split("token=")[1]);
  const yandexMe = await api("/api/auth/me", { token: yandexToken });
  assert.equal(yandexMe.status, 200);
  assert.equal(yandexMe.data.user.email, "social-yandex@example.com");
  assert.equal(yandexMe.data.user.name, "Яндекс Пользователь");

  // Ошибки: неизвестный state и ненастроенный провайдер.
  const badCallback = await fetch(
    base + "/api/auth/oauth/google/callback?code=good&state=invalid",
    { redirect: "manual" },
  );
  assert.equal(badCallback.headers.get("location"), "/?oauth=error&provider=google");
  const unknown = await api("/api/auth/oauth/unknown/start");
  assert.equal(unknown.status, 503);
  await pool.query("DELETE FROM oauth_states");
});
