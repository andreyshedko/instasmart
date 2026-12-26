import { ArrayBufferTarget, Muxer } from "mp4-muxer";
import type { RawContentCard } from "./content";
import { localIllustration } from "./illustration";
import { publicOrigin } from "./native";

const WIDTH = 1080;
const HEIGHT = 1920;
const TRANSITION = 0.36;
const COLORS: Record<string, string> = {
  peach: "#eee4d5",
  blue: "#dce7e9",
  green: "#e2e8d4",
  rose: "#efdfda",
  sand: "#e8dfc7",
  lavender: "#e6dfeb",
};

type Scene =
  | { kind: "hook"; duration: number; start: number; end: number }
  | {
      kind: "main";
      duration: number;
      start: number;
      end: number;
      part: string;
      index: number;
      total: number;
    }
  | { kind: "cta"; duration: number; start: number; end: number; text: string };

function font(weight: number, size: number, family = "Manrope") {
  return `${weight} ${size}px "${family} Variable", ${family}, sans-serif`;
}

function wrap(text: string, limit: number) {
  const result = [""];
  for (const word of String(text).split(/\s+/)) {
    const current = result[result.length - 1];
    if (current.length && current.length + word.length + 1 > limit) result.push(word);
    else result[result.length - 1] = [current, word].filter(Boolean).join(" ");
  }
  return result;
}

function clip(value: string, maxChars: number) {
  const text = String(value).replace(/\s+/g, " ").trim();
  if (text.length <= maxChars) return text;
  const cut = text.slice(0, maxChars - 1);
  const sentence = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("! "), cut.lastIndexOf("? "));
  if (sentence > maxChars * 0.55) return cut.slice(0, sentence + 1).trim();
  const space = cut.lastIndexOf(" ");
  return (space > maxChars * 0.55 ? cut.slice(0, space) : cut).trimEnd() + "…";
}

function splitContent(content: string) {
  const text = String(content).replace(/\s+/g, " ").trim();
  const sentences = text.split(/(?<=[.!?])\s+/).filter(Boolean);
  const chunks: string[] = [];
  let current = "";
  const pushWords = (sentence: string) => {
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

function ctaText(card: RawContentCard) {
  if (card.type === "quiz" || card.type === "myth") return "Напиши свой ответ в комментариях";
  if (card.type === "paradox" || card.type === "thought" || card.type === "connection")
    return "Отправь тому, кто любит спорить";
  if (card.type === "tip") return "Сохрани, чтобы применить завтра";
  return "Сохрани, чтобы не потерять";
}

function hashtagsFor(card: RawContentCard) {
  const category = card.category.toLowerCase().replace(/\s+/g, "");
  const tags = (card.tags ?? [])
    .map((tag) => tag.toLowerCase().replace(/\s+/g, "").replace(/[^\p{L}\p{N}_]/gu, ""))
    .filter(Boolean);
  return [...new Set(["умлента", category, ...tags, "reels"])]
    .slice(0, 5)
    .map((tag) => "#" + tag)
    .join(" ");
}

type SceneDraft =
  | { kind: "hook"; duration: number }
  | { kind: "main"; duration: number; part: string; index: number; total: number }
  | { kind: "cta"; duration: number; text: string };

function plan(card: RawContentCard): Scene[] {
  const parts = splitContent(card.content);
  const scenes: SceneDraft[] = [
    { kind: "hook", duration: 2.5 },
    ...parts.map((part, index) => ({
      kind: "main" as const,
      duration: Math.max(3.3, Math.min(4.8, part.split(/\s+/).length / 3.1 + 1.2)),
      part,
      index,
      total: parts.length,
    })),
    { kind: "cta", duration: 2.3, text: ctaText(card) },
  ];
  let time = 0;
  return scenes.map((scene) => {
    const start = time;
    time += scene.duration;
    return { ...scene, start, end: time } as Scene;
  });
}

function roundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
) {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.arcTo(x + width, y, x + width, y + r, r);
  ctx.lineTo(x + width, y + height - r);
  ctx.arcTo(x + width, y + height, x + width - r, y + height, r);
  ctx.lineTo(x + r, y + height);
  ctx.arcTo(x, y + height, x, y + height - r, r);
  ctx.lineTo(x, y + r);
  ctx.arcTo(x, y, x + r, y, r);
  ctx.closePath();
}

function drawBackground(
  ctx: CanvasRenderingContext2D,
  card: RawContentCard,
  progress: number,
) {
  const base = COLORS[card.color] || COLORS.peach;
  const zoom = 1 + 0.07 * progress;
  ctx.save();
  ctx.translate(WIDTH / 2, HEIGHT / 2);
  ctx.scale(zoom, zoom);
  ctx.translate(-WIDTH / 2, -HEIGHT / 2);
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  const light = ctx.createRadialGradient(300, 230, 0, 300, 230, 1250);
  light.addColorStop(0, "rgba(255,255,255,.62)");
  light.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = light;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  const shade = ctx.createLinearGradient(0, 0, 0, HEIGHT);
  shade.addColorStop(0, "rgba(255,255,255,.08)");
  shade.addColorStop(1, "rgba(41,57,47,.07)");
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  ctx.fillStyle = "rgba(255,255,255,.2)";
  ctx.beginPath();
  ctx.arc(930, 290, 360, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "rgba(41,57,47,.11)";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(990, 350, 250, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = "rgba(41,57,47,.06)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(930, 290, 470, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = "rgba(41,57,47,.05)";
  ctx.beginPath();
  ctx.arc(120, 1735, 420, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "rgba(41,57,47,.07)";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(120, 1735, 310, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = "rgba(41,57,47,.07)";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(-80, 1240);
  ctx.bezierCurveTo(180, 1120, 430, 1140, 690, 1270);
  ctx.bezierCurveTo(850, 1345, 970, 1260, 1180, 1190);
  ctx.stroke();

  if (card.legend) {
    ctx.font = font(400, 128, "Literata");
    ctx.fillStyle = "rgba(41,57,47,.1)";
    ctx.textAlign = "right";
    ctx.textBaseline = "alphabetic";
    ctx.fillText(card.legend, 1030, 760);
  }
  ctx.restore();
}

function drawPill(ctx: CanvasRenderingContext2D, category: string, height = 64) {
  const width = Math.max(180, 62 + category.length * 18);
  ctx.fillStyle = "rgba(38,52,33,.9)";
  roundedRect(ctx, 84, 140, width, height, height / 2);
  ctx.fill();
  ctx.fillStyle = "#f6f5f0";
  ctx.font = font(700, Math.round(height * 0.45));
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillText(category, 114, 140 + height * 0.64);
}

function drawIcon(
  ctx: CanvasRenderingContext2D,
  icon: HTMLImageElement | null,
  x: number,
  y: number,
  size: number,
  radius: number,
) {
  if (!icon) return;
  ctx.save();
  roundedRect(ctx, x, y, size, size, radius);
  ctx.clip();
  ctx.drawImage(icon, x, y, size, size);
  ctx.restore();
}

function drawFooter(ctx: CanvasRenderingContext2D, icon: HTMLImageElement | null) {
  ctx.strokeStyle = "rgba(41,57,47,.22)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(84, 1432);
  ctx.lineTo(930, 1432);
  ctx.stroke();
  drawIcon(ctx, icon, 84, 1472, 62, 17);
  ctx.fillStyle = "#263421";
  ctx.font = font(700, 42);
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillText("умлента.", 164, 1519);
  ctx.fillStyle = "#4b5d45";
  ctx.font = font(400, 27);
  ctx.textAlign = "right";
  ctx.fillText("umlenta.app", 930, 1515);
  ctx.textAlign = "left";
}

function drawHook(
  ctx: CanvasRenderingContext2D,
  card: RawContentCard,
  icon: HTMLImageElement | null,
) {
  drawPill(ctx, card.category);
  ctx.fillStyle = "#9dbb4c";
  roundedRect(ctx, 84, 292, 132, 10, 5);
  ctx.fill();
  const variants: Array<[number, number, number]> = [
    [94, 106, 14],
    [86, 98, 16],
    [78, 89, 18],
    [70, 81, 20],
    [62, 73, 23],
  ];
  let chosen = variants[variants.length - 1];
  let lines = wrap(card.title, chosen[2]);
  for (const [size, leading, limit] of variants) {
    const candidate = wrap(card.title, limit);
    if (420 + candidate.length * leading <= 1320) {
      chosen = [size, leading, limit];
      lines = candidate;
      break;
    }
  }
  const [size, leading] = chosen;
  ctx.fillStyle = "#263421";
  ctx.font = font(700, size);
  lines.forEach((line, index) => ctx.fillText(line, 84, 420 + size + index * leading));
  drawFooter(ctx, icon);
}

function drawMain(
  ctx: CanvasRenderingContext2D,
  card: RawContentCard,
  icon: HTMLImageElement | null,
  part: string,
  index: number,
  total: number,
) {
  drawPill(ctx, card.category, 58);
  if (total > 1) {
    ctx.fillStyle = "#4b5d45";
    ctx.font = font(600, 27);
    ctx.textAlign = "right";
    ctx.fillText(`${index + 1} / ${total}`, 930, 180);
    ctx.textAlign = "left";
  }
  const titleVariants: Array<[number, number, number]> = [
    [58, 68, 17],
    [52, 61, 20],
    [46, 54, 23],
  ];
  let titleVariant = titleVariants[titleVariants.length - 1];
  let titleLines = wrap(card.title, titleVariant[2]);
  for (const variant of titleVariants) {
    const candidate = wrap(card.title, variant[2]);
    if (candidate.length <= 3) {
      titleVariant = variant;
      titleLines = candidate;
      break;
    }
  }
  if (titleLines.length > 4) {
    titleLines = titleLines.slice(0, 4);
    titleLines[3] = clip(titleLines[3] + "…", titleLines[3].length + 1);
  }
  const [titleFont, titleLeading, titleLimit] = titleVariant;
  const titleTop = 292;
  const titleBottom = titleTop + titleLines.length * titleLeading;
  const contentVariants: Array<[number, number, number]> = [
    [48, 66, 28],
    [44, 61, 30],
    [40, 55, 33],
    [36, 50, 37],
    [32, 45, 42],
  ];
  let chosen = contentVariants[contentVariants.length - 1];
  let contentLines = wrap(part, chosen[2]);
  for (const [size, leading, limit] of contentVariants) {
    const lines = wrap(part, limit);
    if (titleBottom + 66 + lines.length * leading <= 1310) {
      chosen = [size, leading, limit];
      contentLines = lines;
      break;
    }
  }
  const [contentFont, contentLeading, contentLimit] = chosen;
  const contentTop = titleBottom + 66;
  const maxLines = Math.max(1, Math.floor((1310 - contentTop) / contentLeading));
  if (contentLines.length > maxLines) {
    contentLines = contentLines.slice(0, maxLines);
    contentLines[maxLines - 1] = clip(contentLines[maxLines - 1] + "…", contentLimit);
  }
  ctx.fillStyle = "#263421";
  ctx.font = font(700, titleFont);
  titleLines.forEach((line, i) =>
    ctx.fillText(line, 84, titleTop + titleFont + i * titleLeading),
  );
  ctx.fillStyle = "#29392f";
  ctx.font = font(400, contentFont);
  contentLines.forEach((line, i) =>
    ctx.fillText(line, 84, contentTop + contentFont + i * contentLeading),
  );
  drawFooter(ctx, icon);
}

function drawCta(
  ctx: CanvasRenderingContext2D,
  card: RawContentCard,
  icon: HTMLImageElement | null,
  text: string,
) {
  drawPill(ctx, card.category);
  ctx.fillStyle = "#9dbb4c";
  roundedRect(ctx, 84, 420, 132, 10, 5);
  ctx.fill();
  const variants: Array<[number, number, number]> = [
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
  const [size, leading] = chosen;
  ctx.fillStyle = "#263421";
  ctx.font = font(700, size);
  lines.forEach((line, i) => ctx.fillText(line, 84, 600 + i * leading));
  drawIcon(ctx, icon, 84, 1280, 132, 34);
  ctx.fillStyle = "#263421";
  ctx.font = font(700, 78);
  ctx.fillText("умлента.", 248, 1380);
  ctx.fillStyle = "#4b5d45";
  ctx.font = font(400, 34);
  ctx.fillText("Полная карточка — на umlenta.app", 84, 1480);
}

function drawScene(
  ctx: CanvasRenderingContext2D,
  card: RawContentCard,
  icon: HTMLImageElement | null,
  scene: Scene,
) {
  ctx.save();
  if (scene.kind === "hook") drawHook(ctx, card, icon);
  else if (scene.kind === "main")
    drawMain(ctx, card, icon, scene.part, scene.index, scene.total);
  else drawCta(ctx, card, icon, scene.text);
  ctx.restore();
}

function drawFrame(
  ctx: CanvasRenderingContext2D,
  card: RawContentCard,
  icon: HTMLImageElement | null,
  scenes: Scene[],
  duration: number,
  time: number,
) {
  drawBackground(ctx, card, Math.min(1, Math.max(0, time / duration)));
  const last = scenes.length - 1;
  for (let i = 0; i < scenes.length; i++) {
    const scene = scenes[i];
    if (time < scene.start || time > scene.end) continue;
    const fadeIn = i === 0 ? Math.min(1, time / 0.22) : Math.min(1, (time - scene.start) / TRANSITION);
    const fadeOut =
      i === last
        ? Math.min(1, (scene.end - time) / 0.22)
        : Math.min(1, (scene.end - time) / TRANSITION);
    const alpha = Math.max(0, Math.min(1, Math.min(fadeIn, fadeOut)));
    const slide = i === 0 ? 0 : 22 * Math.max(0, 1 - (time - scene.start) / TRANSITION);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(0, slide);
    drawScene(ctx, card, icon, scene);
    ctx.restore();
  }
}

function pickMimeType() {
  if (typeof MediaRecorder === "undefined") return "";
  const candidates = [
    "video/mp4;codecs=avc1.640028",
    "video/mp4;codecs=avc1.4d401f",
    "video/mp4;codecs=avc1.42E01E",
    "video/mp4;codecs=avc1",
    "video/mp4",
  ];
  return candidates.find((type) => MediaRecorder.isTypeSupported(type)) || "";
}

function loadImage(src: string) {
  return new Promise<HTMLImageElement | null>((resolve) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = src;
  });
}

async function encodeWithWebCodecs(
  canvas: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
  card: RawContentCard,
  icon: HTMLImageElement | null,
  scenes: Scene[],
  duration: number,
  onProgress?: (elapsed: number, total: number) => void,
): Promise<Blob | null> {
  if (typeof VideoEncoder === "undefined" || typeof VideoFrame === "undefined")
    return null;
  const codecs = ["avc1.640028", "avc1.4d401f", "avc1.42E01E", "avc1.42001f"];
  let selected: { codec: string; config: VideoEncoderConfig } | null = null;
  for (const codec of codecs) {
    try {
      const config = {
        codec,
        width: WIDTH,
        height: HEIGHT,
        bitrate: 4_500_000,
        framerate: 30,
        latencyMode: "quality",
        avc: { format: "avc" },
      } as VideoEncoderConfig;
      const support = await VideoEncoder.isConfigSupported(config);
      if (support.supported) {
        selected = { codec, config };
        break;
      }
    } catch {
      /* try next codec */
    }
  }
  if (!selected) return null;
  let encoder: VideoEncoder;
  let encoderError: Error | null = null;
  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target,
    video: { codec: "avc", width: WIDTH, height: HEIGHT, frameRate: 30 },
    fastStart: "in-memory",
  });
  try {
    encoder = new VideoEncoder({
      output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
      error: (error) => {
        encoderError = error instanceof Error ? error : Error(String(error));
      },
    });
    encoder.configure(selected.config);
  } catch {
    return null;
  }
  try {
    const totalFrames = Math.round(duration * 30);
    const frameDuration = 1_000_000 / 30;
    let lastProgress = -1;
    for (let i = 0; i < totalFrames; i++) {
      if (encoderError) throw encoderError;
      const time = i / 30;
      drawFrame(ctx, card, icon, scenes, duration, time);
      const frame = new VideoFrame(canvas, {
        timestamp: Math.round(i * frameDuration),
        duration: Math.round(frameDuration),
      });
      encoder.encode(frame, { keyFrame: i % 60 === 0 });
      frame.close();
      while (encoder.encodeQueueSize > 8 && !encoderError) {
        await new Promise((resolve) => setTimeout(resolve, 4));
      }
      if (time - lastProgress >= 0.25 || i === totalFrames - 1) {
        lastProgress = time;
        onProgress?.(Math.min(duration, time), duration);
      }
    }
    await encoder.flush();
    if (encoderError) throw encoderError;
    muxer.finalize();
    const buffer = target.buffer;
    if (!buffer || buffer.byteLength < 1000) return null;
    return new Blob([buffer], { type: "video/mp4" });
  } catch {
    try {
      encoder.close();
    } catch {
      /* ignore */
    }
    return null;
  } finally {
    try {
      encoder.state !== "closed" && encoder.close();
    } catch {
      /* ignore */
    }
  }
}

export interface ReelResult {
  blob: Blob;
  extension: "mp4";
  caption: string;
  coverBlob: Blob | null;
  duration: number;
  scenes: number;
}

function drawCover(
  ctx: CanvasRenderingContext2D,
  card: RawContentCard,
  icon: HTMLImageElement | null,
  illustration: HTMLImageElement | null,
) {
  drawBackground(ctx, card, 0);
  drawPill(ctx, card.category);
  const x = 84;
  const y = 240;
  const width = 912;
  const height = 600;
  ctx.save();
  roundedRect(ctx, x, y, width, height, 36);
  ctx.clip();
  if (illustration && illustration.naturalWidth > 0 && illustration.naturalHeight > 0) {
    const scale = Math.max(width / illustration.naturalWidth, height / illustration.naturalHeight);
    const dw = illustration.naturalWidth * scale;
    const dh = illustration.naturalHeight * scale;
    ctx.drawImage(illustration, x + (width - dw) / 2, y + (height - dh) / 2, dw, dh);
  } else {
    ctx.fillStyle = "#263421";
    ctx.fillRect(x, y, width, height);
    ctx.fillStyle = "rgba(255,255,255,.14)";
    for (let i = 0; i < 5; i++) {
      ctx.beginPath();
      ctx.arc(x + 160 + i * 150, y + 190 + (i % 2) * 140, 90 + i * 16, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
  ctx.strokeStyle = "rgba(255,255,255,.6)";
  ctx.lineWidth = 6;
  roundedRect(ctx, x + 3, y + 3, width - 6, height - 6, 33);
  ctx.stroke();

  ctx.fillStyle = "#9dbb4c";
  roundedRect(ctx, 84, 884, 132, 10, 5);
  ctx.fill();
  const variants: Array<[number, number, number]> = [
    [78, 88, 18],
    [70, 80, 20],
    [62, 72, 23],
    [56, 65, 26],
  ];
  let chosen = variants[variants.length - 1];
  let lines = wrap(card.title, chosen[2]);
  for (const [size, leading, limit] of variants) {
    const candidate = wrap(card.title, limit);
    if (930 + candidate.length * leading <= 1356) {
      chosen = [size, leading, limit];
      lines = candidate;
      break;
    }
  }
  const [size, leading] = chosen;
  if (lines.length > 5) {
    lines = lines.slice(0, 5);
    lines[4] = clip(lines[4] + "…", chosen[2]);
  }
  ctx.fillStyle = "#263421";
  ctx.font = font(700, size);
  lines.forEach((line, index) => ctx.fillText(line, 84, 930 + size + index * leading));
  drawFooter(ctx, icon);
}

async function loadCoverImage(src: string | undefined) {
  if (!src) return null;
  if (src.startsWith("data:") || src.startsWith("blob:")) return loadImage(src);
  try {
    const response = await fetch(src, { mode: "cors" });
    if (!response.ok) return null;
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    try {
      return await loadImage(url);
    } finally {
      URL.revokeObjectURL(url);
    }
  } catch {
    return null;
  }
}

export interface ReelOptions {
  onProgress?: (elapsed: number, total: number) => void;
  coverImageUrl?: string;
}

export async function generateReel(
  card: RawContentCard,
  options: ReelOptions = {},
): Promise<ReelResult> {
  const { onProgress, coverImageUrl } = options;
  if (typeof document === "undefined") throw Error("Генерация доступна только в браузере");
  const mimeType = pickMimeType();
  if (!mimeType && typeof VideoEncoder === "undefined")
    throw Error("Браузер не поддерживает MP4-видео. Откройте админку в Chrome, Safari или Firefox.");
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw Error("Не удалось создать canvas");
  if (document.fonts?.ready) await document.fonts.ready;
  try {
    await Promise.all([
      document.fonts?.load('700 94px "Manrope Variable"'),
      document.fonts?.load('400 48px "Manrope Variable"'),
    ]);
  } catch {
    /* fonts are optional */
  }
  const icon = await loadImage("/brand/icon-white-512.png");
  const scenes = plan(card);
  const duration = scenes[scenes.length - 1].end;
  drawFrame(ctx, card, icon, scenes, duration, 0);

  let blob: Blob | null = null;
  const extension: "mp4" = "mp4";
  // 1. WebCodecs + mp4-muxer: настоящий MP4 (H.264) в Chrome/Safari/Firefox,
  // кодирование быстрее реального времени.
  const mp4 = await encodeWithWebCodecs(canvas, ctx, card, icon, scenes, duration, onProgress);
  if (mp4) {
    blob = mp4;
  } else {
    // 2. Fallback: MediaRecorder (MP4, если браузер умеет, иначе WebM).
    if (!mimeType)
      throw Error("Не удалось закодировать MP4 в этом браузере. Откройте админку в Chrome, Safari или Firefox.");
    const capture = (canvas as HTMLCanvasElement & {
      captureStream?: (fps?: number) => MediaStream;
    }).captureStream;
    if (typeof capture !== "function")
      throw Error("Браузер не поддерживает запись canvas (captureStream)");
    const stream = capture.call(canvas, 30);
    const recorder = new MediaRecorder(stream, {
      mimeType,
      videoBitsPerSecond: 6_000_000,
    });
    const chunks: Blob[] = [];
    const stopped = new Promise<void>((resolve, reject) => {
      recorder.ondataavailable = (event) => {
        if (event.data?.size) chunks.push(event.data);
      };
      recorder.onerror = () => reject(Error("Ошибка записи видео"));
      recorder.onstop = () => resolve();
    });
    recorder.start(250);
    const startedAt = performance.now();
    let lastDraw = -1;
    let lastProgress = -1;
    await new Promise<void>((resolve) => {
      const tick = (now: number) => {
        const elapsed = Math.min(duration, (now - startedAt) / 1000);
        if (lastDraw < 0 || elapsed - lastDraw >= 1 / 30) {
          drawFrame(ctx, card, icon, scenes, duration, elapsed);
          lastDraw = elapsed;
        }
        if (elapsed - lastProgress >= 0.2 || elapsed >= duration) {
          lastProgress = elapsed;
          onProgress?.(elapsed, duration);
        }
        if (elapsed >= duration) {
          resolve();
          return;
        }
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    recorder.stop();
    await stopped;
    stream.getTracks().forEach((track) => track.stop());
    blob = new Blob(chunks, { type: mimeType });
  }

  const fallbackIllustration = localIllustration({
    id: card.id,
    title: card.title,
    category: card.category,
    color: card.color,
    legend: card.legend,
  }).url;
  let illustrationUrl = coverImageUrl || card.image?.url || fallbackIllustration;
  let illustration = await loadCoverImage(illustrationUrl);
  if (!illustration && illustrationUrl !== fallbackIllustration) {
    illustrationUrl = fallbackIllustration;
    illustration = await loadCoverImage(fallbackIllustration);
  }
  const coverCanvas = document.createElement("canvas");
  coverCanvas.width = WIDTH;
  coverCanvas.height = HEIGHT;
  const coverCtx = coverCanvas.getContext("2d");
  if (coverCtx) drawCover(coverCtx, card, icon, illustration);
  const coverBlob = await new Promise<Blob | null>((resolve) =>
    coverCanvas.toBlob(resolve, "image/png"),
  );
  const origin = publicOrigin();
  const url = origin + "/card/" + card.id;
  const caption = `${card.title}\n\n${card.content}\n\n${ctaText(card)}. Полная карточка: ${url}\n\n${hashtagsFor(card)}`;
  return {
    blob,
    extension,
    caption,
    coverBlob,
    duration,
    scenes: scenes.length,
  };
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
