import test from "node:test";
import assert from "node:assert/strict";
import { makeBall, simulate, strikeCue, PHYS } from "../src/engine.js";
import { aimForSlice, breakBalls, cueSpeed, simulateShot, TABLE } from "../src/physics.js";
import { TIP } from "../src/spin.js";

const DIAMOND = 0.355;

function reboundFromRail(tipX) {
  const ball = makeBall("white", 2.15, 0.42);
  // Up-right into the right rail. Left english is the running side here.
  strikeCue(ball, 0.62, 3.1, tipX, 0.18);
  const result = simulate([ball], "white", 1 / 240);
  const hits = result.events.filter((event) => event.type === "cushion" && event.id === "white");
  assert.ok(hits.length >= 2, "shot should reach two cushions");

  function railAngle(frame, rail, outgoing) {
    if (rail === "right") return Math.atan2(frame.vy, outgoing ? -frame.vx : frame.vx);
    if (rail === "left") return Math.atan2(frame.vy, outgoing ? frame.vx : -frame.vx);
    if (rail === "top") return Math.atan2(frame.vx, outgoing ? -frame.vy : frame.vy);
    return Math.atan2(frame.vx, outgoing ? frame.vy : -frame.vy);
  }

  function outgoingAngle(hit) {
    const index = Math.min(result.frames.length - 1, Math.round(hit.time * 240) + 3);
    return railAngle(result.frames[index][0], hit.rail, true);
  }

  function cushionDeflection(hit) {
    const iIn = Math.max(0, Math.round(hit.time * 240) - 2);
    const iOut = Math.min(result.frames.length - 1, Math.round(hit.time * 240) + 3);
    const aIn = Math.abs(railAngle(result.frames[iIn][0], hit.rail, false));
    const aOut = Math.abs(railAngle(result.frames[iOut][0], hit.rail, true));
    return aOut - aIn;
  }

  return {
    first: outgoingAngle(hits[0]),
    second: outgoingAngle(hits[1]),
    secondDeflect: cushionDeflection(hits[1]),
    rails: hits.slice(0, 2).map((hit) => hit.rail),
  };
}

test("running english leaves wider than reverse english on the first and second cushions", () => {
  const running = reboundFromRail(-0.28);
  const reverse = reboundFromRail(0.28);
  const firstGap = Math.abs(running.first - reverse.first);
  const secondDeflectGap = running.secondDeflect - reverse.secondDeflect;
  assert.ok(firstGap > (4 * Math.PI) / 180, `first cushion gap ${firstGap}`);
  assert.ok(secondDeflectGap > (3 * Math.PI) / 180, `second cushion deflection gap ${secondDeflectGap}`);
  assert.ok(running.first > reverse.first, "running english should rebound wider on the first cushion");
  const center = reboundFromRail(0);
  assert.ok(reverse.first < center.first, "reverse english should shorten the first-cushion angle");
  // Squirt 0.072 (QA14 depa calibration) keeps a clear gap; was tuned at >15° under 0.035.
  assert.ok(running.first - reverse.first > (12 * Math.PI) / 180, "reverse english should clearly shorten the rebound");
});

test("Base-50 bank from start 50 aiming at 30 arrives near diamond 20", () => {
  // Far long rail: 0 at the far corner, 10 per diamond. Aim 30 is three diamonds back.
  // Near long rail arrival uses the same 10-per-diamond count from the far corner.
  const aimX = PHYS.length - 3 * DIAMOND;
  const aimY = PHYS.width;
  const span = Math.hypot(aimX, aimY);
  const start = {
    x: (aimX / span) * 0.58,
    y: (aimY / span) * 0.58,
  };
  const angle = Math.atan2(aimY - start.y, aimX - start.x);
  const ball = makeBall("white", start.x, start.y);
  // Classic stroke: about 2/5 above center and half a tip of running english.
  strikeCue(ball, angle, 2.45, 0.25, 0.4);
  const result = simulate([ball], "white");
  const hits = result.events.filter((event) => event.type === "cushion" && event.id === "white");
  assert.deepEqual(
    hits.slice(0, 3).map((hit) => hit.rail),
    ["top", "right", "bottom"],
  );
  const arrival = ((PHYS.length - hits[2].x) / DIAMOND) * 10;
  // With VMAX=6.0 and pro ball/cushion physics, Base-50 50→30 lands right near system 20 (~19.0).
  assert.ok(Math.abs(arrival - 20) <= 4, `arrival ${arrival.toFixed(2)} should land near system 20`);
});

test("Base-50 with no spin lands near the mirror diamond", () => {
  const aimX = PHYS.length - 3 * DIAMOND;
  const aimY = PHYS.width;
  const span = Math.hypot(aimX, aimY);
  const start = { x: (aimX / span) * 0.58, y: (aimY / span) * 0.58 };
  const angle = Math.atan2(aimY - start.y, aimX - start.x);
  const ball = makeBall("white", start.x, start.y);
  strikeCue(ball, angle, 2.45, 0, 0);
  const result = simulate([ball], "white");
  const hits = result.events.filter((event) => event.type === "cushion" && event.id === "white");
  assert.equal(hits[2]?.rail, "bottom");
  const arrival = ((PHYS.length - hits[2].x) / DIAMOND) * 10;
  // With corrected normal restitution the 3rd-rail no-spin arrival sits near system 30–31.
  assert.ok(Math.abs(arrival - 30.5) <= 4, `no-spin arrival ${arrival.toFixed(2)} should stay near 30.5`);
});

function halfBallShot(setup) {
  const R = PHYS.R;
  const cue = makeBall("white", 1.0, 0.71);
  const object = makeBall("red", 1.0 + Math.sqrt(3) * R + 0.0002, 0.71 + R);
  setup(cue);
  const result = simulate([cue, object], "white", 1 / 240);
  const hit = result.events.find((event) => event.type === "ball");
  assert.ok(hit, "cue ball should strike the object ball");
  return { result, hit };
}

function ballAt(result, id, time) {
  const index = Math.min(result.frames.length - 1, Math.max(0, Math.round(time * 240)));
  return result.frames[index].find((ball) => ball.id === id);
}

test("stun half-ball leaves near 90 degrees", () => {
  const { result, hit } = halfBallShot((cue) => {
    cue.vx = 2.6;
  });
  const cue = ballAt(result, "white", hit.time + 0.04);
  const object = ballAt(result, "red", hit.time + 0.04);
  const cueAng = Math.atan2(cue.vy, cue.vx);
  const objAng = Math.atan2(object.vy, object.vx);
  let sep = Math.abs(cueAng - objAng);
  if (sep > Math.PI) sep = Math.PI * 2 - sep;
  assert.ok(Math.abs(sep - Math.PI / 2) < (15 * Math.PI) / 180, `stun separation ${((sep * 180) / Math.PI).toFixed(1)} deg`);
});

test("natural roll half-ball curves forward about 30 degrees", () => {
  const { result, hit } = halfBallShot((cue) => {
    cue.vx = 2.6;
    cue.wy = 2.6 / PHYS.R;
  });
  const cue = ballAt(result, "white", hit.time + 0.4);
  const heading = Math.atan2(cue.vy, cue.vx);
  assert.ok(Math.abs(Math.abs(heading) - Math.PI / 6) < (12 * Math.PI) / 180, `roll heading ${((heading * 180) / Math.PI).toFixed(1)} deg`);
});

test("draw pulls the cue ball back", () => {
  const R = PHYS.R;
  const cue = makeBall("white", 1.0, 0.71);
  const object = makeBall("red", 1.0 + 2 * R + 0.0002, 0.71 + 0.15 * R);
  cue.vx = 2.4;
  cue.wy = -2.4 / R;
  const result = simulate([cue, object], "white", 1 / 240);
  const hit = result.events.find((event) => event.type === "ball");
  assert.ok(hit, "draw shot should reach the object ball");
  const after = ballAt(result, "white", hit.time + 0.28);
  assert.ok(after.vx < -0.15, `draw cue vx ${after.vx.toFixed(3)} should pull back`);
});

test("side spin survives three cushions", () => {
  const ball = makeBall("white", 1.4, 0.3);
  strikeCue(ball, 0.9, 3.5, 0.3, 0.15);
  assert.ok(ball.wz > 0, "right english should start counter-clockwise");
  const result = simulate([ball], "white", 1 / 60);
  const hits = result.events.filter((event) => event.type === "cushion");
  assert.ok(hits.length >= 3);
  const third = hits[2];
  const frame = result.frames[Math.min(result.frames.length - 1, Math.round(third.time * 60) + 1)][0];
  assert.ok(Math.abs(frame.wz) > 4, `wz after third cushion ${frame.wz}`);
});

function uiRebound(spinX, angle, x, y) {
  const balls = {
    white: { x, y },
    yellow: { x: 180, y: 180 },
    red: { x: 2620, y: 180 },
  };
  const shot = simulateShot({ balls, cue: "white", angle, force: 0.55, spinX, spinY: 0, stroke: 0.55 });
  const hit = shot.events.find((event) => event.type === "cushion" && event.id === "white");
  assert.ok(hit, "cue ball should reach a cushion");
  const index = Math.min(shot.frames.length - 1, Math.round(hit.time / shot.recordDt) + 4);
  const frame = shot.frames[index].find((ball) => ball.id === "white");
  return { rail: hit.rail, vx: frame.vx, vy: frame.vy, wz: frame.wz };
}

test("left english is clockwise and rebounds to the running side", () => {
  const left = makeBall("white", 1.42, 0.4);
  strikeCue(left, Math.PI / 2, 2.8, -0.3, 0);
  assert.ok(left.wz < 0, `left english wz ${left.wz}`);
  const right = makeBall("white", 1.42, 0.4);
  strikeCue(right, Math.PI / 2, 2.8, 0.3, 0);
  assert.ok(right.wz > 0, `right english wz ${right.wz}`);

  const upLeft = uiRebound(-0.3, -Math.PI / 2, 1420, 1000);
  const upRight = uiRebound(0.3, -Math.PI / 2, 1420, 1000);
  assert.equal(upLeft.rail, "top");
  assert.ok(upLeft.vx < -0.2, `left english should rebound left, vx ${upLeft.vx}`);
  assert.ok(upRight.vx > 0.2, `right english should rebound right, vx ${upRight.vx}`);

  const railLeft = uiRebound(-0.3, 0, 1800, 710);
  const railRight = uiRebound(0.3, 0, 1800, 710);
  assert.equal(railLeft.rail, "right");
  assert.ok(railLeft.vy < -0.2, `left english into the right rail should rebound up, vy ${railLeft.vy}`);
  assert.ok(railRight.vy > 0.2, `right english into the right rail should rebound down, vy ${railRight.vy}`);
});

test("up-left left english runs flatter left than reverse english", () => {
  const aim = -2.35;
  const left = uiRebound(-0.28, aim, 1700, 900);
  const none = uiRebound(0, aim, 1700, 900);
  const right = uiRebound(0.28, aim, 1700, 900);
  assert.equal(left.rail, "top");
  // Direction must stay correct (do not flip spin signs). Gap softens slightly with QA14 e-scale.
  assert.ok(left.vx < none.vx - 0.08, `left english vx ${left.vx} should kick further left than ${none.vx}`);
  assert.ok(right.vx > none.vx + 0.05, `right english vx ${right.vx} should stay steeper than ${none.vx}`);
});

function rotateTop(ball) {
  const qx = ball.qx || 0;
  const qy = ball.qy || 0;
  const qz = ball.qz || 0;
  const qw = ball.qw == null ? 1 : ball.qw;
  const vx = 0;
  const vy = 0;
  const vz = 1;
  const ix = qw * vx + qy * vz - qz * vy;
  const iy = qw * vy + qz * vx - qx * vz;
  const iz = qw * vz + qx * vy - qy * vx;
  const iw = -qx * vx - qy * vy - qz * vz;
  return {
    x: ix * qw + iw * -qx + iy * -qz - iz * -qy,
    y: iy * qw + iw * -qy + iz * -qx - ix * -qz,
    z: iz * qw + iw * -qz + ix * -qy - iy * -qx,
  };
}

test("forward roll moves the top spot forward and draw reverses it", () => {
  const rolling = makeBall("white", 1.1, 0.7);
  rolling.vx = 1.1;
  rolling.wy = 1.1 / PHYS.R;
  const rolled = simulate([rolling], "white", 1 / 120);
  const rollSpot = rotateTop(rolled.frames[4][0]);
  assert.ok(rollSpot.x > 0.15, `forward roll top spot x ${rollSpot.x}`);

  const draw = makeBall("white", 1.1, 0.7);
  draw.vx = 1.1;
  draw.wy = -1.1 / PHYS.R;
  const drawn = simulate([draw], "white", 1 / 120);
  const drawSpot = rotateTop(drawn.frames[4][0]);
  assert.ok(drawSpot.x < -0.05, `draw top spot x ${drawSpot.x}`);
});

test("quaternion orientation rotates around world-frame Z axis during combined roll and side spin", () => {
  // Start with the ball tilted 90° forward around world +Y so local +Z points to world +X.
  const s = Math.SQRT1_2;
  const ball = makeBall("white", 1.1, 0.7);
  ball.qw = s;
  ball.qx = 0;
  ball.qy = s;
  ball.qz = 0;
  // Pure world-frame CCW spin around vertical +Z (e.g., right english).
  // Under body-frame (q ⊗ ω) this wrongly left the top spot stuck at (+1, 0, 0).
  // Under world-frame (ω ⊗ q) it must sweep the spot cleanly in the XY plane toward +Y.
  const before = rotateTop(ball);
  assert.ok(before.x > 0.99 && Math.abs(before.y) < 1e-6);
  ball.wz = 40;
  const res = simulate([ball], "white", 1 / 120);
  const after = rotateTop(res.frames[3][0]);
  assert.ok(after.y > 0.5, `world-frame CCW spin should swing (+1,0,0) toward +Y, got y=${after.y.toFixed(3)}`);
  assert.ok(Math.abs(after.z) < 0.05, `world-frame Z spin should keep spot in horizontal plane, got z=${after.z.toFixed(3)}`);
});

test("depa squirt at 1.5 tips sits in the pooltool 0.65–0.79° band", () => {
  const ball = makeBall("white", 1.0, 0.7);
  strikeCue(ball, 0, 2.5, 1.5 * TIP, 0, 0.55);
  const deg = (Math.atan2(ball.vy, ball.vx) * 180) / Math.PI;
  assert.ok(deg >= 0.65 && deg <= 0.79, `squirt ${deg.toFixed(3)}° should be in 0.65–0.79°`);
});

function depaHalfBall(force, tips, { fraction = 0.54, cut = "left", stroke = 0.55 } = {}) {
  const balls = breakBalls("right", "white");
  const base = Math.atan2(balls.red.y - balls.white.y, balls.red.x - balls.white.x);
  const spinX = -Math.abs(tips) * TIP;
  // Compensate cue squirt (matching the UI Touch Point aim) so the cut hits at `fraction`.
  const aim = aimForSlice(balls, "white", base, fraction, cut) + spinX * 0.072;
  // Outside / running english for a left cut is tip-left (negative spinX).
  const shot = simulateShot({
    balls,
    cue: "white",
    angle: aim,
    force,
    spinX,
    spinY: 0,
    stroke,
  });
  const cushions = shot.events.filter((event) => event.type === "cushion" && event.id === "white");
  const hit = cushions[0];
  const ballHit = shot.events.find((event) => event.type === "ball");
  assert.ok(ballHit, "depa should contact the red ball first");
  assert.ok(hit, "cue ball should reach a cushion after the cut");
  const shortDiamond = hit.rail === "right" || hit.rail === "left"
    ? hit.y / (TABLE.h / 4)
    : hit.x / (TABLE.w / 8);
  return {
    rail: hit.rail,
    diamond: hit.x / (TABLE.w / 8),
    shortDiamond,
    second: cushions[1] || null,
    secondDiamond: cushions[1] ? cushions[1].x / (TABLE.w / 8) : null,
    aim,
    balls,
  };
}

test("a slow ball with spin does not U-turn, spiral, or S-wave", () => {
  const ball = makeBall("white", 0.35, 0.71);
  strikeCue(ball, 0, cueSpeed(0.12), 4 * TIP, 0, 0.55);
  const startHeading = Math.atan2(ball.vy, ball.vx);
  const start = { x: ball.x, y: ball.y };
  const result = simulate([ball], "white", 1 / 240);
  assert.equal(
    result.events.filter((event) => event.type === "cushion").length,
    0,
    "slow spin shot should stay on the cloth",
  );
  let lastMoving = result.frames[0][0];
  let maxHeading = 0;
  let lateralSign = 0;
  let lateralFlips = 0;
  const hx = Math.cos(startHeading);
  const hy = Math.sin(startHeading);
  for (const frame of result.frames) {
    const moving = frame[0];
    const lateral = (moving.x - start.x) * -hy + (moving.y - start.y) * hx;
    if (Math.abs(lateral) > 0.004) {
      const sign = Math.sign(lateral);
      if (lateralSign && sign !== lateralSign) lateralFlips += 1;
      lateralSign = sign;
    }
    if (Math.hypot(moving.vx, moving.vy) <= 0.04) continue;
    lastMoving = moving;
    let delta = Math.atan2(moving.vy, moving.vx) - startHeading;
    while (delta > Math.PI) delta -= 2 * Math.PI;
    while (delta < -Math.PI) delta += 2 * Math.PI;
    maxHeading = Math.max(maxHeading, Math.abs(delta));
  }
  const headingDeg = (maxHeading * 180) / Math.PI;
  assert.ok(headingDeg < 2, `heading change ${headingDeg.toFixed(3)}° should stay about 0°`);
  assert.ok(lateralFlips === 0, `slow spin path flipped sideways ${lateralFlips} times`);
  assert.ok(Math.hypot(lastMoving.vx, lastMoving.vy) < 0.05, "ball should finish nearly stopped");
});

test("System 50 at 40° does not collapse on the 4th cushion", () => {
  const diamond = PHYS.length / 8;
  const aimX = PHYS.length - 3 * diamond;
  const aimY = PHYS.width;
  const span = Math.hypot(aimX, aimY);
  const start = { x: (aimX / span) * 0.58, y: (aimY / span) * 0.58 };
  const ball = makeBall("white", start.x, start.y);
  strikeCue(ball, (40 * Math.PI) / 180, 3.6, 0, 0.2, 0.55);
  const result = simulate([ball], "white", 1 / 120);
  const hits = result.events.filter((event) => event.type === "cushion" && event.id === "white");
  assert.ok(hits.length >= 4, `System 50 at 40° reached ${hits.length} cushions`);
  const fourth = hits[3];
  const index = Math.min(result.frames.length - 1, Math.round(fourth.time * 120) + 2);
  const after = result.frames[index][0];
  const speed = Math.hypot(after.vx, after.vy);
  assert.ok(speed > 0.12, `speed after the 4th cushion ${speed.toFixed(3)} should stay alive`);
  assert.notEqual(hits[4]?.rail, fourth.rail, "the 4th cushion should not fold straight back into itself");
});

test("depa 0.54 +1.5 running english lands in diamond 7.4–7.55", () => {
  const soft = depaHalfBall(0.5, 1.5, { fraction: 0.54 });
  // Face 0.54, +1.5 tips, 50% match power (~2.91 m/s) hits the top rail first in 7.4–7.55.
  assert.equal(soft.rail, "top", `50% should hit the top rail first, got ${soft.rail}`);
  assert.ok(
    soft.diamond >= 7.4 && soft.diamond <= 7.55,
    `break landed at ${soft.diamond.toFixed(2)}; expected top diamond 7.4–7.55`,
  );
  assert.equal(soft.second?.rail, "right", `second cushion should be the right rail, got ${soft.second?.rail}`);
});

test("straight-in rail rebound angle rises monotonically without a slip-stick cliff", () => {
  const angles = [];
  for (const tips of [0, 0.5, 1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4]) {
    const ball = makeBall("white", PHYS.length * 0.5, PHYS.width * 0.4);
    strikeCue(ball, Math.PI / 2, 4.0, tips * TIP, 0, 0.55);
    const result = simulate([ball], "white", 1 / 240);
    const hit = result.events.find((e) => e.type === "cushion" && e.id === "white");
    assert.equal(hit?.rail, "top");
    const idx = Math.min(result.frames.length - 1, Math.round(hit.time * 240) + 1);
    const f = result.frames[idx][0];
    angles.push((Math.atan2(f.vx, -f.vy) * 180) / Math.PI);
  }
  for (let i = 1; i < angles.length; i++) {
    assert.ok(
      angles[i] >= angles[i - 1] - 0.1,
      `rebound angle dropped unexpectedly at step ${i}: ${angles[i - 1].toFixed(2)}° → ${angles[i].toFixed(2)}°`,
    );
  }
});

test("reverse english checks progressively from 0 to 4 tips at -20° and -30°", () => {
  for (const inDeg of [20, 30]) {
    const outs = [0, 1, 2, 3, 4].map((tips) => {
      const ball = makeBall("white", 6 * DIAMOND, 1.0 * DIAMOND);
      strikeCue(ball, ((90 + inDeg) * Math.PI) / 180, 2.8, tips * TIP, 0, 0.55);
      const result = simulate([ball], "white", 1 / 240);
      const hit = result.events.find((e) => e.type === "cushion" && e.id === "white");
      assert.equal(hit?.rail, "top");
      const idx = Math.min(result.frames.length - 1, Math.round(hit.time * 240) + 1);
      const f = result.frames[idx][0];
      return (Math.atan2(f.vx, -f.vy) * 180) / Math.PI;
    });
    for (let i = 1; i < outs.length; i++) {
      assert.ok(
        outs[i] - outs[i - 1] >= 2.5,
        `reverse english at -${inDeg}° plateaued from ${i - 1}t to ${i}t: ${outs[i - 1].toFixed(1)}° → ${outs[i].toFixed(1)}°`,
      );
    }
  }
});

test("center-height strike has no instant-roll speed cliff between 0 and 0.4 tips", () => {
  const speeds = [0, -0.03, -0.05, -TIP].map((sx) => {
    const ball = makeBall("white", 0.25, 0.71);
    strikeCue(ball, 0, 3.2, sx, 0, 0.55);
    const res = simulate([ball], "white", 1 / 240);
    const f = res.frames[Math.min(res.frames.length - 1, Math.round(0.45 * 240))][0];
    return Math.hypot(f.vx, f.vy);
  });
  for (let i = 1; i < speeds.length; i++) {
    assert.ok(
      Math.abs(speeds[i] - speeds[0]) < 0.08,
      `speed jumped unexpectedly at index ${i}: ${speeds[0].toFixed(3)} → ${speeds[i].toFixed(3)} m/s`,
    );
  }
});

test("cueSpeed follows a smooth near-linear pro 3-cushion scale", () => {
  const v15 = cueSpeed(0.15);
  const v50 = cueSpeed(0.5);
  const v65 = cueSpeed(0.65);
  const v75 = cueSpeed(0.75);
  const v100 = cueSpeed(1);
  assert.ok(v15 >= 0.8 && v15 <= 1.05, `15% speed ${v15.toFixed(2)} should be a soft lag`);
  assert.ok(v50 >= 2.75 && v50 <= 3.1, `50% speed ${v50.toFixed(2)} should be a match stroke`);
  assert.ok(v65 >= 3.65 && v65 <= 4.0, `65% speed ${v65.toFixed(2)} should be a firm 3-cushion shot`);
  assert.ok(v75 / v65 < 1.18, `65%→75% speed jump ${((v75 / v65 - 1) * 100).toFixed(1)}% should stay smooth`);
  assert.equal(v100, 6.0);
});
