import test from "node:test";
import assert from "node:assert/strict";
import { aimForSlice, simulateShot, touchFraction, TABLE } from "../src/physics.js";

function layout(cue, yellow) {
  return {
    white: { ...cue },
    yellow: { ...yellow },
    red: { x: 1420, y: 240 },
  };
}

function cutAtContact(balls, aim, objectId) {
  const shot = simulateShot({
    balls,
    cue: "white",
    angle: aim,
    force: 0.62,
    spinX: 0,
    spinY: 0,
    stroke: 0.5,
  });
  const hit = shot.events.find((event) => event.type === "ball" && (event.a === objectId || event.b === objectId));
  assert.ok(hit, `cue ball should hit ${objectId}`);
  const before = Math.max(0, Math.round(hit.time / shot.recordDt) - 1);
  const frame = shot.frames[before];
  const cue = frame.find((ball) => ball.id === "white");
  const object = frame.find((ball) => ball.id === objectId);
  const speed = Math.hypot(cue.vx, cue.vy) || 1;
  const dx = cue.vx / speed;
  const dy = cue.vy / speed;
  let cx = cue.x;
  let cy = cue.y;
  for (let i = 0; i < 400; i++) {
    if (Math.hypot(object.x - cx, object.y - cy) <= TABLE.r * 2) break;
    cx += dx * 0.25;
    cy += dy * 0.25;
  }
  const line = Math.atan2(object.y - cy, object.x - cx);
  const travel = Math.atan2(dy, dx);
  let cut = Math.abs(travel - line);
  if (cut > Math.PI) cut = Math.PI * 2 - cut;
  return { cut, shot };
}

function assertCut(balls, fraction, side, objectId) {
  const aim = aimForSlice(balls, "white", Math.atan2(balls[objectId].y - balls.white.y, balls[objectId].x - balls.white.x), fraction, side);
  const expected = Math.asin(1 - fraction);
  const { cut, shot } = cutAtContact(balls, aim, objectId);
  const err = Math.abs(cut - expected) * (180 / Math.PI);
  assert.ok(err <= 0.5, `${Math.round(fraction * 100)}% ${side} cut ${(cut * 180 / Math.PI).toFixed(2)} deg, expected ${(expected * 180 / Math.PI).toFixed(2)} deg`);
  assert.equal(shot.firstObject, objectId);
  const touch = touchFraction(balls, "white", aim);
  assert.ok(Math.abs(touch.fraction - fraction) < 0.02, `touch fraction ${touch.fraction}`);
  if (fraction < 1) assert.equal(touch.side, side);
  return aim;
}

const cases = [
  ["near", layout({ x: 520, y: 760 }, { x: 1680, y: 700 })],
  ["corner", layout({ x: 220, y: 180 }, { x: 2460, y: 1180 })],
];

for (const [name, balls] of cases) {
  for (const fraction of [0.25, 0.5, 1]) {
    for (const side of ["left", "right"]) {
      test(`touch ${Math.round(fraction * 100)}% ${side} on ${name} layout hits at asin(1-f)`, () => {
        const aim = assertCut(balls, fraction, side, "yellow");
        if (name === "corner" && side === "left" && fraction === 0.25) {
          const base = Math.atan2(balls.yellow.y - balls.white.y, balls.yellow.x - balls.white.x);
          assert.ok(aim < base, "left-side aim from the top-left must rotate up-right of the center line");
          assert.ok(Math.cos(aim) > 0 && Math.sin(aim) > 0, "left-side aim must travel into the table, down-right toward yellow");
        }
      });
    }
  }
}
