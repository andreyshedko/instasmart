import type { ContentCard } from "./content";

const palette: Record<string, string> = {
  peach: "#eee4d5",
  blue: "#dce7e9",
  green: "#e2e8d4",
  rose: "#efdfda",
  sand: "#e8dfc7",
  lavender: "#e6dfeb",
};

function wrap(
  context: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
) {
  const lines: string[] = [];
  let line = "";
  for (const word of text.trim().split(/\s+/)) {
    const candidate = line ? line + " " + word : word;
    if (line && context.measureText(candidate).width > maxWidth) {
      lines.push(line);
      line = word;
    } else line = candidate;
  }
  if (line) lines.push(line);
  return lines;
}

/** Renders a 1080×1920 share poster on the client for dynamic/admin cards. */
export async function createCardImage(card: ContentCard): Promise<Blob> {
  if (typeof document !== "undefined" && "fonts" in document)
    await document.fonts.ready;
  const canvas = document.createElement("canvas");
  canvas.width = 1080;
  canvas.height = 1920;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw Error("Браузер не поддерживает canvas");
  const bg = palette[card.color] ?? palette.peach;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 1080, 1920);
  ctx.fillStyle = "#29392f";
  ctx.textBaseline = "top";

  ctx.font = '400 36px "Manrope Variable", sans-serif';
  ctx.fillText(card.category, 72, 72);

  let drewImage = false;
  if (card.image?.url) {
    try {
      const image = await new Promise<HTMLImageElement>((resolve, reject) => {
        const element = new Image();
        element.crossOrigin = "anonymous";
        element.onload = () => resolve(element);
        element.onerror = () => reject(Error("image"));
        element.src = card.image!.url;
      });
      const width = 936;
      const height = 380;
      const x = 72;
      const y = 170;
      const scale = Math.max(width / image.width, height / image.height);
      const drawWidth = image.width * scale;
      const drawHeight = image.height * scale;
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(x, y, width, height, 18);
      ctx.clip();
      ctx.drawImage(
        image,
        x + (width - drawWidth) / 2,
        y + (height - drawHeight) / 2,
        drawWidth,
        drawHeight,
      );
      ctx.restore();
      drewImage = true;
    } catch {
      drewImage = false;
    }
  }
  if (!drewImage) {
    const legend = card.legend ?? card.title;
    ctx.font = 'italic 76px "Literata Variable", Georgia, serif';
    ctx.textAlign = "center";
    const artLines = wrap(ctx, legend, 880).slice(0, 2);
    artLines.forEach((line, index) => {
      ctx.fillText(line, 540, 250 + index * 92);
    });
    ctx.strokeStyle = "#29392f55";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(180, 520);
    ctx.lineTo(900, 520);
    ctx.stroke();
    ctx.textAlign = "left";
  }

  let y = 620;
  ctx.font = '700 60px "Manrope Variable", sans-serif';
  for (const line of wrap(ctx, card.title, 936)) {
    ctx.fillText(line, 72, y);
    y += 74;
  }
  y += 22;
  ctx.font = '400 34px "Manrope Variable", sans-serif';
  for (const line of wrap(ctx, card.content, 936)) {
    if (y > 1600) break;
    ctx.fillText(line, 72, y);
    y += 52;
  }

  ctx.font = '700 30px "Manrope Variable", sans-serif';
  ctx.fillText("любопытно.", 72, 1770);
  ctx.font = '400 25px "Manrope Variable", sans-serif';
  ctx.textAlign = "right";
  ctx.fillText(
    typeof location === "undefined" ? "localhost:5173" : location.host,
    1008,
    1773,
  );

  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(Error("Не удалось создать PNG"))),
      "image/png",
    );
  });
}

export async function downloadCardImage(card: ContentCard) {
  const blob = await createCardImage(card);
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = card.id + "-1920.png";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
