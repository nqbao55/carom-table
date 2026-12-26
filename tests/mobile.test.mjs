import test from "node:test";
import assert from "node:assert/strict";
import { fitPlayCanvasSize, hitBall, localPointer, RAIL_MM, CUSHION_MM } from "../src/draw.js";
import { TABLE } from "../src/physics.js";

test("mobile landscape canvas preserves exact 2:1 cloth ratio, proportional frame, and playable ball size", () => {
  const prevWindow = globalThis.window;
  try {
    const viewports = [
      { name: "iPhone SE", fullW: 667, fullH: 375, availW: 667 - 222 - 14, availH: 375 - 42, minBallPx: 7.5 },
      { name: "iPhone 14", fullW: 844, fullH: 390, availW: 844 - 248 - 14, availH: 390 - 42, minBallPx: 10.5 },
      { name: "Pixel 7", fullW: 915, fullH: 412, availW: 915 - 268 - 14, availH: 412 - 42, minBallPx: 11.5 },
    ];
    for (const vp of viewports) {
      globalThis.window = {
        innerWidth: vp.fullW,
        innerHeight: vp.fullH,
        matchMedia: () => ({ matches: true }),
      };
      const fit = fitPlayCanvasSize(vp.availW, vp.availH, 0);
      assert.ok(fit.w <= vp.availW + 0.5, `${vp.name} width ${fit.w.toFixed(1)} exceeds ${vp.availW}`);
      assert.ok(fit.h <= vp.availH + 0.5, `${vp.name} height ${fit.h.toFixed(1)} exceeds ${vp.availH}`);
      const pad = 6;
      const frameW = fit.w - pad * 2;
      const frameH = fit.h - pad * 2;
      const fullAspect = frameW / frameH;
      const expectedFull = (TABLE.w + 2 * (RAIL_MM + CUSHION_MM)) / (TABLE.h + 2 * (RAIL_MM + CUSHION_MM));
      assert.ok(
        Math.abs(fullAspect - expectedFull) < 0.01,
        `${vp.name} aspect ${fullAspect.toFixed(3)} should match ${expectedFull.toFixed(3)}`,
      );
      const scale = frameW / (TABLE.w + 2 * (RAIL_MM + CUSHION_MM));
      const ballDiaPx = TABLE.r * 2 * scale;
      assert.ok(
        ballDiaPx >= vp.minBallPx,
        `${vp.name} ball diameter ${ballDiaPx.toFixed(2)}px should be >= ${vp.minBallPx}px`,
      );
    }
  } finally {
    globalThis.window = prevWindow;
  }
});

test("mobile touch hitBall grabs the closest ball with forgiving finger radius", () => {
  const balls = {
    white: { x: 700, y: 700 },
    yellow: { x: 790, y: 700 },
    red: { x: 2100, y: 700 },
  };
  assert.equal(hitBall(balls, 700, 770, 16), null);
  assert.equal(hitBall(balls, 700, 770, 54), "white");
  assert.equal(hitBall(balls, 760, 700, 54), "yellow");
  assert.equal(hitBall(balls, 730, 700, 54), "white");
});

test("localPointer converts rotated +90deg forced-landscape viewport coordinates accurately", () => {
  const fakeForcedEl = {
    offsetWidth: 500,
    offsetHeight: 250,
    getBoundingClientRect: () => ({ left: 100, top: 50, right: 350, bottom: 550, width: 250, height: 500 }),
    closest: (sel) => (sel === ".is-force-landscape" ? {} : null),
  };
  const tl = localPointer(fakeForcedEl, 350, 50);
  assert.equal(tl.forced, true);
  assert.equal(tl.x, 0);
  assert.equal(tl.y, 0);
  assert.equal(tl.w, 500);
  assert.equal(tl.h, 250);
  const mid = localPointer(fakeForcedEl, 225, 300);
  assert.equal(mid.x, 250);
  assert.equal(mid.y, 125);
  const br = localPointer(fakeForcedEl, 100, 550);
  assert.equal(br.x, 500);
  assert.equal(br.y, 250);
});
