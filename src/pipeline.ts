import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { BridgeConfig, PrinterConfig } from "./config";
import { log } from "./log";
import { prepareLabelImage, type PreparedPage } from "./prepare";
import { printPages, profileFor, withPrinter } from "./printer";
import { findGhostscript, isImageFile, renderDocument } from "./render";

export interface ProcessOptions {
  /** Only render and prepare, do not connect to the printer. */
  dryRun?: boolean;
  /** Save the prepared black-and-white pages here (to see exactly what will be printed). */
  previewDir?: string;
  copies?: number;
  debug?: boolean;
}

export interface ProcessResult {
  pagesRendered: number;
  pagesPrinted: number;
  previewFiles: string[];
}

async function renderAndPrepare(
  cfg: BridgeConfig,
  printer: PrinterConfig,
  file: string,
  dpi: number,
  printheadPx: number,
  workDir: string
): Promise<{ rendered: number; pages: PreparedPage[] }> {
  // Images (PNG/JPG, the test label) need no Ghostscript; only PostScript/PDF documents do.
  const rendered = isImageFile(file)
    ? [file]
    : await renderDocument(await findGhostscript(cfg.ghostscriptPath), file, dpi, workDir);
  const pages: PreparedPage[] = [];
  for (const [i, pagePath] of rendered.entries()) {
    const page = await prepareLabelImage(pagePath, {
      printheadPx,
      rotate: printer.rotate,
      threshold: printer.threshold,
    });
    const label = `стр. ${i + 1}: ${page.width}×${page.height} px`;
    if (page.blank) {
      log.info(`${label} пустая, пропускаю`);
      continue;
    }
    log.info(page.notes.length ? `${label} (${page.notes.join("; ")})` : label);
    pages.push(page);
  }
  return { rendered: rendered.length, pages };
}

function savePreviews(dir: string, pages: PreparedPage[]): string[] {
  fs.mkdirSync(dir, { recursive: true });
  return pages.map((p, i) => {
    const out = path.join(dir, `label-${String(i + 1).padStart(3, "0")}.png`);
    fs.writeFileSync(out, p.png);
    return out;
  });
}

/** Document (PostScript / PDF / image) -> black-and-white labels -> printer. */
export async function processDocument(
  cfg: BridgeConfig,
  printer: PrinterConfig,
  file: string,
  opts: ProcessOptions = {}
): Promise<ProcessResult> {
  const profile = profileFor(printer);
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), "niimbot-bridge-"));
  try {
    // Render before connecting, so the Bluetooth connection stays short.
    let { rendered, pages } = await renderAndPrepare(cfg, printer, file, profile.dpi, profile.printheadPx, workDir);
    const previewFiles = opts.previewDir ? savePreviews(opts.previewDir, pages) : [];

    if (opts.dryRun) return { pagesRendered: rendered, pagesPrinted: 0, previewFiles };
    if (pages.length === 0) {
      log.warn("В задании нет страниц с содержимым, печатать нечего");
      return { pagesRendered: rendered, pagesPrinted: 0, previewFiles };
    }

    await withPrinter(printer, opts.debug ?? false, async (session) => {
      if (session.dpi !== profile.dpi || session.printheadPx !== profile.printheadPx) {
        log.warn(`Принтер сообщает ${session.dpi} dpi / ${session.printheadPx} px, перерисовываю`);
        fs.rmSync(workDir, { recursive: true, force: true });
        ({ rendered, pages } = await renderAndPrepare(cfg, printer, file, session.dpi, session.printheadPx, workDir));
      }
      await printPages(session, printer, pages.map((p) => p.png), opts.copies ?? 1);
    });
    log.info("Готово");
    return { pagesRendered: rendered, pagesPrinted: pages.length, previewFiles };
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
}
