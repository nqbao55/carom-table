import test from "node:test";
import assert from "node:assert/strict";
import { TABLE } from "../src/physics.js";
import {
  displayAim,
  fromDisplay,
  isVerticalRotation,
  normalizeRotation,
  toDisplay,
  tableMetrics,
} from "../src/draw.js";

test("normalizeRotation accepts legacy booleans and snaps to 90° steps", () => {
  assert.equal(normalizeRotation(false), 0);
  assert.equal(normalizeRotation(true), 90);
  assert.equal(normalizeRotation(0), 0);
  assert.equal(normalizeRotation(90), 90);
  assert.equal(normalizeRotation(180), 180);
  assert.equal(normalizeRotation(270), 270);
  assert.equal(normalizeRotation(360), 0);
  assert.equal(normalizeRotation(-90), 270);
  assert.equal(isVerticalRotation(0), false);
  assert.equal(isVerticalRotation(90), true);
  assert.equal(isVerticalRotation(180), false);
  assert.equal(isVerticalRotation(270), true);
});

test("all four rotations round-trip canonical table points", () => {
  const samples = [
    { x: 0, y: 0 },
    { x: TABLE.w, y: 0 },
    { x: 0, y: TABLE.h },
    { x: TABLE.w, y: TABLE.h },
    { x: 520, y: 760 },
    { x: 1680, y: 700 },
    { x: TABLE.w / 2, y: TABLE.h / 2 },
  ];
  for (const rot of [0, 90, 180, 270]) {
    for (const p of samples) {
      const d = toDisplay(p.x, p.y, rot);
      const back = fromDisplay(d.x, d.y, rot);
      assert.ok(Math.abs(back.x - p.x) < 1e-9, `rot ${rot} x`);
      assert.ok(Math.abs(back.y - p.y) < 1e-9, `rot ${rot} y`);
    }
  }
});

test("displayAim advances by the view rotation", () => {
  assert.ok(Math.abs(displayAim(0.2, 0) - 0.2) < 1e-9);
  assert.ok(Math.abs(displayAim(0.2, 90) - (0.2 + Math.PI / 2)) < 1e-9);
  assert.ok(Math.abs(displayAim(0.2, 180) - (0.2 + Math.PI)) < 1e-9);
  assert.ok(Math.abs(displayAim(0.2, 270) - (0.2 + (3 * Math.PI) / 2)) < 1e-9);
});

test("90° and 270° use the portrait view size; 0° and 180° stay landscape", () => {
  const landscape = tableMetrics({ width: 1200, height: 700 }, 0);
  const flip = tableMetrics({ width: 1200, height: 700 }, 180);
  const portrait = tableMetrics({ width: 500, height: 900 }, 90);
  const portraitFlip = tableMetrics({ width: 500, height: 900 }, 270);
  assert.ok(Math.abs(landscape.w / landscape.h - 2) < 1e-9);
  assert.ok(Math.abs(flip.w / flip.h - 2) < 1e-9);
  assert.ok(Math.abs(portrait.w / portrait.h - 0.5) < 1e-9);
  assert.ok(Math.abs(portraitFlip.w / portraitFlip.h - 0.5) < 1e-9);
});

test("legacy boolean vertical API still maps like 90°", () => {
  const a = toDisplay(TABLE.w, 0, true);
  const b = toDisplay(TABLE.w, 0, 90);
  assert.equal(a.x, b.x);
  assert.equal(a.y, b.y);
  assert.equal(a.x, TABLE.h);
  assert.equal(a.y, TABLE.w);
});

test("180° puts the far-right corner at the origin of the display cloth", () => {
  const d = toDisplay(TABLE.w, TABLE.h, 180);
  assert.ok(Math.abs(d.x) < 1e-9);
  assert.ok(Math.abs(d.y) < 1e-9);
  const near = toDisplay(0, 0, 180);
  assert.ok(Math.abs(near.x - TABLE.w) < 1e-9);
  assert.ok(Math.abs(near.y - TABLE.h) < 1e-9);
});
