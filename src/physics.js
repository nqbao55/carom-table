import {
  PHYS,
  makeBall,
  simulate,
  strikeCue,
} from "./engine.js";

export const TABLE = {
  w: 2840,
  h: 1420,
  r: 30.75,
  lengthM: 2.84,
  widthM: 1.42,
  ballMm: 61.5,
};

const BALL_IDS = ["white", "yellow", "red"];

export function spots() {
  return {
    head: { x: TABLE.w * 0.25, y: TABLE.h * 0.5 },
    center: { x: TABLE.w * 0.5, y: TABLE.h * 0.5 },
    foot: { x: TABLE.w * 0.75, y: TABLE.h * 0.5 },
  };
}

export function firstObjectAlongAim(balls, cueId, aim) {
  const cue = balls[cueId];
  const dx = Math.cos(aim);
  const dy = Math.sin(aim);
  let best = Infinity;
  let hit = null;
  for (const id of BALL_IDS) {
    if (id === cueId) continue;
    const b = balls[id];
    const fx = cue.x - b.x;
    const fy = cue.y - b.y;
    const proj = fx * dx + fy * dy;
    const disc = proj * proj - (fx * fx + fy * fy - (TABLE.r * 2) ** 2);
    if (disc < 0) continue;
    const t = -proj - Math.sqrt(disc);
    if (t > 1 && t < best) {
      best = t;
      hit = { id, ball: b, ghost: { x: cue.x + dx * t, y: cue.y + dy * t } };
    }
  }
  return hit;
}

export function touchTarget(balls, cueId, aim) {
  const aimed = firstObjectAlongAim(balls, cueId, aim);
  if (aimed) return aimed;
  const cue = balls[cueId];
  let best = null;
  let bestD = Infinity;
  for (const id of BALL_IDS) {
    if (id === cueId) continue;
    const d = Math.hypot(balls[id].x - cue.x, balls[id].y - cue.y);
    if (d < bestD) {
      bestD = d;
      best = { id, ball: balls[id] };
    }
  }
  return best;
}

export function touchSideFromAim(balls, cueId, aim) {
  const hit = touchTarget(balls, cueId, aim);
  if (!hit) return "left";
  const cue = balls[cueId];
  const ux = hit.ball.x - cue.x;
  const uy = hit.ball.y - cue.y;
  const cross = ux * Math.sin(aim) - uy * Math.cos(aim);
  // Screen y grows downward. A negative cross is the shooter's left.
  return cross > 1e-6 ? "right" : "left";
}

export function touchFraction(balls, cueId, aim) {
  const hit = touchTarget(balls, cueId, aim);
  if (!hit) return null;
  const cue = balls[cueId];
  const lx = hit.ball.x - cue.x;
  const ly = hit.ball.y - cue.y;
  const dist = Math.hypot(lx, ly) || 1;
  const cross = lx * Math.sin(aim) - ly * Math.cos(aim);
  const frac = Math.max(0, Math.min(1, 1 - Math.abs(cross) / (TABLE.r * 2)));
  return {
    fraction: frac,
    percent: Math.round(frac * 100),
    objectId: hit.id,
    dist,
    side: cross > 1e-6 ? "right" : "left",
  };
}

export function aimForSlice(balls, cueId, aim, fraction, side = "left") {
  const hit = touchTarget(balls, cueId, aim);
  if (!hit) return aim;
  const cue = balls[cueId];
  const obj = hit.ball;
  const f = Math.max(0.0001, Math.min(1, fraction));
  const dx = obj.x - cue.x;
  const dy = obj.y - cue.y;
  const dist = Math.hypot(dx, dy) || 1;
  const baseAngle = Math.atan2(dy, dx);
  const h = 2 * TABLE.r * (1 - f);
  const alpha = Math.asin(Math.max(0, Math.min(0.9999, h / dist)));
  // Shooter left is baseAngle - alpha; shooter right is baseAngle + alpha.
  return side === "right" ? baseAngle + alpha : baseAngle - alpha;
}

export function breakBalls(side = "right", cue = "white") {
  const s = spots();
  const offset = side === "left" ? -182.5 : 182.5;
  const player = { x: s.head.x, y: s.head.y + offset };
  const opponent = { x: s.head.x, y: s.head.y };
  const balls = {
    white: cue === "yellow" ? opponent : player,
    yellow: cue === "yellow" ? player : opponent,
    red: { x: s.foot.x, y: s.foot.y },
  };
  return separateBalls(balls);
}

export function defaultBalls() {
  return breakBalls("right", "white");
}

export function cloneBalls(balls) {
  return {
    white: { ...balls.white },
    yellow: { ...balls.yellow },
    red: { ...balls.red },
  };
}

export function migrateBalls(balls) {
  if (!balls?.white) return defaultBalls();
  if (balls.white.x <= 220 && balls.yellow?.x <= 220 && balls.red?.x <= 220) {
    const sx = TABLE.w / 200;
    const sy = TABLE.h / 100;
    return {
      white: { x: balls.white.x * sx, y: balls.white.y * sy },
      yellow: { x: balls.yellow.x * sx, y: balls.yellow.y * sy },
      red: { x: balls.red.x * sx, y: balls.red.y * sy },
    };
  }
  return cloneBalls(balls);
}

function clampBall(p) {
  const m = TABLE.r;
  return {
    x: Math.min(TABLE.w - m, Math.max(m, p.x)),
    y: Math.min(TABLE.h - m, Math.max(m, p.y)),
  };
}

export function separateBalls(balls) {
  const next = cloneBalls(balls);
  for (let k = 0; k < 10; k++) {
    for (let i = 0; i < BALL_IDS.length; i++) {
      for (let j = i + 1; j < BALL_IDS.length; j++) {
        const a = next[BALL_IDS[i]];
        const b = next[BALL_IDS[j]];
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        let d = Math.hypot(dx, dy) || 0.0001;
        const min = TABLE.r * 2 + 0.2;
        if (d < min) {
          const push = (min - d) / 2;
          dx /= d;
          dy /= d;
          a.x -= dx * push;
          a.y -= dy * push;
          b.x += dx * push;
          b.y += dy * push;
        }
      }
    }
    for (const id of BALL_IDS) next[id] = clampBall(next[id]);
  }
  return next;
}

function toEngine(balls) {
  return BALL_IDS.map((id) => makeBall(id, balls[id].x / 1000, (TABLE.h - balls[id].y) / 1000));
}

function toUiBall(b) {
  return {
    id: b.id,
    x: b.x * 1000,
    y: TABLE.h - b.y * 1000,
    vx: b.vx,
    vy: -b.vy,
    wx: b.wx,
    wy: b.wy,
    wz: b.wz,
    qx: b.qx,
    qy: b.qy,
    qz: b.qz,
    qw: b.qw,
    rot: Math.atan2(2 * (b.qw * b.qz + b.qx * b.qy), 1 - 2 * (b.qy * b.qy + b.qz * b.qz)),
  };
}

function pathLength(points) {
  let len = 0;
  for (let i = 1; i < points.length; i++) {
    len += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
  }
  return len;
}

function simplifyPath(points) {
  if (points.length < 3) return points;
  const out = [points[0]];
  for (let i = 1; i < points.length - 1; i++) {
    const a = out[out.length - 1];
    const b = points[i];
    const c = points[i + 1];
    const abx = b.x - a.x;
    const aby = b.y - a.y;
    const bcx = c.x - b.x;
    const bcy = c.y - b.y;
    const ab = Math.hypot(abx, aby) || 0.0001;
    const bc = Math.hypot(bcx, bcy) || 0.0001;
    const cross = Math.abs(abx * bcy - aby * bcx) / (ab * bc);
    const turn = abx * bcx + aby * bcy < 0;
    if (cross > 0.035 || turn || ab > 90) out.push(b);
  }
  out.push(points[points.length - 1]);
  return out;
}

function pathsFromFrames(frames) {
  const paths = { white: [], yellow: [], red: [] };
  for (const frame of frames) {
    for (const b of frame) paths[b.id].push({ x: b.x, y: b.y });
  }
  for (const id of BALL_IDS) {
    const slim = simplifyPath(paths[id]);
    paths[id] = pathLength(slim) < 16 ? [] : slim;
  }
  return paths;
}

export const VMAX = 6.0;

export function cueSpeed(force) {
  const power = Math.max(0, Math.min(1, Number(force) || 0));
  // Near-linear speed scale matching pro 3-cushion apps (15% ~0.9 m/s lag,
  // 50% ~2.9 m/s match stroke, 65% ~3.8 m/s firm, 100% 6.0 m/s max).
  return 0.2 + (VMAX - 0.2) * power ** 1.1;
}

function clampSpin(spinX, spinY) {
  let x = spinX || 0;
  let y = spinY || 0;
  const mag = Math.hypot(x, y);
  if (mag > 0.5) {
    x *= 0.5 / mag;
    y *= 0.5 / mag;
  }
  return { x, y };
}

export function simulateShot({
  balls,
  cue,
  angle,
  force,
  spinX,
  spinY,
  stroke = 0.5,
  recordEvery = 1,
  preview = false,
}) {
  const state = toEngine(balls);
  const cueBall = state.find((b) => b.id === cue);
  const tip = clampSpin(spinX, spinY);
  // UI angles are y-down; the engine is y-up.
  strikeCue(cueBall, -angle, cueSpeed(force), tip.x, tip.y, stroke);
  const recordDt = preview ? 1 / 40 : 1 / 120;
  const raw = simulate(state, cue, recordDt);
  const frames = raw.frames.map((frame) => frame.map(toUiBall));
  const cushionHits = raw.cushionHits.map((hit) => ({
    n: hit.n,
    rail: hit.rail,
    x: hit.x * 1000,
    y: TABLE.h - hit.y * 1000,
  }));
  const events = raw.events.map((event) => ({
    ...event,
    speed: event.speed * 1000,
    x: event.x == null ? event.x : event.x * 1000,
    y: event.y == null ? event.y : TABLE.h - event.y * 1000,
  }));
  const firstCueCushion = raw.events.find((event) => event.type === "cushion" && event.id === cue);
  const previewEnd = firstCueCushion ? Math.max(2, Math.ceil(firstCueCushion.time / recordDt) + 1) : frames.length;
  const drawn = preview ? frames.slice(0, previewEnd) : frames;
  return {
    frames,
    events,
    paths: pathsFromFrames(drawn),
    previewPaths: pathsFromFrames(frames.slice(0, previewEnd)),
    cushions: raw.cushions,
    cushionHits,
    hitObjects: raw.hitObjects,
    firstObject: raw.firstObject,
    secondObject: raw.secondObject,
    firstObjectWasRed: raw.firstObject === "red",
    cushionsBeforeFirst: raw.cushionsBeforeFirst,
    cushionsBeforeSecond: raw.cushionsBeforeSecond,
    valid: raw.valid,
    recordEvery,
    recordDt,
    endBalls: Object.fromEntries(
      BALL_IDS.map((id) => {
        const end = toUiBall(raw.endBalls[id]);
        return [id, end];
      }),
    ),
  };
}

export function previewShot(opts) {
  return simulateShot({ ...opts, preview: true });
}

export function diamondPoints() {
  const pts = [];
  for (let i = 0; i <= 8; i++) {
    pts.push({ id: `t${i}`, x: (TABLE.w * i) / 8, y: 0, rail: "top" });
    pts.push({ id: `b${i}`, x: (TABLE.w * i) / 8, y: TABLE.h, rail: "bottom" });
  }
  for (let j = 0; j <= 4; j++) {
    pts.push({ id: `l${j}`, x: 0, y: (TABLE.h * j) / 4, rail: "left" });
    pts.push({ id: `r${j}`, x: TABLE.w, y: (TABLE.h * j) / 4, rail: "right" });
  }
  return pts;
}

export function numberingFor(mode) {
  const values = {};
  if (mode === "off") return values;
  if (mode === "equal") {
    for (let i = 0; i <= 8; i++) {
      values[`t${i}`] = i;
      values[`b${i}`] = i;
    }
    for (let j = 0; j <= 4; j++) {
      values[`l${j}`] = j;
      values[`r${j}`] = j;
    }
    return values;
  }
  if (mode === "plus") {
    for (let i = 0; i <= 8; i++) {
      values[`t${i}`] = i * 10;
      values[`b${i}`] = (8 - i) * 10;
    }
    for (let j = 0; j <= 4; j++) {
      values[`l${j}`] = j * 10;
      values[`r${j}`] = j * 10;
    }
    return values;
  }
  const left = [10, 15, 20, 25, 30, 35, 40, 45, 50];
  for (let i = 0; i <= 8; i++) {
    values[`b${i}`] = left[i];
    values[`t${i}`] = 60 + i * 5;
  }
  values.l0 = 10;
  values.l1 = 20;
  values.l2 = 30;
  values.l3 = 40;
  values.l4 = 50;
  values.r0 = 10;
  values.r1 = 20;
  values.r2 = 30;
  values.r3 = 40;
  values.r4 = 50;
  return values;
}

export { PHYS };
