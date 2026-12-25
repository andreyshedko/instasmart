import { readFile, writeFile } from "node:fs/promises";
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


const fontFiles = ["Manrope-Bold.ttf"].map((name) =>
  fileURLToPath(new URL("./fonts/" + name, import.meta.url)),
);
const posterFonts = {
  fontFiles,
  loadSystemFonts: false,
  defaultFontFamily: "Manrope",
};
const iconSource = await readFile(fileURLToPath(new URL("../design/icon-source.jpg", import.meta.url)));
const iconData = "data:image/jpeg;base64," + iconSource.toString("base64");

function render(svg, width) {
  return new Resvg(svg, {
    fitTo: { mode: "width", value: width },
    font: posterFonts,
  })
    .render()
    .asPng();
}

function iconSvg(size, { round = false } = {}) {
  const clip = round
    ? '<clipPath id="shape"><circle cx="512" cy="512" r="512"/></clipPath>'
    : "";
  const attrs = round ? ' clip-path="url(#shape)"' : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 1024 1024"><defs>${clip}</defs><image href="${iconData}" width="1024" height="1024"${attrs}/></svg>`;
}

function splashSvg(width, height) {
  const min = Math.min(width, height);
  const iconSize = Math.round(min * 0.34);
  const fontSize = Math.round(min * 0.068);
  const iconY = Math.round(height / 2 - iconSize * 0.72);
  const textY = Math.round(height / 2 + iconSize * 0.62);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
    <rect width="${width}" height="${height}" fill="#f6f5f0"/>
    <image href="${iconData}" x="${(width - iconSize) / 2}" y="${iconY}" width="${iconSize}" height="${iconSize}"/>
    <text x="${width / 2}" y="${textY}" text-anchor="middle" font-family="Manrope" font-weight="700" font-size="${fontSize}" fill="#263421">умлента.</text>
  </svg>`;
}

const png = (svg, size) => render(svg, size);

// iOS: App Store icon (opaque 1024x1024) and launch screen images.
const iosIcon = new URL("../ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png", import.meta.url);
try {
  await writeFile(iosIcon, png(iconSvg(1024), 1024));
  await flattenPng(iosIcon);
  const splashDir = new URL("../ios/App/App/Assets.xcassets/Splash.imageset/", import.meta.url);
  for (const name of ["splash-2732x2732.png", "splash-2732x2732-1.png", "splash-2732x2732-2.png"]) {
    await writeFile(new URL(name, splashDir), png(splashSvg(2732, 2732), 2732));
  }
} catch {
  /* iOS project may not be present in a web-only checkout. */
}

// Android: launcher icons (legacy, round, adaptive foreground) and splash screens.
const resDir = new URL("../android/app/src/main/res/", import.meta.url);
const densities = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
try {
  for (const [density, scale] of Object.entries(densities)) {
    const dir = new URL(`mipmap-${density}/`, resDir);
    const legacy = Math.round(48 * scale);
    const foreground = Math.round(108 * scale);
    await writeFile(new URL("ic_launcher.png", dir), png(iconSvg(legacy), legacy));
    await writeFile(new URL("ic_launcher_round.png", dir), png(iconSvg(legacy, { round: true }), legacy));
    await writeFile(new URL("ic_launcher_foreground.png", dir), png(iconSvg(foreground), foreground));
  }
  const splashSizes = [
    ["drawable/splash.png", 480, 320],
    ["drawable-port-mdpi/splash.png", 320, 480],
    ["drawable-port-hdpi/splash.png", 480, 800],
    ["drawable-port-xhdpi/splash.png", 720, 1280],
    ["drawable-port-xxhdpi/splash.png", 960, 1600],
    ["drawable-port-xxxhdpi/splash.png", 1280, 1920],
    ["drawable-land-mdpi/splash.png", 480, 320],
    ["drawable-land-hdpi/splash.png", 800, 480],
    ["drawable-land-xhdpi/splash.png", 1280, 720],
    ["drawable-land-xxhdpi/splash.png", 1600, 960],
    ["drawable-land-xxxhdpi/splash.png", 1920, 1280],
  ];
  for (const [file, width, height] of splashSizes) {
    await writeFile(new URL(file, resDir), png(splashSvg(width, height), width));
  }
} catch {
  /* Android project may not be present in a web-only checkout. */
}

console.log("Нативные иконки и splash-экраны обновлены");
