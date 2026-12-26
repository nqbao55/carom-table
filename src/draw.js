import { TABLE, diamondPoints, spots } from "./physics.js";
import { CLOTHS, RAILS, defaultLook, normalizeLook } from "./look.js";

const BALL_STYLES = {
  procup: {
    pattern: "spots",
    base: { white: "#f7f4eb", yellow: "#f3bf14", red: "#d81828" },
    mark: { white: "#d81828", yellow: "#d81828", red: "#ffffff" },
  },
  pbaRed: {
    pattern: "helix",
    base: { white: "#f5f3ec", yellow: "#eb9f10", red: "#bd1426" },
    mark: { white: "#b91c2c", yellow: "#b91c2c", red: "#f8fafc" },
  },
  pbaBlue: {
    pattern: "helix",
    base: { white: "#f0f4f8", yellow: "#e29e12", red: "#1f4280" },
    mark: { white: "#234b8e", yellow: "#234b8e", red: "#f8fafc" },
  },
};

function ballSetFor(style) {
  return BALL_STYLES[style] || BALL_STYLES.procup;
}

/** Normalize table view rotation. Accepts 0/90/180/270 or legacy boolean (true→90). */
export function normalizeRotation(rotation = 0) {
  if (rotation === true) return 90;
  if (rotation === false || rotation == null || rotation === "") return 0;
  const n = ((Math.round(Number(rotation) / 90) * 90) % 360 + 360) % 360;
  return n === 0 || n === 90 || n === 180 || n === 270 ? n : 0;
}

export function isVerticalRotation(rotation = 0) {
  const r = normalizeRotation(rotation);
  return r === 90 || r === 270;
}

export function toDisplay(x, y, rotation = 0) {
  const r = normalizeRotation(rotation);
  if (r === 90) return { x: TABLE.h - y, y: x };
  if (r === 180) return { x: TABLE.w - x, y: TABLE.h - y };
  if (r === 270) return { x: y, y: TABLE.w - x };
  return { x, y };
}

export function fromDisplay(x, y, rotation = 0) {
  const r = normalizeRotation(rotation);
  if (r === 90) return { x: y, y: TABLE.h - x };
  if (r === 180) return { x: TABLE.w - x, y: TABLE.h - y };
  if (r === 270) return { x: TABLE.w - y, y: x };
  return { x, y };
}

export function displayAim(aim, rotation = 0) {
  return aim + (normalizeRotation(rotation) * Math.PI) / 180;
}

function viewSize(rotation = 0) {
  return isVerticalRotation(rotation) ? { w: TABLE.h, h: TABLE.w } : { w: TABLE.w, h: TABLE.h };
}

function mapPoint(m, x, y) {
  const d = toDisplay(x, y, m.rotation);
  return { x: m.x + d.x * m.scale, y: m.y + d.y * m.scale };
}

function displayRail(rail, rotation = 0) {
  const r = normalizeRotation(rotation);
  if (r === 0) return rail;
  if (r === 90) return { top: "right", right: "bottom", bottom: "left", left: "top" }[rail];
  if (r === 180) return { top: "bottom", right: "left", bottom: "top", left: "right" }[rail];
  return { top: "left", right: "top", bottom: "right", left: "bottom" }[rail];
}

function rotateOffset(ox, oy, rotation = 0) {
  const r = normalizeRotation(rotation);
  if (r === 90) return { x: -oy, y: ox };
  if (r === 180) return { x: -ox, y: -oy };
  if (r === 270) return { x: oy, y: -ox };
  return { x: ox, y: oy };
}

// Rail frame and cushion nose are fixed world widths. One scale maps both
// axes, so long and short rails stay the same thickness in millimetres and pixels.
export const RAIL_MM = 112;
export const CUSHION_MM = 34;
const RAIL_MIN_PX = 28;
const MOBILE_RAIL_MIN_PX = 16;

export function cushionNose(rail) {
  return rail * (CUSHION_MM / (RAIL_MM + CUSHION_MM));
}

export function markerInset(m) {
  return (m.nose + m.rail) / 2;
}

const SHADOW_PAD = 28;
const MOBILE_SHADOW_PAD = 6;

function isCompactViewport() {
  if (typeof window === "undefined") return false;
  const coarse = window.matchMedia("(pointer: coarse)").matches;
  const minSide = Math.min(window.innerWidth, window.innerHeight);
  return (coarse && minSide <= 768) || minSide <= 560;
}

function shadowPadCss() {
  return isCompactViewport() ? MOBILE_SHADOW_PAD : SHADOW_PAD;
}

export function localPointer(el, clientX, clientY) {
  const rect = el.getBoundingClientRect();
  const forced = Boolean(el.closest?.(".is-force-landscape"));
  if (forced) {
    // Container is CSS-rotated +90deg clockwise (transform-origin: top left).
    return {
      x: clientY - rect.top,
      y: rect.right - clientX,
      w: rect.height || el.offsetWidth || 1,
      h: rect.width || el.offsetHeight || 1,
      forced: true,
    };
  }
  return {
    x: clientX - rect.left,
    y: clientY - rect.top,
    w: rect.width || el.offsetWidth || 1,
    h: rect.height || el.offsetHeight || 1,
    forced: false,
  };
}

function canvasDpr(canvas) {
  const cssW = canvas.clientWidth || canvas.offsetWidth || 0;
  if (cssW > 0) return canvas.width / cssW;
  return 1;
}

function railLayout(canvasW, canvasH, rotation = 0) {
  const view = viewSize(rotation);
  const frameMm = RAIL_MM + CUSHION_MM;
  let scale = Math.min(canvasW / (view.w + frameMm * 2), canvasH / (view.h + frameMm * 2));
  let rail = (RAIL_MM + CUSHION_MM) * scale;
  let nose = CUSHION_MM * scale;
  const minRail = isCompactViewport() ? MOBILE_RAIL_MIN_PX : RAIL_MIN_PX;
  if (rail < minRail) {
    rail = minRail;
    nose = rail * (CUSHION_MM / (RAIL_MM + CUSHION_MM));
    scale = Math.min((canvasW - rail * 2) / view.w, (canvasH - rail * 2) / view.h);
  }
  return { view, scale, rail, nose, frame: rail - nose };
}

export function fitPlayCanvasSize(availW, availH, rotation = 0) {
  const pad = shadowPadCss();
  const layout = railLayout(Math.max(80, availW - pad * 2), Math.max(80, availH - pad * 2), rotation);
  const w = layout.view.w * layout.scale + layout.rail * 2 + pad * 2;
  const h = layout.view.h * layout.scale + layout.rail * 2 + pad * 2;
  return { w, h };
}

export function tableMetrics(canvas, rotation = 0, alignTop = false) {
  const rot = normalizeRotation(rotation);
  const pad = shadowPadCss() * canvasDpr(canvas);
  const layout = railLayout(canvas.width - pad * 2, canvas.height - pad * 2, rot);
  const w = layout.view.w * layout.scale;
  const h = layout.view.h * layout.scale;
  // x/y is the inner cloth origin: physics (0,0) sits on the cushion nose.
  const x = (canvas.width - w) / 2;
  const y = alignTop ? pad + layout.rail + 12 : (canvas.height - h) / 2;
  return {
    x,
    y,
    w,
    h,
    scale: layout.scale,
    rail: layout.rail,
    nose: layout.nose,
    frame: layout.frame,
    rotation: rot,
    vertical: isVerticalRotation(rot),
    alignTop: Boolean(alignTop),
  };
}

export function toTable(canvas, clientX, clientY, rotation = 0, alignTop = false) {
  const rot = normalizeRotation(rotation);
  const pt = localPointer(canvas, clientX, clientY);
  const px = (pt.x / pt.w) * canvas.width;
  const py = (pt.y / pt.h) * canvas.height;
  const m = tableMetrics(canvas, rot, alignTop);
  const canon = fromDisplay((px - m.x) / m.scale, (py - m.y) / m.scale, rot);
  return {
    x: canon.x,
    y: canon.y,
    inside: px >= m.x - m.rail && px <= m.x + m.w + m.rail && py >= m.y - m.rail && py <= m.y + m.h + m.rail,
  };
}

function shade(hex, amt) {
  const n = hex.replace("#", "");
  const num = parseInt(n, 16);
  const r = Math.max(0, Math.min(255, (num >> 16) + amt));
  const g = Math.max(0, Math.min(255, ((num >> 8) & 255) + amt));
  const b = Math.max(0, Math.min(255, (num & 255) + amt));
  return `rgb(${r},${g},${b})`;
}

function rotateByQuat(b, vx, vy, vz) {
  const qx = b.qx || 0;
  const qy = b.qy || 0;
  const qz = b.qz || 0;
  const qw = b.qw == null ? 1 : b.qw;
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

// Precomputed local-space Helix Pro PBA swoosh arcs (2 opposing curved bands on unit sphere)
// so spinning/rolling clearly sweeps curved ribbons around the ball from any viewing angle.
function buildHelixArcs() {
  const arcs = [];
  const steps = 16;
  const arcHalfRad = (52 * Math.PI) / 180;
  // Two opposing slanted ribbon bands similar to the official Helix Pro PBA pattern.
  const bands = [
    { nx: 0.25, ny: 0.72, nz: 0.65, phase: 0.2 },
    { nx: -0.25, ny: -0.72, nz: -0.65, phase: 0.2 + Math.PI },
  ];
  for (const band of bands) {
    const nLen = Math.hypot(band.nx, band.ny, band.nz) || 1;
    const nx = band.nx / nLen;
    const ny = band.ny / nLen;
    const nz = band.nz / nLen;
    // Build orthonormal basis (u, v) spanning the band plane perpendicular to normal n.
    const refX = Math.abs(nx) < 0.8 ? 1 : 0;
    const refY = Math.abs(nx) < 0.8 ? 0 : 1;
    let ux = ny * 0 - nz * refY;
    let uy = nz * refX - nx * 0;
    let uz = nx * refY - ny * refX;
    const uLen = Math.hypot(ux, uy, uz) || 1;
    ux /= uLen; uy /= uLen; uz /= uLen;
    const vx = ny * uz - nz * uy;
    const vy = nz * ux - nx * uz;
    const vz = nx * uy - ny * ux;
    // Offset slightly off the great circle to sit like a curved Helix swoosh near the shoulder.
    const lat = (24 * Math.PI) / 180;
    const cl = Math.cos(lat);
    const sl = Math.sin(lat);
    const pts = [];
    for (let i = 0; i <= steps; i++) {
      const th = band.phase + ((i / steps) * 2 - 1) * arcHalfRad;
      const ct = Math.cos(th);
      const st = Math.sin(th);
      pts.push([
        sl * nx + cl * (ct * ux + st * vx),
        sl * ny + cl * (ct * uy + st * vy),
        sl * nz + cl * (ct * uz + st * vz),
      ]);
    }
    arcs.push(pts);
  }
  return arcs;
}

const HELIX_ARCS = buildHelixArcs();

function drawHelixBands(ctx, x, y, r, mark, ball, rotation) {
  ctx.save();
  ctx.strokeStyle = mark;
  ctx.lineWidth = Math.max(1.8, r * 0.24);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.globalAlpha = 0.94;
  for (const arc of HELIX_ARCS) {
    let open = false;
    ctx.beginPath();
    for (const local of arc) {
      const p = rotateByQuat(ball || {}, local[0], local[1], local[2]);
      if (p.z < -0.06) {
        if (open) {
          ctx.stroke();
          ctx.beginPath();
          open = false;
        }
        continue;
      }
      const spun = rotateOffset(p.x * r, -p.y * r, rotation);
      const px = x + spun.x;
      const py = y + spun.y;
      if (!open) {
        ctx.moveTo(px, py);
        open = true;
      } else {
        ctx.lineTo(px, py);
      }
    }
    if (open) ctx.stroke();
  }
  ctx.restore();
}

function drawBall(ctx, x, y, r, color, ball, cue = false, rotation = 0, ballId = "white", ballStyle = "procup", clothColor = "#1557d0") {
  const set = ballSetFor(ballStyle);
  const mark = set.mark[ballId] || null;
  ctx.save();
  const dir = ctx.createRadialGradient(x + r * 0.28, y + r * 0.46, r * 0.08, x + r * 0.22, y + r * 0.4, r * 1.35);
  dir.addColorStop(0, "rgba(0,0,0,0.28)");
  dir.addColorStop(1, "rgba(0,0,0,0)");
  ctx.beginPath();
  ctx.ellipse(x + r * 0.22, y + r * 0.42, r * 1.18, r * 0.7, 0.18, 0, Math.PI * 2);
  ctx.fillStyle = dir;
  ctx.fill();

  const contact = ctx.createRadialGradient(x, y + r * 0.18, r * 0.05, x, y + r * 0.22, r * 0.92);
  contact.addColorStop(0, "rgba(0,0,0,0.42)");
  contact.addColorStop(1, "rgba(0,0,0,0)");
  ctx.beginPath();
  ctx.ellipse(x, y + r * 0.2, r * 0.86, r * 0.5, 0, 0, Math.PI * 2);
  ctx.fillStyle = contact;
  ctx.fill();

  const g = ctx.createRadialGradient(x - r * 0.38, y - r * 0.42, r * 0.04, x + r * 0.08, y + r * 0.12, r * 1.05);
  g.addColorStop(0, "#ffffff");
  g.addColorStop(0.16, color);
  g.addColorStop(0.62, color);
  g.addColorStop(1, shade(color, -78));
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = g;
  ctx.fill();

  if (mark) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, r * 0.995, 0, Math.PI * 2);
    ctx.clip();
    if (set.pattern === "helix") {
      drawHelixBands(ctx, x, y, r, mark, ball, rotation);
    } else {
      // Real Aramith Pro-Cup dot ratio (~13–14% of ball diameter).
      const capSin = 0.135;
      const capAlpha = Math.asin(capSin);
      const spotsOnBall = [
        [1, 0, 0],
        [-1, 0, 0],
        [0, 1, 0],
        [0, -1, 0],
        [0, 0, 1],
        [0, 0, -1],
      ];
      for (const local of spotsOnBall) {
        const p = rotateByQuat(ball || {}, local[0], local[1], local[2]);
        if (p.z <= -capSin) continue;
        const phi = Math.acos(Math.max(-1, Math.min(1, p.z)));
        const dIn = Math.sin(phi - capAlpha);
        const dOut = Math.sin(Math.min(Math.PI / 2, phi + capAlpha));
        const dMid = 0.5 * (dIn + dOut) * r;
        const minor = Math.max(0.45, 0.5 * (dOut - dIn) * r);
        const major =
          p.z >= 0
            ? capSin * r
            : Math.max(0.45, Math.sqrt(Math.max(0, capSin * capSin - p.z * p.z)) * r);
        const spun = rotateOffset(p.x, -p.y, rotation);
        const dist = Math.hypot(spun.x, spun.y);
        const ux = dist > 1e-5 ? spun.x / dist : 1;
        const uy = dist > 1e-5 ? spun.y / dist : 0;
        const px = x + ux * dMid;
        const py = y + uy * dMid;
        const tilt = dist > 1e-5 ? Math.atan2(uy, ux) + Math.PI / 2 : 0;
        const edgeT = p.z > 0.12 ? 1 : Math.max(0, (p.z + capSin) / (0.12 + capSin));
        ctx.beginPath();
        ctx.ellipse(px, py, major, minor, tilt, 0, Math.PI * 2);
        ctx.fillStyle = mark;
        ctx.globalAlpha = 0.78 + 0.2 * edgeT;
        ctx.fill();
        ctx.globalAlpha = 1;
      }
    }
    ctx.restore();
  }

  const spec = ctx.createRadialGradient(x - r * 0.32, y - r * 0.36, r * 0.02, x - r * 0.28, y - r * 0.32, r * 0.28);
  spec.addColorStop(0, "rgba(255,255,255,0.92)");
  spec.addColorStop(0.45, "rgba(255,255,255,0.28)");
  spec.addColorStop(1, "rgba(255,255,255,0)");
  ctx.beginPath();
  ctx.arc(x - r * 0.3, y - r * 0.34, r * 0.26, 0, Math.PI * 2);
  ctx.fillStyle = spec;
  ctx.fill();

  ctx.beginPath();
  ctx.arc(x, y, r - 0.5, 0, Math.PI * 2);
  ctx.lineWidth = Math.max(0.8, r * 0.05);
  ctx.strokeStyle = ballStyle === "pbaBlue" && ballId === "red" ? "rgba(226,232,240,0.45)" : clothColor;
  ctx.globalAlpha = ballStyle === "pbaBlue" && ballId === "red" ? 0.55 : 0.28;
  ctx.stroke();
  ctx.globalAlpha = 1;
  ctx.restore();
}

function strokePath(ctx, m, points, color, width, dashed = false) {
  if (!points || points.length < 2) return;
  ctx.beginPath();
  points.forEach((p, i) => {
    const mapped = mapPoint(m, p.x, p.y);
    const x = mapped.x;
    const y = mapped.y;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.setLineDash(dashed ? [7, 6] : []);
  ctx.stroke();
  ctx.setLineDash([]);
}

function drawPreviewPaths(ctx, m, paths, cue, showObjectRay) {
  if (!paths) return;
  strokePath(ctx, m, paths[cue], "#ffffff", 2, false);
  if (!showObjectRay) return;
  if (cue !== "yellow") strokePath(ctx, m, paths.yellow, "#f0c419", 1.8, true);
  if (cue !== "red") strokePath(ctx, m, paths.red, "#e23b2f", 1.8, true);
  if (cue === "yellow") strokePath(ctx, m, paths.white, "#ffffff", 1.8, true);
  if (cue === "red") strokePath(ctx, m, paths.white, "#ffffff", 1.8, true);
}

function strokeTrail(ctx, m, points, color) {
  if (!points || points.length < 2) return;
  ctx.save();
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.beginPath();
  points.forEach((p, i) => {
    const mapped = mapPoint(m, p.x, p.y);
    if (i === 0) ctx.moveTo(mapped.x, mapped.y);
    else ctx.lineTo(mapped.x, mapped.y);
  });
  ctx.strokeStyle = color;
  ctx.globalAlpha = 0.28;
  ctx.lineWidth = 5.2;
  ctx.shadowColor = color;
  ctx.shadowBlur = 8;
  ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.globalAlpha = 0.95;
  ctx.lineWidth = 1.8;
  ctx.stroke();
  ctx.restore();
}

function drawActiveTrails(ctx, m, paths, cue) {
  if (!paths) return;
  const id = cue === "yellow" ? "yellow" : "white";
  strokeTrail(ctx, m, paths[id], id === "yellow" ? "#f0c419" : "#ffffff");
}

function ghostAndAim(ctx, m, scene) {
  const balls = scene.balls;
  const cueId = scene.cue || "white";
  const cue = balls?.[cueId];
  if (!cue || scene.aim == null) return;
  const dx = Math.cos(scene.aim);
  const dy = Math.sin(scene.aim);
  let best = 4000;
  let ghost = null;
  for (const id of ["white", "yellow", "red"]) {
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
      ghost = { x: cue.x + dx * t, y: cue.y + dy * t };
    }
  }
  if (!ghost) {
    const tx = dx > 0 ? (TABLE.w - TABLE.r - cue.x) / dx : dx < 0 ? (TABLE.r - cue.x) / dx : 4000;
    const ty = dy > 0 ? (TABLE.h - TABLE.r - cue.y) / dy : dy < 0 ? (TABLE.r - cue.y) / dy : 4000;
    const t = Math.min(tx, ty);
    ghost = { x: cue.x + dx * t, y: cue.y + dy * t, rail: true };
  }
  const start = mapPoint(m, cue.x, cue.y);
  const end = mapPoint(m, ghost.x, ghost.y);
  const x0 = start.x;
  const y0 = start.y;
  const x1 = end.x;
  const y1 = end.y;
  const aimLen = Math.hypot(ghost.x - cue.x, ghost.y - cue.y) || 1;
  const shortAim = Math.min(aimLen, 220);
  const short = mapPoint(m, cue.x + dx * shortAim, cue.y + dy * shortAim);
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(short.x, short.y);
  ctx.strokeStyle = "rgba(255,255,255,0.92)";
  ctx.lineWidth = 1.4;
  ctx.stroke();
  if (!ghost.rail) {
    ctx.beginPath();
    ctx.arc(x1, y1, TABLE.r * m.scale, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(255,255,255,0.16)";
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.9)";
    ctx.lineWidth = Math.max(1.4, TABLE.r * m.scale * 0.06);
    ctx.stroke();
    let object = null;
    let bestObj = 1e9;
    for (const id of ["white", "yellow", "red"]) {
      if (id === cueId) continue;
      const b = balls[id];
      const d = Math.hypot(b.x - ghost.x, b.y - ghost.y);
      if (d < bestObj) {
        bestObj = d;
        object = b;
      }
    }
    if (object && scene.showObjectRay) {
      const tx = object.x - ghost.x;
      const ty = object.y - ghost.y;
      const len = Math.hypot(tx, ty) || 1;
      const short = 90;
      const obj = mapPoint(m, object.x, object.y);
      const tip = mapPoint(m, object.x + (tx / len) * short, object.y + (ty / len) * short);
      ctx.beginPath();
      ctx.moveTo(obj.x, obj.y);
      ctx.lineTo(tip.x, tip.y);
      ctx.strokeStyle = "rgba(255,255,255,0.7)";
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }
  }
}

export const CUE_LENGTH_MM = 1200;

export function followThroughRadii(stroke) {
  const s = Math.max(0, Math.min(1, Number(stroke) || 0));
  if (s <= 0.2) return 0.6;
  if (s <= 0.5) return 0.6 + ((s - 0.2) / 0.3) * (3 - 0.6);
  if (s <= 0.85) return 3 + ((s - 0.5) / 0.35) * (5.5 - 3);
  return 5.5 + ((s - 0.85) / 0.15) * (6 - 5.5);
}

function cueWidth(mm, scale) {
  return Math.max(1.15, mm * scale);
}

function fillTaper(ctx, x0, y0, x1, y1, w0, w1, fill) {
  const ang = Math.atan2(y1 - y0, x1 - x0);
  const nx = -Math.sin(ang);
  const ny = Math.cos(ang);
  ctx.beginPath();
  ctx.moveTo(x0 + nx * w0, y0 + ny * w0);
  ctx.lineTo(x1 + nx * w1, y1 + ny * w1);
  ctx.lineTo(x1 - nx * w1, y1 - ny * w1);
  ctx.lineTo(x0 - nx * w0, y0 - ny * w0);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
}

function drawCueStick(ctx, m, scene) {
  const cueBall = scene.cueOrigin || (scene.liveBalls || scene.balls)?.[scene.cue || "white"];
  if (!cueBall || scene.aim == null) return;
  if (!scene.cueStick && scene.trails) return;
  const stick = scene.cueStick || { pull: 0, gapRadii: 0.45 };
  const mapped = mapPoint(m, cueBall.x, cueBall.y);
  const ang = displayAim(scene.aim, m.rotation) + Math.PI;
  const r = TABLE.r * m.scale;
  const followR = stick.followRadii || 0;
  const surfaceGap = stick.gapRadii != null ? stick.gapRadii : 0.45 + (stick.pull || 0) * 2.4;
  // Contact is the ball surface. Follow-through carries the tip past that point.
  const tipGap = r * (1 + surfaceGap) - followR * r;
  const tipX = mapped.x + Math.cos(ang) * tipGap;
  const tipY = mapped.y + Math.sin(ang) * tipGap;
  const ux = Math.cos(ang);
  const uy = Math.sin(ang);
  const at = (mm) => ({ x: tipX + ux * mm * m.scale, y: tipY + uy * mm * m.scale });
  const tipEnd = at(9);
  const ferruleEnd = at(32);
  const jointStart = at(640);
  const jointEnd = at(656);
  const bumperStart = at(CUE_LENGTH_MM - 18);
  const buttEnd = at(CUE_LENGTH_MM);
  const tipW = cueWidth(5.4, m.scale);
  const ferruleW = cueWidth(6.3, m.scale);
  const shaftW = cueWidth(6.6, m.scale);
  const jointW = cueWidth(10.4, m.scale);
  const buttW = cueWidth(15.6, m.scale);
  const bumperW = cueWidth(16.2, m.scale);

  ctx.save();
  ctx.globalAlpha = stick.alpha == null ? 1 : stick.alpha;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";

  ctx.save();
  ctx.translate(Math.max(2, 3.2 * m.scale), Math.max(3, 4.4 * m.scale));
  ctx.shadowColor = "rgba(12, 16, 14, 0.38)";
  ctx.shadowBlur = Math.max(4, 7 * m.scale);
  fillTaper(ctx, tipX, tipY, buttEnd.x, buttEnd.y, tipW, bumperW, "rgba(16, 18, 16, 0.34)");
  ctx.restore();

  fillTaper(ctx, tipX, tipY, tipEnd.x, tipEnd.y, tipW * 0.72, tipW, "#2a1b12");
  fillTaper(ctx, tipEnd.x, tipEnd.y, ferruleEnd.x, ferruleEnd.y, ferruleW, ferruleW, "#f4efe4");
  fillTaper(ctx, ferruleEnd.x, ferruleEnd.y, jointStart.x, jointStart.y, shaftW, jointW, "#e4c98a");
  fillTaper(ctx, ferruleEnd.x, ferruleEnd.y, jointStart.x, jointStart.y, shaftW * 0.28, jointW * 0.22, "rgba(255, 248, 230, 0.35)");
  fillTaper(ctx, jointStart.x, jointStart.y, jointEnd.x, jointEnd.y, jointW, jointW, "#cfc6b4");
  fillTaper(ctx, jointEnd.x, jointEnd.y, bumperStart.x, bumperStart.y, jointW, buttW, "#6b3b1d");
  fillTaper(ctx, jointEnd.x, jointEnd.y, bumperStart.x, bumperStart.y, jointW * 0.22, buttW * 0.18, "rgba(255, 214, 160, 0.16)");
  fillTaper(ctx, bumperStart.x, bumperStart.y, buttEnd.x, buttEnd.y, buttW, bumperW, "#1a120e");
  ctx.beginPath();
  ctx.arc(buttEnd.x, buttEnd.y, bumperW, 0, Math.PI * 2);
  ctx.fillStyle = "#140e0b";
  ctx.fill();
  ctx.restore();
}

function drawCushionBadges(ctx, m, hits, alpha) {
  if (!hits?.length || alpha <= 0.02) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  for (const hit of hits) {
    if (!hit?.n || hit.n > 3) continue;
    const mapped = mapPoint(m, hit.x, hit.y);
    const x = mapped.x;
    const y = mapped.y;
    ctx.beginPath();
    ctx.arc(x, y, 13, 0, Math.PI * 2);
    ctx.fillStyle = "#ffffff";
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = "#1d4ed8";
    ctx.stroke();
    ctx.fillStyle = "#123a8a";
    ctx.font = "800 12px Be Vietnam Pro, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(String(hit.n), x, y + 0.5);
  }
  ctx.restore();
}

function hexRgb(hex) {
  const n = hex.replace("#", "");
  const num = parseInt(n, 16);
  return { r: (num >> 16) & 255, g: (num >> 8) & 255, b: num & 255 };
}

function mixHex(hex, toward, t) {
  const a = hexRgb(hex);
  const b = hexRgb(toward);
  const ch = (x, y) => Math.round(x + (y - x) * t);
  return `rgb(${ch(a.r, b.r)},${ch(a.g, b.g)},${ch(a.b, b.b)})`;
}

function drawRailGrain(ctx, poly, alongX, grain) {
  ctx.save();
  ctx.beginPath();
  poly.forEach((pt, idx) => (idx ? ctx.lineTo(pt[0], pt[1]) : ctx.moveTo(pt[0], pt[1])));
  ctx.closePath();
  ctx.clip();
  const xs = poly.map((p) => p[0]);
  const ys = poly.map((p) => p[1]);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  const w = Math.max(...xs) - x;
  const h = Math.max(...ys) - y;
  const span = alongX ? h : w;
  for (let i = 0; i < span; i += 2.2) {
    const wobble = Math.sin(i * 0.37) * 1.2;
    ctx.strokeStyle = i % 7 < 2 ? grain[0] : i % 7 < 5 ? grain[2] : grain[1];
    ctx.globalAlpha = 0.5;
    ctx.lineWidth = 1.05;
    ctx.beginPath();
    if (alongX) {
      ctx.moveTo(x, y + i + wobble);
      ctx.bezierCurveTo(x + w * 0.33, y + i - wobble, x + w * 0.66, y + i + wobble * 0.6, x + w, y + i);
    } else {
      ctx.moveTo(x + i + wobble, y);
      ctx.bezierCurveTo(x + i - wobble, y + h * 0.33, x + i + wobble * 0.6, y + h * 0.66, x + i, y + h);
    }
    ctx.stroke();
  }
  ctx.restore();
}

function drawBrushedCharcoal(ctx, poly, alongX) {
  ctx.save();
  ctx.beginPath();
  poly.forEach((pt, idx) => (idx ? ctx.lineTo(pt[0], pt[1]) : ctx.moveTo(pt[0], pt[1])));
  ctx.closePath();
  ctx.clip();
  const xs = poly.map((p) => p[0]);
  const ys = poly.map((p) => p[1]);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  const w = Math.max(...xs) - x;
  const h = Math.max(...ys) - y;
  const span = alongX ? h : w;
  for (let i = 0; i < span; i += 1.6) {
    ctx.strokeStyle = i % 3 === 0 ? "rgba(255,255,255,0.07)" : "rgba(0,0,0,0.16)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    if (alongX) {
      ctx.moveTo(x, y + i);
      ctx.lineTo(x + w, y + i + Math.sin(i * 0.2) * 0.4);
    } else {
      ctx.moveTo(x + i, y);
      ctx.lineTo(x + i + Math.sin(i * 0.2) * 0.4, y + h);
    }
    ctx.stroke();
  }
  ctx.restore();
}

function fillPoly(ctx, poly, fill) {
  ctx.beginPath();
  poly.forEach((pt, idx) => (idx ? ctx.lineTo(pt[0], pt[1]) : ctx.moveTo(pt[0], pt[1])));
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
}

function drawFrame(ctx, m, look = defaultLook(), dpr = 1) {
  const rail = RAILS[look.rail] || RAILS.black;
  const cloth = CLOTHS[look.cloth] || CLOTHS.simonis;
  const nose = m.nose;
  const corner = Math.min(24 * dpr, Math.max(1, m.rail - 2 * dpr));
  const left = m.x - m.rail;
  const top = m.y - m.rail;
  const right = m.x + m.w + m.rail;
  const bottom = m.y + m.h + m.rail;

  ctx.save();
  ctx.shadowColor = "rgba(16, 22, 34, 0.34)";
  ctx.shadowBlur = 18 * dpr;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 10 * dpr;
  ctx.fillStyle = rail.outer;
  roundRect(ctx, left, top, right - left, bottom - top, corner);
  ctx.fill();
  ctx.restore();

  ctx.save();
  roundRect(ctx, left, top, right - left, bottom - top, corner);
  ctx.clip();
  ctx.fillStyle = rail.outer;
  ctx.fillRect(left, top, right - left, bottom - top);

  const faces = [
    {
      alongX: true,
      poly: [
        [m.x - m.rail, m.y - m.rail],
        [m.x + m.w + m.rail, m.y - m.rail],
        [m.x + m.w + nose, m.y - nose],
        [m.x - nose, m.y - nose],
      ],
    },
    {
      alongX: false,
      poly: [
        [m.x + m.w + m.rail, m.y - m.rail],
        [m.x + m.w + m.rail, m.y + m.h + m.rail],
        [m.x + m.w + nose, m.y + m.h + nose],
        [m.x + m.w + nose, m.y - nose],
      ],
    },
    {
      alongX: true,
      poly: [
        [m.x + m.w + m.rail, m.y + m.h + m.rail],
        [m.x - m.rail, m.y + m.h + m.rail],
        [m.x - nose, m.y + m.h + nose],
        [m.x + m.w + nose, m.y + m.h + nose],
      ],
    },
    {
      alongX: false,
      poly: [
        [m.x - m.rail, m.y + m.h + m.rail],
        [m.x - m.rail, m.y - m.rail],
        [m.x - nose, m.y - nose],
        [m.x - nose, m.y + m.h + nose],
      ],
    },
  ];
  for (const face of faces) {
    fillPoly(ctx, face.poly, rail.inner);
    if (rail.grain) drawRailGrain(ctx, face.poly, face.alongX, rail.grain);
    else if (look.rail === "black") drawBrushedCharcoal(ctx, face.poly, face.alongX);
  }

  const bevel = 1.25 * dpr;
  ctx.save();
  ctx.strokeStyle = "rgba(255,255,255,0.30)";
  ctx.lineWidth = bevel;
  roundRect(ctx, left + bevel, top + bevel, right - left - bevel * 2, bottom - top - bevel * 2, Math.max(1, corner - bevel));
  ctx.stroke();
  ctx.strokeStyle = "rgba(0,0,0,0.26)";
  ctx.lineWidth = bevel;
  ctx.beginPath();
  ctx.moveTo(left + corner, bottom - bevel);
  ctx.lineTo(right - corner, bottom - bevel);
  ctx.stroke();
  ctx.restore();

  ctx.strokeStyle = "rgba(0,0,0,0.28)";
  ctx.lineWidth = 1;
  const seams = [
    [m.x - m.rail, m.y - m.rail, m.x - nose, m.y - nose],
    [m.x + m.w + m.rail, m.y - m.rail, m.x + m.w + nose, m.y - nose],
    [m.x + m.w + m.rail, m.y + m.h + m.rail, m.x + m.w + nose, m.y + m.h + nose],
    [m.x - m.rail, m.y + m.h + m.rail, m.x - nose, m.y + m.h + nose],
  ];
  for (const [x0, y0, x1, y1] of seams) {
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
  }

  // Cloth is the physics rectangle. The bevel sits outside it, between the nose and the rail.
  const cushions = [
    [
      [m.x, m.y],
      [m.x + m.w, m.y],
      [m.x + m.w + nose, m.y - nose],
      [m.x - nose, m.y - nose],
    ],
    [
      [m.x + m.w, m.y],
      [m.x + m.w, m.y + m.h],
      [m.x + m.w + nose, m.y + m.h + nose],
      [m.x + m.w + nose, m.y - nose],
    ],
    [
      [m.x + m.w, m.y + m.h],
      [m.x, m.y + m.h],
      [m.x - nose, m.y + m.h + nose],
      [m.x + m.w + nose, m.y + m.h + nose],
    ],
    [
      [m.x, m.y + m.h],
      [m.x, m.y],
      [m.x - nose, m.y - nose],
      [m.x - nose, m.y + m.h + nose],
    ],
  ];
  const fills = cloth.cushions.map((color) => mixHex(color, cloth.cloth, 0.58));
  cushions.forEach((poly, i) => fillPoly(ctx, poly, fills[i]));
  softenCushionSeams(ctx, m, nose, cloth.cloth);

  ctx.save();
  ctx.beginPath();
  ctx.rect(m.x, m.y, m.w, m.h);
  ctx.clip();
  const lamp = ctx.createRadialGradient(
    m.x + m.w * 0.5,
    m.y + m.h * 0.42,
    Math.min(m.w, m.h) * 0.08,
    m.x + m.w * 0.5,
    m.y + m.h * 0.5,
    Math.max(m.w, m.h) * 0.62,
  );
  lamp.addColorStop(0, mixHex(cloth.cloth, "#ffffff", 0.22));
  lamp.addColorStop(0.55, cloth.cloth);
  lamp.addColorStop(1, mixHex(cloth.cloth, "#000000", 0.28));
  ctx.fillStyle = lamp;
  ctx.fillRect(m.x, m.y, m.w, m.h);

  const depth = Math.max(16, nose * 1.7);
  const edges = [
    [m.x, m.y, m.x, m.y + depth],
    [m.x, m.y + m.h, m.x, m.y + m.h - depth],
    [m.x, m.y, m.x + depth, m.y],
    [m.x + m.w, m.y, m.x + m.w - depth, m.y],
  ];
  for (const [x0, y0, x1, y1] of edges) {
    const shadeEdge = ctx.createLinearGradient(x0, y0, x1, y1);
    shadeEdge.addColorStop(0, "rgba(0,0,0,0.34)");
    shadeEdge.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = shadeEdge;
    ctx.fillRect(m.x, m.y, m.w, m.h);
  }
  ctx.restore();

  ctx.strokeStyle = "rgba(0,0,0,0.22)";
  ctx.lineWidth = 1;
  ctx.strokeRect(m.x - nose, m.y - nose, m.w + nose * 2, m.h + nose * 2);

  ctx.restore();
  ctx.save();
  ctx.strokeStyle = "rgba(255,255,255,0.22)";
  ctx.lineWidth = Math.max(1, dpr);
  roundRect(ctx, left + 0.5 * dpr, top + 0.5 * dpr, right - left - dpr, bottom - top - dpr, Math.max(1, corner - 0.5 * dpr));
  ctx.stroke();
  ctx.restore();
}

function softenCushionSeams(ctx, m, nose, clothColor) {
  const corners = [
    [m.x, m.y, m.x - nose, m.y - nose],
    [m.x + m.w, m.y, m.x + m.w + nose, m.y - nose],
    [m.x + m.w, m.y + m.h, m.x + m.w + nose, m.y + m.h + nose],
    [m.x, m.y + m.h, m.x - nose, m.y + m.h + nose],
  ];
  ctx.save();
  ctx.beginPath();
  ctx.rect(m.x - nose, m.y - nose, m.w + nose * 2, m.h + nose * 2);
  ctx.rect(m.x, m.y, m.w, m.h);
  ctx.clip("evenodd");
  ctx.lineCap = "round";
  for (const [x0, y0, x1, y1] of corners) {
    const seam = ctx.createLinearGradient(x0, y0, x1, y1);
    seam.addColorStop(0, mixHex(clothColor, "#ffffff", 0.08));
    seam.addColorStop(1, mixHex(clothColor, "#000000", 0.08));
    ctx.strokeStyle = seam;
    ctx.globalAlpha = 0.55;
    ctx.lineWidth = Math.max(4.5, nose * 0.62);
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
    ctx.globalAlpha = 0.28;
    ctx.lineWidth = Math.max(2.2, nose * 0.28);
    ctx.stroke();
  }
  ctx.restore();
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function drawTable(ctx, canvas, scene) {
  const rotation = normalizeRotation(scene.rotation ?? scene.vertical);
  const m = tableMetrics(canvas, rotation, Boolean(scene.alignTop));
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  const look = normalizeLook(scene.look);
  const cssW = canvas.clientWidth || canvas.width;
  const dpr = cssW > 0 ? canvas.width / cssW : 1;
  drawFrame(ctx, m, look, dpr);
  const marks = spots();
  for (const spot of [marks.head, marks.center, marks.foot]) {
    const mapped = mapPoint(m, spot.x, spot.y);
    ctx.beginPath();
    ctx.arc(mapped.x, mapped.y, 2 * dpr, 0, Math.PI * 2);
    ctx.fillStyle = "#ffffff";
    ctx.fill();
  }

  const diamonds = diamondPoints();
  for (const d of diamonds) {
    const mapped = mapPoint(m, d.x, d.y);
    const rail = displayRail(d.rail, m.rotation);
    const inset = markerInset(m);
    let px = mapped.x;
    let py = mapped.y;
    if (rail === "top") py = m.y - inset;
    if (rail === "bottom") py = m.y + m.h + inset;
    if (rail === "left") px = m.x - inset;
    if (rail === "right") px = m.x + m.w + inset;
    const railLook = RAILS[look.rail] || RAILS.black;
    ctx.beginPath();
    if (look.markers === "rhombus") {
      const along = Math.max(6.2, m.rail * 0.22);
      const across = Math.max(2.8, m.rail * 0.09);
      if (rail === "top" || rail === "bottom") {
        ctx.moveTo(px - along, py);
        ctx.lineTo(px, py - across);
        ctx.lineTo(px + along, py);
        ctx.lineTo(px, py + across);
      } else {
        ctx.moveTo(px, py - along);
        ctx.lineTo(px + across, py);
        ctx.lineTo(px, py + along);
        ctx.lineTo(px - across, py);
      }
      ctx.closePath();
      ctx.fillStyle = "#fffff0";
      ctx.fill();
      ctx.lineWidth = Math.max(1, dpr);
      ctx.strokeStyle = railLook.diamondStroke || "rgba(40, 36, 28, 0.35)";
      ctx.stroke();
    } else {
      ctx.arc(px, py, Math.max(3.4, m.rail * 0.12), 0, Math.PI * 2);
      ctx.fillStyle = railLook.diamond;
      ctx.fill();
      if (railLook.diamondStroke) {
        ctx.lineWidth = 1.2;
        ctx.strokeStyle = railLook.diamondStroke;
        ctx.stroke();
      }
    }
    const label = scene.diamondValues?.[d.id];
    if (label !== undefined && label !== "") {
      ctx.fillStyle = "#f3d2d2";
      ctx.font = "700 11px Be Vietnam Pro, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      let lx = px;
      let ly = py;
      if (rail === "top") ly -= 12;
      if (rail === "bottom") ly += 12;
      if (rail === "left") lx -= 12;
      if (rail === "right") lx += 12;
      ctx.fillText(String(label), lx, ly);
    }
  }

  if (scene.paths) {
    for (const path of scene.paths) {
      strokePath(ctx, m, path.points, path.color || "#ffffff", path.width || 1.6, path.dashed);
    }
  }

  const cue = scene.cue || "white";
  if (scene.showPreview && scene.preview) {
    drawPreviewPaths(ctx, m, scene.preview.previewPaths || scene.preview.paths, cue, Boolean(look.showObjectRay));
  } else if (scene.showGuide !== false && scene.balls && !scene.trails) {
    ghostAndAim(ctx, m, { ...scene, showObjectRay: Boolean(look.showObjectRay) });
  }

  if (scene.trails) drawActiveTrails(ctx, m, scene.trails, cue);

  if (scene.balls && (scene.cueStick || (!scene.animating && !scene.trails))) drawCueStick(ctx, m, scene);

  const balls = scene.liveBalls || scene.balls;
  if (balls) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(m.x, m.y, m.w, m.h);
    ctx.clip();
    for (const id of ["white", "yellow", "red"]) {
      const b = balls[id];
      if (!b) continue;
      const mapped = mapPoint(m, b.x, b.y);
      const cloth = CLOTHS[look.cloth] || CLOTHS.simonis;
      const ballSet = ballSetFor(look.balls);
      drawBall(ctx, mapped.x, mapped.y, TABLE.r * m.scale, ballSet.base[id], b, scene.cue === id, m.rotation, id, look.balls, cloth.cloth);
    }
    ctx.restore();
  }

  drawCushionBadges(ctx, m, scene.trailHits, scene.badgeAlpha ?? (scene.trailHits ? 1 : 0));
}

export function hitBall(balls, x, y, extraMm = 16) {
  let best = null;
  let bestD = TABLE.r + extraMm;
  for (const id of ["white", "yellow", "red"]) {
    const b = balls[id];
    if (!b) continue;
    const d = Math.hypot(b.x - x, b.y - y);
    if (d <= bestD) {
      bestD = d;
      best = id;
    }
  }
  return best;
}

export function hitDiamond(x, y) {
  for (const d of diamondPoints()) {
    if (Math.hypot(d.x - x, d.y - y) < 48) return d;
  }
  return null;
}
