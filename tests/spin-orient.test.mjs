import test from "node:test";
import assert from "node:assert/strict";
import { clampTip, spinBadge, tipCount } from "../src/spin.js";
import { TABLE } from "../src/physics.js";
import { fromDisplay, toDisplay, displayAim } from "../src/draw.js";

test("spin badge names clock and tips", () => {
  assert.equal(spinBadge({ x: 0, y: 0 }), "Center · 0 tips");
  assert.equal(spinBadge({ x: 0, y: 0.5 }), "12:00 · 4 tips");
  assert.equal(spinBadge({ x: 0.25, y: 0 }), "3:00 · 2 tips");
});

test("combined side and vertical spin stays inside the 4-tip circle", () => {
  const clamped = clampTip(0.5, 0.5);
  assert.ok(Math.hypot(clamped.x, clamped.y) <= 0.5 + 1e-9);
  assert.ok(Math.abs(tipCount(clamped) - 4) < 1e-6);
});

test("90 degree display transform round-trips canonical points", () => {
  const samples = [
    { x: 0, y: 0 },
    { x: TABLE.w, y: 0 },
    { x: 0, y: TABLE.h },
    { x: 520, y: 760 },
    { x: 1680, y: 700 },
  ];
  for (const p of samples) {
    const d = toDisplay(p.x, p.y, true);
    const back = fromDisplay(d.x, d.y, true);
    assert.ok(Math.abs(back.x - p.x) < 1e-9);
    assert.ok(Math.abs(back.y - p.y) < 1e-9);
  }
  assert.equal(toDisplay(TABLE.w, 0, true).x, TABLE.h);
  assert.equal(toDisplay(TABLE.w, 0, true).y, TABLE.w);
  assert.ok(Math.abs(displayAim(0, true) - Math.PI / 2) < 1e-9);
  // 180° / 270° also round-trip (full matrix covered in rotation.test.mjs).
  for (const rot of [180, 270]) {
    for (const p of samples) {
      const d = toDisplay(p.x, p.y, rot);
      const back = fromDisplay(d.x, d.y, rot);
      assert.ok(Math.abs(back.x - p.x) < 1e-9);
      assert.ok(Math.abs(back.y - p.y) < 1e-9);
    }
  }
});
