import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { parseConfig } from "../src/config";
import { log } from "../src/log";
import { SpoolWatcher } from "../src/watcher";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function waitFor(cond: () => boolean, timeoutMs: number): Promise<void> {
  const start = Date.now();
  while (!cond()) {
    if (Date.now() - start > timeoutMs) throw new Error("timeout");
    await sleep(100);
  }
}

function setup() {
  const spoolDir = fs.mkdtempSync(path.join(os.tmpdir(), "nb-spool-"));
  const cfg = parseConfig({
    spoolDir,
    printers: [{ id: "b21pro-ble", windowsName: "Niimbot B21 Pro", model: "B21_PRO", transport: "ble", address: "x" }],
  });
  return { spoolDir, cfg };
}

test("задание из папки уходит на нужный принтер и попадает в done/", async () => {
  log.info = () => {};
  const { spoolDir, cfg } = setup();
  const jobs: string[] = [];
  const w = new SpoolWatcher(cfg, false, async (_c, p, f) => {
    jobs.push(`${p.id}:${path.basename(f)}`);
  });
  w.start();
  try {
    fs.writeFileSync(path.join(spoolDir, "b21pro-ble.ps"), "%!PS\nshowpage\n");
    await waitFor(() => fs.readdirSync(path.join(spoolDir, "done")).length === 1, 5000);
    assert.equal(jobs.length, 1);
    assert.match(jobs[0], /^b21pro-ble:\d{8}-\d{9}__b21pro-ble\.ps$/);
    assert.equal(fs.existsSync(path.join(spoolDir, "b21pro-ble.ps")), false);
  } finally {
    w.stop();
    fs.rmSync(spoolDir, { recursive: true, force: true });
  }
});

test("файл неизвестного принтера и ошибка печати попадают в failed/ с описанием", async () => {
  log.info = () => {};
  log.warn = () => {};
  log.error = () => {};
  const { spoolDir, cfg } = setup();
  const w = new SpoolWatcher(cfg, false, async () => {
    throw new Error("принтер выключен");
  });
  w.start();
  try {
    fs.writeFileSync(path.join(spoolDir, "unknown.ps"), "%!PS\n");
    fs.writeFileSync(path.join(spoolDir, "b21pro-ble.ps"), "%!PS\n");
    const failed = path.join(spoolDir, "failed");
    await waitFor(() => fs.readdirSync(failed).filter((f) => f.endsWith(".error.txt")).length === 2, 10000);
    const errors = fs
      .readdirSync(failed)
      .filter((f) => f.endsWith(".error.txt"))
      .map((f) => fs.readFileSync(path.join(failed, f), "utf8"));
    assert.ok(errors.some((e) => e.includes("Нет принтера")));
    assert.ok(errors.some((e) => e.includes("принтер выключен")));
  } finally {
    w.stop();
    fs.rmSync(spoolDir, { recursive: true, force: true });
  }
});
