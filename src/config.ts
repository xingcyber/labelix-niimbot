import fs from "node:fs";
import { z } from "zod";
import { findModel, PRINT_TASK_NAMES } from "./models";

export const LABEL_TYPES = ["WithGaps", "Black", "Continuous", "Transparent", "BlackMarkGap"] as const;

const PrinterSchema = z.object({
  /** Short id. Also the name of the spool file: <spoolDir>/<id>.ps */
  id: z
    .string()
    .regex(/^[a-z0-9][a-z0-9-]{0,40}$/i, "id: только латинские буквы, цифры и дефис, например b21pro-ble"),
  /** Printer name shown in Windows (Billz, Word, Excel). */
  windowsName: z.string().min(1),
  /** Model, for example B21_PRO, B1, M2_H, K3. */
  model: z.string().refine((m) => findModel(m) !== undefined, {
    message: "неизвестная модель (см. команду `models`)",
  }),
  transport: z.enum(["ble", "serial"]),
  /** Bluetooth: MAC address or device name (from `scan -t ble`). USB: COM port, for example COM5. */
  address: z.string().min(1),
  printTask: z.enum(["auto", ...PRINT_TASK_NAMES]).default("auto"),
  /** Print darkness 1..5. Empty = printer default. */
  density: z.number().int().min(1).max(5).optional(),
  labelType: z.enum(LABEL_TYPES).default("WithGaps"),
  rotate: z.union([z.literal("auto"), z.literal(0), z.literal(90), z.literal(180), z.literal(270)]).default("auto"),
  /** Pixels darker than this become black (1..254). */
  threshold: z.number().int().min(1).max(254).default(128),
});

const ConfigSchema = z
  .object({
    spoolDir: z.string().min(1),
    ghostscriptPath: z.string().default("auto"),
    keepProcessedJobs: z.number().int().min(0).default(20),
    printers: z.array(PrinterSchema).min(1, "добавьте хотя бы один принтер"),
  })
  .superRefine((cfg, ctx) => {
    const seen = new Set<string>();
    for (const p of cfg.printers) {
      const key = p.id.toLowerCase();
      if (seen.has(key)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: `id "${p.id}" повторяется` });
      }
      seen.add(key);
    }
  });

export type PrinterConfig = z.infer<typeof PrinterSchema>;
export type BridgeConfig = z.infer<typeof ConfigSchema>;

export function parseConfig(raw: unknown): BridgeConfig {
  const result = ConfigSchema.safeParse(raw);
  if (!result.success) {
    const lines = result.error.issues.map((i) => `  - ${i.path.join(".") || "(config)"}: ${i.message}`);
    throw new Error(`Ошибка в настройках:\n${lines.join("\n")}`);
  }
  return result.data;
}

export function loadConfig(path: string): BridgeConfig {
  if (!fs.existsSync(path)) {
    throw new Error(`Файл настроек не найден: ${path}\nСкопируйте config.example.json в config.json и впишите свои принтеры.`);
  }
  // PowerShell and Notepad may save UTF-8 with BOM
  const text = fs.readFileSync(path, "utf8").replace(/^﻿/, "");
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (e) {
    throw new Error(`config.json не является корректным JSON: ${(e as Error).message}`);
  }
  return parseConfig(raw);
}

export function findPrinter(cfg: BridgeConfig, id: string): PrinterConfig {
  const p = cfg.printers.find((x) => x.id.toLowerCase() === id.toLowerCase());
  if (!p) {
    const ids = cfg.printers.map((x) => x.id).join(", ");
    throw new Error(`Принтер "${id}" не найден в настройках. Есть: ${ids}`);
  }
  return p;
}
