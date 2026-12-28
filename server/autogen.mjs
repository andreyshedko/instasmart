import { createHash } from "node:crypto";
import { validateCard } from "./validate.mjs";

const COLORS = ["peach", "blue", "green", "rose", "sand", "lavender"];
const BAD_EVENT = /катастроф|теракт|погиб|убит|обстрел|войн|авар|жертв|траур|взрыв|стрельб|крушен/i;

const CATEGORY_RULES = [
  [/косм|планет|лун[аыу]|марс|звезд|комет|астро|телескоп|орбит|галактик/i, "Космос"],
  [/мозг|нейрон|память|вниман|психолог|мышлен/i, "Человеческий мозг"],
  [/животн|растен|вид[аы]?|биолог|эволюц|птиц|рыб|насеком|природ/i, "Биология и природа"],
  [/книг|роман|поэт|писател|литератур|рукопис|библиотек/i, "Книги"],
  [/художник|картин|живопис|музык|архитектур|театр|скульптур|искусств/i, "Искусство и культура"],
  [/философ|мыслител|этик|логик|парадокс/i, "Философия"],
  [/сыр|блюд|кухн|рецепт|еда|ужин|рождеств|праздник|ярмарк/i, "Удивительные факты"],
  [/деньг|банк|экономик|экономист|экономическ|монет|валют|торгов|бюджет|налог|финанс/i, "Деньги и экономика"],
  [/компьютер|интернет|программ|робот|технолог|спутник|лазер/i, "Технологии"],
  [/язык|слово|букв|письмен|азбук|текст/i, "Психология"],
  [/город|страна|импер|король|царь|революц|договор|битв|открыт|изобрёл|изобрел/i, "История"],
];

function clean(value) {
  return String(value ?? "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\[[^\]]*\]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function wordCount(value) {
  return String(value).split(/\s+/).filter(Boolean).length;
}

/**
 * Собирает текст только из целых предложений (без обрыва на полуслове и без «…»).
 * Если первое предложение длиннее лимита — режет по границе придаточной части
 * или по словам и ставит точку, чтобы карточка не выглядела недогруженной.
 */
function completeText(value, maxChars, maxWords) {
  const text = clean(value);
  if (!text) return "";
  if (text.length <= maxChars && wordCount(text) <= maxWords) return text;
  const sentences = text.split(/(?<=[.!?])\s+/).filter(Boolean);
  let result = "";
  for (const sentence of sentences) {
    const candidate = result ? result + " " + sentence : sentence;
    if (candidate.length <= maxChars && wordCount(candidate) <= maxWords) result = candidate;
    else break;
  }
  if (result) return result;
  const first = sentences[0] || text;
  if (first.length <= 650 && wordCount(first) <= 95) return first;
  const words = first.split(/\s+/);
  let cut = words.slice(0, Math.min(maxWords, 90)).join(" ");
  if (cut.length > maxChars + 120) cut = cut.slice(0, maxChars + 120);
  const clause = cut.match(/^(.+[.;:!?])(?:\s|$)/);
  if (clause) return clause[1];
  return cut.replace(/\s*[,;:\-—]?\s*[^,;:\-—]*$/, "").trimEnd() + ".";
}

function categoryFor(text) {
  for (const [pattern, category] of CATEGORY_RULES) {
    if (pattern.test(text)) return category;
  }
  return "Удивительные факты";
}

function tagsFor(category, title, text) {
  const words = `${title} ${text}`
    .toLowerCase()
    .replaceAll("ё", "е")
    .match(/[а-яa-z]{5,}/g);
  const stop = new Set([
    "который", "которая", "которое", "которые", "чтобы", "после", "перед", "через",
    "также", "может", "можно", "более", "самый", "самая", "было", "были", "стал",
    "стала", "этого", "этой", "этом", "своей", "своих", "него", "нему", "только",
  ]);
  const keywords = [];
  for (const word of words ?? []) {
    if (!stop.has(word) && !keywords.includes(word)) keywords.push(word);
    if (keywords.length >= 4) break;
  }
  const base = category.toLowerCase().replace(/\s+/g, "-");
  return [...new Set([base, "википедия", ...keywords])].slice(0, 6);
}

function pageTitleFromHref(href) {
  if (!href) return null;
  try {
    const url = new URL(href, "https://ru.wikipedia.org");
    if (!url.pathname.startsWith("/wiki/")) return null;
    const raw = decodeURIComponent(url.pathname.slice("/wiki/".length));
    if (!raw || raw.includes(":")) return null;
    return raw.replaceAll("_", " ");
  } catch {
    return null;
  }
}

async function fetchJson(url, fetchImpl, timeoutMs = 8000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(url, {
      signal: controller.signal,
      headers: {
        Accept: "application/json",
        "User-Agent": "UmLentaBot/1.0 (https://umlenta.app)",
      },
    });
    if (!response.ok) throw Error("HTTP " + response.status);
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

async function fetchPageExtract(title, fetchImpl) {
  const url =
    "https://ru.wikipedia.org/w/api.php?action=query&format=json&redirects=1" +
    "&prop=extracts%7Cinfo&exintro=1&explaintext=1&inprop=url&titles=" +
    encodeURIComponent(title);
  const data = await fetchJson(url, fetchImpl);
  const pages = data?.query?.pages;
  if (!pages || typeof pages !== "object") return null;
  for (const page of Object.values(pages)) {
    const extract = clean(page?.extract);
    const pageUrl = page?.fullurl;
    if (!extract || typeof pageUrl !== "string" || !pageUrl.startsWith("https://"))
      continue;
    return {
      title: clean(page?.title) || title,
      extract,
      url: pageUrl,
    };
  }
  return null;
}

function buildCandidate({ hook, page, sourceName, type = "fact" }) {
  let title = clean(hook).replace(/[.!?]+$/, "");
  if (title.length < 12) title = clean(page.title).replace(/[.!?]+$/, "");
  if (title.length > 180)
    title = clean(page.title).replace(/[.!?]+$/, "") || completeText(hook, 160, 26).replace(/[.!?]+$/, "");
  const content = completeText(page.extract, 520, 95);
  if (title.length < 12 || content.length < 40 || content.endsWith("…")) return null;
  const category = categoryFor(`${title} ${content}`);
  const detail = completeText(page.extract, 1500, 230) || content;
  const hash = createHash("sha1").update(page.title + "|" + title).digest("hex");
  return {
    id: "wiki-" + hash.slice(0, 10),
    type,
    category,
    title,
    content,
    detail: detail.length > content.length ? detail : detail + " " + completeText(hook, 300, 45),
    url: page.url,
    source: `${sourceName} (CC BY-SA) · ${page.title}`,
    color: COLORS[parseInt(hash.slice(0, 2), 16) % COLORS.length],
    tags: tagsFor(category, title, content),
    verificationStatus: "verified",
    relatedCardIds: [],
    publishedAt: new Date().toISOString(),
  };
}

async function collectCandidates(fetchImpl, now) {
  const date = new Date(now);
  const yyyy = date.getUTCFullYear();
  const mm = String(date.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(date.getUTCDate()).padStart(2, "0");
  let feed = null;
  try {
    feed = await fetchJson(
      `https://ru.wikipedia.org/api/rest_v1/feed/featured/${yyyy}/${mm}/${dd}`,
      fetchImpl,
    );
  } catch {
    feed = null;
  }
  const candidates = [];
  const seenPages = new Set();

  for (const item of Array.isArray(feed?.dyk) ? feed.dyk : []) {
    const hook = clean(item?.text);
    if (!hook) continue;
    const hrefMatch = String(item?.html ?? "").match(/href="([^"]+)"/);
    const title = pageTitleFromHref(hrefMatch?.[1]);
    if (!title || seenPages.has(title)) continue;
    seenPages.add(title);
    try {
      const page = await fetchPageExtract(title, fetchImpl);
      if (!page) continue;
      const candidate = buildCandidate({ hook, page, sourceName: "Википедия" });
      if (candidate) candidates.push(candidate);
    } catch {
      /* skip this item */
    }
  }

  if (!candidates.length) {
    for (const item of Array.isArray(feed?.onthisday) ? feed.onthisday : []) {
      const eventText = clean(item?.text);
      const year = item?.year;
      if (!eventText || !year || BAD_EVENT.test(eventText)) continue;
      const page = (Array.isArray(item?.pages) ? item.pages : [])
        .map((entry) => ({
          title: clean(entry?.titles?.canonical || entry?.titles?.normalized),
          extract: clean(entry?.extract),
          url: entry?.content_urls?.desktop?.page,
        }))
        .find(
          (entry) =>
            entry.title &&
            !/^\d+_год$|_год$|год$/.test(entry.title.replaceAll(" ", "_")) &&
            entry.extract &&
            entry.extract.length >= 60 &&
            typeof entry.url === "string" &&
            entry.url.startsWith("https://"),
        );
      if (!page || seenPages.has(page.title)) continue;
      seenPages.add(page.title);
      const candidate = buildCandidate({
        hook: `В ${year} году: ${eventText}`,
        page,
        sourceName: "Википедия",
        type: "history",
      });
      if (candidate) candidates.push(candidate);
      if (candidates.length >= 6) break;
    }
  }
  return candidates;
}

/**
 * Fully automatic daily card generation: takes Wikipedia "Did you know"
 * (with "On this day" as fallback), builds validated cards and adds them to
 * the catalog. No manual source configuration is required.
 */
export async function generateAutoCards({
  pool,
  mergedCards,
  fetchImpl = globalThis.fetch.bind(globalThis),
  now = Date.now(),
  count = Number(process.env.AUTO_CARDS_PER_DAY ?? 2),
}) {
  if (!Number.isFinite(count) || count <= 0) {
    return { added: 0, pending: 0, rejected: 0, skipped: 0, details: [] };
  }
  const limit = Math.min(10, Math.max(1, Math.round(count)));
  const existingCards = await mergedCards();
  const deletedRows = await pool.query("SELECT id FROM deleted_cards");
  const deleted = new Set(deletedRows.rows.map((row) => row.id));
  const known = existingCards.map((card) => ({ id: card.id, category: card.category }));
  const existing = existingCards.map((card) => ({
    id: card.id,
    title: card.title,
    content: card.content,
  }));
  const normalize = (value) =>
    String(value ?? "")
      .toLowerCase()
      .replaceAll("ё", "е")
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .trim();
  const seenIds = new Set(existingCards.map((card) => card.id));
  // Автоматически добавленные карточки не публикуются сразу — только на модерацию.
  const status = "needs_review";
  const details = [];
  let added = 0;
  let pending = 0;
  let rejected = 0;
  let skipped = 0;
  let candidates = [];
  try {
    candidates = await collectCandidates(fetchImpl, now);
  } catch (error) {
    return {
      added: 0,
      pending: 0,
      rejected: 0,
      skipped: 0,
      error: error instanceof Error ? error.message : String(error),
      details: [],
    };
  }
  for (const candidate of candidates) {
    if (added + pending >= limit) break;
    const detail = { title: candidate.title, url: candidate.url, status: "skipped" };
    try {
      const prepared = { ...candidate, verificationStatus: status };
      const card = validateCard(prepared, known);
      if (seenIds.has(card.id) || deleted.has(card.id)) {
        skipped++;
        detail.reason = "duplicate";
        details.push(detail);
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
        continue;
      }
      const inserted = await pool.query(
        `INSERT INTO cards (id, data, updated_by, updated_at) VALUES ($1, $2, NULL, now())
         ON CONFLICT (id) DO NOTHING`,
        [card.id, card],
      );
      if (!inserted.rowCount) {
        skipped++;
        detail.reason = "exists";
        details.push(detail);
        continue;
      }
      seenIds.add(card.id);
      known.push({ id: card.id, category: card.category });
      existing.push({ id: card.id, title: card.title, content: card.content });
      if (status === "verified") added++;
      else pending++;
      detail.id = card.id;
      detail.status = status === "verified" ? "added" : "pending";
      details.push(detail);
    } catch (error) {
      rejected++;
      detail.status = "rejected";
      detail.error = error instanceof Error ? error.message : String(error);
      details.push(detail);
    }
  }
  const summary = { added, pending, rejected, skipped, details };
  await pool.query(
    `INSERT INTO ingest_runs (finished_at, status, added, pending, rejected, details)
     VALUES (now(), $1, $2, $3, $4, $5)`,
    ["auto", added, pending, rejected, JSON.stringify({ auto: summary })],
  );
  return summary;
}
