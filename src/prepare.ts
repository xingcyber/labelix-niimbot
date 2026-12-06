import sharp from "sharp";

export type Rotation = "auto" | 0 | 90 | 180 | 270;

export interface PrepareOptions {
  /** Printhead width in pixels. The image may not be wider. */
  printheadPx: number;
  rotate: Rotation;
  /** Pixels darker than this become black. */
  threshold: number;
  /**
   * If the page is only slightly wider than the printhead (a 50 mm page on a 48 mm head),
   * the extra margin is cut off evenly instead of shrinking the whole label,
   * so barcodes keep their exact size. Default 6%.
   */
  maxCropRatio?: number;
}

export interface PreparedPage {
  /** Black-and-white PNG ready for the printer. */
  png: Buffer;
  width: number;
  height: number;
  /** True when the page has no black pixels (Word often adds an empty last page). */
  blank: boolean;
  /** What was changed, for the log. */
  notes: string[];
}

async function size(buf: Buffer): Promise<{ width: number; height: number }> {
  const m = await sharp(buf).metadata();
  if (!m.width || !m.height) throw new Error("Не удалось определить размер изображения");
  return { width: m.width, height: m.height };
}

/** Turns one rendered page into an image the printer can take: orientation, width, pure black and white. */
export async function prepareLabelImage(input: string | Buffer, opts: PrepareOptions): Promise<PreparedPage> {
  const head = opts.printheadPx;
  const maxCrop = opts.maxCropRatio ?? 0.06;
  const notes: string[] = [];

  let buf = await sharp(input).flatten({ background: "#ffffff" }).grayscale().png().toBuffer();
  let { width, height } = await size(buf);

  let angle: 0 | 90 | 180 | 270 = 0;
  if (opts.rotate === "auto") {
    const tooWide = width > head * (1 + maxCrop);
    if (tooWide && height < width) angle = 90;
  } else {
    angle = opts.rotate;
  }
  if (angle !== 0) {
    buf = await sharp(buf).rotate(angle).png().toBuffer();
    ({ width, height } = await size(buf));
    notes.push(`повёрнуто на ${angle}°`);
  }

  if (width > head) {
    const excess = width - head;
    if (excess / width <= maxCrop) {
      const left = Math.floor(excess / 2);
      buf = await sharp(buf).extract({ left, top: 0, width: head, height }).png().toBuffer();
      notes.push(`поля обрезаны на ${excess} px (ширина головки ${head} px)`);
    } else {
      buf = await sharp(buf).resize({ width: head, kernel: "lanczos3" }).png().toBuffer();
      notes.push(`уменьшено до ширины ${head} px: страница шире головки принтера, проверьте размер этикетки`);
    }
    ({ width, height } = await size(buf));
  }

  buf = await sharp(buf).threshold(opts.threshold).png().toBuffer();
  const stats = await sharp(buf).stats();
  const blank = stats.channels[0].min >= 255;

  return { png: buf, width, height, blank, notes };
}
