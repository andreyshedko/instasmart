import type { CardImage } from "./content";

const palettes = [
  ["#995c50", "#35273c", "#ffdda4"],
  ["#317783", "#132e46", "#c2f6ec"],
  ["#6b803f", "#1d382d", "#e7f0af"],
  ["#a65367", "#42213c", "#ffdbcc"],
  ["#987343", "#443329", "#ffe4a5"],
  ["#8272a9", "#352e53", "#eedbff"],
];

function hashString(value: string) {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/** Deterministic original SVG composition used when no API illustration is available. */
export function localIllustration(card: {
  id?: string;
  title: string;
  category: string;
  color?: string;
  legend?: string;
}, variant = 0): CardImage {
  const seed = (hashString((card.id ?? "") + card.category + card.title) + (Number(variant) || 0) * 2654435761) >>> 0;
  const colorIndex = ["peach", "blue", "green", "rose", "sand", "lavender"].indexOf(
    card.color ?? "",
  );
  const [light, dark, ink] =
    palettes[colorIndex >= 0 ? colorIndex : seed % palettes.length];
  const cx = 150 + (seed % 180);
  const cy = 110 + ((seed >> 5) % 80);
  const radius = 50 + ((seed >> 9) % 45);
  const rotation = ((seed >> 13) % 60) - 30;
  const ellipse = 70 + ((seed >> 17) % 70);
  const accentX = 60 + ((seed >> 21) % 360);
  const accentY = 40 + ((seed >> 24) % 210);
  const lines = Array.from({ length: 4 }, (_, i) => {
    const y = 60 + i * 48 + ((seed >> (i * 3)) % 18);
    return `<path d="M40 ${y} C160 ${y - 24} 300 ${y + 26} 440 ${y - 8}" fill="none" stroke="${ink}" stroke-opacity=".16" stroke-width="2"/>`;
  }).join("");
  const dots = Array.from({ length: 9 }, (_, i) => {
    const x = 30 + ((seed >> (i + 1)) % 420);
    const y = 24 + ((seed >> (i + 4)) % 252);
    return `<circle cx="${x}" cy="${y}" r="${i % 3 === 0 ? 2.4 : 1.4}" fill="${ink}" opacity=".55"/>`;
  }).join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="300" viewBox="0 0 480 300">
  <defs>
    <radialGradient id="bg" cx="30%" cy="25%" r="95%">
      <stop offset="0" stop-color="${light}"/>
      <stop offset="1" stop-color="${dark}"/>
    </radialGradient>
  </defs>
  <rect width="480" height="300" fill="url(#bg)"/>
  ${lines}${dots}
  <ellipse cx="${cx}" cy="${cy}" rx="${radius + ellipse}" ry="${Math.max(24, radius * 0.36)}" transform="rotate(${rotation} ${cx} ${cy})" fill="none" stroke="${ink}" stroke-opacity=".65" stroke-width="2"/>
  <circle cx="${cx}" cy="${cy}" r="${radius}" fill="${ink}" opacity=".9"/>
  <circle cx="${cx - radius * 0.32}" cy="${cy - radius * 0.34}" r="${radius * 0.42}" fill="${light}" opacity=".45"/>
  <circle cx="${accentX}" cy="${accentY}" r="7" fill="${ink}" opacity=".8"/>
  <path d="M24 270 H456" stroke="${ink}" stroke-opacity=".35" stroke-width="1"/>
</svg>`;
  return {
    url: "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg),
    alt: `Оригинальная иллюстрация к карточке «${card.title}»`,
    author: "Редакция «УмЛента»",
    license: "Оригинальная визуальная композиция проекта",
    kind: "original",
  };
}

/** Reads an uploaded raster/SVG file and downscales it to a compact data URL. */
export async function readImageFile(file: File): Promise<string> {
  if (!file.type.startsWith("image/")) throw Error("Нужен файл изображения");
  if (file.type === "image/svg+xml") {
    if (file.size > 200_000) throw Error("SVG слишком большой (максимум 200 КБ)");
    return "data:image/svg+xml;base64," + btoa(unescape(encodeURIComponent(await file.text())));
  }
  const source = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(Error("Не удалось прочитать файл"));
    reader.readAsDataURL(file);
  });
  const image = await new Promise<HTMLImageElement>((resolve, reject) => {
    const element = new Image();
    element.onload = () => resolve(element);
    element.onerror = () => reject(Error("Не удалось открыть изображение"));
    element.src = source;
  });
  // PNG/WebP могут быть с прозрачным фоном: не превращаем их в JPEG,
  // иначе прозрачность становится чёрной/белой и картинка не ложится
  // на градиентный фон карточки.
  const keepsAlpha = /^image\/(png|webp|gif|avif)$/i.test(file.type);
  for (const max of [1200, 900, 640, 480, 360]) {
    const scale = Math.min(1, max / Math.max(image.width, image.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw Error("Canvas недоступен");
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    if (keepsAlpha) {
      // WebP с альфа-каналом компактнее PNG; если браузер его не умеет,
      // canvas вернёт PNG — он тоже поддерживает прозрачность.
      for (const quality of [0.9, 0.8, 0.7, 0.55]) {
        const result = canvas.toDataURL("image/webp", quality);
        if (result.startsWith("data:image/webp") && result.length <= 280_000) return result;
      }
      const png = canvas.toDataURL("image/png");
      if (png.length <= 280_000) return png;
      continue;
    }
    for (const quality of [0.82, 0.68, 0.55]) {
      const result = canvas.toDataURL("image/jpeg", quality);
      if (result.length <= 280_000) return result;
    }
  }
  throw Error("Изображение слишком большое даже после сжатия");
}
