import type { PrintTaskName } from "@mmote/niimbluelib";

/** Known print task names in niimbluelib 0.47 (kept here so config can be validated without loading native modules). */
export const PRINT_TASK_NAMES = ["D11_V1", "D110", "B1", "B21_V1", "B21_L2B", "D110M_V4", "H1S"] as const;

export type SupportStatus = "community-tested" | "untested";

export interface ModelProfile {
  /** Model name as niimbluelib reports it (PrinterModel enum). */
  model: string;
  /** Human-friendly name. */
  title: string;
  /** Print resolution, dots per inch. */
  dpi: number;
  /** Printhead width in pixels: the widest image the printer can print. */
  printheadPx: number;
  /** Print task used when the library cannot detect one for the connected printer. */
  fallbackPrintTask: PrintTaskName;
  /** Whether the open-source community reports this model as working with niimbluelib. */
  status: SupportStatus;
  /** NIIMBOT ships an official Windows driver (USB only) for this model. */
  officialWindowsDriver: boolean;
  note?: string;
}

/**
 * Models sold by Labelix that this bridge targets first.
 * dpi / printheadPx are copied from niimbluelib's modelsLibrary; at print time the values
 * reported by the connected printer take priority.
 */
export const MODELS: ModelProfile[] = [
  {
    model: "B1",
    title: "B1",
    dpi: 203,
    printheadPx: 384,
    fallbackPrintTask: "B1",
    status: "community-tested",
    officialWindowsDriver: true,
  },
  {
    model: "B1_PRO",
    title: "B1 Pro",
    dpi: 300,
    printheadPx: 567,
    fallbackPrintTask: "D110M_V4",
    status: "community-tested",
    officialWindowsDriver: true,
  },
  {
    model: "B21_PRO",
    title: "B21 Pro",
    dpi: 300,
    printheadPx: 591,
    fallbackPrintTask: "D110M_V4",
    status: "community-tested",
    officialWindowsDriver: true,
  },
  {
    model: "B2_PRO",
    title: "B2 Pro",
    dpi: 300,
    printheadPx: 567,
    fallbackPrintTask: "D110M_V4",
    status: "untested",
    officialWindowsDriver: true,
    note: "Задача печати выбрана по аналогии с B1 Pro, нужна проверка на принтере",
  },
  {
    model: "B3S_P",
    title: "B3S_P",
    dpi: 203,
    printheadPx: 576,
    fallbackPrintTask: "B1",
    status: "community-tested",
    officialWindowsDriver: true,
    note: "По отчётам работают задачи B1 и B21_V1",
  },
  {
    model: "B31",
    title: "B31",
    dpi: 203,
    printheadPx: 600,
    fallbackPrintTask: "B1",
    status: "untested",
    officialWindowsDriver: true,
    note: "Задача печати не проверена",
  },
  {
    model: "K3",
    title: "K3",
    dpi: 203,
    printheadPx: 640,
    fallbackPrintTask: "B1",
    status: "untested",
    officialWindowsDriver: true,
    note: "Задача печати не проверена",
  },
  {
    model: "K3_W",
    title: "K3_W",
    dpi: 203,
    printheadPx: 640,
    fallbackPrintTask: "B1",
    status: "untested",
    officialWindowsDriver: true,
    note: "Задача печати не проверена",
  },
  {
    model: "M2_H",
    title: "M2 (M2_H)",
    dpi: 300,
    printheadPx: 567,
    fallbackPrintTask: "B1",
    status: "community-tested",
    officialWindowsDriver: true,
    note: "Печатает только с оригинальной этикеткой (RFID-метка)",
  },
];

const normalize = (s: string): string => s.toUpperCase().replace(/[\s_\-]/g, "");

/** Finds a model by any common spelling: "B21 Pro", "B21_PRO", "b21pro", "M2", "M2H". */
export function findModel(name: string): ModelProfile | undefined {
  const n = normalize(name);
  const exact = MODELS.find((m) => normalize(m.model) === n);
  if (exact) return exact;
  // "M2" -> "M2_H"
  return MODELS.find((m) => normalize(m.model) === `${n}H`);
}
