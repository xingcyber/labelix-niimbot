#!/usr/bin/env node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Command, InvalidArgumentError } from "commander";
import { findPrinter, loadConfig } from "./config";
import { log } from "./log";
import { MODELS } from "./models";
import { processDocument } from "./pipeline";
import { profileFor, scanPrinters, withPrinter } from "./printer";
import { makeTestLabel } from "./testlabel";
import { SpoolWatcher } from "./watcher";

const DEFAULT_CONFIG = path.resolve(process.cwd(), "config.json");

const intArg = (v: string): number => {
  const n = Number.parseInt(v, 10);
  if (Number.isNaN(n) || n <= 0) throw new InvalidArgumentError("нужно положительное число");
  return n;
};

const program = new Command()
  .name("niimbot-bridge")
  .description("Печать на принтерах NIIMBOT из любых программ Windows (Billz, Word, Excel)")
  .option("-c, --config <file>", "файл настроек", DEFAULT_CONFIG)
  .option("-d, --debug", "подробный журнал (пакеты принтера)", false)
  .hook("preAction", (cmd) => log.setDebug(Boolean(cmd.opts().debug)));

const globals = () => program.opts<{ config: string; debug: boolean }>();

program
  .command("models")
  .description("список поддерживаемых моделей")
  .action(() => {
    console.log("Модель       dpi  головка  задача     статус            офиц. драйвер (USB)");
    for (const m of MODELS) {
      const status = m.status === "community-tested" ? "проверено" : "не проверено";
      console.log(
        `${m.model.padEnd(12)} ${String(m.dpi).padEnd(4)} ${String(m.printheadPx).padEnd(8)} ${m.fallbackPrintTask.padEnd(10)} ${status.padEnd(17)} ${m.officialWindowsDriver ? "есть" : "нет"}${m.note ? `  — ${m.note}` : ""}`
      );
    }
  });

program
  .command("scan")
  .description("найти принтеры рядом (Bluetooth) или подключённые кабелем (USB / COM-порты)")
  .option("-t, --transport <type>", "ble или serial", "ble")
  .option("--timeout <ms>", "время поиска Bluetooth, мс", intArg, 5000)
  .action(async (o: { transport: string; timeout: number }) => {
    if (o.transport !== "ble" && o.transport !== "serial") throw new InvalidArgumentError("transport: ble или serial");
    log.info(o.transport === "ble" ? "Ищу Bluetooth-принтеры..." : "Ищу COM-порты...");
    const found = await scanPrinters(o.transport, o.timeout);
    if (found.length === 0) console.log("Ничего не найдено. Принтер включён? Не подключён ли он к телефону?");
    for (const d of found) console.log(`${d.address}  ${d.name}`);
  });

program
  .command("info")
  .description("подключиться к принтеру и показать модель, задачу печати и т. д.")
  .requiredOption("-p, --printer <id>", "id принтера из config.json")
  .action(async (o: { printer: string }) => {
    const cfg = loadConfig(globals().config);
    const printer = findPrinter(cfg, o.printer);
    await withPrinter(printer, globals().debug, async (s) => {
      console.log("Информация:", s.client.getPrinterInfo());
      console.log("Модель:", s.client.getModelMetadata());
      console.log("Задача печати:", s.printTask, "| dpi:", s.dpi, "| головка:", s.printheadPx, "px | плотность:", s.density);
    });
  });

program
  .command("print")
  .description("напечатать файл: PDF, PostScript (.ps/.prn) или картинку (PNG/JPG)")
  .argument("<files...>")
  .requiredOption("-p, --printer <id>", "id принтера из config.json")
  .option("-n, --copies <n>", "количество копий", intArg, 1)
  .option("--dry-run", "не печатать, только подготовить изображения", false)
  .option("--preview <dir>", "сохранить подготовленные чёрно-белые этикетки в папку")
  .action(async (files: string[], o: { printer: string; copies: number; dryRun: boolean; preview?: string }) => {
    const cfg = loadConfig(globals().config);
    const printer = findPrinter(cfg, o.printer);
    for (const f of files) {
      if (!fs.existsSync(f)) throw new Error(`Файл не найден: ${f}`);
      const r = await processDocument(cfg, printer, path.resolve(f), {
        dryRun: o.dryRun,
        previewDir: o.preview,
        copies: o.copies,
        debug: globals().debug,
      });
      if (r.previewFiles.length) log.info(`Предпросмотр: ${r.previewFiles.join(", ")}`);
    }
  });

program
  .command("test-label")
  .description("напечатать тестовую этикетку")
  .requiredOption("-p, --printer <id>", "id принтера из config.json")
  .option("--width-mm <mm>", "ширина этикетки, мм", intArg, 50)
  .option("--height-mm <mm>", "высота (длина) этикетки, мм", intArg, 30)
  .option("--dry-run", "не печатать, только сохранить картинку", false)
  .action(async (o: { printer: string; widthMm: number; heightMm: number; dryRun: boolean }) => {
    const cfg = loadConfig(globals().config);
    const printer = findPrinter(cfg, o.printer);
    const profile = profileFor(printer);
    const png = await makeTestLabel(o.widthMm, o.heightMm, profile.dpi, `LABELIX · ${profile.title}`);
    const file = path.join(os.tmpdir(), `niimbot-test-${printer.id}.png`);
    fs.writeFileSync(file, png);
    log.info(`Тестовая этикетка: ${file}`);
    await processDocument(cfg, printer, file, {
      dryRun: o.dryRun,
      previewDir: o.dryRun ? path.resolve("preview") : undefined,
      debug: globals().debug,
    });
  });

program
  .command("serve")
  .description("запустить мост: принимать задания от виртуальных принтеров Windows")
  .action(() => {
    const cfg = loadConfig(globals().config);
    const watcher = new SpoolWatcher(cfg, globals().debug);
    watcher.start();
    const stop = () => {
      log.info("Остановка...");
      watcher.stop();
      process.exit(0);
    };
    process.on("SIGINT", stop);
    process.on("SIGTERM", stop);
  });

program.parseAsync(process.argv).catch((e: unknown) => {
  log.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
