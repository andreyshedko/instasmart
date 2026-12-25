import { createHash } from "node:crypto";
import { access, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { Resvg } from "@resvg/resvg-js";

const rootDir = fileURLToPath(new URL("..", import.meta.url));
const args = process.argv.slice(2);
const option = (name) => {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
};

const cards = JSON.parse(
  await readFile(new URL("../src/content.json", import.meta.url), "utf8"),
);
let selected = cards;
const ids = option("--ids");
if (ids) {
  const wanted = new Set(ids.split(",").map((value) => value.trim()).filter(Boolean));
  selected = cards.filter((card) => wanted.has(card.id));
}
const limit = Number(option("--limit") || 0);
if (limit > 0) selected = selected.slice(0, limit);
if (!selected.length) {
  console.error("Не найдено карточек для генерации");
  process.exit(1);
}

const ffmpegOk = spawnSync("ffmpeg", ["-version"], { stdio: "ignore" }).status === 0;
const ffprobeOk = spawnSync("ffprobe", ["-version"], { stdio: "ignore" }).status === 0;
if (!ffmpegOk || !ffprobeOk) {
  console.error("Нужны ffmpeg и ffprobe (macOS: brew install ffmpeg)");
  process.exit(1);
}

const outDir = option("--out") || "reels-export";
const TRANSITION = 0.36;
const origin = new URL(process.env.VITE_APP_URL || "https://umlenta.app").origin;
const tmpDir = `${outDir}/.tmp`;

const fontFiles = ["Manrope-Regular.ttf", "Manrope-Bold.ttf", "Literata-Italic.ttf"].map(
  (name) => fileURLToPath(new URL("./fonts/" + name, import.meta.url)),
);
const posterFonts = {
  fontFiles,
  loadSystemFonts: false,
  defaultFontFamily: "Manrope",
};
const iconSource = await readFile(new URL("../design/icon-source.jpg", import.meta.url));
const iconData = "data:image/jpeg;base64," + iconSource.toString("base64");

const colors = {
  peach: "#eee4d5",
  blue: "#dce7e9",
  green: "#e2e8d4",
  rose: "#efdfda",
  sand: "#e8dfc7",
  lavender: "#e6dfeb",
};
const escape = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (char) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[char],
  );

function wrap(text, limit) {
  const result = [""];
  for (const word of String(text).split(/\s+/)) {
    const current = result[result.length - 1];
    if (current.length && current.length + word.length + 1 > limit) result.push(word);
    else result[result.length - 1] = [current, word].filter(Boolean).join(" ");
  }
  return result;
}

function clip(value, maxChars) {
  const text = String(value).replace(/\s+/g, " ").trim();
  if (text.length <= maxChars) return text;
  const cut = text.slice(0, maxChars - 1);
  const space = cut.lastIndexOf(" ");
  return (space > maxChars * 0.55 ? cut.slice(0, space) : cut).trimEnd() + "…";
}

function backgroundSvg(card) {
  const base = colors[card.color] || colors.peach;
  const legend = card.legend
    ? `<text x="1030" y="760" text-anchor="end" font-family="Literata" font-style="italic" font-size="128" fill="#29392f" opacity=".1">${escape(card.legend)}</text>`
    : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1920" viewBox="0 0 1080 1920">
    <defs>
      <radialGradient id="light" cx="28%" cy="12%" r="88%">
        <stop offset="0" stop-color="#ffffff" stop-opacity=".62"/>
        <stop offset="1" stop-color="${base}" stop-opacity="0"/>
      </radialGradient>
      <linearGradient id="shade" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#ffffff" stop-opacity=".08"/>
        <stop offset="1" stop-color="#29392f" stop-opacity=".07"/>
      </linearGradient>
    </defs>
    <rect width="1080" height="1920" fill="${base}"/>
    <rect width="1080" height="1920" fill="url(#light)"/>
    <rect width="1080" height="1920" fill="url(#shade)"/>
    <circle cx="930" cy="290" r="360" fill="#ffffff" opacity=".2"/>
    <circle cx="990" cy="350" r="250" fill="none" stroke="#29392f" stroke-opacity=".11" stroke-width="3"/>
    <circle cx="930" cy="290" r="470" fill="none" stroke="#29392f" stroke-opacity=".06" stroke-width="2"/>
    <circle cx="120" cy="1735" r="420" fill="#29392f" opacity=".05"/>
    <circle cx="120" cy="1735" r="310" fill="none" stroke="#29392f" stroke-opacity=".07" stroke-width="3"/>
    <path d="M-80 1240 Q320 1080 690 1270 T1180 1190" fill="none" stroke="#29392f" stroke-opacity=".07" stroke-width="3"/>
    ${legend}
  </svg>`;
}

function categoryPill(card, width = 64) {
  const pillWidth = Math.max(180, 62 + card.category.length * 18);
  return `<rect x="84" y="140" width="${pillWidth}" height="${width}" rx="${width / 2}" fill="#263421" opacity=".9"/>
    <text x="114" y="${140 + width * 0.64}" font-family="Manrope" font-weight="700" font-size="${Math.round(width * 0.45)}" fill="#f6f5f0">${escape(card.category)}</text>`;
}

function footer() {
  return `<line x1="84" y1="1432" x2="930" y2="1432" stroke="#29392f" stroke-opacity=".22" stroke-width="2"/>
    <clipPath id="icon"><rect x="84" y="1472" width="62" height="62" rx="17"/></clipPath>
    <image href="${iconData}" x="84" y="1472" width="62" height="62" clip-path="url(#icon)"/>
    <text x="164" y="1519" font-family="Manrope" font-weight="700" font-size="42" fill="#263421">умлента.</text>
    <text x="930" y="1515" text-anchor="end" font-family="Manrope" font-weight="400" font-size="27" fill="#4b5d45">umlenta.app</text>`;
}

function hookSvg(card) {
  const variants = [
    [94, 106, 14],
    [86, 98, 16],
    [78, 89, 18],
    [70, 81, 20],
    [62, 73, 23],
  ];
  let chosen = variants[variants.length - 1];
  let lines = wrap(card.title, chosen[2]);
  for (const [font, leading, lineLimit] of variants) {
    const candidateLines = wrap(card.title, lineLimit);
    if (420 + candidateLines.length * leading <= 1320) {
      chosen = [font, leading, lineLimit];
      lines = candidateLines;
      break;
    }
  }
  const [font, leading] = chosen;
  const text = lines
    .map(
      (line, index) =>
        `<text x="84" y="${420 + font + index * leading}" font-family="Manrope" font-weight="700" font-size="${font}" fill="#263421">${escape(line)}</text>`,
    )
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1920" viewBox="0 0 1080 1920">
    ${categoryPill(card)}
    <rect x="84" y="292" width="132" height="10" rx="5" fill="#9dbb4c"/>
    ${text}
    ${footer()}
  </svg>`;
}

function splitContent(content) {
  const text = String(content).replace(/\s+/g, " ").trim();
  const sentences = text.split(/(?<=[.!?])\s+/).filter(Boolean);
  const chunks = [];
  let current = "";
  const pushWords = (sentence) => {
    for (const word of sentence.split(/\s+/)) {
      if (current && (current + " " + word).length > 175) {
        chunks.push(current);
        current = word;
      } else current = [current, word].filter(Boolean).join(" ");
    }
  };
  for (const sentence of sentences) {
    if (sentence.length > 175) {
      if (current) {
        chunks.push(current);
        current = "";
      }
      pushWords(sentence);
      if (current) {
        chunks.push(current);
        current = "";
      }
    } else if (current && (current + " " + sentence).length > 175) {
      chunks.push(current);
      current = sentence;
    } else current = [current, sentence].filter(Boolean).join(" ");
  }
  if (current) chunks.push(current);
  if (chunks.length > 3) return [chunks[0], chunks[1], chunks.slice(2).join(" ")];
  return chunks.filter(Boolean);
}

function mainSvg(card, part, partIndex, totalParts) {
  const maxTextBottom = 1310;
  const titleVariants = [
    [58, 68, 17],
    [52, 61, 20],
    [46, 54, 23],
  ];
  let title = titleVariants[titleVariants.length - 1];
  let titleLines = wrap(card.title, title[2]);
  for (const variant of titleVariants) {
    const candidate = wrap(card.title, variant[2]);
    if (candidate.length <= 3) {
      title = variant;
      titleLines = candidate;
      break;
    }
  }
  if (titleLines.length > 4) {
    titleLines = titleLines.slice(0, 4);
    titleLines[3] = clip(titleLines[3] + "…", titleLines[3].length);
  }
  const [titleFont, titleLeading, titleLimit] = title;
  const titleTop = 292;
  const titleBottom = titleTop + titleLines.length * titleLeading;
  const contentVariants = [
    [48, 66, 28],
    [44, 61, 30],
    [40, 55, 33],
    [36, 50, 37],
    [32, 45, 42],
  ];
  let chosen = contentVariants[contentVariants.length - 1];
  let contentLines = wrap(part, chosen[2]);
  for (const [font, leading, lineLimit] of contentVariants) {
    const lines = wrap(part, lineLimit);
    if (titleBottom + 66 + lines.length * leading <= maxTextBottom) {
      chosen = [font, leading, lineLimit];
      contentLines = lines;
      break;
    }
  }
  const [contentFont, contentLeading, contentLimit] = chosen;
  const contentTop = titleBottom + 66;
  const maxLines = Math.max(1, Math.floor((maxTextBottom - contentTop) / contentLeading));
  if (contentLines.length > maxLines) {
    contentLines = contentLines.slice(0, maxLines);
    contentLines[maxLines - 1] = clip(contentLines[maxLines - 1] + "…", contentLimit);
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1920" viewBox="0 0 1080 1920">
    ${categoryPill(card, 58)}
    ${totalParts > 1 ? `<text x="930" y="180" text-anchor="end" font-family="Manrope" font-weight="600" font-size="27" fill="#4b5d45">${partIndex + 1} / ${totalParts}</text>` : ""}
    ${titleLines
      .map(
        (line, index) =>
          `<text x="84" y="${titleTop + titleFont + index * titleLeading}" font-family="Manrope" font-weight="700" font-size="${titleFont}" fill="#263421">${escape(line)}</text>`,
      )
      .join("")}
    ${contentLines
      .map(
        (line, index) =>
          `<text x="84" y="${contentTop + contentFont + index * contentLeading}" font-family="Manrope" font-weight="400" font-size="${contentFont}" fill="#29392f">${escape(line)}</text>`,
      )
      .join("")}
    ${footer()}
  </svg>`;
}

function ctaText(card) {
  if (card.type === "quiz" || card.type === "myth")
    return "Напиши свой ответ в комментариях";
  if (card.type === "paradox" || card.type === "thought" || card.type === "connection")
    return "Отправь тому, кто любит спорить";
  if (card.type === "tip") return "Сохрани, чтобы применить завтра";
  return "Сохрани, чтобы не потерять";
}

function ctaSvg(card) {
  const text = ctaText(card);
  const variants = [
    [96, 108, 14],
    [84, 96, 16],
    [74, 86, 18],
  ];
  let chosen = variants[variants.length - 1];
  let lines = wrap(text, chosen[2]);
  for (const variant of variants) {
    const candidate = wrap(text, variant[2]);
    if (candidate.length <= 3) {
      chosen = variant;
      lines = candidate;
      break;
    }
  }
  const [font, leading] = chosen;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1920" viewBox="0 0 1080 1920">
    ${categoryPill(card)}
    <rect x="84" y="420" width="132" height="10" rx="5" fill="#9dbb4c"/>
    ${lines
      .map(
        (line, index) =>
          `<text x="84" y="${600 + index * leading}" font-family="Manrope" font-weight="700" font-size="${font}" fill="#263421">${escape(line)}</text>`,
      )
      .join("")}
    <clipPath id="icon"><rect x="84" y="1280" width="132" height="132" rx="34"/></clipPath>
    <image href="${iconData}" x="84" y="1280" width="132" height="132" clip-path="url(#icon)"/>
    <text x="248" y="1380" font-family="Manrope" font-weight="700" font-size="78" fill="#263421">умлента.</text>
    <text x="84" y="1480" font-family="Manrope" font-weight="400" font-size="34" fill="#4b5d45">Полная карточка — на umlenta.app</text>
  </svg>`;
}

function renderPng(svg, width = 1080) {
  return new Resvg(svg, {
    fitTo: { mode: "width", value: width },
    font: posterFonts,
  })
    .render()
    .asPng();
}

function scenePlan(card) {
  const parts = splitContent(card.content);
  const scenes = [
    { name: "hook", svg: hookSvg(card), duration: 2.5 },
    ...parts.map((part, index) => ({
      name: "main-" + (index + 1),
      svg: mainSvg(card, part, index, parts.length),
      duration: Math.max(3.3, Math.min(4.8, part.split(/\s+/).length / 3.1 + 1.2)),
    })),
    { name: "cta", svg: ctaSvg(card), duration: 2.3 },
  ];
  let time = 0;
  for (const scene of scenes) {
    scene.start = time;
    time += scene.duration;
    scene.end = time;
  }
  return { scenes, duration: time };
}

function hashtagsFor(card) {
  const category = card.category.toLowerCase().replace(/\s+/g, "");
  const tags = (card.tags ?? [])
    .map((tag) => tag.toLowerCase().replace(/\s+/g, "").replace(/[^\p{L}\p{N}_]/gu, ""))
    .filter(Boolean);
  const list = ["умлента", category, ...tags, "reels"].filter(Boolean);
  return [...new Set(list)].slice(0, 5).map((tag) => "#" + tag).join(" ");
}

function captionFor(card) {
  const url = origin + "/card/" + card.id;
  const cta = ctaText(card);
  return `${card.title}\n\n${card.content}\n\n${cta}. Полная карточка: ${url}\n\n${hashtagsFor(card)}`;
}

const sha = (buffer) => createHash("sha256").update(buffer).digest("hex").slice(0, 12);
const cacheFile = `${outDir}/.cache.json`;
let cache = {};
try {
  cache = JSON.parse(await readFile(cacheFile, "utf8"));
} catch {
  /* first run */
}

await mkdir(`${outDir}/covers`, { recursive: true });
await mkdir(`${outDir}/captions`, { recursive: true });
await mkdir(tmpDir, { recursive: true });

const escapeCsv = (value) => '"' + String(value).replaceAll('"', '""') + '"';
const csvRows = [["id", "video", "cover", "caption", "url", "hashtags"].join(",")];
const mdRows = [
  "# УмЛента — Reels",
  "",
  "Видео: 1080×1920 (9:16), H.264, без звука. Сцены: хук → основная мысль (1–3 части) → CTA; смена каждые 2–4 секунды.",
  "",
];

for (let index = 0; index < selected.length; index++) {
  const card = selected[index];
  process.stdout.write(`[${index + 1}/${selected.length}] ${card.id}… `);
  const plan = scenePlan(card);
  const bgBuffer = renderPng(backgroundSvg(card));
  const sceneBuffers = plan.scenes.map((scene) => renderPng(scene.svg));
  const coverSvg =
    backgroundSvg(card).replace("</svg>", "") +
    hookSvg(card).replace(/^<svg[^>]*>|<\/svg>$/g, "") +
    "</svg>";
  const coverBuffer = renderPng(coverSvg);
  await writeFile(`${outDir}/covers/${card.id}.png`, coverBuffer);
  const outFile = `${outDir}/${card.id}.mp4`;
  const fingerprint = sha(
    Buffer.concat([
      bgBuffer,
      ...sceneBuffers,
      Buffer.from(JSON.stringify(["fade-" + TRANSITION, ...plan.scenes.map((s) => [s.start, s.end])])),
    ]),
  );
  let duration = plan.duration;
  let fromCache = false;
  if (cache[card.id]?.fingerprint === fingerprint) {
    try {
      await access(outFile);
      duration = cache[card.id].duration || duration;
      fromCache = true;
    } catch {
      /* missing file -> render */
    }
  }
  if (!fromCache) {
    await writeFile(`${tmpDir}/bg.png`, bgBuffer);
    for (let i = 0; i < plan.scenes.length; i++)
      await writeFile(`${tmpDir}/scene-${i}.png`, sceneBuffers[i]);
    const frames = Math.ceil(plan.duration * 30);
    const inputs = ["-y", "-i", `${tmpDir}/bg.png`];
    for (let i = 0; i < plan.scenes.length; i++)
      inputs.push("-loop", "1", "-framerate", "30", "-i", `${tmpDir}/scene-${i}.png`);
    const filterParts = [
      `[0:v]zoompan=z='min(zoom+0.0003,1.09)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${frames}:s=1080x1920:fps=30[bg]`,
    ];
    const last = plan.scenes.length - 1;
    for (let i = 0; i < plan.scenes.length; i++) {
      const scene = plan.scenes[i];
      const fadeInStart = i === 0 ? 0 : scene.start;
      const fadeInDuration = i === 0 ? 0.22 : TRANSITION;
      const fadeOutStart = i === last ? scene.end - 0.22 : scene.end - TRANSITION;
      const fadeOutDuration = i === last ? 0.22 : TRANSITION;
      filterParts.push(
        `[${i + 1}:v]format=rgba,fade=t=in:st=${fadeInStart.toFixed(3)}:d=${fadeInDuration.toFixed(3)}:alpha=1,fade=t=out:st=${fadeOutStart.toFixed(3)}:d=${fadeOutDuration.toFixed(3)}:alpha=1[s${i}]`,
      );
    }
    let previous = "bg";
    for (let i = 0; i < plan.scenes.length; i++) {
      const scene = plan.scenes[i];
      const label = i === last ? "v" : "v" + i;
      const slide = i === 0 ? 0 : 22;
      const yExpr =
        slide > 0
          ? `if(lt(t,${(scene.start + TRANSITION).toFixed(3)}),${slide}*(1-max(0,(t-${scene.start.toFixed(3)})/${TRANSITION})),0)`
          : "0";
      filterParts.push(
        `[${previous}][s${i}]overlay=x=0:y='${yExpr}':enable='between(t,${scene.start.toFixed(3)},${scene.end.toFixed(3)})':format=auto[${label}]`,
      );
      previous = label;
    }
    filterParts.push(`[${previous}]format=yuv420p[vout]`);
    const encode = spawnSync(
      "ffmpeg",
      [
        ...inputs,
        "-filter_complex",
        filterParts.join(";"),
        "-map",
        "[vout]",
        "-an",
        "-t",
        plan.duration.toFixed(2),
        "-r",
        "30",
        "-c:v",
        "libx264",
        "-preset",
        "medium",
        "-crf",
        "21",
        "-pix_fmt",
        "yuv420p",
        "-movflags",
        "+faststart",
        outFile,
      ],
      { cwd: rootDir, encoding: "utf8", maxBuffer: 20 * 1024 * 1024 },
    );
    if (encode.status !== 0) {
      console.error("\nffmpeg error:\n" + (encode.stderr || "").slice(-1800));
      process.exit(1);
    }
    cache[card.id] = { fingerprint, duration };
  }
  console.log(
    `${fromCache ? "готово (кэш)" : "готово"} (${duration.toFixed(1)} с, сцен: ${plan.scenes.length})`,
  );

  const caption = captionFor(card);
  const hashtags = hashtagsFor(card);
  const url = origin + "/card/" + card.id;
  await writeFile(`${outDir}/captions/${card.id}.txt`, caption + "\n");
  csvRows.push(
    [card.id, card.id + ".mp4", "covers/" + card.id + ".png", caption, url, hashtags]
      .map(escapeCsv)
      .join(","),
  );
  mdRows.push(
    `## ${card.title}`,
    "",
    `Видео: \`${card.id}.mp4\` · Обложка: \`covers/${card.id}.png\` · ${duration.toFixed(1)} с · сцен: ${plan.scenes.length}`,
    "",
    `Ссылка: ${url}`,
    "",
    hashtags,
    "",
  );
}

await writeFile(cacheFile, JSON.stringify(cache, null, 2));
await writeFile(`${outDir}/captions.csv`, csvRows.join("\n") + "\n");
await writeFile(`${outDir}/captions.md`, mdRows.join("\n"));
await rm(tmpDir, { recursive: true, force: true });
console.log(`Reels готовы: ${outDir} — ${selected.length} видео.`);
