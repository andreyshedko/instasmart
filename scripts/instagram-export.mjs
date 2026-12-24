import { mkdir, copyFile, writeFile } from "node:fs/promises";

const cards = JSON.parse(
  await (await import("node:fs/promises")).readFile("src/content.json", "utf8"),
);
const origin = new URL(process.env.VITE_APP_URL || "https://umlenta.app").origin;
const out = "instagram-export";
await mkdir(out + "/images", { recursive: true });

const escapeCsv = (value) => '"' + String(value).replaceAll('"', '""') + '"';
const rows = [["id", "image", "title", "caption", "url", "hashtags"].join(",")];
const markdown = [
  "# УмЛента — набор для Instagram",
  "",
  "Формат изображений: 1080 × 1350 (4:5). Ссылки ведут на карточки приложения.",
  "",
];

for (const card of cards) {
  const file = card.id + ".png";
  await copyFile(`public/share/${card.id}-1350.png`, `${out}/images/${file}`);
  const tags = [
    "умлента",
    "саморазвитие",
    "эрудиция",
    ...card.tags.map((tag) =>
      tag.toLowerCase().replace(/\s+/g, "").replace(/[^\p{L}\p{N}_]/gu, ""),
    ),
  ].filter(Boolean);
  const hashtags = [...new Set(tags)].map((tag) => "#" + tag).join(" ");
  const url = origin + "/card/" + card.id;
  const caption = `${card.title}\n\n${card.content}\n\nПодробнее: ${url}\n\n${hashtags}`;
  rows.push(
    [card.id, "images/" + file, card.title, caption, url, hashtags]
      .map(escapeCsv)
      .join(","),
  );
  markdown.push(
    `## ${card.title}`,
    "",
    `**Изображение:** \`images/${file}\` (1080 × 1350)`,
    "",
    card.content,
    "",
    `Ссылка: ${url}`,
    "",
    hashtags,
    "",
  );
}

await writeFile(out + "/captions.csv", rows.join("\n") + "\n");
await writeFile(out + "/captions.md", markdown.join("\n"));
console.log(`Instagram-набор готов: ${out} — ${cards.length} изображений и подписей.`);
