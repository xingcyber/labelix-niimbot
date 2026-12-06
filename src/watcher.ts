import fs from "node:fs";
import path from "node:path";
import { Mutex } from "async-mutex";
import type { BridgeConfig, PrinterConfig } from "./config";
import { log } from "./log";
import { processDocument } from "./pipeline";
import { SUPPORTED_EXT } from "./render";

export type JobProcessor = (cfg: BridgeConfig, printer: PrinterConfig, file: string) => Promise<unknown>;

const POLL_MS = 1000;
const RETRY_DELAY_MS = 3000;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Watches the spool folder. Each Windows virtual printer writes its jobs into
 * <spoolDir>/<printer id>.ps; the file name tells which Niimbot printer to use.
 */
export class SpoolWatcher {
  private readonly processingDir: string;
  private readonly doneDir: string;
  private readonly failedDir: string;
  private readonly lastSizes = new Map<string, number>();
  private readonly locks = new Map<string, Mutex>();
  private timer: NodeJS.Timeout | undefined;
  private polling = false;

  constructor(
    private readonly cfg: BridgeConfig,
    private readonly debug = false,
    /** Replaceable for tests; by default renders the document and prints it. */
    private readonly processJob: JobProcessor = (c, p, f) => processDocument(c, p, f, { debug })
  ) {
    this.processingDir = path.join(cfg.spoolDir, "processing");
    this.doneDir = path.join(cfg.spoolDir, "done");
    this.failedDir = path.join(cfg.spoolDir, "failed");
  }

  start(): void {
    for (const d of [this.cfg.spoolDir, this.processingDir, this.doneDir, this.failedDir]) {
      fs.mkdirSync(d, { recursive: true });
    }
    this.recoverInterrupted();
    log.info(`Мост запущен. Папка заданий: ${this.cfg.spoolDir}`);
    for (const p of this.cfg.printers) {
      log.info(`  ${p.windowsName}  ←  ${p.id}.ps  (${p.model}, ${p.transport === "ble" ? "Bluetooth" : "USB"} ${p.address})`);
    }
    this.timer = setInterval(() => void this.poll(), POLL_MS);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
  }

  /** Jobs left in processing/ after a crash go back to the queue. */
  private recoverInterrupted(): void {
    for (const f of fs.readdirSync(this.processingDir)) {
      const target = path.join(this.cfg.spoolDir, `recovered-${f}`);
      try {
        fs.renameSync(path.join(this.processingDir, f), target);
        log.info(`Возвращено в очередь незавершённое задание: ${f}`);
      } catch (e) {
        log.warn(`Не удалось вернуть ${f}: ${(e as Error).message}`);
      }
    }
  }

  private printerForFile(file: string): PrinterConfig | undefined {
    // "b21pro-ble.ps", "recovered-20261206-101500__b21pro-ble.ps" -> "b21pro-ble"
    const base = path.basename(file, path.extname(file)).split("__").pop() ?? "";
    return this.cfg.printers.find((p) => p.id.toLowerCase() === base.toLowerCase());
  }

  private async poll(): Promise<void> {
    if (this.polling) return;
    this.polling = true;
    try {
      const entries = fs.readdirSync(this.cfg.spoolDir, { withFileTypes: true });
      for (const e of entries) {
        if (!e.isFile()) continue;
        if (!SUPPORTED_EXT.has(path.extname(e.name).toLowerCase())) continue;
        this.tryClaim(e.name);
      }
    } catch (e) {
      log.error("Ошибка чтения папки заданий:", (e as Error).message);
    } finally {
      this.polling = false;
    }
  }

  /** Takes a job file once Windows has finished writing it. */
  private tryClaim(name: string): void {
    const full = path.join(this.cfg.spoolDir, name);
    let size: number;
    try {
      size = fs.statSync(full).size;
    } catch {
      return;
    }
    const prev = this.lastSizes.get(name);
    this.lastSizes.set(name, size);
    if (size === 0 || prev !== size) return; // still being written

    // 20261206-101500123 (UTC, with milliseconds so two quick jobs never collide)
    const stamp = new Date().toISOString().replace(/\D/g, "").slice(0, 17).replace(/^(\d{8})/, "$1-");
    const claimed = path.join(this.processingDir, `${stamp}__${name.replace(/^recovered-[^_]*__|^recovered-/, "")}`);
    try {
      // Windows keeps the file locked while the spooler writes it, so rename fails until it is complete.
      fs.renameSync(full, claimed);
    } catch {
      return;
    }
    this.lastSizes.delete(name);

    const printer = this.printerForFile(name);
    if (!printer) {
      log.error(`Нет принтера для файла ${name}. Имя файла должно совпадать с id принтера в config.json`);
      this.finish(claimed, this.failedDir, "Нет принтера с таким id в config.json");
      return;
    }
    log.info(`Новое задание для ${printer.windowsName}: ${name} (${Math.round(size / 1024)} КБ)`);
    void this.runJob(printer, claimed);
  }

  private async runJob(printer: PrinterConfig, file: string): Promise<void> {
    const lock = this.locks.get(printer.id) ?? new Mutex();
    this.locks.set(printer.id, lock);
    await lock.runExclusive(async () => {
      for (let attempt = 1; attempt <= 2; attempt++) {
        try {
          await this.processJob(this.cfg, printer, file);
          this.finish(file, this.doneDir);
          return;
        } catch (e) {
          const msg = (e as Error).message;
          if (attempt === 1) {
            log.warn(`Не получилось (${msg}). Повтор через ${RETRY_DELAY_MS / 1000} с...`);
            await sleep(RETRY_DELAY_MS);
          } else {
            log.error(`Задание не напечатано: ${msg}`);
            this.finish(file, this.failedDir, msg);
          }
        }
      }
    });
  }

  private finish(file: string, dir: string, error?: string): void {
    const target = path.join(dir, path.basename(file));
    try {
      fs.renameSync(file, target);
      if (error) fs.writeFileSync(`${target}.error.txt`, error, "utf8");
    } catch (e) {
      log.warn(`Не удалось переместить ${file}: ${(e as Error).message}`);
    }
    if (dir === this.doneDir) this.prune(dir);
  }

  /** Keeps only the latest N finished jobs. */
  private prune(dir: string): void {
    const keep = this.cfg.keepProcessedJobs;
    const files = fs.readdirSync(dir).sort();
    for (const f of files.slice(0, Math.max(0, files.length - keep))) {
      fs.rmSync(path.join(dir, f), { force: true });
    }
  }
}
