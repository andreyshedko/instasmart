const CYRILLIC = /[А-Яа-яЁё]/g;
const LATIN = /[A-Za-z]/g;

/** True when the text is already Russian (mostly Cyrillic letters). */
export function looksRussian(text) {
  const value = String(text ?? "");
  const cyr = (value.match(CYRILLIC) ?? []).length;
  const lat = (value.match(LATIN) ?? []).length;
  if (cyr === 0 && lat === 0) return false;
  return cyr >= lat * 0.8;
}

function splitChunks(text, limit = 420) {
  const chunks = [];
  let current = "";
  for (const word of String(text).replace(/\s+/g, " ").trim().split(/\s+/)) {
    if (current && (current + " " + word).length > limit) {
      chunks.push(current);
      current = word;
    } else current = [current, word].filter(Boolean).join(" ");
  }
  if (current) chunks.push(current);
  return chunks;
}

async function fetchJson(url, fetchImpl, options = {}, timeoutMs = 8000) {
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

async function translateWithDeepSeek(text, fetchImpl, options) {
  const key = options.deepseekKey ?? process.env.DEEPSEEK_API_KEY;
  if (!key) return null;
  const model = options.deepseekModel ?? process.env.DEEPSEEK_MODEL ?? "deepseek-chat";
  const url = options.deepseekUrl ?? process.env.DEEPSEEK_API_URL ?? "https://api.deepseek.com/chat/completions";
  const data = await fetchJson(
    url,
    fetchImpl,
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
              "Ты переводчик. Переводи текст на естественный русский язык, сохраняя факты, имена и числа. Верни только перевод без пояснений и кавычек.",
          },
          { role: "user", content: text },
        ],
        temperature: 0.2,
        max_tokens: 1200,
        stream: false,
      }),
    },
    15_000,
  );
  const content = String(data?.choices?.[0]?.message?.content ?? "").trim();
  return content || null;
}

async function translateWithMyMemory(text, fetchImpl) {
  const chunks = splitChunks(text);
  const translated = [];
  for (const chunk of chunks) {
    const url =
      "https://api.mymemory.translated.net/get?langpair=en%7Cru&q=" +
      encodeURIComponent(chunk);
    const data = await fetchJson(url, fetchImpl, { headers: { Accept: "application/json" } }, 8000);
    const result = String(data?.responseData?.translatedText ?? "").trim();
    if (
      !result ||
      /MYMEMORY WARNING|QUERY LENGTH LIMIT|INVALID LANGUAGE PAIR/i.test(result)
    )
      return null;
    translated.push(result);
  }
  return translated.join(" ");
}

/**
 * Returns Russian text: unchanged if already Russian, otherwise translates it
 * (DeepSeek first if configured, then MyMemory). Returns null if translation
 * failed — callers must skip English cards rather than adding untranslated text.
 */
export async function ensureRussian(text, options = {}) {
  const value = String(text ?? "").trim();
  if (!value) return "";
  if (looksRussian(value)) return value;
  const fetchImpl = options.fetchImpl ?? globalThis.fetch.bind(globalThis);
  try {
    const translated = await translateWithDeepSeek(value, fetchImpl, options);
    if (translated && looksRussian(translated)) return translated;
  } catch {
    /* try next translator */
  }
  try {
    const translated = await translateWithMyMemory(value, fetchImpl);
    if (translated && looksRussian(translated)) return translated;
  } catch {
    /* translation unavailable */
  }
  return null;
}
