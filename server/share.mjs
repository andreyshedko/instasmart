import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const fontFiles = ["Manrope-Regular.ttf", "Manrope-Bold.ttf", "Literata-Italic.ttf"].map(
  (name) => {
    const relative = fileURLToPath(new URL("../scripts/fonts/" + name, import.meta.url));
    if (existsSync(relative)) return relative;
    const cwd = path.join(process.cwd(), "scripts/fonts", name);
    if (existsSync(cwd)) return cwd;
    return path.join(process.cwd(), name);
  },
);
const colors = {
  peach: "#eee4d5",
  blue: "#dce7e9",
  green: "#e2e8d4",
  rose: "#efdfda",
  sand: "#e8dfc7",
  lavender: "#e6dfeb",
};
const escape = (value) =>
  String(value).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[c]);

function wrap(text, limit) {
  const lines = [""];
  for (const word of String(text).split(/\s+/)) {
    const current = lines.at(-1);
    if (current.length && current.length + word.length + 1 > limit) lines.push(word);
    else lines[lines.length - 1] = [current, word].filter(Boolean).join(" ");
  }
  return lines;
}

async function imageHref(card) {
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

export async function renderSharePng(card, height = 1920, origin = "http://localhost:5173") {
  const { Resvg } = await import("@resvg/resvg-js");
  const illo = await imageHref(card);
  let y = height === 1920 ? 720 : 410;
  const textBlock = (value, width, size, leading, bold = false) =>
    wrap(value, width)
      .map((line) => {
        y += leading;
        return `<text x="72" y="${y}" font-size="${size}" font-weight="${bold ? "700" : "400"}">${escape(line)}</text>`;
      })
      .join("");
  let host = origin;
  try {
    host = new URL(origin).host;
  } catch {
    /* keep raw */
  }
  const legend = card.legend
    ? `<text x="540" y="52" text-anchor="middle" font-size="70" font-family="Literata" font-style="italic">${escape(card.legend)}</text>`
    : `<text x="540" y="52" text-anchor="middle" font-size="88" font-family="Literata" font-style="italic">${escape(card.category)}</text>`;
  const art = illo
    ? `<image href="${illo}" x="72" y="150" width="936" height="${height === 1920 ? 380 : 250}" preserveAspectRatio="xMidYMid slice"/>`
    : `<g transform="translate(0 ${y * 0.62})">${legend}</g>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="${height}" font-family="Manrope" fill="#29392f"><rect width="100%" height="100%" fill="${colors[card.color] ?? colors.peach}"/><text x="72" y="100" font-size="36">${escape(card.category)}</text>${art}${textBlock(card.title, 23, 60, 74, true)}${textBlock(card.content, 44, 34, 52)}<text x="72" y="${height - 75}" font-size="30" font-weight="700">любопытно.</text><text x="1008" y="${height - 75}" text-anchor="end" font-size="25">${escape(host)}</text></svg>`;
  return new Resvg(svg, {
    font: { fontFiles, loadSystemFonts: false, defaultFontFamily: "Manrope" },
  })
    .render()
    .asPng();
}
