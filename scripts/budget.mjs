import { readdir, readFile, stat } from "node:fs/promises";
import { gzipSync } from "node:zlib";

const assets = await readdir("dist/assets");
const sizes = [];
for (const file of assets) {
  const content = await readFile("dist/assets/" + file);
  const gzip = file.endsWith(".woff2") ? content.length : gzipSync(content).length;
  sizes.push({ file, raw: content.length, gzip });
}
const js = sizes.filter((item) => item.file.endsWith(".js"));
const css = sizes.filter((item) => item.file.endsWith(".css"));
const totalJsGzip = js.reduce((sum, item) => sum + item.gzip, 0);
const mainJs = js.filter((item) => /^index-.*\.js$/.test(item.file));
const contentJs = js.filter((item) => /^journal-content-.*\.js$/.test(item.file));
const maxCssGzip = Math.max(...css.map((item) => item.gzip), 0);
const cards = await readdir("dist/card");
const share = await readdir("dist/share");

const budgets = {
  mainJsGzip: 160 * 1024,
  contentJsGzip: 60 * 1024,
  totalJsGzip: 300 * 1024,
  maxCssGzip: 25 * 1024,
};
const failures = [];
if ((mainJs[0]?.gzip ?? 0) > budgets.mainJsGzip)
  failures.push(`Основной JS ${(mainJs[0].gzip / 1024).toFixed(1)} КБ gzip > 160 КБ`);
if ((contentJs[0]?.gzip ?? 0) > budgets.contentJsGzip)
  failures.push(`Контентный чанк ${(contentJs[0].gzip / 1024).toFixed(1)} КБ gzip > 60 КБ`);
if (totalJsGzip > budgets.totalJsGzip)
  failures.push(`Всего JS ${(totalJsGzip / 1024).toFixed(1)} КБ gzip > 300 КБ`);
if (maxCssGzip > budgets.maxCssGzip)
  failures.push(`CSS ${(maxCssGzip / 1024).toFixed(1)} КБ gzip > 25 КБ`);
if (cards.length < 132) failures.push(`Статических страниц карточек: ${cards.length} < 132`);
if (share.length < 264) failures.push(`PNG для шаринга: ${share.length} < 264`);
const adminPage = await stat("dist/admin/index.html").catch(() => null);
if (!adminPage) failures.push("Нет dist/admin/index.html");

console.log(
  `Бюджет: JS ${(totalJsGzip / 1024).toFixed(1)} КБ gzip (основной ${(mainJs[0]?.gzip / 1024).toFixed(1)}, контент ${(contentJs[0]?.gzip / 1024).toFixed(1)}), CSS ${(maxCssGzip / 1024).toFixed(1)} КБ, карточек ${cards.length}, PNG ${share.length}`,
);
if (failures.length) {
  console.error("Бюджет превышен:\n- " + failures.join("\n- "));
  process.exit(1);
}
