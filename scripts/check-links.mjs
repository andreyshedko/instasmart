import { readFile } from "node:fs/promises";

const cards = JSON.parse(
  await readFile(new URL("../src/content.json", import.meta.url)),
);
const urls = [...new Set(cards.map((card) => card.url))];
const queue = [...urls];
const results = [];
async function check(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const response = await fetch(url, {
      redirect: "follow",
      signal: controller.signal,
      headers: {
        "user-agent":
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/126 Safari/537.36",
      },
    });
    results.push({ url, status: response.status });
  } catch (error) {
    results.push({ url, status: error?.name === "AbortError" ? "timeout" : "network" });
  } finally {
    clearTimeout(timer);
  }
}
await Promise.all(
  Array.from({ length: 8 }, async () => {
    while (queue.length) await check(queue.shift());
  }),
);
const fatal = results.filter(
  (item) =>
    item.status === "timeout" ||
    item.status === "network" ||
    item.status === 404 ||
    item.status === 410 ||
    (typeof item.status === "number" && item.status >= 500),
);
const protectedCount = results.filter(
  (item) => item.status === 401 || item.status === 403 || item.status === 429,
).length;
const ok = results.length - fatal.length - protectedCount;
console.log(
  `Ссылки: ${urls.length} уникальных, ${ok} доступны, ${protectedCount} с антибот-защитой (401/403/429), ${fatal.length} проблемных.`,
);
for (const item of results)
  if (item.status === 404 || item.status === 410 || item.status === "timeout" || item.status === "network" || (typeof item.status === "number" && item.status >= 500))
    console.log("  проблемная:", item.status, item.url);
if (fatal.length) process.exit(1);
