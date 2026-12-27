import { createHash } from "node:crypto";
import { CATEGORIES, normalizeSource, validateCard } from "./validate.mjs";
import { ensureRussian } from "./translate.mjs";

const COLORS = ["peach", "blue", "green", "rose", "sand", "lavender"];
const FETCH_TIMEOUT_MS = 3000;
const CONCURRENCY = 8;

const decodeEntities = (value) =>
  String(value ?? "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#0?39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, num) => String.fromCodePoint(Number(num)));

const cleanText = (value) =>
  decodeEntities(String(value ?? "").replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ")
    .trim();

function clip(value, maxChars) {
  const text = cleanText(value);
  if (text.length <= maxChars) return text;
  const cut = text.slice(0, maxChars - 1);
  const sentence = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("! "), cut.lastIndexOf("? "));
  if (sentence > maxChars * 0.55) return cut.slice(0, sentence + 1).trim();
  const space = cut.lastIndexOf(" ");
  return (space > maxChars * 0.55 ? cut.slice(0, space) : cut).trimEnd() + "…";
}

function completeSentenceText(value, maxChars) {
  const text = cleanText(value);
  if (!text) return "";
  if (text.length <= maxChars) return text;
  const sentences = text.split(/(?<=[.!?])\s+/).filter(Boolean);
  let result = "";
  for (const sentence of sentences) {
    const candidate = result ? result + " " + sentence : sentence;
    if (candidate.length <= maxChars) result = candidate;
    else break;
  }
  if (result) return result;
  return sentences[0] && sentences[0].length <= 600 ? sentences[0] : clip(sentences[0] || text, maxChars);
}

function normalize(value) {
  return String(value ?? "")
    .toLowerCase()
    .replaceAll("ё", "е")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

function parseMeta(html) {
  const meta = {};
  for (const tag of html.match(/<meta\b[^>]*>/gi) ?? []) {
    const key =
      tag.match(/(?:name|property)\s*=\s*["']([^"']+)["']/i)?.[1]?.toLowerCase();
    const content = tag.match(/content\s*=\s*["']([^"']*)["']/i)?.[1];
    if (key && content) meta[key] = decodeEntities(content);
  }
  return meta;
}

function extractPage(html, fallbackTitle) {
  const meta = parseMeta(html);
  const h1 = html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1];
  const titleTag = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1];
  let title = cleanText(h1 || meta["og:title"] || meta.title || titleTag || fallbackTitle);
  const siteSuffix = title.split(/\s+[|—–-]\s+/)[0]?.trim();
  if (siteSuffix && siteSuffix.length >= 14 && siteSuffix.length < title.length - 4)
    title = siteSuffix;
  title = clip(title, 118).replace(/[.!?]+$/, "");
  const scope =
    html.match(/<article\b[^>]*>([\s\S]*?)<\/article>/i)?.[1] ||
    html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1] ||
    html;
  const paragraphs = [];
  for (const match of scope.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)) {
    const text = cleanText(match[1]);
    if (text.length >= 60 && !/cookie|подпис|javascript|браузер/i.test(text)) {
      if (!paragraphs.includes(text)) paragraphs.push(text);
      if (paragraphs.length >= 6) break;
    }
  }
  const description = cleanText(meta.description || meta["og:description"]);
  const bodyText =
    paragraphs.length > 0
      ? paragraphs.slice(0, 2).join(" ")
      : description || paragraphs.join(" ");
  const content = completeSentenceText(bodyText || description, 420);
  const detailBase = paragraphs.length > 0 ? paragraphs.slice(0, 4).join(" ") : description || bodyText;
  const detail = completeSentenceText(detailBase || content, 900);
  return { title, content, detail: detail.length > content.length ? detail : completeSentenceText(content + " " + description, 900) };
}

function tagsFor(category, title) {
  const words = normalize(title)
    .split(" ")
    .filter((word) => word.length >= 5);
  return [...new Set([category.toLowerCase().replace(/\s+/g, "-"), ...words.slice(0, 3), "источник"])].slice(0, 5);
}

function typeFor(category) {
  if (["Наука", "Космос", "Биология и природа", "Технологии"].includes(category)) return "science";
  if (category === "История") return "history";
  if (category === "Книги") return "book";
  if (category === "Психология" || category === "Человеческий мозг") return "fact";
  return "fact";
}

/**
 * Adds one draft card per category (needs_review) from the reference sources
 * that are already present in feed_sources, rotating through them over time.
 */
export async function generateReferenceCards({
  pool,
  mergedCards,
  fetchImpl = globalThis.fetch.bind(globalThis),
  now = Date.now(),
  perCategory = Number(process.env.AUTO_CARDS_PER_CATEGORY ?? 1),
}) {
  const limit = Math.min(3, Math.max(0, Math.round(Number(perCategory) || 0)));
  if (limit <= 0) return { pending: 0, rejected: 0, skipped: 0, byCategory: {}, details: [] };

  const [published, pendingRows, deletedRows, sourceRows, usedRows] = await Promise.all([
    mergedCards(),
    pool.query("SELECT id, data FROM cards WHERE data->>'verificationStatus' = 'needs_review'"),
    pool.query("SELECT id FROM deleted_cards"),
    pool.query("SELECT id, data FROM feed_sources ORDER BY id"),
    pool.query("SELECT key, value FROM settings WHERE key LIKE 'ref_used:%'"),
  ]);
  const byId = new Map();
  for (const card of [...published, ...pendingRows.rows.map((row) => row.data)]) {
    if (card?.id) byId.set(card.id, card);
  }
  const existing = [...byId.values()];
  const known = existing.map((card) => ({ id: card.id, category: card.category }));
  const deleted = new Set(deletedRows.rows.map((row) => row.id));
  const seenIds = new Set(existing.map((card) => card.id));
  const used = new Map(
    usedRows.rows.map((row) => [row.key.slice("ref_used:".length), Number(row.value) || 0]),
  );
  const sources = [];
  for (const row of sourceRows.rows) {
    try {
      const source = normalizeSource({ ...row.data, id: row.id });
      if (source.kind !== "reference" || !source.url.startsWith("https://")) continue;
      if (!CATEGORIES.includes(source.category)) continue;
      sources.push(source);
    } catch {
      /* skip invalid source */
    }
  }
  const categories = CATEGORIES.map((category) => ({
    category,
    sources: sources
      .filter((source) => source.category === category)
      .sort((a, b) => (used.get(a.id) ?? 0) - (used.get(b.id) ?? 0) || a.id.localeCompare(b.id)),
  })).filter((entry) => entry.sources.length > 0);

  const details = [];
  const byCategory = {};
  let pending = 0;
  let rejected = 0;
  let skipped = 0;
  const queue = [...categories];
  async function processCategory(entry) {
    const perCategoryAdded = { count: 0 };
    for (const source of entry.sources.slice(0, 2)) {
      if (perCategoryAdded.count >= limit) break;
      const detail = {
        category: entry.category,
        sourceId: source.id,
        sourceName: source.name,
        url: source.url,
        status: "skipped",
      };
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
        let response;
        try {
          response = await fetchImpl(source.url, {
            signal: controller.signal,
            headers: {
              Accept: "text/html,application/xhtml+xml",
              "User-Agent": "UmLentaBot/1.0 (https://umlenta.app)",
            },
          });
        } finally {
          clearTimeout(timer);
        }
        if (!response.ok) throw Error("HTTP " + response.status);
        const type = response.headers.get("content-type") || "";
        if (!/html|text\/plain/i.test(type)) throw Error("Не HTML-страница");
        const html = (await response.text()).slice(0, 500_000);
        const page = extractPage(html, source.name);
        if (page.title.length < 12 || page.content.length < 60)
          throw Error("Слишком мало текста для карточки");
        const titleRu = await ensureRussian(page.title, { fetchImpl });
        if (!titleRu) throw Error("Не удалось перевести заголовок на русский");
        const contentRu = await ensureRussian(page.content, { fetchImpl });
        if (!contentRu || contentRu.length < 40)
          throw Error("Не удалось перевести текст на русский");
        const title = cleanText(titleRu).slice(0, 140).replace(/[.!?]+$/, "");
        const content = cleanText(contentRu).slice(0, 460);
        const hash = createHash("sha1")
          .update(source.url + "|" + page.title)
          .digest("hex");
        const candidate = {
          id: "ref-" + hash.slice(0, 10),
          type: typeFor(entry.category),
          category: entry.category,
          title,
          content,
          detail: clip(content + " Первоисточник: " + source.name + ".", 900),
          url: source.url,
          source: source.name,
          color: COLORS[parseInt(hash.slice(0, 2), 16) % COLORS.length],
          tags: tagsFor(entry.category, title),
          verificationStatus: "needs_review",
          relatedCardIds: [],
          publishedAt: new Date(now).toISOString(),
        };
        const card = validateCard(candidate, known);
        if (seenIds.has(card.id) || deleted.has(card.id)) {
          skipped++;
          detail.status = "duplicate";
          details.push(detail);
          await pool.query(
            "INSERT INTO settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value",
            ["ref_used:" + source.id, String(now)],
          );
          continue;
        }
        const titleNorm = normalize(card.title);
        const contentNorm = normalize(card.content);
        if (
          existing.some(
            (item) =>
              item.id !== card.id &&
              (normalize(item.title) === titleNorm || normalize(item.content) === contentNorm),
          )
        ) {
          rejected++;
          detail.status = "duplicate";
          details.push(detail);
          await pool.query(
            "INSERT INTO settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value",
            ["ref_used:" + source.id, String(now)],
          );
          continue;
        }
        const inserted = await pool.query(
          `INSERT INTO cards (id, data, updated_by, updated_at) VALUES ($1, $2, NULL, now())
           ON CONFLICT (id) DO NOTHING`,
          [card.id, card],
        );
        if (!inserted.rowCount) {
          skipped++;
          detail.status = "exists";
          details.push(detail);
          continue;
        }
        pending++;
        perCategoryAdded.count++;
        seenIds.add(card.id);
        existing.push({ id: card.id, title: card.title, content: card.content });
        known.push({ id: card.id, category: card.category });
        detail.id = card.id;
        detail.title = card.title;
        detail.status = "pending";
        details.push(detail);
        byCategory[entry.category] = detail.status;
        await pool.query(
          "INSERT INTO settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value",
          ["ref_used:" + source.id, String(now)],
        );
      } catch (error) {
        skipped++;
        detail.error = error instanceof Error ? error.message : String(error);
        details.push(detail);
        await pool.query(
          "INSERT INTO settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value",
          ["ref_used:" + source.id, String(now)],
        );
      }
    }
    if (!byCategory[entry.category]) byCategory[entry.category] = "skipped";
  }
  async function worker() {
    while (queue.length) {
      const entry = queue.shift();
      if (entry) await processCategory(entry);
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, categories.length) }, worker));

  const summary = { pending, rejected, skipped, byCategory, details };
  await pool.query(
    `INSERT INTO ingest_runs (finished_at, status, added, pending, rejected, details)
     VALUES (now(), 'categories', 0, $1, $2, $3)`,
    [pending, rejected, JSON.stringify({ reference: { pending, rejected, skipped, byCategory } })],
  );
  return summary;
}
