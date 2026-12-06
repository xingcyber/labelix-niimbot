import sharp from "sharp";

const escapeXml = (s: string) => s.replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`);

/**
 * Draws a test label: frame, text, scale marks and a bar pattern.
 * Size is given in millimetres and converted with the printer's dpi.
 */
export async function makeTestLabel(widthMm: number, heightMm: number, dpi: number, title: string): Promise<Buffer> {
  const w = Math.round((widthMm / 25.4) * dpi);
  const h = Math.round((heightMm / 25.4) * dpi);
  const px = (mm: number) => Math.round((mm / 25.4) * dpi);
  const font = Math.max(10, Math.round(h * 0.14));

  const bars: string[] = [];
  const barTop = Math.round(h * 0.58);
  const barH = Math.round(h * 0.28);
  let x = px(3);
  let i = 0;
  while (x < w - px(3)) {
    const bw = [2, 1, 3, 1, 2, 4][i % 6] * Math.max(1, Math.round(dpi / 203));
    if (i % 2 === 0) bars.push(`<rect x="${x}" y="${barTop}" width="${bw}" height="${barH}" fill="#000"/>`);
    x += bw;
    i++;
  }

  const date = new Date().toLocaleDateString("ru-RU");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
  <rect width="${w}" height="${h}" fill="#fff"/>
  <rect x="2" y="2" width="${w - 4}" height="${h - 4}" fill="none" stroke="#000" stroke-width="3"/>
  <text x="${px(3)}" y="${Math.round(h * 0.22)}" font-family="Arial, Helvetica, sans-serif" font-size="${font}" font-weight="bold">${escapeXml(title)}</text>
  <text x="${px(3)}" y="${Math.round(h * 0.42)}" font-family="Arial, Helvetica, sans-serif" font-size="${Math.round(font * 0.55)}">${widthMm}×${heightMm} мм · ${dpi} dpi · ${escapeXml(date)}</text>
  ${bars.join("\n  ")}
</svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}
