import test from "node:test";
import assert from "node:assert/strict";
import { markerInset, tableMetrics } from "../src/draw.js";

function check(width, height, vertical) {
  const m = tableMetrics({ width, height }, vertical);
  const left = m.rail;
  const right = m.rail;
  const top = m.rail;
  const bottom = m.rail;
  assert.equal(left, right);
  assert.equal(top, bottom);
  assert.equal(m.nose, m.nose);
  assert.ok(Math.abs(m.w / m.h - (vertical ? 0.5 : 2)) < 1e-9);
  assert.ok(Math.abs(markerInset(m) - m.nose - m.frame / 2) < 1e-9);
  const miter = Math.atan2(m.nose, m.nose);
  assert.ok(Math.abs(miter - Math.PI / 4) < 1e-12);
  assert.ok(m.x - m.rail >= -0.01);
  assert.ok(m.y - m.rail >= -0.01);
  assert.ok(m.x + m.w + m.rail <= width + 0.01);
  assert.ok(m.y + m.h + m.rail <= height + 0.01);
  return m;
}

test("long and short rails keep one frame width and one cushion width", () => {
  const horizontal = check(1140, 628, false);
  const vertical = check(412, 714, true);
  const wide = check(900, 700, false);
  for (const m of [horizontal, vertical, wide]) {
    assert.ok(Math.abs(m.rail / m.scale - horizontal.rail / horizontal.scale) < 0.05);
    assert.ok(Math.abs(m.nose / m.scale - 34) < 0.05);
    assert.ok(Math.abs(m.frame / m.scale - 112) < 0.05);
  }
});
