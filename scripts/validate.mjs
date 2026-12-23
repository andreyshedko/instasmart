import { readFile } from "node:fs/promises";
import { validateContent } from "./content-schema.mjs";

const cards = JSON.parse(
  await readFile(new URL("../src/content.json", import.meta.url)),
);
const result = validateContent(cards);
console.log(
  "Каталог проверен:",
  result.total,
  "карточек,",
  result.categories,
  "категорий,",
  result.types,
  "типов",
);
