import { createHash } from "node:crypto";
import { access, mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { Resvg } from "@resvg/resvg-js";

const fontFiles = ["Manrope-Regular.ttf", "Manrope-Bold.ttf", "Literata-Italic.ttf"].map(
  (name) => fileURLToPath(new URL("./fonts/" + name, import.meta.url)),
);
const posterFonts = {
  fontFiles,
  loadSystemFonts: false,
  defaultFontFamily: "Manrope",
};

export const cards = JSON.parse(
  await readFile(new URL("../src/content.json", import.meta.url)),
);
export const origin = new URL(
  process.env.VITE_APP_URL || "https://umlenta.app",
).origin;
export const escape = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (c) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&apos;",
      })[c],
  );
const colors = {
  peach: "#eee4d5",
  blue: "#dce7e9",
  green: "#e2e8d4",
  rose: "#efdfda",
  sand: "#e8dfc7",
  lavender: "#e6dfeb",
};

function lines(text, limit) {
  const result = [""];
  for (const word of text.split(/\s+/)) {
    const current = result.at(-1);
    if (current.length && current.length + word.length + 1 > limit)
      result.push(word);
    else result[result.length - 1] = [current, word].filter(Boolean).join(" ");
  }
  return result;
}
async function posterImageUrl(card) {
  const url = card.image?.url;
  if (!url) return null;
  if (url.startsWith("data:image/")) return url;
  if (!url.startsWith("https://")) return null;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const response = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    if (!response.ok) return null;
    const type = response.headers.get("content-type") || "";
    if (!type.startsWith("image/")) return null;
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.length > 4_000_000) return null;
    return "data:" + type.split(";")[0] + ";base64," + buffer.toString("base64");
  } catch {
    return null;
  }
}
async function poster(card, height) {
  const illo = await posterImageUrl(card);
  let y = height === 1920 ? 720 : 410;
  const textBlock = (value, width, size, leading, bold = false) =>
    lines(value, width)
      .map((line) => {
        y += leading;
        return (
          '<text x="72" y="' +
          y +
          '" font-size="' +
          size +
          '" font-weight="' +
          (bold ? "bold" : "normal") +
          '">' +
          escape(line) +
          "</text>"
        );
      })
      .join("");
  const legendArt = card.legend
    ? '<text x="540" y="52" text-anchor="middle" font-size="76">' +
      escape(card.legend) +
      "</text>"
    : {
        fact: '<ellipse cx="550" cy="0" rx="340" ry="74" transform="rotate(-12 550 0)" fill="none" stroke="#907254" stroke-width="3"/><circle cx="550" r="115" fill="#c08965"/>',
        history:
          '<circle cx="530" r="123" fill="#c5a35b"/><circle cx="530" r="80" fill="none" stroke="#e9dcb9" stroke-width="4"/><circle cx="530" r="15" fill="#413d33"/>',
        effect:
          '<path d="M405 -70H600V35Q600 100 505 100T405 35Z M600 -50Q736 -50 632 28L600 32" fill="none" stroke="#91695b" stroke-width="12"/>',
        book: '<path d="M345 -68Q430 -98 535 -52Q640 -98 725 -68V70Q640 42 535 92Q430 42 345 70Z M535 -52V92" fill="none" stroke="#637657" stroke-width="8"/>',
      }[card.type] ||
      '<text x="540" y="52" text-anchor="middle" fill="#728272" font-size="108">' +
        ({
          quiz: "О · Р",
          quote: "«  »",
          science: "3 сердца",
          thought: "Корабль Тесея",
        }[card.type] || "") +
        "</text>";
  const art = illo
    ? '<image href="' +
      illo +
      '" x="72" y="150" width="936" height="' +
      (height === 1920 ? 380 : 250) +
      '" preserveAspectRatio="xMidYMid slice"/>'
    : '<g transform="translate(0 ' +
      y * 0.62 +
      ')" font-family="Literata" font-style="italic">' +
      legendArt +
      "</g>";
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="' +
    height +
    '" font-family="Manrope" fill="#29392f"><rect width="100%" height="100%" fill="' +
    colors[card.color] +
    '"/><text x="72" y="100" font-size="36">' +
    escape(card.category) +
    "</text>" +
    art +
    textBlock(card.title, 23, 60, 74, true) +
    textBlock(card.content, 44, 34, 52) +
    '<image href="' +
    iconData +
    '" x="72" y="' +
    (height - 96) +
    '" width="40" height="40"/><text x="124" y="' +
    (height - 75) +
    '" font-size="30" font-weight="700">умлента.</text><text x="1008" y="' +
    (height - 75) +
    '" text-anchor="end" font-size="25">' +
    escape(new URL(origin).host) +
    "</text></svg>"
  );
}

await mkdir("public/share", { recursive: true });
await mkdir("public/brand", { recursive: true });
const iconSource = await readFile("design/icon-source.jpg");
const iconDataJpeg = "data:image/jpeg;base64," + iconSource.toString("base64");
const iconSvg = (size) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 1024 1024"><image href="${iconDataJpeg}" width="1024" height="1024"/></svg>`;
for (const size of [180, 192, 512]) {
  const png = new Resvg(iconSvg(size), { fitTo: { mode: "width", value: size } })
    .render()
    .asPng();
  await writeFile("public/brand/icon-white-" + size + ".png", png);
}
const faviconPngs = {};
for (const size of [16, 32]) {
  const png = new Resvg(iconSvg(size), { fitTo: { mode: "width", value: size } })
    .render()
    .asPng();
  faviconPngs[size] = png;
  await writeFile("public/brand/favicon-white-" + size + ".png", png);
}
{
  const png = faviconPngs[32];
  const header = Buffer.alloc(22);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(1, 4);
  header.writeUInt8(32, 6);
  header.writeUInt8(32, 7);
  header.writeUInt8(0, 8);
  header.writeUInt8(0, 9);
  header.writeUInt16LE(1, 10);
  header.writeUInt16LE(32, 12);
  header.writeUInt32LE(png.length, 14);
  header.writeUInt32LE(22, 18);
  await writeFile("public/brand/favicon-white.ico", Buffer.concat([header, png]));
}
{
  const iconB64 = iconDataJpeg;
  for (const [width, height, name] of [
    [1170, 2532, "splash-1170x2532.png"],
    [1290, 2796, "splash-1290x2796.png"],
    [1536, 2048, "splash-1536x2048.png"],
  ]) {
    const size = Math.round(width * 0.28);
    const svg =
      `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">` +
      `<rect width="100%" height="100%" fill="#f6f5f0"/>` +
      `<image href="${iconB64}" x="${(width - size) / 2}" y="${(height - size) / 2 - 90}" width="${size}" height="${size}"/>` +
      `<text x="${width / 2}" y="${height / 2 + size / 2 + 20}" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-size="${Math.round(width * 0.055)}" font-weight="600" fill="#29392f">умлента.</text></svg>`;
    await writeFile(
      "public/" + name,
      new Resvg(svg, { fitTo: { mode: "width", value: width } }).render().asPng(),
    );
  }
}
const iconData = iconDataJpeg;
const cacheFile = "node_modules/.cache/curious-posters.json";
let cached = {};
try {
  cached = JSON.parse(await readFile(cacheFile, "utf8"));
} catch {
  /* First build. */
}
const next = {};
for (const card of cards) {
  for (const height of [1350, 1920]) {
    const svg = await poster(card, height);
    const file = "public/share/" + card.id + "-" + height + ".png";
    const fingerprint = createHash("sha256").update(svg).digest("hex");
    next[file] = fingerprint;
    if (cached[file] === fingerprint) {
      try {
        await access(file);
        continue;
      } catch {
        /* Regenerate missing files. */
      }
    }
    await writeFile(file, new Resvg(svg, { font: posterFonts }).render().asPng());
  }
}
await mkdir("node_modules/.cache", { recursive: true });
await writeFile(cacheFile, JSON.stringify(next));
