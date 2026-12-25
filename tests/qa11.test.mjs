import test from "node:test";
import assert from "node:assert/strict";
import { applyMatchShot, average } from "../src/tools.js";
import { simulateShot, touchFraction, touchTarget } from "../src/physics.js";
import { CUE_LENGTH_MM, followThroughRadii } from "../src/draw.js";
import { outcomeSoundPlan } from "../src/audio.js";

function match(mode = "solo") {
  return {
    mode,
    ruleset: "umb",
    turn: 0,
    inning: 1,
    scores: [0, 0],
    runs: [0, 0],
    high: [0, 0],
    innings: [1, 1],
  };
}

test("a valid carom scores in solo and duo, including a yellow-first shot", () => {
  // Open layout that still completes a 3-cushion yellow-first carom after the cloth-curve removal.
  const balls = {
    white: { x: 400, y: 400 },
    yellow: { x: 1200, y: 1100 },
    red: { x: 2500, y: 400 },
  };
  const yellowFirst = simulateShot({
    balls,
    cue: "white",
    angle: 0.762,
    force: 0.72,
    spinX: -0.2,
    spinY: 0,
    stroke: 0.6,
  });
  assert.equal(yellowFirst.valid, true);
  assert.equal(yellowFirst.firstObject, "yellow");

  const solo = match("solo");
  const scored = applyMatchShot(solo, yellowFirst);
  assert.equal(scored.scored, true);
  assert.equal(solo.scores[0], 1);
  assert.equal(solo.runs[0], 1);
  assert.equal(solo.high[0], 1);
  assert.equal(solo.turn, 0);
  assert.equal(Number(average(solo, 0)) > 0, true);

  const duo = match("duo");
  applyMatchShot(duo, yellowFirst);
  assert.equal(duo.scores[0], 1);
  assert.equal(duo.turn, 0);
});

test("a miss resets the run and passes the turn", () => {
  const solo = match("solo");
  solo.scores[0] = 2;
  solo.runs[0] = 2;
  solo.high[0] = 2;
  applyMatchShot(solo, { valid: false, hitObjects: [], cushionsBeforeSecond: 1 });
  assert.equal(solo.runs[0], 0);
  assert.equal(solo.innings[0], 2);
  assert.equal(solo.inning, 2);
  assert.equal(solo.scores[0], 2);

  const duo = match("duo");
  duo.runs[0] = 1;
  applyMatchShot(duo, { valid: false, hitObjects: ["red"], cushionsBeforeSecond: 2 });
  assert.equal(duo.runs[0], 0);
  assert.equal(duo.turn, 1);
  assert.equal(duo.inning, 1);
  applyMatchShot(duo, { valid: false, hitObjects: [], cushionsBeforeSecond: 0 });
  assert.equal(duo.turn, 0);
  assert.equal(duo.inning, 2);
});

test("touch point uses the first object ball on the aim ray", () => {
  const balls = {
    white: { x: 600, y: 700 },
    yellow: { x: 1200, y: 700 },
    red: { x: 1800, y: 700 },
  };
  const aim = 0;
  assert.equal(touchTarget(balls, "white", aim).id, "yellow");
  assert.equal(touchFraction(balls, "white", aim).objectId, "yellow");

  const redAim = Math.atan2(balls.red.y - balls.white.y, balls.red.x - balls.white.x);
  const blocked = {
    white: { x: 600, y: 700 },
    red: { x: 1100, y: 700 },
    yellow: { x: 1700, y: 700 },
  };
  assert.equal(touchTarget(blocked, "white", redAim).id, "red");

  const miss = {
    white: { x: 600, y: 400 },
    yellow: { x: 1600, y: 1100 },
    red: { x: 900, y: 1000 },
  };
  assert.equal(touchTarget(miss, "white", 0).id, "red");
});

test("shot outcome sounds stay single and match the chime and thud", () => {
  const plain = outcomeSoundPlan({ valid: true, points: 1, run: 1 });
  assert.equal(plain.kind, "point");
  assert.equal(plain.notes, 2);
  assert.equal(plain.attackMs, 10);
  assert.ok(plain.decayMs >= 380 && plain.decayMs <= 450);

  const bank = outcomeSoundPlan({ valid: true, points: 2, run: 2 });
  assert.equal(bank.notes, 3);
  const longRun = outcomeSoundPlan({ valid: true, points: 1, run: 3 });
  assert.equal(longRun.notes, 3);

  const miss = outcomeSoundPlan({ valid: false });
  assert.equal(miss.kind, "miss");
  assert.equal(miss.fromHz, 190);
  assert.equal(miss.toHz, 135);
  assert.ok(miss.durationMs >= 180 && miss.durationMs <= 220);
  assert.ok(miss.ballRatio >= 0.2 && miss.ballRatio <= 0.25);
});

test("cue length and follow-through match the stroke table", () => {
  assert.ok(CUE_LENGTH_MM >= 1150 && CUE_LENGTH_MM <= 1250);
  assert.equal(followThroughRadii(0), 0.6);
  assert.equal(followThroughRadii(0.2), 0.6);
  assert.ok(Math.abs(followThroughRadii(0.5) - 3) < 1e-9);
  assert.ok(followThroughRadii(0.85) >= 5.5 && followThroughRadii(0.85) <= 6);
  assert.ok(followThroughRadii(1) >= 5.5 && followThroughRadii(1) <= 6);
});
