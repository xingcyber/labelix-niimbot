import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

/** Files that are already images and need no Ghostscript. */
const IMAGE_EXT = new Set([".png", ".jpg", ".jpeg", ".webp", ".tif", ".tiff"]);
/** Documents Ghostscript can render. Windows PostScript drivers write .ps; .prn is the same content. */
const DOCUMENT_EXT = new Set([".ps", ".prn", ".eps", ".pdf"]);

export const SUPPORTED_EXT = new Set([...IMAGE_EXT, ...DOCUMENT_EXT]);

export function isImageFile(file: string): boolean {
  return IMAGE_EXT.has(path.extname(file).toLowerCase());
}

function versionKey(dir: string): number[] {
  // "gs10.04.0" -> [10, 4, 0]
  return (dir.match(/\d+/g) ?? []).map(Number);
}

function compareVersionsDesc(a: string, b: string): number {
  const va = versionKey(a);
  const vb = versionKey(b);
  for (let i = 0; i < Math.max(va.length, vb.length); i++) {
    const d = (vb[i] ?? 0) - (va[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

/** Locates the Ghostscript console executable. */
export async function findGhostscript(configured: string): Promise<string> {
  if (configured && configured !== "auto") {
    if (!fs.existsSync(configured)) throw new Error(`Ghostscript не найден по пути из настроек: ${configured}`);
    return configured;
  }
  if (process.platform === "win32") {
    const roots = [
      { dir: process.env["ProgramFiles"] ?? "C:\\Program Files", exe: "gswin64c.exe" },
      { dir: process.env["ProgramFiles(x86)"] ?? "C:\\Program Files (x86)", exe: "gswin32c.exe" },
    ];
    for (const root of roots) {
      const gsDir = path.join(root.dir, "gs");
      if (!fs.existsSync(gsDir)) continue;
      const versions = fs.readdirSync(gsDir).filter((d) => /^gs\d/i.test(d)).sort(compareVersionsDesc);
      for (const v of versions) {
        const exe = path.join(gsDir, v, "bin", root.exe);
        if (fs.existsSync(exe)) return exe;
      }
    }
    throw new Error(
      "Ghostscript не установлен. Скачайте «Ghostscript AGPL Release» для Windows (64 bit) с ghostscript.com и установите, затем перезапустите мост."
    );
  }
  try {
    await execFileAsync("gs", ["--version"]);
    return "gs";
  } catch {
    throw new Error("Ghostscript не найден (команда gs). Установите пакет ghostscript.");
  }
}

/**
 * Renders every page of a PostScript/PDF document into grayscale PNG files at the printer's resolution.
 * Anti-aliasing is switched off so text and barcodes stay sharp after thresholding.
 */
export async function renderDocument(gsPath: string, inputFile: string, dpi: number, outDir: string): Promise<string[]> {
  if (isImageFile(inputFile)) return [inputFile];

  fs.mkdirSync(outDir, { recursive: true });
  const args = [
    "-dNOPAUSE",
    "-dBATCH",
    "-dSAFER",
    "-dQUIET",
    "-sDEVICE=pnggray",
    `-r${dpi}`,
    "-dTextAlphaBits=1",
    "-dGraphicsAlphaBits=1",
    `-sOutputFile=${path.join(outDir, "page-%03d.png")}`,
    inputFile,
  ];
  try {
    await execFileAsync(gsPath, args, { windowsHide: true, timeout: 120_000, maxBuffer: 10 * 1024 * 1024 });
  } catch (e) {
    const err = e as { stderr?: string; message: string };
    throw new Error(`Ghostscript не смог обработать документ: ${err.stderr?.trim() || err.message}`);
  }
  const pages = fs
    .readdirSync(outDir)
    .filter((f) => /^page-\d+\.png$/.test(f))
    .sort()
    .map((f) => path.join(outDir, f));
  if (pages.length === 0) throw new Error("Ghostscript не создал ни одной страницы");
  return pages;
}
