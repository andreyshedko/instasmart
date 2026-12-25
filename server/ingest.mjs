import { normalizeSource, readingSeconds, validateCard } from "./validate.mjs";

const MAX_ITEMS = 500;

const normalizeText = (value) =>
  String(value ?? "")
    .toLowerCase()
    .replaceAll("ё", "е")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

function isDuplicate(candidate, existing) {
  const title = normalizeText(candidate.title);
  const body = normalizeText(candidate.content);
  return existing.some((card) => {
    if (card.id === candidate.id) return false;
    return (
      normalizeText(card.title) === title ||
      normalizeText(card.content) === body
    );
  });
}

function isPrivateHost(hostname) {
  const host = hostname.toLowerCase();
  if (host === "localhost" || host.endsWith(".local")) return true;
  if (host === "::1" || host === "[::1]") return true;
  if (/^(127\.|10\.|192\.168\.|169\.254\.|0\.0\.0\.0$)/.test(host)) return true;
  const ipv4 = host.match(/^172\.(\d+)\./);
  if (ipv4 && Number(ipv4[1]) >= 16 && Number(ipv4[1]) <= 31) return true;
  return false;
}

function assertSourceUrl(url) {
  const parsed = new URL(url);
  if (!["http:", "https:"].includes(parsed.protocol))
    throw Error("URL источника должен начинаться с http:// или https://");
  if (isPrivateHost(parsed.hostname))
    throw Error("Источник не должен указывать на локальный или приватный адрес");
}

function applyParams(cards, params, now) {
  const include = (params.includeTags ?? []).map((tag) => tag.toLowerCase());
  const exclude = new Set((params.excludeTags ?? []).map((tag) => tag.toLowerCase()));
  const filtered = cards.filter((card) => {
    const seconds = readingSeconds(card.content);
    if (params.minReadingSeconds > 0 && seconds < params.minReadingSeconds) return false;
    if (params.maxReadingSeconds > 0 && seconds > params.maxReadingSeconds) return false;
    const tags = card.tags.map((tag) => tag.toLowerCase());
    if (include.length && !tags.some((tag) => include.includes(tag))) return false;
    if (tags.some((tag) => exclude.has(tag))) return false;
    if (params.maxAgeDays > 0) {
      const timestamp = Date.parse(card.publishedAt ?? card.createdAt ?? "");
      if (!Number.isFinite(timestamp)) return false;
      if (now - timestamp > params.maxAgeDays * 86_400_000) return false;
    }
    return true;
  });
  const time = (card) =>
    Date.parse(card.publishedAt ?? card.createdAt ?? "") || 0;
  if (params.order === "newest") filtered.sort((a, b) => time(b) - time(a));
  if (params.order === "oldest") filtered.sort((a, b) => time(a) - time(b));
  if (params.order === "shortest")
    filtered.sort((a, b) => readingSeconds(a.content) - readingSeconds(b.content));
  if (params.order === "random") {
    for (let i = filtered.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [filtered[i], filtered[j]] = [filtered[j], filtered[i]];
    }
  }
  return filtered.slice(0, Math.max(1, Number(params.limit) || 8));
}

async function fetchSource(source, fetchImpl, timeoutMs = 10_000) {
  assertSourceUrl(source.url);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let response;
  try {
    response = await fetchImpl(source.url, {
      signal: controller.signal,
      headers: { Accept: "application/json", "User-Agent": "UmLentaIngest/1.0" },
    });
  } finally {
    clearTimeout(timer);
  }
  if (!response.ok) throw Error("Источник ответил кодом " + response.status);
  let data;
  try {
    data = await response.json();
  } catch {
    throw Error("Источник вернул не JSON");
  }
  const list = Array.isArray(data)
    ? data
    : data &&
        typeof data === "object" &&
        Array.isArray(data.cards)
      ? data.cards
      : null;
  if (!list) throw Error("Ожидался массив карточек или объект { cards: […] }");
  return list.slice(0, MAX_ITEMS);
}

/**
 * Fetches all enabled JSON feed sources from the database and adds new cards
 * to the `cards` table. Sources with moderation="auto" are published at once,
 * sources with moderation="manual" are stored as needs_review (not public).
 */
export async function ingestSources({
  pool,
  mergedCards,
  fetchImpl = globalThis.fetch.bind(globalThis),
  now = Date.now(),
}) {
  const started = Date.now();
  const [sourcesResult, deletedResult, existingCards] = await Promise.all([
    pool.query("SELECT id, data FROM feed_sources ORDER BY id"),
    pool.query("SELECT id FROM deleted_cards"),
    mergedCards(),
  ]);
  const deleted = new Set(deletedResult.rows.map((row) => row.id));
  const known = existingCards.map((card) => ({ id: card.id, category: card.category }));
  const existing = existingCards.map((card) => ({
    id: card.id,
    title: card.title,
    content: card.content,
  }));
  const seenIds = new Set(existingCards.map((card) => card.id));
  const details = [];
  let activeSources = 0;
  let added = 0;
  let pending = 0;
  let rejected = 0;
  let skipped = 0;
  let errors = 0;

  for (const row of sourcesResult.rows) {
    let source;
    try {
      source = normalizeSource({ ...row.data, id: row.id });
    } catch (error) {
      skipped++;
      details.push({
        id: row.id,
        status: "invalid",
        error: error instanceof Error ? error.message : String(error),
      });
      continue;
    }
    if (source.enabled === false || source.kind === "reference") {
      skipped++;
      details.push({
        id: source.id,
        name: source.name,
        status: source.kind === "reference" ? "reference" : "disabled",
      });
      continue;
    }
    activeSources++;
    const detail = {
      id: source.id,
      name: source.name,
      moderation: source.moderation,
      status: "ok",
      fetched: 0,
      accepted: 0,
      added: 0,
      pending: 0,
      rejected: 0,
      skipped: 0,
    };
    try {
      const list = await fetchSource(source, fetchImpl);
      detail.fetched = list.length;
      const accepted = [];
      const status = source.moderation === "manual" ? "needs_review" : "verified";
      for (const item of list) {
        try {
          if (!item || typeof item !== "object" || Array.isArray(item))
            throw Error("Карточка должна быть объектом");
          const prepared = {
            ...item,
            category: source.category,
            verificationStatus: status,
          };
          const card = validateCard(prepared, known);
          if (seenIds.has(card.id)) {
            detail.skipped++;
            continue;
          }
          if (isDuplicate(card, existing)) {
            rejected++;
            detail.rejected++;
            continue;
          }
          accepted.push(card);
          seenIds.add(card.id);
          known.push({ id: card.id, category: card.category });
          existing.push({ id: card.id, title: card.title, content: card.content });
        } catch {
          rejected++;
          detail.rejected++;
        }
      }
      const selected = applyParams(accepted, source.params, now);
      detail.skipped += accepted.length - selected.length;
      skipped += accepted.length - selected.length;
      for (const card of selected) {
        if (deleted.has(card.id)) {
          skipped++;
          detail.skipped++;
          continue;
        }
        const inserted = await pool.query(
          `INSERT INTO cards (id, data, updated_by, updated_at) VALUES ($1, $2, NULL, now())
           ON CONFLICT (id) DO NOTHING`,
          [card.id, card],
        );
        if (!inserted.rowCount) {
          skipped++;
          detail.skipped++;
          continue;
        }
        detail.accepted++;
        if (status === "verified") {
          added++;
          detail.added++;
        } else {
          pending++;
          detail.pending++;
        }
      }
    } catch (error) {
      errors++;
      detail.status = "error";
      detail.error = error instanceof Error ? error.message : String(error);
      details.push(detail);
      continue;
    }
    details.push(detail);
  }

  const summary = {
    ok: errors === 0,
    totalSources: sourcesResult.rows.length,
    activeSources,
    added,
    pending,
    rejected,
    skipped,
    errors,
    durationMs: Date.now() - started,
    details,
  };
  await pool.query(
    `INSERT INTO ingest_runs (finished_at, status, added, pending, rejected, details)
     VALUES (now(), $1, $2, $3, $4, $5)`,
    [errors ? "partial" : "ok", added, pending, rejected, JSON.stringify(summary)],
  );
  return summary;
}
