import type { NiimbotAbstractClient, PrintDirection, PrintTaskName } from "@mmote/niimbluelib";
import sharp from "sharp";
import type { PrinterConfig } from "./config";
import { log } from "./log";
import { findModel, type ModelProfile } from "./models";

/** What we know about the printer after connecting. */
export interface PrinterSession {
  client: NiimbotAbstractClient;
  profile: ModelProfile;
  dpi: number;
  printheadPx: number;
  printDirection: PrintDirection;
  printTask: PrintTaskName;
  density: number;
}

// Native Bluetooth / serial modules are loaded only when a printer is really used,
// so rendering and tests work on machines without them.
const loadNode = () => import("@mmote/niimblue-node");
const loadLib = () => import("@mmote/niimbluelib");

export function profileFor(cfg: PrinterConfig): ModelProfile {
  const profile = findModel(cfg.model);
  if (!profile) throw new Error(`Неизвестная модель: ${cfg.model}`);
  return profile;
}

/** Connects, runs `fn`, always disconnects. */
export async function withPrinter<T>(cfg: PrinterConfig, debug: boolean, fn: (s: PrinterSession) => Promise<T>): Promise<T> {
  const { initClient } = await loadNode();
  const profile = profileFor(cfg);

  log.info(`Подключение к ${cfg.windowsName} (${cfg.transport === "ble" ? "Bluetooth" : "USB"} ${cfg.address})...`);
  const client = initClient(cfg.transport, cfg.address, debug);
  await client.connect();

  try {
    const meta = client.getModelMetadata();
    if (meta && meta.model !== profile.model) {
      log.warn(`В настройках указана модель ${profile.model}, а принтер сообщает ${meta.model}. Используются данные принтера.`);
    }
    const detectedTask = client.getPrintTaskType();
    const printTask: PrintTaskName =
      cfg.printTask !== "auto" ? (cfg.printTask as PrintTaskName) : detectedTask ?? profile.fallbackPrintTask;
    if (cfg.printTask === "auto" && !detectedTask) {
      log.warn(`Библиотека не знает задачу печати для этой модели, пробую "${printTask}". Если печать не идёт, укажите printTask в config.json.`);
    }

    const session: PrinterSession = {
      client,
      profile,
      dpi: meta?.dpi ?? profile.dpi,
      printheadPx: meta?.printheadPixels ?? profile.printheadPx,
      printDirection: meta?.printDirection ?? "top",
      printTask,
      density: cfg.density ?? meta?.densityDefault ?? 3,
    };
    log.debug("Сессия:", { model: meta?.model, dpi: session.dpi, head: session.printheadPx, task: printTask, density: session.density });
    return await fn(session);
  } finally {
    await client.disconnect().catch((e: unknown) => log.debug("disconnect:", e));
  }
}

/** Sends prepared black-and-white pages to the printer as one job. */
export async function printPages(session: PrinterSession, cfg: PrinterConfig, pages: Buffer[], copies = 1): Promise<void> {
  const { ImageEncoder, printImages } = await loadNode();
  const { PageColorType, LabelType } = await loadLib();

  const encoded = [];
  for (const png of pages) {
    encoded.push({ encoded: await ImageEncoder.encodeImage(sharp(png), PageColorType.SingleColor, session.printDirection) });
  }
  log.info(`Печать: ${pages.length} стр. × ${copies}, задача ${session.printTask}, плотность ${session.density}`);
  await printImages(session.client, session.printTask, encoded, {
    quantity: copies,
    density: session.density,
    labelType: LabelType[cfg.labelType],
  });
}

/** Lists printers nearby (Bluetooth) or connected by cable (USB serial ports). */
export async function scanPrinters(transport: "ble" | "serial", timeoutMs: number): Promise<{ address: string; name: string }[]> {
  const lib = await loadLib();
  const items =
    transport === "ble" ? await lib.NiimbotNodeBleClient.scan(timeoutMs) : await lib.NiimbotNodeSerialClient.scan();
  return items.map((d) => ({ address: String(d.address), name: String(d.name ?? "") }));
}
