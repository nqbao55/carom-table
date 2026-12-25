// Custom carom engine. SI units, y up, z out of the cloth.
// Cloth sliding/rolling follows the usual sphere model.
// Cushion contact uses a Stronge compliant impact at the nose height.
// Not Matter.js, Box2D, or a simple velocity flip.

export const PHYS = {
  length: 2.84,
  width: 1.42,
  R: 0.03075,
  cushionH: 0.037,
  g: 9.81,
  muSlide: 0.16,
  muRoll: 0.0085,
  muSpin: 0.022,
  cushionE: 0.85,
  cushionEHard: 0.745,
  cushionMu: 0.20,
  ballE: 0.96,
  ballMu: 0.06,
  dt: 1 / 1024,
  maxTime: 18,
};

const IDS = ["white", "yellow", "red"];

function horizContact() {
  const dz = PHYS.cushionH - PHYS.R;
  return Math.sqrt(Math.max(1e-8, PHYS.R * PHYS.R - dz * dz));
}

export function makeBall(id, x, y) {
  return {
    id,
    x,
    y,
    vx: 0,
    vy: 0,
    wx: 0,
    wy: 0,
    wz: 0,
    qx: 0,
    qy: 0,
    qz: 0,
    qw: 1,
  };
}

function speed(b) {
  return Math.hypot(b.vx, b.vy);
}

function slipOf(b) {
  const ux = b.vx - PHYS.R * b.wy;
  const uy = b.vy + PHYS.R * b.wx;
  return { ux, uy, u: Math.hypot(ux, uy) };
}

function integrateOrientation(b, dt) {
  const wx = b.wx;
  const wy = b.wy;
  const wz = b.wz;
  const hx = 0.5 * dt;
  const qx = b.qx;
  const qy = b.qy;
  const qz = b.qz;
  const qw = b.qw;
  b.qw += -hx * (wx * qx + wy * qy + wz * qz);
  b.qx += hx * (wx * qw + wz * qy - wy * qz);
  b.qy += hx * (wy * qw + wx * qz - wz * qx);
  b.qz += hx * (wz * qw + wy * qx - wx * qy);
  const n = Math.hypot(b.qx, b.qy, b.qz, b.qw) || 1;
  b.qx /= n;
  b.qy /= n;
  b.qz /= n;
  b.qw /= n;
}

function applyCloth(b, dt) {
  const slip = slipOf(b);
  if (slip.u > 0.012) {
    const ax = (-PHYS.muSlide * PHYS.g * slip.ux) / slip.u;
    const ay = (-PHYS.muSlide * PHYS.g * slip.uy) / slip.u;
    b.vx += ax * dt;
    b.vy += ay * dt;
    // Torque from cloth friction at the contact point under the ball.
    b.wx += ((PHYS.R * ay) / ((2 / 5) * PHYS.R * PHYS.R)) * dt;
    b.wy += ((-PHYS.R * ax) / ((2 / 5) * PHYS.R * PHYS.R)) * dt;
  } else if (speed(b) > 0.01) {
    const sp = speed(b);
    const decel = Math.min(sp / dt, PHYS.muRoll * PHYS.g);
    b.vx -= (b.vx / sp) * decel * dt;
    b.vy -= (b.vy / sp) * decel * dt;
    b.wx = -b.vy / PHYS.R;
    b.wy = b.vx / PHYS.R;
  } else {
    b.vx = 0;
    b.vy = 0;
  }

  const spinDecel = (PHYS.muSpin * PHYS.g) / PHYS.R;
  if (Math.abs(b.wz) > 0.02) {
    const dw = Math.min(Math.abs(b.wz), spinDecel * dt);
    b.wz -= Math.sign(b.wz) * dw;
  } else {
    b.wz = 0;
  }
  integrateOrientation(b, dt);
}

// Cushion frame: the rail lies along +x and the ball approaches with vy > 0.
function toCushionFrame(b, rail) {
  if (rail === "top") return { vx: b.vx, vy: b.vy, wx: b.wx, wy: b.wy, wz: b.wz };
  if (rail === "bottom") return { vx: -b.vx, vy: -b.vy, wx: -b.wx, wy: -b.wy, wz: b.wz };
  if (rail === "right") return { vx: -b.vy, vy: b.vx, wx: -b.wy, wy: b.wx, wz: b.wz };
  return { vx: b.vy, vy: -b.vx, wx: b.wy, wy: -b.wx, wz: b.wz };
}

function fromCushionFrame(b, rail, s) {
  if (rail === "top") {
    b.vx = s.vx; b.vy = s.vy; b.wx = s.wx; b.wy = s.wy; b.wz = s.wz;
  } else if (rail === "bottom") {
    b.vx = -s.vx; b.vy = -s.vy; b.wx = -s.wx; b.wy = -s.wy; b.wz = s.wz;
  } else if (rail === "right") {
    b.vx = s.vy; b.vy = -s.vx; b.wx = s.wy; b.wy = -s.wx; b.wz = s.wz;
  } else {
    b.vx = -s.vy; b.vy = s.vx; b.wx = -s.wy; b.wy = s.wx; b.wz = s.wz;
  }
}

export function cushionRestitution(normalSpeed) {
  const v = Math.abs(normalSpeed);
  if (v <= 2) return PHYS.cushionE;
  const t = Math.min(1, (v - 2) / 2.4);
  return PHYS.cushionE + (PHYS.cushionEHard - PHYS.cushionE) * t;
}

function strongeBisect(f, a, b, skipLeftZero = false) {
  let lo = a;
  let hi = b;
  if (skipLeftZero) {
    // At t = t_stick (when t_stick >= t_c), f(t_stick) === 0 trivially.
    // Scan past the stick point to bracket the actual slip-resumption root.
    const N = 256;
    let prevT = a + (b - a) / N;
    let prevF = f(prevT);
    let found = false;
    for (let i = 2; i <= N; i++) {
      const t = a + ((b - a) * i) / N;
      const ft = f(t);
      if (Math.abs(ft) < 1e-12) return t;
      if (prevF * ft <= 0) {
        lo = prevT;
        hi = t;
        found = true;
        break;
      }
      prevT = t;
      prevF = ft;
    }
    if (!found) return b;
  }
  let fa = f(lo);
  let fb = f(hi);
  if (Math.abs(fa) < 1e-12) return lo;
  if (Math.abs(fb) < 1e-12) return hi;
  if (fa * fb > 0) return fa > 0 ? lo : hi;
  for (let i = 0; i < 60; i++) {
    const mid = 0.5 * (lo + hi);
    const fm = f(mid);
    if (Math.abs(fm) < 1e-13 || hi - lo < 1e-13) return mid;
    if (fa * fm <= 0) {
      hi = mid;
      fb = fm;
    } else {
      lo = mid;
      fa = fm;
    }
  }
  return 0.5 * (lo + hi);
}

function solveStrongeCompliant(v_t_0, v_n_0, mu, e_n, omegaRatio = 1.8) {
  const beta_t = 3.5;
  const beta_n = 1.0;
  const beta = beta_t / beta_n;
  const etaSq = beta / (omegaRatio * omegaRatio);
  const k_n = 1000;
  const omega_n = Math.sqrt(beta_n * k_n);
  const omega_t = omega_n * omegaRatio;
  const t_c = Math.PI / (2 * omega_n);
  const t_f = (1 + e_n) * t_c;
  const shift = (Math.PI / 2) * (1 - 1 / e_n);
  const phaseR = (t) => (omega_n * t) / e_n + shift;
  const ratio = v_t_0 / v_n_0;

  let v_t_f;
  const grossThresh = mu * ((1 + e_n) * beta - etaSq / e_n);
  const stickThresh = mu * etaSq;

  if (ratio > grossThresh) {
    v_t_f = v_t_0 - mu * v_n_0 * beta * (1 + e_n);
  } else if (ratio < stickThresh) {
    let t_slip;
    if (Math.abs(ratio) < 1e-12) {
      t_slip = t_f;
    } else if (Math.abs(ratio - stickThresh) < 1e-12) {
      t_slip = t_c;
    } else {
      t_slip = strongeBisect(
        (t) =>
          Math.abs(-ratio * Math.sin(omega_t * t)) -
          mu * etaSq * omegaRatio * Math.sin(phaseR(t)),
        t_c,
        t_f
      );
    }
    const v_t_s = v_t_0 * Math.cos(omega_t * t_slip);
    v_t_f = v_t_s + mu * v_n_0 * beta * e_n * (1 + Math.cos(phaseR(t_slip)));
  } else {
    let tau_stick;
    if (ratio <= mu * beta) {
      const x = Math.max(-1, Math.min(1, (ratio / mu - beta) / (etaSq - beta)));
      tau_stick = (2 / Math.PI) * Math.acos(x);
    } else {
      const x = Math.max(-1, Math.min(1, (ratio / mu - beta) / (etaSq / e_n - e_n * beta)));
      tau_stick = (2 / Math.PI) * (Math.acos(x) - shift) * e_n;
    }
    const t_stick = t_c * tau_stick;
    const u_t_s =
      t_stick <= t_c
        ? ((-mu * v_n_0 * etaSq) / omega_n) * Math.sin(omega_n * t_stick)
        : ((-mu * v_n_0 * etaSq) / omega_n) * Math.sin(phaseR(t_stick));
    const v_t_s0 =
      t_stick <= t_c
        ? v_t_0 - mu * beta * v_n_0 * (1 - Math.cos(omega_n * t_stick))
        : v_t_0 - mu * beta * v_n_0 * (1 - e_n * Math.cos(phaseR(t_stick)));

    let t_slip;
    if (Math.abs(ratio - stickThresh) < 1e-12) {
      t_slip = t_c;
    } else if (Math.abs(ratio - grossThresh) < 1e-12) {
      t_slip = t_f;
    } else {
      t_slip = strongeBisect(
        (t) =>
          Math.abs(
            (omega_n / (mu * v_n_0)) *
              (u_t_s * Math.cos(omega_t * (t - t_stick)) -
                (v_t_s0 / omega_t) * Math.sin(omega_t * (t - t_stick)))
          ) -
          etaSq * Math.sin(phaseR(t)),
        Math.max(t_c, t_stick),
        t_f,
        t_stick >= t_c - 1e-12
      );
    }
    const v_t_s =
      omega_t * u_t_s * Math.sin(omega_t * (t_slip - t_stick)) +
      v_t_s0 * Math.cos(omega_t * (t_slip - t_stick));
    v_t_f = v_t_s + beta * mu * v_n_0 * e_n * (1 + Math.cos(phaseR(t_slip)));
  }

  const v_n_f = -e_n * v_n_0;
  return { v_t_f, v_n_f };
}

function resolveCushion(b, rail) {
  const s = toCushionFrame(b, rail);
  if (s.vy <= 0.01) return 0;
  const incoming = s.vy;
  const e_n = cushionRestitution(incoming);
  const R = PHYS.R;
  const sinT = (PHYS.cushionH - R) / R;
  const cosT = Math.sqrt(Math.max(0, 1 - sinT * sinT));

  const ny = -cosT;
  const nz = -sinT;

  const vcx = s.vx + R * (s.wy * sinT - s.wz * cosT);
  const vcy = s.vy - R * s.wx * sinT;
  const vcz = R * s.wx * cosT;

  const v_n_0 = vcy * ny + vcz * nz;
  if (v_n_0 >= -1e-9) return 0;

  const vtx = vcx;
  const vty = vcy - v_n_0 * ny;
  const vtz = vcz - v_n_0 * nz;
  const vtMag = Math.hypot(vtx, vty, vtz);

  let tx = 1, ty = 0, tz = 0;
  let v_t_0 = 0;
  if (vtMag > 1e-12) {
    tx = -vtx / vtMag;
    ty = -vty / vtMag;
    tz = -vtz / vtMag;
    v_t_0 = -vtMag;
  }

  // High side-spin twists and indents the Kleber rubber nose, raising effective
  // grip smoothly without altering calibrated zero-spin shots (PHYS.cushionMu).
  const spinRatio = Math.min(2.5, (R * Math.abs(s.wz)) / Math.max(0.2, Math.abs(v_n_0)));
  const muEff = Math.min(0.4, PHYS.cushionMu + (0.055 * spinRatio * spinRatio) / (1 + 0.5 * spinRatio));

  const { v_t_f, v_n_f } = solveStrongeCompliant(v_t_0, v_n_0, muEff, e_n, 1.8);

  const Dv_n = v_n_f - v_n_0;
  const Dv_t = (v_t_f - v_t_0) / 3.5;

  s.vx += Dv_t * tx;
  s.vy += Dv_n * ny + Dv_t * ty;

  const k = (2.5 / R) * Dv_t;
  s.wx += k * (cosT * tz - sinT * ty);
  s.wy += k * (sinT * tx);
  s.wz += k * (-cosT * tx);

  fromCushionFrame(b, rail, s);
  return incoming;
}

function separateFromRail(b, rail) {
  const h = PHYS.R;
  if (rail === "left") b.x = h;
  if (rail === "right") b.x = PHYS.length - h;
  if (rail === "bottom") b.y = h;
  if (rail === "top") b.y = PHYS.width - h;
}

function hitRail(b) {
  const h = PHYS.R;
  if (b.x < h) return "left";
  if (b.x > PHYS.length - h) return "right";
  if (b.y < h) return "bottom";
  if (b.y > PHYS.width - h) return "top";
  return null;
}

function contactVelocity(ball, rx, ry) {
  // v + ω × r, with r in the cloth plane and z out of the cloth.
  return {
    x: ball.vx - ball.wz * ry,
    y: ball.vy + ball.wz * rx,
    z: ball.wx * ry - ball.wy * rx,
  };
}

function applyBallImpulse(ball, jx, jy, jz, rx, ry) {
  ball.vx += jx;
  ball.vy += jy;
  const I = (2 / 5) * PHYS.R * PHYS.R;
  ball.wx += (ry * jz) / I;
  ball.wy += (-rx * jz) / I;
  ball.wz += (rx * jy - ry * jx) / I;
}

function resolveBalls(a, b) {
  let dx = b.x - a.x;
  let dy = b.y - a.y;
  let d = Math.hypot(dx, dy);
  const min = PHYS.R * 2;
  if (!(d > 0 && d < min + 1e-5)) return 0;
  const nx = dx / d;
  const ny = dy / d;
  const overlap = min - d;
  if (overlap > 0) {
    a.x -= nx * overlap * 0.5;
    a.y -= ny * overlap * 0.5;
    b.x += nx * overlap * 0.5;
    b.y += ny * overlap * 0.5;
  }
  const closing = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
  if (closing >= -0.005) return 0;

  const jn = (-(1 + PHYS.ballE) * closing) / 2;
  a.vx -= jn * nx;
  a.vy -= jn * ny;
  b.vx += jn * nx;
  b.vy += jn * ny;

  const rax = nx * PHYS.R;
  const ray = ny * PHYS.R;
  const rbx = -rax;
  const rby = -ray;
  const va = contactVelocity(a, rax, ray);
  const vb = contactVelocity(b, rbx, rby);
  let sx = va.x - vb.x;
  let sy = va.y - vb.y;
  let sz = va.z - vb.z;
  const sn = sx * nx + sy * ny;
  sx -= sn * nx;
  sy -= sn * ny;
  const slip = Math.hypot(sx, sy, sz);
  if (slip > 1e-8) {
    // Unit-mass spheres: tangential impulse changes relative slip by 7j.
    let jx = -sx / 7;
    let jy = -sy / 7;
    let jz = -sz / 7;
    const jmag = Math.hypot(jx, jy, jz);
    const maxJ = PHYS.ballMu * jn;
    if (jmag > maxJ) {
      const scale = maxJ / jmag;
      jx *= scale;
      jy *= scale;
      jz *= scale;
    }
    applyBallImpulse(a, jx, jy, jz, rax, ray);
    applyBallImpulse(b, -jx, -jy, -jz, rbx, rby);
  }
  return -closing;
}

function snapshot(balls) {
  return balls.map((b) => ({
    id: b.id,
    x: b.x,
    y: b.y,
    vx: b.vx,
    vy: b.vy,
    wx: b.wx,
    wy: b.wy,
    wz: b.wz,
    qx: b.qx,
    qy: b.qy,
    qz: b.qz,
    qw: b.qw,
  }));
}

function moving(balls) {
  return balls.some((b) => speed(b) > 0.012 || slipOf(b).u > 0.02 || Math.abs(b.wz) > 0.4);
}

export function strikeCue(ball, angle, speedMs, tipX, tipY, follow = 0.55) {
  const maxTip = 0.5;
  let sx = tipX;
  let sy = tipY;
  const mag = Math.hypot(sx, sy);
  if (mag > maxTip) {
    sx *= maxTip / mag;
    sy *= maxTip / mag;
  }
  const stroke = Math.max(0, Math.min(1, follow));
  const power = Math.max(0, Math.min(1, speedMs / 5.8));
  // Spin grows with both cue speed and follow-through. A short jab stays closer to stun.
  const spinGain = (0.68 + 0.28 * power) * (0.78 + 0.85 * stroke);
  const dirx = Math.cos(angle);
  const diry = Math.sin(angle);
  ball.vx = dirx * speedMs;
  ball.vy = diry * speedMs;
  const I = (2 / 5) * PHYS.R * PHYS.R;
  const rx = -diry * sx * PHYS.R;
  const ry = dirx * sx * PHYS.R;
  const rz = sy * PHYS.R;
  ball.wx += ((ry * 0 - rz * diry * speedMs) / I) * spinGain;
  ball.wy += ((rz * dirx * speedMs - rx * 0) / I) * spinGain;
  // Left english (tip left, sx < 0) is clockwise from above, so wz is negative.
  ball.wz -= ((rx * diry * speedMs - ry * dirx * speedMs) / I) * spinGain;
  // A center-ball stroke starts sliding, then picks up forward roll. Follow-through adds more of it.
  if (Math.abs(sy) < 0.04 && Math.abs(sx) < 0.04) {
    ball.wy += (speedMs / PHYS.R) * (0.56 + 0.3 * stroke) * Math.cos(angle);
    ball.wx += -(speedMs / PHYS.R) * (0.56 + 0.3 * stroke) * Math.sin(angle);
  }
  // Squirt calibrated to pooltool (~0.65–0.79° at 1.5 tips). Was 0.035 (~0.36°).
  const squirt = sx * 0.072;
  const c = Math.cos(squirt);
  const s = Math.sin(squirt);
  const vx = ball.vx * c - ball.vy * s;
  const vy = ball.vx * s + ball.vy * c;
  ball.vx = vx;
  ball.vy = vy;
}

export function simulate(ballsIn, cueId, recordDt = 1 / 60) {
  const balls = ballsIn.map((b) => ({ ...b }));
  const frames = [snapshot(balls)];
  const events = [];
  const cushionHits = [];
  const hitObjects = [];
  let cushions = 0;
  let cushionsBeforeFirst = 0;
  let cushionsBeforeSecond = 0;
  let firstObject = null;
  let secondObject = null;
  let time = 0;
  let nextRecord = recordDt;
  const dt = PHYS.dt;

  while (time < PHYS.maxTime) {
    for (const b of balls) {
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      applyCloth(b, dt);
    }

    for (const b of balls) {
      const rail = hitRail(b);
      if (!rail) continue;
      separateFromRail(b, rail);
      const impact = resolveCushion(b, rail);
      if (!impact) continue;
      events.push({ type: "cushion", time, id: b.id, rail, speed: impact, x: b.x, y: b.y });
      if (b.id === cueId) {
        cushions += 1;
        cushionHits.push({ n: cushions, rail, x: b.x, y: b.y });
      }
    }

    for (let i = 0; i < balls.length; i++) {
      for (let j = i + 1; j < balls.length; j++) {
        const impact = resolveBalls(balls[i], balls[j]);
        if (!impact) continue;
        const a = balls[i];
        const b = balls[j];
        events.push({ type: "ball", time, a: a.id, b: b.id, speed: impact, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
        if (a.id !== cueId && b.id !== cueId) continue;
        const other = a.id === cueId ? b.id : a.id;
        if (!hitObjects.includes(other)) {
          hitObjects.push(other);
          if (!firstObject) {
            firstObject = other;
            cushionsBeforeFirst = cushions;
          } else if (!secondObject) {
            secondObject = other;
            cushionsBeforeSecond = cushions;
          }
        }
      }
    }

    time += dt;
    if (time + 1e-9 >= nextRecord) {
      frames.push(snapshot(balls));
      nextRecord += recordDt;
    }
    if (!moving(balls) && time > 0.08) break;
  }

  frames.push(snapshot(balls));
  return {
    frames,
    events,
    cushionHits,
    hitObjects,
    cushions,
    cushionsBeforeFirst,
    cushionsBeforeSecond,
    firstObject,
    secondObject,
    valid: hitObjects.length === 2 && cushionsBeforeSecond >= 3,
    endBalls: Object.fromEntries(balls.map((b) => [b.id, { ...b }])),
    time,
  };
}

export function reboundAngle(event, next) {
  const dx = next.x - event.x;
  const dy = next.y - event.y;
  if (event.rail === "left" || event.rail === "right") return Math.atan2(dy, Math.abs(dx));
  return Math.atan2(dx, Math.abs(dy));
}

export { IDS, horizContact };
