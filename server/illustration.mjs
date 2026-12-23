import { createHash } from "node:crypto";

const categoryQueries = {
  Психология: "psychology mind emotion",
  Наука: "science laboratory physics",
  История: "history archive manuscript",
  Философия: "philosophy sculpture thinking",
  Бизнес: "business office meeting",
  "Деньги и экономика": "coins economy finance",
  Технологии: "technology circuit computer",
  "Человеческий мозг": "brain neurons mind",
  Отношения: "people conversation friendship",
  Космос: "space nebula stars",
  "Биология и природа": "nature wildlife plants",
  "Искусство и культура": "art painting museum",
  Книги: "old books library",
  "Практические знания": "tools workshop hands",
  "Удивительные факты": "macro nature pattern",
  "Логика и парадоксы": "geometry puzzle abstract",
};

const palettes = [
  ["#995c50", "#35273c", "#ffdda4"],
  ["#317783", "#132e46", "#c2f6ec"],
  ["#6b803f", "#1d382d", "#e7f0af"],
  ["#a65367", "#42213c", "#ffdbcc"],
  ["#987343", "#443329", "#ffe4a5"],
  ["#8272a9", "#352e53", "#eedbff"],
];
const colorIndexes = {
  peach: 0,
  blue: 1,
  green: 2,
  rose: 3,
  sand: 4,
  lavender: 5,
};

function hashString(value) {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function dataUrl(svg) {
  return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
}

export function generateLocalSvg(card) {
  const seed = hashString((card.id ?? "") + (card.category ?? "") + (card.title ?? ""));
  const index = colorIndexes[card.color] ?? seed % palettes.length;
  const [light, dark, ink] = palettes[index];
  const cx = 150 + (seed % 180);
  const cy = 110 + ((seed >> 5) % 80);
  const radius = 50 + ((seed >> 9) % 45);
  const rotation = ((seed >> 13) % 60) - 30;
  const ellipse = 70 + ((seed >> 17) % 70);
  const accentX = 60 + ((seed >> 21) % 360);
  const accentY = 40 + ((seed >> 24) % 210);
  let lines = "";
  for (let i = 0; i < 4; i++) {
    const y = 60 + i * 48 + ((seed >> (i * 3)) % 18);
    lines += `<path d="M40 ${y} C160 ${y - 24} 300 ${y + 26} 440 ${y - 8}" fill="none" stroke="${ink}" stroke-opacity=".16" stroke-width="2"/>`;
  }
  let dots = "";
  for (let i = 0; i < 9; i++) {
    const x = 30 + ((seed >> (i + 1)) % 420);
    const y = 24 + ((seed >> (i + 4)) % 252);
    dots += `<circle cx="${x}" cy="${y}" r="${i % 3 === 0 ? 2.4 : 1.4}" fill="${ink}" opacity=".55"/>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="300" viewBox="0 0 480 300">
  <defs><radialGradient id="bg" cx="30%" cy="25%" r="95%"><stop offset="0" stop-color="${light}"/><stop offset="1" stop-color="${dark}"/></radialGradient></defs>
  <rect width="480" height="300" fill="url(#bg)"/>
  ${lines}${dots}
  <ellipse cx="${cx}" cy="${cy}" rx="${radius + ellipse}" ry="${Math.max(24, radius * 0.36)}" transform="rotate(${rotation} ${cx} ${cy})" fill="none" stroke="${ink}" stroke-opacity=".65" stroke-width="2"/>
  <circle cx="${cx}" cy="${cy}" r="${radius}" fill="${ink}" opacity=".9"/>
  <circle cx="${cx - radius * 0.32}" cy="${cy - radius * 0.34}" r="${radius * 0.42}" fill="${light}" opacity=".45"/>
  <circle cx="${accentX}" cy="${accentY}" r="7" fill="${ink}" opacity=".8"/>
  <path d="M24 270 H456" stroke="${ink}" stroke-opacity=".35" stroke-width="1"/>
</svg>`;
}

export function sanitizeGeneratedSvg(content) {
  const raw = String(content ?? "");
  const match = /<svg[\s\S]*?<\/svg>/i.exec(raw);
  if (!match) throw Error("Модель не вернула SVG");
  let svg = match[0]
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, "")
    .replace(/<iframe[\s\S]*?<\/iframe>/gi, "")
    .replace(/<object[\s\S]*?<\/object>/gi, "")
    .replace(/<embed[\s\S]*?>/gi, "")
    .replace(/<image[\s\S]*?>/gi, "")
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "");
  if (/javascript:|data:text\/html|https?:\/\/(?!www\.w3\.org)/i.test(svg))
    throw Error("SVG содержит недопустимые ссылки");
  if (!/\sxmlns=/.test(svg))
    svg = svg.replace("<svg", '<svg xmlns="http://www.w3.org/2000/svg"');
  if (!/\sviewBox=/i.test(svg))
    svg = svg.replace("<svg", '<svg viewBox="0 0 480 300"');
  if (svg.length > 120_000) throw Error("SVG слишком большой");
  return svg;
}

async function fetchJson(fetchImpl, url, options, timeoutMs = 8000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(url, { ...options, signal: controller.signal });
    if (!response.ok) throw Error("HTTP " + response.status);
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

async function searchOpenverse(query, licenses, fetchImpl) {
  const url =
    "https://api.openverse.org/v1/images/?q=" +
    encodeURIComponent(query) +
    "&license=" +
    encodeURIComponent(licenses) +
    "&page_size=8&mature=false";
  const data = await fetchJson(
    fetchImpl,
    url,
    { headers: { Accept: "application/json", "User-Agent": "lyubopytno/1.0" } },
    7000,
  );
  const results = Array.isArray(data?.results) ? data.results : [];
  const allowed = new Set(licenses.split(","));
  for (const item of results) {
    if (typeof item?.url !== "string" || !item.url.startsWith("https://")) continue;
    if (!allowed.has(String(item.license))) continue;
    if ((item.width ?? 0) > 0 && item.width < 600) continue;
    if ((item.height ?? 0) > 0 && item.height < 300) continue;
    const licenseLabel =
      item.license === "cc0"
        ? "CC0"
        : item.license === "pdm"
          ? "Public Domain Mark"
          : "CC BY " + (item.license_version || "");
    return {
      url: item.url,
      alt: String(item.title || "Иллюстрация").slice(0, 200),
      author: String(item.creator || "Неизвестный автор").slice(0, 160),
      license: licenseLabel.trim(),
      sourceUrl: String(item.foreign_landing_url || item.detail_url || "https://openverse.org/"),
      kind: "stock",
    };
  }
  return null;
}

async function generateWithDeepSeek(card, options) {
  const key = options.deepseekKey ?? process.env.DEEPSEEK_API_KEY;
  if (!key) return null;
  const model = options.deepseekModel ?? process.env.DEEPSEEK_MODEL ?? "deepseek-chat";
  const prompt = [
    "Создай оригинальную минималистичную векторную иллюстрацию для карточки журнала.",
    "Формат SVG 480×300, без текста и букв, без внешних ссылок и изображений.",
    "Только безопасные фигуры и градиенты. Верни только код <svg>...</svg>.",
    "Карточка:",
    "Категория: " + (card.category ?? ""),
    "Заголовок: " + (card.title ?? ""),
    "Текст: " + String(card.content ?? "").slice(0, 600),
    "Легенда: " + (card.legend ?? ""),
    "Цветовая основа: " + (card.color ?? "peach"),
  ].join("\n");
  const data = await fetchJson(
    options.fetchImpl,
    options.deepseekUrl ?? "https://api.deepseek.com/chat/completions",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + key,
      },
      body: JSON.stringify({
        model,
        messages: [
          {
            role: "system",
            content:
              "Ты иллюстратор. Возвращай только валидный SVG без Markdown и пояснений.",
          },
          { role: "user", content: prompt },
        ],
        temperature: 0.9,
        max_tokens: 1800,
        stream: false,
      }),
    },
    20_000,
  );
  const content = data?.choices?.[0]?.message?.content;
  const svg = sanitizeGeneratedSvg(content);
  return {
    url: dataUrl(svg),
    alt: `AI-иллюстрация к карточке «${card.title ?? ""}»`,
    author: "DeepSeek",
    license: "Оригинальная AI-иллюстрация проекта",
    kind: "ai",
  };
}

export async function findIllustration(card, options = {}) {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const category = String(card.category ?? "");
  const query = [categoryQueries[category] ?? "editorial abstract", card.legend ?? ""]
    .join(" ")
    .trim();
  // 1. Recommended free sources first: CC0/Public Domain, then CC BY with attribution.
  for (const licenses of ["cc0,pdm", "by"]) {
    try {
      const found = await searchOpenverse(query, licenses, fetchImpl);
      if (found) return found;
    } catch {
      /* try next source */
    }
  }
  // 2. Fallback: DeepSeek generates an original SVG if an API key is configured.
  try {
    const generated = await generateWithDeepSeek(card, {
      fetchImpl,
      deepseekKey: options.deepseekKey,
      deepseekModel: options.deepseekModel,
      deepseekUrl: options.deepseekUrl,
    });
    if (generated) return generated;
  } catch {
    /* fall through to built-in editorial illustration */
  }
  // 3. Local deterministic SVG so the card always has an illustration.
  const svg = generateLocalSvg(card);
  return {
    url: dataUrl(svg),
    alt: `Оригинальная иллюстрация к карточке «${card.title ?? ""}»`,
    author: "Редакция «Любопытно»",
    license: "Оригинальная визуальная композиция проекта",
    kind: "original",
  };
}
