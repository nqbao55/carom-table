export const TIP = 0.125;
export const MISCUE = 0.5;
export const SPIN_TRAVEL = 115.6;
export const SPIN_VIEW = 280;

export function clampTip(x, y) {
  let sx = Number(x) || 0;
  let sy = Number(y) || 0;
  const mag = Math.hypot(sx, sy);
  if (mag > MISCUE) {
    sx *= MISCUE / mag;
    sy *= MISCUE / mag;
  }
  return { x: sx, y: sy };
}

export function clampUi(ux, uy) {
  let x = Number(ux) || 0;
  let y = Number(uy) || 0;
  const mag = Math.hypot(x, y);
  if (mag > 1) {
    x /= mag;
    y /= mag;
  }
  return { ux: x, uy: y };
}

export function spinToUi(spin) {
  return clampUi((spin?.x || 0) / MISCUE, (spin?.y || 0) / MISCUE);
}

export function uiToSpin(ux, uy) {
  const ui = clampUi(ux, uy);
  return clampTip(ui.ux * MISCUE, ui.uy * MISCUE);
}

export function clampAxis(keep, other) {
  const kept = Math.max(-1, Math.min(1, Number(keep) || 0));
  const room = Math.sqrt(Math.max(0, 1 - kept * kept));
  const next = Math.max(-room, Math.min(room, Number(other) || 0));
  return { kept, other: next };
}

export function tipCount(spin) {
  return Math.hypot(spin?.x || 0, spin?.y || 0) / TIP;
}

export function spinBadge(spin) {
  const mag = Math.hypot(spin?.x || 0, spin?.y || 0);
  const tips = mag / TIP;
  if (tips < 0.08) return "Center · 0 tips";
  const ang = Math.atan2(spin.x || 0, spin.y || 0);
  const hour = ((Math.round(ang / (Math.PI / 6)) % 12) + 12) % 12;
  const clock = `${hour === 0 ? 12 : hour}:00`;
  const shown = Math.abs(tips - Math.round(tips)) < 0.08 ? String(Math.round(tips)) : tips.toFixed(1);
  return `${clock} · ${shown} tips`;
}

export function clockFaceMarkup() {
  const cx = SPIN_VIEW / 2;
  const rings = [1, 2, 3]
    .map((n) => `<circle class="spin-ring" cx="${cx}" cy="${cx}" r="${((n / 4) * SPIN_TRAVEL).toFixed(2)}"></circle>`)
    .join("");
  const ticks = Array.from({ length: 12 }, (_, i) => {
    const a = ((i * 30 - 90) * Math.PI) / 180;
    const inner = SPIN_TRAVEL - 10;
    const outer = SPIN_TRAVEL + 8;
    const x1 = cx + Math.cos(a) * inner;
    const y1 = cx + Math.sin(a) * inner;
    const x2 = cx + Math.cos(a) * outer;
    const y2 = cx + Math.sin(a) * outer;
    return `<line class="spin-hour" x1="${x1.toFixed(2)}" y1="${y1.toFixed(2)}" x2="${x2.toFixed(2)}" y2="${y2.toFixed(2)}"></line>`;
  }).join("");
  return `<svg class="spin-face" viewBox="0 0 ${SPIN_VIEW} ${SPIN_VIEW}" aria-hidden="true">${rings}${ticks}<circle class="spin-rim" cx="${cx}" cy="${cx}" r="${SPIN_TRAVEL}"></circle></svg>`;
}

export function spinDotStyle(spin) {
  const { ux, uy } = spinToUi(spin);
  const left = ((SPIN_VIEW / 2 + ux * SPIN_TRAVEL) / SPIN_VIEW) * 100;
  const top = ((SPIN_VIEW / 2 - uy * SPIN_TRAVEL) / SPIN_VIEW) * 100;
  return `left:${left}%; top:${top}%`;
}
