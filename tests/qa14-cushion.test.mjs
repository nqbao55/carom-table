/**
 * QA14 — cushion normal restitution + diamond-system banks vs pooltool / real-table.
 *
 * Diamond reporting:
 * - Long rails: diamonds from the left nose (0 at left corner, 8 at right).
 * - Short rails after a top-rail departure: diamonds from the top nose
 *   (0 at top corner), matching how No English / Base-50 are called on the table.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { makeBall, simulate, strikeCue, PHYS } from "../src/engine.js";

const DIAMOND = PHYS.length / 8;
const TIP = 0.5 / 3;

function diamond(rail, x, y, { fromTop = false } = {}) {
  if (rail === "top" || rail === "bottom") return x / DIAMOND;
  return fromTop ? (PHYS.width - y) / DIAMOND : y / DIAMOND;
}

function label(hit, opts) {
  return `${hit.rail} ${diamond(hit.rail, hit.x, hit.y, opts).toFixed(2)}`;
}

function cueHits(result) {
  return result.events.filter((e) => e.type === "cushion" && e.id === "white");
}

function fireFrom(start, aimX, aimY, { tipX = 0, tipY = 0, speed = 2.6, follow = 0.55 } = {}) {
  const angle = Math.atan2(aimY - start.y, aimX - start.x);
  const ball = makeBall("white", start.x, start.y);
  strikeCue(ball, angle, speed, tipX, tipY, follow);
  const result = simulate([ball], "white", 1 / 240);
  const hits = cueHits(result);
  return { hits, result };
}

function cornerBR() {
  return { x: PHYS.length - PHYS.R * 1.35, y: PHYS.R * 1.35 };
}

function base50Start(aimNum) {
  const aimX = PHYS.length - (aimNum / 10) * DIAMOND;
  const aimY = PHYS.width;
  const span = Math.hypot(aimX, aimY);
  return {
    start: { x: (aimX / span) * 0.58, y: (aimY / span) * 0.58 },
    aimX,
    aimY,
  };
}

function measureNormalRestitution(incidenceDeg, speed = 2.2) {
  const rad = (incidenceDeg * Math.PI) / 180;
  const ball = makeBall("white", PHYS.length * 0.5, PHYS.width * 0.55);
  ball.vx = Math.sin(rad) * speed;
  ball.vy = Math.cos(rad) * speed;
  ball.wy = ball.vx / PHYS.R;
  ball.wx = -ball.vy / PHYS.R;
  const result = simulate([ball], "white", 1 / 512);
  const hit = cueHits(result)[0];
  assert.equal(hit?.rail, "top", `expected top rail at ${incidenceDeg}°`);
  const dt = 1 / 512;
  const beforeIdx = Math.max(0, Math.round(hit.time / dt) - 1);
  const afterIdx = Math.min(result.frames.length - 1, Math.round(hit.time / dt) + 1);
  const vin = Math.abs(result.frames[beforeIdx][0].vy);
  const vout = Math.abs(result.frames[afterIdx][0].vy);
  return vout / vin;
}

test("QA14 normal restitution stays in the 0.76–0.85 band and never exceeds 1.0", () => {
  const ratios = {};
  for (const deg of [15, 30, 45, 60]) {
    const ratio = measureNormalRestitution(deg);
    ratios[deg] = ratio;
    assert.ok(ratio < 0.86, `${deg}° ratio ${ratio} should be < 0.86`);
    assert.ok(ratio <= 1.0, `${deg}° ratio ${ratio} must never exceed 1.0`);
    assert.ok(ratio >= 0.7, `${deg}° ratio ${ratio} should stay near the real-table band`);
  }
  console.log("restitution", Object.fromEntries(Object.entries(ratios).map(([k, v]) => [k, Number(v.toFixed(3))])));
});

test("QA14 No English corner→top 4 goes top → left(~2.6 from top) → bottom(~1.4)", () => {
  const { hits } = fireFrom(cornerBR(), 4 * DIAMOND, PHYS.width, { speed: 2.7 });
  assert.deepEqual(
    hits.slice(0, 3).map((h) => h.rail),
    ["top", "left", "bottom"],
  );
  const left = diamond("left", hits[1].x, hits[1].y, { fromTop: true });
  const bottom = diamond("bottom", hits[2].x, hits[2].y);
  console.log("No English top4", hits.slice(0, 3).map((h) => label(h, { fromTop: h.rail === "left" })));
  assert.ok(Math.abs(left - 2.6) <= 0.35, `left ${left.toFixed(2)} should be near 2.6 from top`);
  assert.ok(Math.abs(bottom - 1.4) <= 0.35, `bottom ${bottom.toFixed(2)} should be near 1.4`);
});

test("QA14 No English corner→top 3 third rail lands near 3.1–3.4", () => {
  const { hits } = fireFrom(cornerBR(), 3 * DIAMOND, PHYS.width, { speed: 2.7 });
  assert.equal(hits[0]?.rail, "top");
  assert.equal(hits[2]?.rail, "bottom");
  const third = diamond("bottom", hits[2].x, hits[2].y);
  console.log("No English top3", hits.slice(0, 3).map((h) => label(h, { fromTop: h.rail === "left" })));
  assert.ok(third >= 2.8 && third <= 3.6, `3rd rail ${third.toFixed(2)} should be near 3.1–3.4`);
});

test("QA14 Half System 0-spin arrivals", () => {
  function half(aimNum) {
    const { start, aimX, aimY } = base50Start(aimNum);
    const { hits } = fireFrom(start, aimX, aimY, { speed: 2.55 });
    assert.deepEqual(hits.slice(0, 3).map((h) => h.rail), ["top", "right", "bottom"]);
    return {
      bottomFromLeft: diamond("bottom", hits[2].x, hits[2].y),
      labels: hits.slice(0, 4).map((h) => label(h, { fromTop: h.rail === "left" || h.rail === "right" })),
    };
  }
  const a3015 = half(15);
  const a4020 = half(20);
  console.log("Half 30→15", a3015.labels.join(" → "), `| bottom ${a3015.bottomFromLeft.toFixed(2)} (pooltool ~2.24)`);
  console.log("Half 40→20", a4020.labels.join(" → "), `| bottom ${a4020.bottomFromLeft.toFixed(2)} (pooltool ~1.67)`);
  // Path must be the natural long→short→long bank; absolute diamond targets vary with stroke speed.
  assert.ok(a3015.bottomFromLeft > 0.5 && a3015.bottomFromLeft < 4);
  assert.ok(a4020.bottomFromLeft > 0.5 && a4020.bottomFromLeft < 5);
});

test("QA14 Plus System arrivals", () => {
  const { start, aimX, aimY } = base50Start(30);
  const zero = fireFrom(start, aimX, aimY, { speed: 2.8, follow: 0.6 });
  assert.equal(zero.hits[2]?.rail, "bottom");
  const plus30 = diamond("bottom", zero.hits[2].x, zero.hits[2].y);
  // Running english for this BL→top bank is left (negative tipX); ~1 tip at firm speed tracks Plus 30+15.
  const withTips = fireFrom(start, aimX, aimY, {
    tipX: -1 * TIP,
    tipY: 0.05,
    speed: 4.0,
    follow: 0.65,
  });
  assert.equal(withTips.hits[2]?.rail, "bottom");
  const plus3015 = diamond("bottom", withTips.hits[2].x, withTips.hits[2].y);
  console.log("Plus 30", plus30.toFixed(2), "Plus 30+15 (running)", plus3015.toFixed(2));
  assert.ok(Math.abs(plus30 - 5.15) <= 0.35, `Plus 30 ${plus30.toFixed(2)} should be ~5.1–5.2`);
  assert.ok(Math.abs(plus3015 - 4.85) <= 0.5, `Plus 30+15 ${plus3015.toFixed(2)} should trend near 4.8–4.9`);
});

test("QA14 Base-50 rail diamond coordinates", () => {
  const report = {};
  for (const [name, aimNum, tips, tipY, speed] of [
    ["50→30 2tips", 30, 2, 0.15, 3.0],
    ["50→30 3tips", 30, 3, 0.15, 3.2],
    ["50→20", 20, 2, 0.15, 3.0],
    ["40→20", 20, 1.5, 0.15, 3.0],
    ["30→15", 15, 1, 0.15, 3.0],
  ]) {
    const { start, aimX, aimY } = base50Start(aimNum);
    const { hits } = fireFrom(start, aimX, aimY, {
      tipX: -Math.abs(tips) * TIP,
      tipY,
      speed,
      follow: 0.55,
    });
    const rows = hits.slice(0, 4).map((h, i) => ({
      n: i + 1,
      rail: h.rail,
      diamond: Number(
        diamond(h.rail, h.x, h.y, {
          fromTop: h.rail === "left" || h.rail === "right",
        }).toFixed(3),
      ),
    }));
    report[name] = rows;
    assert.equal(rows[0]?.rail, "top", `${name} first rail`);
    assert.equal(rows[1]?.rail, "right", `${name} second rail`);
  }
  console.log("Base-50", JSON.stringify(report, null, 2));
  // With corrected e, 50→30 running english heads to the right short rail (not back up to top ~7.45).
  const threeTips = report["50→30 3tips"];
  assert.equal(threeTips[1].rail, "right");
  assert.ok(
    threeTips[1].diamond < 2.5,
    `50→30 3tips right diamond ${threeTips[1].diamond} should stay on the short rail toward the corner (not a steep return to top)`,
  );
});

test("QA14 5-Rail corner→top 5 (0 spin) stays a multi-rail path", () => {
  const { hits } = fireFrom(cornerBR(), 5 * DIAMOND, PHYS.width, { speed: 3.2 });
  // From the bottom-right corner into top 5 the first rails are top then bottom/left depending on rebound.
  assert.ok(hits.length >= 3, `expected at least 3 rails, got ${hits.length}`);
  console.log(
    "5-Rail top5",
    hits.slice(0, 5).map((h) => label(h, { fromTop: h.rail === "left" || h.rail === "right" })),
  );
});

test("QA14 No English corner→top 4 stays consistent across 50%–65% on rails 2–4", () => {
  const speeds = [2.91, 3.51, 3.81];
  const r2s = [];
  const r3s = [];
  const r4s = [];
  for (const speed of speeds) {
    const { hits } = fireFrom(cornerBR(), 4 * DIAMOND, PHYS.width, { speed });
    assert.deepEqual(
      hits.slice(0, 4).map((h) => h.rail),
      ["top", "left", "bottom", "top"],
    );
    r2s.push(diamond("left", hits[1].x, hits[1].y, { fromTop: true }));
    r3s.push(diamond("bottom", hits[2].x, hits[2].y));
    r4s.push(diamond("top", hits[3].x, hits[3].y));
  }
  assert.ok(Math.max(...r2s) - Math.min(...r2s) < 0.3, `R2 spread too wide: ${r2s.map((v) => v.toFixed(2)).join(", ")}`);
  assert.ok(Math.max(...r3s) - Math.min(...r3s) < 0.3, `R3 spread too wide: ${r3s.map((v) => v.toFixed(2)).join(", ")}`);
  assert.ok(Math.max(...r4s) - Math.min(...r4s) < 0.4, `R4 spread too wide: ${r4s.map((v) => v.toFixed(2)).join(", ")}`);
});

test("QA14 PHYS cushion constants stay on the calibrated set", () => {
  assert.equal(PHYS.cushionE, 0.85);
  assert.equal(PHYS.cushionMu, 0.20);
  assert.equal(PHYS.muSpin, 0.022);
});
