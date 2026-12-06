const ts = (): string => new Date().toLocaleString("ru-RU", { hour12: false });

let debugEnabled = false;

export const log = {
  setDebug(on: boolean): void {
    debugEnabled = on;
  },
  info(...args: unknown[]): void {
    console.log(`[${ts()}]`, ...args);
  },
  warn(...args: unknown[]): void {
    console.warn(`[${ts()}] ВНИМАНИЕ:`, ...args);
  },
  error(...args: unknown[]): void {
    console.error(`[${ts()}] ОШИБКА:`, ...args);
  },
  debug(...args: unknown[]): void {
    if (debugEnabled) console.log(`[${ts()}] debug:`, ...args);
  },
};
