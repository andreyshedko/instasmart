import { mkdir, readFile, writeFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { Resvg } from "@resvg/resvg-js";

import { spawnSync } from "node:child_process";
import { rm } from "node:fs/promises";
async function flattenPng(file) {
  if (process.platform !== "darwin") return;
  const path = fileURLToPath(file);
  const tmp = path + ".flat.jpg";
  spawnSync("sips", ["-s", "format", "jpeg", path, "--out", tmp]);
  spawnSync("sips", ["-s", "format", "png", tmp, "--out", path]);
  await rm(tmp, { force: true });
}

import { chromium } from "playwright";

const root = new URL("../", import.meta.url);
const fontFiles = ["Manrope-Regular.ttf", "Manrope-Bold.ttf"].map((name) =>
  fileURLToPath(new URL("./fonts/" + name, import.meta.url)),
);
const posterFonts = {
  fontFiles,
  loadSystemFonts: false,
  defaultFontFamily: "Manrope",
};
const iconSource = await readFile(new URL("design/icon-source.jpg", root));
const iconData = "data:image/jpeg;base64," + iconSource.toString("base64");

const render = (svg, width) =>
  new Resvg(svg, { fitTo: { mode: "width", value: width }, font: posterFonts })
    .render()
    .asPng();

function iconSvg(size, radius = 0) {
  const clip = radius
    ? `<defs><clipPath id="r"><rect width="1024" height="1024" rx="${radius}"/></clipPath></defs>`
    : "";
  const attrs = radius ? ' clip-path="url(#r)"' : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 1024 1024">${clip}<image href="${iconData}" width="1024" height="1024"${attrs}/></svg>`;
}

function featureGraphicSvg() {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="500" viewBox="0 0 1024 500">
    <rect width="1024" height="500" fill="#f6f5f0"/>
    <circle cx="870" cy="420" r="170" fill="#e2e8d4" opacity=".7"/>
    <defs><clipPath id="r"><rect x="682" y="102" width="296" height="296" rx="68"/></clipPath></defs>
    <image href="${iconData}" x="682" y="102" width="296" height="296" clip-path="url(#r)"/>
    <text x="64" y="222" font-family="Manrope" font-weight="700" font-size="88" fill="#263421">умлента<tspan fill="#9dbb4c">.</tspan></text>
    <text x="66" y="292" font-family="Manrope" font-weight="700" font-size="36" fill="#3f5637">Листай с пользой</text>
    <text x="66" y="348" font-family="Manrope" font-weight="400" font-size="25" fill="#5b6758">Короткие открытия</text>
    <text x="66" y="382" font-family="Manrope" font-weight="400" font-size="25" fill="#5b6758">для саморазвития</text>
  </svg>`;
}

const googlePlay = new URL("store/google-play/", root);
const appStore = new URL("store/app-store/", root);
const ruStore = new URL("store/rustore/", root);
await mkdir(new URL("screenshots/", googlePlay), { recursive: true });
await mkdir(new URL("screenshots/", ruStore), { recursive: true });
await mkdir(new URL("screenshots/6.7/", appStore), { recursive: true });
await mkdir(new URL("screenshots/6.5/", appStore), { recursive: true });

await writeFile(new URL("icon-512.png", googlePlay), render(iconSvg(512), 512));
await writeFile(new URL("feature-graphic.png", googlePlay), render(featureGraphicSvg(), 1024));
await writeFile(new URL("icon-1024.png", appStore), render(iconSvg(1024), 1024));
await writeFile(new URL("icon-512.png", ruStore), render(iconSvg(512), 512));
await flattenPng(new URL("icon-512.png", googlePlay));
await flattenPng(new URL("feature-graphic.png", googlePlay));
await flattenPng(new URL("icon-1024.png", appStore));
await flattenPng(new URL("icon-512.png", ruStore));

const base = "http://127.0.0.1:4173";
let preview = null;
async function serverUp() {
  try {
    const response = await fetch(base + "/");
    return response.ok;
  } catch {
    return false;
  }
}
if (!(await serverUp())) {
  preview = spawn("npx", ["vite", "preview", "--host", "127.0.0.1", "--port", "4173", "--strictPort"], {
    cwd: fileURLToPath(root),
    stdio: "ignore",
  });
  for (let i = 0; i < 40 && !(await serverUp()); i++)
    await new Promise((resolve) => setTimeout(resolve, 500));
  if (!(await serverUp())) {
    preview.kill();
    throw new Error("Не удалось запустить vite preview на 4173");
  }
}

const browser = await chromium.launch();
try {
  const targets = [
    { dir: new URL("screenshots/", ruStore), width: 432, height: 768, dpr: 2.5 },
    { dir: new URL("screenshots/", googlePlay), width: 390, height: 844, dpr: 3 },
    { dir: new URL("screenshots/6.7/", appStore), width: 430, height: 932, dpr: 3 },
    { dir: new URL("screenshots/6.5/", appStore), width: 414, height: 896, dpr: 3 },
  ];
  for (const target of targets) {
    const context = await browser.newContext({
      viewport: { width: target.width, height: target.height },
      deviceScaleFactor: target.dpr,
      locale: "ru-RU",
      colorScheme: "light",
    });
    await context.addInitScript(() => {
      try {
        localStorage.setItem("curious.gestureHint", "1");
      } catch {
        /* ignore */
      }
    });
    const page = await context.newPage();
    const shot = async (name) => {
      await page.waitForTimeout(450);
      await page.screenshot({
        path: fileURLToPath(new URL(name, target.dir)),
        animations: "disabled",
      });
    };

    await page.goto(base + "/");
    await page.waitForSelector("[data-current=true] h1");
    await shot("01-feed.png");

    await page.goto(base + "/card/venus");
    await page.waitForSelector("[data-current=true] h1");
    await page.getByRole("button", { name: "Чуть глубже" }).click();
    await page.getByRole("dialog").waitFor();
    await shot("02-details.png");
    await page.getByRole("button", { name: "Закрыть" }).click();

    await page.goto(base + "/card/venus");
    await page.waitForSelector("[data-current=true] h1");
    await page.getByRole("button", { name: "Сохранить", exact: true }).click();
    await page
      .getByRole("navigation")
      .getByRole("button", { name: /Сохранённое/ })
      .click();
    await shot("03-saved.png");

    await page
      .getByRole("navigation")
      .getByRole("button", { name: /Темы/ })
      .click();
    await shot("04-topics.png");
    await context.close();
  }
} finally {
  await browser.close();
  preview?.kill();
}

console.log("Store-графика готова: store/google-play и store/app-store");
