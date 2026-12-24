import test from "node:test";
import assert from "node:assert/strict";
import { diamondPoints, TABLE } from "../src/physics.js";
import { normalizeLook } from "../src/look.js";

test("rails carry 9 by 5 diamonds and end markers sit on the nose lines", () => {
  const pts = diamondPoints();
  assert.equal(pts.length, 28);
  const top = pts.filter((p) => p.rail === "top");
  const bottom = pts.filter((p) => p.rail === "bottom");
  const left = pts.filter((p) => p.rail === "left");
  const right = pts.filter((p) => p.rail === "right");
  assert.equal(top.length, 9);
  assert.equal(bottom.length, 9);
  assert.equal(left.length, 5);
  assert.equal(right.length, 5);
  for (let i = 0; i <= 8; i++) {
    assert.equal(top[i].x, (TABLE.w * i) / 8);
    assert.equal(top[i].y, 0);
    assert.equal(bottom[i].x, (TABLE.w * i) / 8);
    assert.equal(bottom[i].y, TABLE.h);
  }
  for (let j = 0; j <= 4; j++) {
    assert.equal(left[j].x, 0);
    assert.equal(left[j].y, (TABLE.h * j) / 4);
    assert.equal(right[j].x, TABLE.w);
    assert.equal(right[j].y, (TABLE.h * j) / 4);
  }
});

test("rail markers default to circles and keep a saved rhombus", () => {
  assert.equal(normalizeLook(null).markers, "circle");
  assert.equal(normalizeLook({ rail: "black" }).markers, "circle");
  assert.equal(normalizeLook({ markers: "rhombus" }).markers, "rhombus");
  assert.equal(normalizeLook({ markers: "square" }).markers, "circle");
  assert.equal(normalizeLook(null).showObjectRay, false);
  assert.equal(normalizeLook({ showObjectRay: true }).showObjectRay, true);
});
