import { createHash } from "node:crypto";
import {
  access,
  mkdir,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { Resvg } from "@resvg/resvg-js";

const rootDir = fileURLToPath(new URL("..", import.meta.url));
const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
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

const voiceAvailable =
  process.platform === "darwin" &&
  spawnSync("say", ["-v", "?"], { encoding: "utf8" }).stdout?.includes("Milena");
const useVoice = !flag("--no-voice") && voiceAvailable;
const outDir = option("--out") || "reels-export";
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

function backgroundSvg(card) {
  const base = colors[card.color] || colors.peach;
  const legend = card.legend
    ? `<text x="1040" y="780" text-anchor="end" font-family="Literata" font-style="italic" font-size="132" fill="#29392f" opacity=".11">${escape(card.legend)}</text>`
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
    <circle cx="915" cy="310" r="360" fill="#ffffff" opacity=".2"/>
    <circle cx="975" cy="370" r="250" fill="none" stroke="#29392f" stroke-opacity=".11" stroke-width="3"/>
    <circle cx="915" cy="310" r="470" fill="none" stroke="#29392f" stroke-opacity=".06" stroke-width="2"/>
    <circle cx="120" cy="1735" r="420" fill="#29392f" opacity=".05"/>
    <circle cx="120" cy="1735" r="310" fill="none" stroke="#29392f" stroke-opacity=".07" stroke-width="3"/>
    <path d="M-80 1240 Q320 1080 690 1270 T1180 1190" fill="none" stroke="#29392f" stroke-opacity=".07" stroke-width="3"/>
    ${legend}
  </svg>`;
}

function layoutCard(card) {
  const maxTextBottom = 1350;
  let titleFont = 72;
  let titleLeading = 82;
  let titleLimit = 20;
  let titleLines = wrap(card.title, titleLimit);
  if (titleLines.length > 4) {
    titleFont = 62;
    titleLeading = 71;
    titleLimit = 24;
    titleLines = wrap(card.title, titleLimit);
  }
  const titleTop = 340;
  const titleBottom = titleTop + titleLines.length * titleLeading;
  const contentVariants = [
    [40, 57, 38],
    [38, 54, 40],
    [36, 51, 42],
    [34, 48, 45],
    [32, 45, 48],
    [30, 42, 52],
  ];
  let chosen = contentVariants[contentVariants.length - 1];
  let contentLines = wrap(card.content, chosen[2]);
  for (const variant of contentVariants) {
    const lines = wrap(card.content, variant[2]);
    const contentTop = titleBottom + 76;
    if (contentTop + lines.length * variant[1] <= maxTextBottom) {
      chosen = variant;
      contentLines = lines;
      break;
    }
  }
  const [contentFont, contentLeading, contentLimit] = chosen;
  const contentTop = titleBottom + 76;
  const maxLines = Math.max(
    1,
    Math.floor((maxTextBottom - contentTop) / contentLeading),
  );
  if (contentLines.length > maxLines) {
    contentLines = contentLines.slice(0, maxLines);
    const last = contentLines[maxLines - 1];
    contentLines[maxLines - 1] = last.slice(0, Math.max(0, contentLimit - 1)).trimEnd() + "…";
  }
  return {
    titleFont,
    titleLeading,
    titleLines,
    titleTop,
    contentFont,
    contentLeading,
    contentLines,
    contentTop,
  };
}

function foregroundSvg(card) {
  const layout = layoutCard(card);
  const categoryWidth = Math.max(180, 62 + card.category.length * 18);
  const titleText = layout.titleLines
    .map(
      (line, index) =>
        `<text x="84" y="${layout.titleTop + layout.titleFont + index * layout.titleLeading}" font-family="Manrope" font-weight="700" font-size="${layout.titleFont}" fill="#263421">${escape(line)}</text>`,
    )
    .join("");
  const contentText = layout.contentLines
    .map(
      (line, index) =>
        `<text x="84" y="${layout.contentTop + layout.contentFont + index * layout.contentLeading}" font-family="Manrope" font-weight="400" font-size="${layout.contentFont}" fill="#29392f">${escape(line)}</text>`,
    )
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1920" viewBox="0 0 1080 1920">
    <rect x="84" y="140" width="${categoryWidth}" height="64" rx="32" fill="#263421" opacity=".9"/>
    <text x="114" y="182" font-family="Manrope" font-weight="700" font-size="29" fill="#f6f5f0">${escape(card.category)}</text>
    ${titleText}
    ${contentText}
    <line x1="84" y1="1432" x2="996" y2="1432" stroke="#29392f" stroke-opacity=".22" stroke-width="2"/>
    <clipPath id="icon"><rect x="84" y="1472" width="62" height="62" rx="17"/></clipPath>
    <image href="${iconData}" x="84" y="1472" width="62" height="62" clip-path="url(#icon)"/>
    <text x="164" y="1519" font-family="Manrope" font-weight="700" font-size="42" fill="#263421">умлента.</text>
    <text x="996" y="1515" text-anchor="end" font-family="Manrope" font-weight="400" font-size="27" fill="#4b5d45">umlenta.app</text>
  </svg>`;
}

function renderPng(svg, transparent = false) {
  return new Resvg(svg, {
    fitTo: { mode: "width", value: 1080 },
    font: posterFonts,
    background: transparent ? undefined : undefined,
  })
    .render()
    .asPng();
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
  `Видео: 1080×1920 (9:16), H.264 + AAC. Озвучка: ${useVoice ? "Milena (ru_RU)" : "без озвучки"}.`,
  "",
];

for (let index = 0; index < selected.length; index++) {
  const card = selected[index];
  process.stdout.write(`[${index + 1}/${selected.length}] ${card.id}… `);
  const bgBuffer = renderPng(backgroundSvg(card));
  const fgBuffer = renderPng(foregroundSvg(card), true);
  const combinedSvg = backgroundSvg(card).replace("</svg>", "") + foregroundSvg(card).replace(/^<svg[^>]*>|<\/svg>$/g, "") + "</svg>";
  const coverBuffer = renderPng(combinedSvg);
  const coverPath = `${outDir}/covers/${card.id}.png`;
  await writeFile(coverPath, coverBuffer);

  const outFile = `${outDir}/${card.id}.mp4`;
  const fingerprint = sha(
    Buffer.concat([bgBuffer, fgBuffer, Buffer.from(useVoice ? "voice-v2" : "mute-v2")]),
  );
  if (cache[card.id]?.fingerprint === fingerprint) {
    try {
      await access(outFile);
      console.log("готово (кэш)");
      // still add caption rows below
      const tags = [
        "умлента",
        "саморазвитие",
        "эрудиция",
        ...card.tags.map((tag) =>
          tag.toLowerCase().replace(/\s+/g, "").replace(/[^\p{L}\p{N}_]/gu, ""),
        ),
        "reels",
      ].filter(Boolean);
      const hashtags = [...new Set(tags)].map((tag) => "#" + tag).join(" ");
      const url = origin + "/card/" + card.id;
      const caption = `${card.title}\n\n${card.content}\n\nПолная карточка: ${url}\n\n${hashtags}`;
      csvRows.push(
        [card.id, card.id + ".mp4", "covers/" + card.id + ".png", caption, url, hashtags]
          .map(escapeCsv)
          .join(","),
      );
      mdRows.push(`## ${card.title}`, "", card.content, "", `Видео: \`${card.id}.mp4\``, "", `Ссылка: ${url}`, "", hashtags, "");
      continue;
    } catch {
      /* missing output -> regenerate */
    }
  }

  await writeFile(`${tmpDir}/bg.png`, bgBuffer);
  await writeFile(`${tmpDir}/fg.png`, fgBuffer);

  let audioPath = null;
  let audioDuration = 0;
  if (useVoice) {
    const speechText = `${card.title}. ${card.content}`;
    await writeFile(`${tmpDir}/voice.txt`, speechText);
    const say = spawnSync(
      "say",
      ["-v", "Milena", "-r", "210", "-f", `${tmpDir}/voice.txt`, "-o", `${tmpDir}/voice.aiff`],
      { encoding: "utf8" },
    );
    if (say.status === 0) {
      const probe = spawnSync(
        "ffprobe",
        [
          "-v",
          "error",
          "-show_entries",
          "format=duration",
          "-of",
          "default=nw=1:nk=1",
          `${tmpDir}/voice.aiff`,
        ],
        { encoding: "utf8" },
      );
      audioDuration = Number(probe.stdout?.trim() || 0);
      if (audioDuration > 0) audioPath = `${tmpDir}/voice.aiff`;
    }
  }
  const duration = audioPath ? Math.max(6.5, audioDuration + 1.1) : 7;
  const frames = Math.ceil(duration * 30);
  const inputs = [
    "-y",
    "-i",
    `${tmpDir}/bg.png`,
    "-loop",
    "1",
    "-framerate",
    "30",
    "-i",
    `${tmpDir}/fg.png`,
  ];
  if (audioPath) inputs.push("-i", audioPath);
  const filter = audioPath
    ? `[0:v]zoompan=z='min(zoom+0.00035,1.09)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${frames}:s=1080x1920:fps=30[bg];[1:v]format=rgba,fade=t=in:st=0.2:d=0.6:alpha=1[fg];[bg][fg]overlay=x=0:y='if(lt(t,0.2),34*(1-t/0.2),0)':format=auto,format=yuv420p[v];[2:a]apad=pad_dur=0.6,aresample=44100,aformat=channel_layouts=stereo[a]`
    : `[0:v]zoompan=z='min(zoom+0.00035,1.09)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${frames}:s=1080x1920:fps=30[bg];[1:v]format=rgba,fade=t=in:st=0.2:d=0.6:alpha=1[fg];[bg][fg]overlay=x=0:y='if(lt(t,0.2),34*(1-t/0.2),0)':format=auto,format=yuv420p[v]`;
  const encodeArgs = [
    ...inputs,
    "-filter_complex",
    filter,
    "-map",
    "[v]",
    ...(audioPath ? ["-map", "[a]", "-c:a", "aac", "-b:a", "128k"] : ["-an"]),
    "-t",
    String(duration.toFixed(2)),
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
  ];
  const encode = spawnSync("ffmpeg", encodeArgs, {
    cwd: rootDir,
    encoding: "utf8",
    maxBuffer: 20 * 1024 * 1024,
  });
  if (encode.status !== 0) {
    console.error("\nffmpeg error:\n" + (encode.stderr || "").slice(-1500));
    process.exit(1);
  }
  cache[card.id] = { fingerprint, duration };
  console.log(`готово (${duration.toFixed(1)} с)`);

  const tags = [
    "умлента",
    "саморазвитие",
    "эрудиция",
    ...card.tags.map((tag) =>
      tag.toLowerCase().replace(/\s+/g, "").replace(/[^\p{L}\p{N}_]/gu, ""),
    ),
    "reels",
  ].filter(Boolean);
  const hashtags = [...new Set(tags)].map((tag) => "#" + tag).join(" ");
  const url = origin + "/card/" + card.id;
  const caption = `${card.title}\n\n${card.content}\n\nПолная карточка: ${url}\n\n${hashtags}`;
  await writeFile(`${outDir}/captions/${card.id}.txt`, caption + "\n");
  csvRows.push(
    [card.id, card.id + ".mp4", "covers/" + card.id + ".png", caption, url, hashtags]
      .map(escapeCsv)
      .join(","),
  );
  mdRows.push(
    `## ${card.title}`,
    "",
    card.content,
    "",
    `Видео: \`${card.id}.mp4\` · Обложка: \`covers/${card.id}.png\` · ${duration.toFixed(1)} с`,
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
