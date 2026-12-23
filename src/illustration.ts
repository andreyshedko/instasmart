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
}): CardImage {
  const seed = hashString((card.id ?? "") + card.category + card.title);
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
    author: "Редакция «Любопытно»",
    license: "Оригинальная визуальная композиция проекта",
    kind: "original",
  };
}
