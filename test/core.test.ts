import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import sharp from "sharp";
import { parseConfig } from "../src/config";
import { findModel, MODELS } from "../src/models";
import { processDocument } from "../src/pipeline";
import { prepareLabelImage } from "../src/prepare";
import { findGhostscript, renderDocument } from "../src/render";
import { makeTestLabel } from "../src/testlabel";

const ROOT = path.resolve(__dirname, "..", "..");
const FIXTURE_PS = path.join(ROOT, "test", "fixtures", "label-50x30.ps");

const blank = (w: number, h: number) =>
  sharp({ create: { width: w, height: h, channels: 3, background: "#ffffff" } }).png().toBuffer();

const withBlackBox = async (w: number, h: number) =>
  sharp(await blank(w, h))
    .composite([{ input: { create: { width: 10, height: 10, channels: 3, background: "#000000" } }, left: 5, top: 5 }])
    .png()
    .toBuffer();

test("модели находятся по разным написаниям", () => {
  assert.equal(findModel("B21 Pro")?.model, "B21_PRO");
  assert.equal(findModel("b21pro")?.model, "B21_PRO");
  assert.equal(findModel("M2")?.model, "M2_H");
  assert.equal(findModel("B3S_P")?.model, "B3S_P");
  assert.equal(findModel("D11"), undefined);
  for (const m of ["B1", "B1_PRO", "B21_PRO", "B2_PRO", "B3S_P", "B31", "K3", "M2_H"]) {
    assert.ok(MODELS.some((x) => x.model === m), m);
  }
});

test("config.example.json проходит проверку", () => {
  const raw = JSON.parse(fs.readFileSync(path.join(ROOT, "config.example.json"), "utf8"));
  const cfg = parseConfig(raw);
  assert.equal(cfg.printers.length, 2);
  assert.equal(cfg.printers[0].rotate, "auto");
  assert.equal(cfg.printers[0].labelType, "WithGaps");
});

test("ошибки в настройках понятны", () => {
  assert.throws(
    () => parseConfig({ spoolDir: "x", printers: [{ id: "a", windowsName: "A", model: "XYZ", transport: "ble", address: "1" }] }),
    /неизвестная модель/
  );
  const p = { id: "a", windowsName: "A", model: "B1", transport: "ble", address: "1" };
  assert.throws(() => parseConfig({ spoolDir: "x", printers: [p, { ...p, windowsName: "B" }] }), /повторяется/);
});

test("50 мм на B1 (головка 384 px): поля обрезаются, масштаб не меняется", async () => {
  const page = await prepareLabelImage(await withBlackBox(400, 240), { printheadPx: 384, rotate: "auto", threshold: 128 });
  assert.equal(page.width, 384);
  assert.equal(page.height, 240);
  assert.equal(page.blank, false);
  assert.match(page.notes.join(), /обрезаны на 16 px/);
});

test("слишком широкая страница поворачивается на 90°", async () => {
  const page = await prepareLabelImage(await withBlackBox(800, 300), { printheadPx: 384, rotate: "auto", threshold: 128 });
  assert.equal(page.width, 300);
  assert.equal(page.height, 800);
});

test("пустая страница определяется", async () => {
  const page = await prepareLabelImage(await blank(384, 240), { printheadPx: 384, rotate: "auto", threshold: 128 });
  assert.equal(page.blank, true);
});

test("результат только чёрно-белый", async () => {
  const gray = await sharp({ create: { width: 100, height: 50, channels: 3, background: "#888888" } }).png().toBuffer();
  const page = await prepareLabelImage(gray, { printheadPx: 384, rotate: 0, threshold: 128 });
  const { data } = await sharp(page.png).greyscale().raw().toBuffer({ resolveWithObject: true });
  assert.ok(data.every((v) => v === 0 || v === 255));
});

test("тестовая этикетка 50×30 мм при 300 dpi", async () => {
  const png = await makeTestLabel(50, 30, 300, "LABELIX · B21 Pro");
  const m = await sharp(png).metadata();
  assert.equal(m.width, 591);
  assert.equal(m.height, 354);
});

test("картинка готовится без Ghostscript (тестовая этикетка на Mac)", async () => {
  const cfg = parseConfig({
    spoolDir: os.tmpdir(),
    ghostscriptPath: "/nonexistent/gs",
    printers: [{ id: "b1", windowsName: "B1", model: "B1", transport: "ble", address: "B1-TEST" }],
  });
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "nb-img-")), "label.png");
  fs.writeFileSync(file, await makeTestLabel(50, 30, 203, "LABELIX · B1"));
  const r = await processDocument(cfg, cfg.printers[0], file, { dryRun: true });
  assert.equal(r.pagesRendered, 1);
  fs.rmSync(path.dirname(file), { recursive: true, force: true });
});

test("PostScript-задание Windows → страницы нужного размера (Ghostscript)", async (t) => {
  let gs: string;
  try {
    gs = await findGhostscript("auto");
  } catch {
    t.skip("Ghostscript не установлен");
    return;
  }
  const out = fs.mkdtempSync(path.join(os.tmpdir(), "nb-test-"));
  try {
    const pages300 = await renderDocument(gs, FIXTURE_PS, 300, path.join(out, "300"));
    assert.equal(pages300.length, 2);
    const m300 = await sharp(pages300[0]).metadata();
    assert.equal(m300.width, 591); // 50 мм при 300 dpi = ширина головки B21 Pro
    assert.equal(m300.height, 354);

    const pages203 = await renderDocument(gs, FIXTURE_PS, 203, path.join(out, "203"));
    const first = await prepareLabelImage(pages203[0], { printheadPx: 384, rotate: "auto", threshold: 128 });
    const second = await prepareLabelImage(pages203[1], { printheadPx: 384, rotate: "auto", threshold: 128 });
    assert.equal(first.width, 384);
    assert.equal(first.blank, false);
    assert.equal(second.blank, true);
  } finally {
    fs.rmSync(out, { recursive: true, force: true });
  }
});
