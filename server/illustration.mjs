import { createHash } from "node:crypto";

const categoryQueries = {
  Психология: "psychology mind",
  Наука: "science laboratory",
  История: "history archive",
  Философия: "philosophy sculpture",
  Бизнес: "business office",
  "Деньги и экономика": "coins money",
  Технологии: "technology computer",
  "Человеческий мозг": "brain",
  Отношения: "people talking",
  Космос: "space nebula",
  "Биология и природа": "nature wildlife",
  "Искусство и культура": "painting museum",
  Книги: "old books",
  "Практические знания": "workshop tools",
  "Удивительные факты": "macro nature",
  "Логика и парадоксы": "puzzle geometry",
};

// Русские визуальные ключи → конкретные английские запросы для Openverse.
// Openverse ищет по английским метаданным, поэтому запрос строится из темы
// карточки, а не только из категории.
const titleRules = [
  [/затмен/i, "solar eclipse"],
  [/новолун/i, "new moon"],
  [/лун[аеуы][^.!?]{0,60}солнц|солнц[^.!?]{0,60}лун[аеуы]/i, "solar eclipse"],
  [/кружк|чашк|бокал/i, "mug cup"],
  [/сыр/i, "cheese"],
  [/пицц/i, "pizza"],
  [/хлеб|булк|батон/i, "bread"],
  [/торт|пирог|печен|десерт|конфет|шоколад/i, "cake dessert"],
  [/суп|ложк|вилк|тарелк|кастрюл|сковород/i, "soup spoon kitchen"],
  [/кухн|блюд|рецепт|ужин|обед|завтрак|еда|продукт/i, "food kitchen"],
  [/рождеств|сочельник/i, "christmas"],
  [/ёлк|елк|снег|зим/i, "winter snow"],
  [/ярмарк/i, "christmas market"],
  [/подар/i, "gift box"],
  [/кофе/i, "coffee cup"],
  [/монет/i, "coins"],
  [/осьминог/i, "octopus"],
  [/венер/i, "venus planet"],
  [/лун[аеуы]/i, "moon"],
  [/солнц/i, "sun"],
  [/марс/i, "mars planet"],
  [/земл/i, "earth planet"],
  [/телескоп/i, "telescope"],
  [/ракет/i, "rocket"],
  [/спутник/i, "satellite"],
  [/компас/i, "compass map"],
  [/орбит|вращ|оборот вокруг|собственн[а-я]* ос/i, "moon orbit planet"],
  [/корабл|парус/i, "wooden sailing ship sea"],
  [/книг|роман|рукопис|библиотек|фолиант/i, "old books"],
  [/картин|живопис|художник/i, "painting art"],
  [/скульптур/i, "sculpture"],
  [/театр/i, "theatre stage"],
  [/музык|скрипк|роял|гитар|песн/i, "musical instrument"],
  [/мозг/i, "brain"],
  [/сердц/i, "heart"],
  [/глаз|зрен/i, "eye"],
  [/цвет(ы|ок|к[аи]|ов)/i, "flowers"],
  [/цвет/i, "color palette"],
  [/тень/i, "shadow"],
  [/зеркал/i, "mirror"],
  [/свет/i, "light beam"],
  [/звук|волн/i, "sound wave"],
  [/прилив|море|океан|вода|воды/i, "ocean water"],
  [/лёд|льд/i, "ice"],
  [/пар( |$)|облак|туман/i, "steam clouds"],
  [/дерев|бревн|балк|лес/i, "wood forest"],
  [/птиц/i, "bird"],
  [/рыб/i, "fish"],
  [/кит/i, "whale"],
  [/пчел|мурав|насеком|бабочк/i, "insects"],
  [/гриб/i, "mushroom"],
  [/собак|пёс|пес /i, "dog"],
  [/кошк|кот /i, "cat"],
  [/город|улиц/i, "city street"],
  [/дом|здани|башн/i, "house building"],
  [/мост/i, "bridge"],
  [/окн/i, "window"],
  [/двер/i, "door"],
  [/гор[аыу]|горн/i, "mountains"],
  [/звезд|неб/i, "stars night sky"],
  [/космос|планет/i, "space nebula"],
  [/компьют|ноутбук|программ|интернет/i, "computer laptop"],
  [/телефон|смартфон/i, "smartphone"],
  [/робот/i, "robot"],
  [/кристалл|алмаз/i, "crystal"],
  [/часы|врем/i, "clock"],
  [/суп|ложк/i, "soup spoon"],
  [/хлеб/i, "bread"],
  [/яблок/i, "apple"],
  [/поезд/i, "train"],
  [/самолёт|самолет/i, "airplane"],
  [/велосипед/i, "bicycle"],
  [/машин|автомобил/i, "car"],
  [/деньг|купюр/i, "money"],
  [/банк/i, "bank building"],
  [/магазин|рынок/i, "market shop"],
  [/завод|фабрик/i, "factory"],
  [/письм/i, "letter writing"],
  [/карт[аеуы]/i, "map"],
  [/печат|шрифт/i, "printing press"],
  [/динозавр/i, "dinosaur"],
  [/змея|лягушк|черепах/i, "reptile"],
  [/тигр|лев |слон|волк|лис[аы]|заяц|белк/i, "wild animals"],
];
const visualTags = {
  свет: "light beam",
  литература: "old books",
  архив: "archive",
  материал: "texture material",
  звук: "sound wave",
  море: "ocean water",
  космос: "space nebula",
  театр: "theatre stage",
  путешествия: "travel landscape",
  реализм: "painting art",
  луна: "moon",
  чтение: "reading book",
  картина: "painting art",
  орбиты: "moon orbit planet",
  движение: "planet orbit",
  время: "clock",
  измерения: "ruler measure",
  жидкость: "water drop",
};

// Абстрактные/переносные понятия не должны перебивать конкретный предмет
// карточки (например, «три сердца» у осьминога — это всё-таки осьминог).
const genericQueries = new Set([
  "heart",
  "eye",
  "shadow",
  "light beam",
  "sound wave",
  "steam clouds",
  "color palette",
  "clock",
  "moon orbit planet",
  "planet orbit",
  "space nebula",
]);

function searchQueries(card) {
  const candidates = new Map();
  const add = (query, score) => {
    if (!query) return;
    const current = candidates.get(query) ?? -Infinity;
    if (score > current) candidates.set(query, score);
  };
  const scan = (text, sourceWeight) => {
    const value = String(text ?? "");
    if (!value.trim()) return;
    for (const [pattern, query] of titleRules) {
      if (!pattern.test(value)) continue;
      add(query, sourceWeight + (genericQueries.has(query) ? 0 : 4));
    }
  };
  // Заголовок важнее подробного объяснения, а случайные предметы из примера
  // в основном тексте («поставьте на стол чашку...») — в последнюю очередь.
  scan(card.title, 5);
  scan(card.detail, 3);
  scan(card.content, 2);
  for (const tag of card.tags ?? []) {
    const query = visualTags[String(tag).toLowerCase()];
    if (query) add(query, 1);
  }
  const category = categoryQueries[String(card.category ?? "")];
  if (category) add(category, 0);
  return [...candidates.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 2)
    .map(([query]) => query);
}

function normalize(value) {
  return String(value ?? "").toLowerCase().replaceAll("ё", "е");
}

function matchesQueryText(text, query) {
  const words = normalize(query)
    .split(/\s+/)
    .filter((word) => word.length >= 3);
  if (!words.length) return true;
  const matched = words.filter((word) => {
    const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`(^|[^a-z])${escaped}(s|es)?([^a-z]|$)`, "i").test(text);
  });
  if (!matched.length) return false;
  // Синоним из второго слова (например, "cup" в "Stanley Cup") не должен
  // проходить вместо основного понятия "mug"; длинные совпадения ("nebula") — можно.
  return matched.includes(words[0]) || matched.some((word) => word.length >= 5);
}

function resultMatchesQuery(item, query) {
  const title = normalize(item?.title ?? "");
  if (matchesQueryText(title, query)) return true;
  if (title.trim()) return false;
  const tags = Array.isArray(item?.tags)
    ? item.tags
        .map((tag) => (typeof tag === "string" ? tag : tag?.name ?? ""))
        .join(" ")
    : "";
  return matchesQueryText(normalize(tags), query);
}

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

export function generateLocalSvg(card, variant = 0) {
  const seed = (hashString((card.id ?? "") + (card.category ?? "") + (card.title ?? "")) + (Number(variant) || 0) * 2654435761) >>> 0;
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

function stripHtml(value) {
  return String(value ?? "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Графика, гравюры, картины и чёрно-белые рисунки выглядят чужеродно на
// цветной обложке карточки — для «Подобрать иллюстрацию» берём только фото.
const artworkPattern =
  /\b(engraving|etching|lithograph|woodcut|woodcutting|painting|paintings|watercolor|watercolour|drawing|drawings|sketch|sketches|illustration|illustrations|clipart|clip art|vector|cartoon|comic|poster|logo|coat of arms|stamp|manuscript|diagram|map|maps|chart|black and white|black-and-white|monochrome|b&w|greyscale|grayscale|line art|lineart|ink drawing|pd-art|prints?|postcards?)\b/i;

function looksLikeArtwork(...parts) {
  return artworkPattern.test(normalize(parts.filter(Boolean).join(" ")));
}

function commonsPhotoFromInfo(info, pageTitle, categories, excluded) {
  if (!info) return null;
  if (!/^image\/(jpeg|png|webp)$/.test(String(info.mime ?? ""))) return null;
  const url = info.thumburl || info.url;
  if (typeof url !== "string" || !url.startsWith("https://")) return null;
  if (excluded.has(url)) return null;
  const em = info.extmetadata ?? {};
  const title = stripHtml(em.ObjectName?.value || pageTitle || "");
  const description = stripHtml(em.ImageDescription?.value || "");
  const author = stripHtml(em.Artist?.value || em.Credit?.value || "Wikimedia Commons").slice(0, 160);
  if (looksLikeArtwork(title, description, categories, author)) return null;
  const license = stripHtml(em.LicenseShortName?.value || em.UsageTerms?.value || "");
  const licenseCode = String(em.License?.value ?? "");
  const isFree = /cc0|public domain|pd|cc[- ]by/i.test(license || licenseCode);
  const isRestricted = /\b(nc|nd|gfdl)\b|noncommercial|no derivative/i.test(
    `${license} ${licenseCode} ${stripHtml(em.UsageTerms?.value ?? "")}`,
  );
  if (!isFree || isRestricted) return null;
  const isPublicDomain = /public domain|\bpd\b|pd-|cc-pd/i.test(
    `${license} ${licenseCode}`,
  );
  const dateText = stripHtml(em.DateTimeOriginal?.value || "");
  const oldYear = /\b(18\d{2}|19[0-2]\d)\b/.exec(`${title} ${description} ${dateText}`);
  if (isPublicDomain && oldYear) return null;
  return {
    url,
    alt: title.slice(0, 200) || cleanSummaryTitle(pageTitle || "Иллюстрация").slice(0, 200),
    author,
    license: license || "CC BY",
    sourceUrl:
      "https://commons.wikimedia.org/wiki/File:" +
      encodeURIComponent(String(pageTitle.replace(/^File:/, "")).replaceAll(" ", "_")),
    kind: "stock",
  };
}

async function commonsPhotoFromFile(fileTitle, pageTitle, fetchImpl, excluded) {
  const params = new URLSearchParams({
    action: "query",
    format: "json",
    titles: fileTitle.startsWith("File:") ? fileTitle : "File:" + fileTitle,
    prop: "imageinfo|categories",
    cllimit: "50",
    iiprop: "url|extmetadata|mime",
    iiurlwidth: "1400",
  });
  try {
    const data = await fetchJson(
      fetchImpl,
      "https://commons.wikimedia.org/w/api.php?" + params.toString(),
      { headers: { Accept: "application/json", "User-Agent": "UmLentaBot/1.0 (https://umlenta.app)" } },
      7000,
    );
    const page = Object.values(data?.query?.pages ?? {})?.[0];
    const info = page?.imageinfo?.[0];
    const categories = (page?.categories ?? []).map((item) => item?.title ?? "").join(" ");
    return commonsPhotoFromInfo(info, pageTitle || fileTitle, categories, excluded);
  } catch {
    return null;
  }
}

async function fetchWikipediaSummaryPhoto(query, fetchImpl, excluded) {
  const words = normalize(query)
    .split(/\s+/)
    .filter((word) => word.length >= 3);
  const titles = [];
  const add = (value) => {
    const title = value
      .split(/\s+/)
      .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
      .join("_");
    if (title && !titles.includes(title)) titles.push(title);
  };
  if (words.length) {
    add(words.join(" "));
    for (const word of words) add(word);
  }
  for (const title of titles.slice(0, 3)) {
    try {
      const summary = await fetchJson(
        fetchImpl,
        "https://en.wikipedia.org/api/rest_v1/page/summary/" + encodeURIComponent(title),
        { headers: { Accept: "application/json", "User-Agent": "UmLentaBot/1.0 (https://umlenta.app)" } },
        3500,
      );
      if (!summary || summary.type === "disambiguation") continue;
      const imageUrl = summary.originalimage?.source || summary.thumbnail?.source;
      if (typeof imageUrl !== "string") continue;
      let fileName = "";
      try {
        fileName = decodeURIComponent(new URL(imageUrl).pathname.split("/").pop() || "");
      } catch {
        continue;
      }
      if (!fileName) continue;
      const photo = await commonsPhotoFromFile(
        "File:" + fileName,
        cleanSummaryTitle(summary.title || title),
        fetchImpl,
        excluded,
      );
      if (photo) return photo;
    } catch {
      /* try next title */
    }
  }
  return null;
}

function cleanSummaryTitle(value) {
  return String(value ?? "").replaceAll("_", " ");
}

async function searchWikipediaPhotos(query, fetchImpl, variant = 0, excluded = new Set()) {
  const words = normalize(query)
    .split(/\s+/)
    .filter((word) => word.length >= 3);
  const offsets = [0, ((variant * 4 + 10) % 30)];
  const seenOffsets = new Set();
  for (const offset of offsets) {
    if (seenOffsets.has(offset)) continue;
    seenOffsets.add(offset);
    const params = new URLSearchParams({
      action: "query",
      format: "json",
      generator: "search",
      gsrsearch: query,
      gsrlimit: "10",
      gsroffset: String(offset),
      prop: "pageimages|info",
      piprop: "name|original",
      inprop: "url",
    });
    let search;
    try {
      search = await fetchJson(
        fetchImpl,
        "https://en.wikipedia.org/w/api.php?" + params.toString(),
        { headers: { Accept: "application/json", "User-Agent": "UmLentaBot/1.0 (https://umlenta.app)" } },
        3500,
      );
    } catch {
      continue;
    }
    const pages = Object.values(search?.query?.pages ?? {}).sort(
      (a, b) => Number(a.index ?? 0) - Number(b.index ?? 0),
    );
    const candidates = pages.filter((page) => page?.pageimage).slice(0, 6);
    const matching = candidates.filter((page) => {
      if (!words.length) return true;
      const hay = normalize(String(page.title ?? "") + " " + String(page.pageimage ?? ""));
      return matchesQueryText(hay, query);
    });
    const ordered = matching;
    for (const page of ordered) {
      const fileTitle = "File:" + String(page.pageimage);
      const params2 = new URLSearchParams({
        action: "query",
        format: "json",
        titles: fileTitle,
        prop: "imageinfo|categories",
        cllimit: "50",
        iiprop: "url|extmetadata|mime",
        iiurlwidth: "1400",
      });
      try {
        const data = await fetchJson(
          fetchImpl,
          "https://commons.wikimedia.org/w/api.php?" + params2.toString(),
          { headers: { Accept: "application/json", "User-Agent": "UmLentaBot/1.0 (https://umlenta.app)" } },
          3500,
        );
        const commonsPage = Object.values(data?.query?.pages ?? {})?.[0];
        const info = commonsPage?.imageinfo?.[0];
        const categories = (commonsPage?.categories ?? [])
          .map((item) => item?.title ?? "")
          .join(" ");
        const photo = commonsPhotoFromInfo(
          info,
          page.pageimage || page.title || fileTitle,
          categories,
          excluded,
        );
        if (photo) return photo;
      } catch {
        /* try next page */
      }
    }
  }
  return null;
}

async function searchOpenverse(query, licenses, fetchImpl, page = 1) {
  const url =
    "https://api.openverse.org/v1/images/?q=" +
    encodeURIComponent(query) +
    "&license=" +
    encodeURIComponent(licenses) +
    "&page_size=20&page=" +
    String(Math.max(1, Math.round(page))) +
    "&mature=false";
  const headers = { Accept: "application/json", "User-Agent": "umlenta/1.0" };
  if (process.env.OPENVERSE_ACCESS_TOKEN)
    headers.Authorization = "Bearer " + process.env.OPENVERSE_ACCESS_TOKEN;
  const data = await fetchJson(fetchImpl, url, { headers }, 3500);
  const results = Array.isArray(data?.results) ? data.results : [];
  const allowed = new Set(licenses.split(","));
  const matches = [];
  for (const item of results) {
    if (typeof item?.url !== "string" || !item.url.startsWith("https://")) continue;
    if (!allowed.has(String(item.license))) continue;
    if ((item.width ?? 0) > 0 && item.width < 600) continue;
    if ((item.height ?? 0) > 0 && item.height < 300) continue;
    if (!resultMatchesQuery(item, query)) continue;
    const tagsText = Array.isArray(item.tags)
      ? item.tags
          .map((tag) => (typeof tag === "string" ? tag : tag?.name ?? ""))
          .join(" ")
      : "";
    if (
      looksLikeArtwork(
        item.title,
        item.description,
        tagsText,
        item.creator,
      )
    )
      continue;
    const licenseLabel =
      item.license === "cc0"
        ? "CC0"
        : item.license === "pdm"
          ? "Public Domain Mark"
          : "CC BY " + (item.license_version || "");
    matches.push({
      url: item.url,
      alt: String(item.title || "Иллюстрация").slice(0, 200),
      author: String(item.creator || "Неизвестный автор").slice(0, 160),
      license: licenseLabel.trim(),
      sourceUrl: String(item.foreign_landing_url || item.detail_url || "https://openverse.org/"),
      kind: "stock",
    });
  }
  return matches;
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
    ...(options.variant
      ? [
          "Вариант композиции №" + (Number(options.variant) + 1) + ".",
          "Стиль этого варианта: " +
            [
              "крупная центральная фигура",
              "диагональная динамичная композиция",
              "кольца и орбиты",
              "минималистичные линии и много воздуха",
              "контрастные геометрические пятна",
              "плавные волны и глубокий градиент",
              "асимметричная композиция с акцентом слева",
              "слоистые полупрозрачные формы",
            ][Number(options.variant) % 8] +
            ".",
          "Придумай оригинальную иллюстрацию, непохожую на предыдущие варианты.",
        ]
      : []),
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

function deadlineFetch(fetchImpl, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  return (url, init = {}) => {
    const remaining = deadline - Date.now();
    if (remaining <= 300) return Promise.reject(Error("Время подбора истекло"));
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), remaining);
    const signal = init.signal
      ? AbortSignal.any([init.signal, controller.signal])
      : controller.signal;
    return fetchImpl(url, { ...init, signal }).finally(() => clearTimeout(timer));
  };
}

export async function findIllustration(card, options = {}) {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const stockFetch = deadlineFetch(fetchImpl, 11_000);
  const variant = Math.max(0, Number(options.variant) || 0);
  const queries = searchQueries(card);
  const excluded = new Set(
    Array.isArray(options.excludeUrls) ? options.excludeUrls.filter((u) => typeof u === "string") : [],
  );
  // 1. Recommended free sources first: CC0/Public Domain, затем CC BY с атрибуцией.
  // Ищем по конкретным визуальным словам из заголовка/тегов, а не только по категории;
  // результаты без совпадения с запросом отбрасываются, чтобы не подставлять случайные фото.
  // Повторное нажатие «Подобрать иллюстрацию» (variant) выдаёт следующий подходящий вариант.
  if (!options.skipStock) {
    // Каждая следующая попытка листает страницы Openverse (до 8) и берёт
    // другой подходящий результат, чтобы варианты не зацикливались на трёх фото.
    const seed = hashString((card.id ?? "") + (card.title ?? "")) % 8;
    for (const query of queries) {
      for (const licenses of ["cc0,pdm", "by"]) {
        try {
          const page = 1 + ((variant + seed) % 8);
          let matches = await searchOpenverse(query, licenses, stockFetch, page);
          if (!matches.length && page !== 1) {
            matches = await searchOpenverse(query, licenses, stockFetch, 1);
          }
          if (matches.length) {
            const available = matches.filter((item) => !excluded.has(item.url));
            if (available.length) return available[0];
          }
        } catch {
          /* try next source */
        }
      }
    }
    // Если Openverse недоступен/не нашёл подходящих фото — берём свободное
    // фото из Викисклада (по статье Википедии), тоже без генерации.
    for (const query of queries) {
      try {
        const wiki = await searchWikipediaPhotos(query, stockFetch, variant, excluded);
        if (wiki) return wiki;
        const direct = await fetchWikipediaSummaryPhoto(query, stockFetch, excluded);
        if (direct) return direct;
      } catch {
        /* try next source */
      }
    }
  }
  if (options.skipGeneration) return null;
  // 2. Fallback: DeepSeek generates an original SVG if an API key is configured.
  // При повторной генерации просим другой вариант и проверяем, что он не совпал
  // с уже показанными в форме.
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const generated = await generateWithDeepSeek(card, {
        fetchImpl,
        deepseekKey: options.deepseekKey,
        deepseekModel: options.deepseekModel,
        deepseekUrl: options.deepseekUrl,
        variant: variant + attempt,
      });
      if (generated && !excluded.has(generated.url)) return generated;
    } catch {
      break;
    }
  }
  // 3. Local deterministic SVG: перебираем варианты, пока не получим новый.
  for (let attempt = 0; attempt < 40; attempt++) {
    const svg = generateLocalSvg(card, variant + attempt);
    const candidate = {
      url: dataUrl(svg),
      alt: `Оригинальная иллюстрация к карточке «${card.title ?? ""}»`,
      author: "Редакция «УмЛента»",
      license: "Оригинальная визуальная композиция проекта",
      kind: "original",
    };
    if (!excluded.has(candidate.url)) return candidate;
  }
  const svg = generateLocalSvg(card, variant);
  return {
    url: dataUrl(svg),
    alt: `Оригинальная иллюстрация к карточке «${card.title ?? ""}»`,
    author: "Редакция «УмЛента»",
    license: "Оригинальная визуальная композиция проекта",
    kind: "original",
  };
}
