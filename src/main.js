import "./styles.css";
import { t } from "./i18n.js";
import {
  canStore,
  clearDuoTicket,
  loadDuoTicket,
  loadLang,
  loadNotes,
  loadLook,
  loadRailTheme,
  saveDuoTicket,
  saveLang,
  saveLook,
  saveNotes,
  saveRailTheme,
  uid,
} from "./storage.js";
import {
  aimForSlice,
  breakBalls,
  cloneBalls,
  defaultBalls,
  migrateBalls,
  numberingFor,
  cueSpeed,
  previewShot,
  separateBalls,
  simulateShot,
  touchFraction,
  touchSideFromAim,
} from "./physics.js";
import {
  drawTable,
  fitPlayCanvasSize,
  followThroughRadii,
  hitBall,
  hitDiamond,
  isVerticalRotation,
  localPointer,
  normalizeRotation,
  toTable,
} from "./draw.js";
import { PRESETS, defaultLook, normalizeLook } from "./look.js";
import { clampAxis, clampTip, clampUi, clockFaceMarkup, spinBadge, spinDotStyle, spinToUi, uiToSpin, SPIN_TRAVEL, SPIN_VIEW } from "./spin.js";
import { sfx } from "./audio.js";
import { applyMatchShot, average, blankClock, resetClock, shotIsValid } from "./tools.js";
import {
  googleSignOut,
  isGoogleOAuthConfigured,
  loadUser,
  renderGoogleButton,
  saveUser,
  userInitials,
} from "./auth.js";

const app = document.querySelector("#app");
const PLAY_ONLY = false;

const DEMO_GOOGLE_ACCOUNTS = [
  { name: "Nguyễn Bảo", email: "nqbao.dev@gmail.com", color: "#2563eb" },
  { name: "Player One", email: "player1.arena@gmail.com", color: "#059669" },
];

const state = {
  lang: loadLang(),
  route: "home",
  notes: [],
  storageOk: canStore(),
  noteId: null,
  query: "",
  play: null,
  checkout: null,
  toast: "",
  tableRotation: 0, // Desktop: 0→90→180→270→0. Mobile follows orientation (0 / 90).
  layoutMode: "",
  railTheme: loadRailTheme(),
  look: normalizeLook(loadLook() || defaultLook()),
  settingsOpen: false,
  settingsDraft: null,
  loginOpen: false,
  loginNote: false,
  loginStep: "welcome",
  loginError: "",
  pendingAction: null,
  user: loadUser(),
  userMenuOpen: false,
  storeOpen: false,
  langMenuOpen: false,
  mobileNavOpen: false,
};

function L(key, vars) {
  return t(state.lang, key, vars);
}

function persistNotes() {
  if (!saveNotes(state.notes)) {
    state.storageOk = false;
    state.toast = L("saveFailed");
    return false;
  }
  return true;
}

function bootNotes() {
  const loaded = loadNotes();
  state.storageOk = loaded.ok && canStore();
  state.notes = loaded.notes.map((note) => ({
    ...note,
    balls: migrateBalls(note.balls),
    paths: (note.paths || []).map((path) => ({
      ...path,
      points: (path.points || []).map((p) =>
        p.x <= 220 && p.y <= 120 ? { x: p.x * (2840 / 200), y: p.y * (1420 / 100) } : p,
      ),
    })),
    texts: (note.texts || []).map((tx) =>
      tx.x <= 220 && tx.y <= 120 ? { ...tx, x: tx.x * (2840 / 200), y: tx.y * (1420 / 100) } : tx,
    ),
  }));
}

function blankNote() {
  return {
    id: uid(),
    title: L("untitled"),
    updated: Date.now(),
    balls: defaultBalls(),
    paths: [],
    texts: [],
    contacts: [],
    diamondMode: "five",
    diamondValues: numberingFor("five"),
    cue: "white",
    aim: -0.4,
    force: 0.62,
    stroke: 0.5,
    spin: { x: 0.15, y: 0.1 },
    memo: "",
    tool: "place",
    pathDashed: false,
  };
}

function currentNote() {
  return state.notes.find((n) => n.id === state.noteId) || null;
}

function startPlay(mode, ticket = null, race = 10) {
  const balls = breakBalls("right", "white");
  state.play = {
    mode,
    ticket,
    race,
    balls,
    startBalls: cloneBalls(balls),
    breakSide: "right",
    cue: "white",
    aim: Math.atan2(balls.red.y - balls.white.y, balls.red.x - balls.white.x),
    force: 0.55,
    stroke: 0.55,
    spin: { x: 0, y: 0 },
    fine: false,
    showGuide: true,
    showPreview: true,
    touchOpen: false,
    touchTab: "touch",
    touchSlices: 8,
    touchSide: "left",
    badgeAlpha: 0,
    movingBalls: mode === "free",
    preview: null,
    trails: null,
    trailHits: null,
    liveBalls: null,
    anim: null,
    scores: [0, 0],
    innings: [1, 1],
    runs: [0, 0],
    lastRuns: [0, 0],
    high: [0, 0],
    turn: 0,
    inning: 1,
    ruleset: "umb",
    clock: blankClock(40),
    configOpen: false,
    breakShot: mode !== "free",
    message: mode === "duo" ? L("whiteBreaksFirst") : "",
    messageKey: mode === "duo" ? "whiteBreaksFirst" : "",
    messageVars: {},
    winner: null,
    lastShot: null,
    undoSnap: null,
    runHistory: [],
    toolsOpen: false,
    dockPop: "",
    shotCount: 0,
    sessionStartedAt: Date.now(),
  };
  refreshPreview();
  state.route = "table";
  render();
}

function shotOpts(src) {
  const tip = clampTip(src.spin?.x, src.spin?.y);
  return {
    balls: src.balls,
    cue: src.cue,
    angle: src.aim,
    force: src.force,
    spinX: tip.x,
    spinY: tip.y,
    stroke: src.stroke,
  };
}

function refreshPreview() {
  const p = state.play;
  if (!p || p.anim) return;
  p.preview = previewShot(shotOpts(p));
}

function refreshNotePreview(note) {
  if (!note) return;
  const tip = clampTip(note.spin?.x, note.spin?.y);
  note.preview = previewShot({
    balls: note.balls,
    cue: note.cue,
    angle: note.aim,
    force: note.force,
    spinX: tip.x,
    spinY: tip.y,
    stroke: note.stroke,
  });
}

function lockLandscape() {
  try {
    const p = screen.orientation?.lock?.("landscape");
    if (p && typeof p.catch === "function") p.catch(() => {});
  } catch {
    /* iOS Safari / non-fullscreen tabs rely on CSS forced-landscape shell */
  }
}

function unlockLandscape() {
  try {
    screen.orientation?.unlock?.();
  } catch {
    /* ignore */
  }
}

function isMobilePlay() {
  const coarse = typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches;
  const minSide = Math.min(window.innerWidth, window.innerHeight);
  return (coarse && minSide <= 768) || minSide <= 560 || (window.innerWidth < 1024 && window.innerHeight <= 560);
}

function mobilePortrait() {
  return window.innerHeight > window.innerWidth;
}

function isForceLandscape() {
  return isMobilePlay() && mobilePortrait();
}

function currentRotation() {
  return isMobilePlay() ? 0 : normalizeRotation(state.tableRotation);
}

function syncMobileOrientation() {
  if (!isMobilePlay()) return;
  if (state.route !== "table" && state.route !== "note") return;
  // Mobile play is strictly locked to horizontal landscape (no auto-rotation to vertical).
  state.tableRotation = 0;
  state.manualRotation = false;
  lockLandscape();
}

function tableShellClass() {
  const mobile = isMobilePlay();
  const forceLand = isForceLandscape();
  const vertical = !mobile && isVerticalRotation(currentRotation());
  return [
    "shell",
    "shell-table",
    "is-arena-play",
    vertical ? "is-vertical" : "",
    mobile ? "is-mobile-play" : "",
    mobile ? "is-landscape" : "",
    forceLand ? "is-force-landscape" : "",
  ].filter(Boolean).join(" ");
}

function fitPlayCanvas(canvas) {
  const wrap = canvas.parentElement;
  if (!wrap || state.route !== "table") return;
  const availW = Math.max(80, wrap.clientWidth);
  const availH = Math.max(80, wrap.clientHeight);
  const fit = fitPlayCanvasSize(availW, availH, currentRotation());
  canvas.style.width = `${Math.floor(fit.w)}px`;
  canvas.style.height = `${Math.floor(fit.h)}px`;
}

function resizeCanvas(canvas) {
  if (canvas.id === "table" && state.route === "table") fitPlayCanvas(canvas);
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  // Use offsetWidth/offsetHeight so CSS rotate(90deg) on .is-force-landscape doesn't swap canvas axes.
  const cssW = canvas.offsetWidth || canvas.clientWidth || canvas.getBoundingClientRect().width || 1;
  const cssH = canvas.offsetHeight || canvas.clientHeight || canvas.getBoundingClientRect().height || 1;
  let width = Math.max(1, Math.floor(cssW * dpr));
  let height = Math.max(1, Math.floor(cssH * dpr));
  // Raise a tiny canvas without changing its aspect, so rails cannot stretch.
  const grow = Math.max(1, 320 / width, 240 / height);
  canvas.width = Math.floor(width * grow);
  canvas.height = Math.floor(height * grow);
}

function paintCanvas(canvas, scene) {
  if (!canvas) return;
  resizeCanvas(canvas);
  const ctx = canvas.getContext("2d");
  drawTable(ctx, canvas, scene);
}

function liveFromFrame(frame) {
  const live = {};
  if (!Array.isArray(frame)) return live;
  for (const b of frame) live[b.id] = { ...b };
  return live;
}

function nlerpQuat(a, b, t) {
  let ax = a.qx || 0;
  let ay = a.qy || 0;
  let az = a.qz || 0;
  let aw = a.qw == null ? 1 : a.qw;
  let bx = b.qx || 0;
  let by = b.qy || 0;
  let bz = b.qz || 0;
  let bw = b.qw == null ? 1 : b.qw;
  if (ax * bx + ay * by + az * bz + aw * bw < 0) {
    bx = -bx;
    by = -by;
    bz = -bz;
    bw = -bw;
  }
  const qx = ax + (bx - ax) * t;
  const qy = ay + (by - ay) * t;
  const qz = az + (bz - az) * t;
  const qw = aw + (bw - aw) * t;
  const len = Math.hypot(qx, qy, qz, qw) || 1;
  return { qx: qx / len, qy: qy / len, qz: qz / len, qw: qw / len };
}

function rotateQuatByWorldOmega(a, dt) {
  const wx = a.wx || 0;
  const wy = a.wy || 0;
  const wz = a.wz || 0;
  const wMag = Math.hypot(wx, wy, wz);
  const angle = wMag * dt;
  if (angle < 1e-6) {
    return { qx: a.qx || 0, qy: a.qy || 0, qz: a.qz || 0, qw: a.qw == null ? 1 : a.qw };
  }
  const half = 0.5 * angle;
  const s = Math.sin(half) / wMag;
  const dw = Math.cos(half);
  const dx = wx * s;
  const dy = wy * s;
  const dz = wz * s;
  const qw = a.qw == null ? 1 : a.qw;
  const qx = a.qx || 0;
  const qy = a.qy || 0;
  const qz = a.qz || 0;
  // World-frame composition: Δq(ω·dt) ⊗ q (prevents >180°/frame flip on max spin shots).
  const nw = dw * qw - dx * qx - dy * qy - dz * qz;
  const nx = dw * qx + dx * qw + dy * qz - dz * qy;
  const ny = dw * qy - dx * qz + dy * qw + dz * qx;
  const nz = dw * qz + dx * qy - dy * qx + dz * qw;
  const len = Math.hypot(nx, ny, nz, nw) || 1;
  return { qx: nx / len, qy: ny / len, qz: nz / len, qw: nw / len };
}

function sampleLiveBalls(result, tNorm) {
  const frames = result.frames;
  const last = frames.length - 1;
  const f = Math.max(0, Math.min(last, tNorm * last));
  const i = Math.min(last - 1, Math.floor(f));
  const u = f - i;
  const dt = result.recordDt || 1 / 120;
  const a = liveFromFrame(frames[i]);
  const b = liveFromFrame(frames[Math.min(last, i + 1)]);
  const live = {};
  for (const id of ["white", "yellow", "red"]) {
    if (!a[id] || !b[id]) continue;
    const wMag = Math.hypot(a[id].wx || 0, a[id].wy || 0, a[id].wz || 0);
    const q = wMag * dt > 1.8 ? rotateQuatByWorldOmega(a[id], u * dt) : nlerpQuat(a[id], b[id], u);
    live[id] = {
      ...a[id],
      x: a[id].x + (b[id].x - a[id].x) * u,
      y: a[id].y + (b[id].y - a[id].y) * u,
      ...q,
    };
  }
  return live;
}

function trailsUntil(result, frameIndex) {
  const trails = { white: [], yellow: [], red: [] };
  for (let i = 0; i <= frameIndex; i++) {
    const frame = result.frames[i];
    if (!frame) continue;
    for (const b of frame) trails[b.id].push({ x: b.x, y: b.y });
  }
  return trails;
}

function playSoundForStep(result, from, to) {
  for (const ev of result.events) {
    const stamp = ev.time ?? ev.step ?? 0;
    if (stamp > from && stamp <= to) {
      if (ev.type === "cushion") sfx.cushion((ev.speed || 1200) / 1000, ev.x);
      if (ev.type === "ball") sfx.ball((ev.speed || 1200) / 1000, ev.x);
    }
  }
}

function animateShot(target, result, onDone) {
  sfx.unlock();
  const start = performance.now();
  let struck = false;
  const simMs = ((result.frames.length - 1) * (result.recordDt || 1 / 30)) * 1000;
  const duration = Math.max(1800, Math.min(7000, simMs));
  const force = target.force ?? 0.55;
  const stroke = target.stroke ?? 0.55;
  const featherMs = 440;
  const featherTotal = featherMs * 3;
  const backMs = 320;
  const pauseMs = 160;
  const strikeMs = 130;
  const contactAt = featherTotal + backMs + pauseMs + strikeMs;
  const followMs = 180;
  const holdMs = 220;
  const fadeMs = 350;
  const followR = followThroughRadii(stroke);
  const backGap = 0.45 + 0.55 + force * 2.15;
  target.cueOrigin = null;
  target.anim = { result, start, duration };
  target.preview = null;
  target.trailHits = null;
  target.badgeAlpha = 0;
  target.trails = null;
  let lastEventStep = 0;

  const tick = (now) => {
    if (!target.anim) return;
    const elapsed = now - start;
    target.liveBalls = liveFromFrame(result.frames[0]);
    if (elapsed < contactAt) {
      if (elapsed < featherTotal) {
        const phase = (elapsed % featherMs) / featherMs;
        const wave = phase < 0.5 ? phase * 2 : (1 - phase) * 2;
        target.cueStick = { gapRadii: 0.45 + wave * 0.36, pull: 0, followRadii: 0, alpha: 1 };
      } else if (elapsed < featherTotal + backMs) {
        const u = (elapsed - featherTotal) / backMs;
        target.cueStick = { gapRadii: 0.45 + (backGap - 0.45) * u, pull: u * force, followRadii: 0, alpha: 1 };
      } else if (elapsed < featherTotal + backMs + pauseMs) {
        target.cueStick = { gapRadii: backGap, pull: force, followRadii: 0, alpha: 1 };
      } else {
        const u = (elapsed - featherTotal - backMs - pauseMs) / strikeMs;
        target.cueStick = { gapRadii: backGap * (1 - u), pull: force * (1 - u), followRadii: 0, alpha: 1 };
      }
      target.trails = null;
      paintActive();
      requestAnimationFrame(tick);
      return;
    }
    if (!struck) {
      struck = true;
      const cueBall = target.balls?.[target.cue || "white"];
      target.cueOrigin = cueBall ? { x: cueBall.x, y: cueBall.y } : null;
      sfx.shoot(cueSpeed(target.force ?? 0.6), cueBall?.x);
    }
    const after = elapsed - contactAt;
    if (after < followMs) {
      target.cueStick = { gapRadii: 0, pull: 0, followRadii: (after / followMs) * followR, alpha: 1 };
    } else if (after < followMs + holdMs) {
      target.cueStick = { gapRadii: 0, pull: 0, followRadii: followR, alpha: 1 };
    } else if (after < followMs + holdMs + fadeMs) {
      target.cueStick = { gapRadii: 0, pull: 0, followRadii: followR, alpha: 1 - (after - followMs - holdMs) / fadeMs };
    } else {
      target.cueStick = null;
    }
    const tNorm = Math.min(1, after / duration);
    const idx = Math.min(result.frames.length - 1, Math.floor(tNorm * (result.frames.length - 1)));
    target.liveBalls = sampleLiveBalls(result, tNorm);
    target.trails = trailsUntil(result, idx);
    for (const id of ["white", "yellow", "red"]) {
      const ball = target.liveBalls[id];
      if (ball) target.trails[id].push({ x: ball.x, y: ball.y });
    }
    const nowT = idx * (result.recordDt || 1 / 120);
    const cueHits = result.events.filter((e) => e.type === "cushion" && e.id === (target.cue || "white"));
    target.trailHits = result.cushionHits.filter((hit) => (cueHits[hit.n - 1]?.time ?? 99) <= nowT);
    target.badgeAlpha = 1;
    playSoundForStep(result, lastEventStep, nowT);
    lastEventStep = nowT;
    paintActive();
    if (tNorm < 1) requestAnimationFrame(tick);
    else {
      target.anim = null;
      target.liveBalls = null;
      target.cueStick = null;
      target.cueOrigin = null;
      target.balls = result.endBalls;
      target.trails = null;
      target.trailHits = null;
      target.badgeAlpha = 0;
      target.lastShot = result;
      onDone(result);
    }
  };
  requestAnimationFrame(tick);
}

function fadeBadges(target) {
  const start = performance.now();
  const step = (now) => {
    if (target.anim) return;
    const u = Math.min(1, (now - start) / 700);
    target.badgeAlpha = 1 - u;
    if (u >= 1) {
      target.trailHits = null;
      target.badgeAlpha = 0;
    }
    paintActive();
    if (u < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function playShotOutcome(target, valid, detail = {}) {
  if (target.outcomePlayed) return;
  target.outcomePlayed = true;
  if (valid) sfx.point(detail);
  else sfx.miss();
}

function judgeGameShot(play, result) {
  const ruleset = play.ruleset || "umb";
  const valid = shotIsValid(ruleset, result);
  play.breakShot = false;
  play.shotCount = (play.shotCount || 0) + 1;
  if (play.mode === "free") {
    play.message = valid
      ? `${L("validShot")} · ${L("cushions")}: ${result.cushionsBeforeSecond}`
      : L("missDetail", { cushions: result.cushionsBeforeSecond || result.cushions, hit: result.hitObjects.length });
    if (valid) {
      play.scores[0] += 1;
      play.runs[0] += 1;
      play.high[0] = Math.max(play.high[0], play.runs[0]);
    } else {
      play.runHistory = [...(play.runHistory || []), play.runs[0]].slice(-8);
      play.runs[0] = 0;
      play.innings[0] += 1;
      play.inning = (play.inning || 1) + 1;
    }
    playShotOutcome(play, valid, { points: valid ? 1 : 0, run: play.runs[0] });
    return;
  }
  const runBefore = play.runs[play.turn];
  const shooter = play.turn;
  const outcome = applyMatchShot(play, result);
  if (!outcome.scored) {
    play.lastRuns = [...(play.lastRuns || [0, 0])];
    play.lastRuns[shooter] = runBefore;
    play.runHistory = [...(play.runHistory || []), runBefore].slice(-8);
  }
  if (outcome.scored) {
    play.messageKey = play.mode === "duo" ? "continueTurn" : "scoredPill";
    play.messageVars = play.mode === "duo"
      ? { n: outcome.points }
      : { n: outcome.points, cushions: result.cushionsBeforeSecond };
    play.message = L(play.messageKey, play.messageVars);
    playShotOutcome(play, true, { points: outcome.points, run: play.runs[play.turn] });
    if (play.scores[play.turn] >= play.race) {
      play.winner = play.turn;
      play.messageKey = "";
      play.messageVars = {};
      play.message = `${play.mode === "solo" ? L("you") : play.turn === 0 ? L("p1MatchName") : L("p2MatchName")} ${L("winner")}`;
    }
  } else {
    if (play.mode === "duo") {
      play.messageKey = play.turn === 1 ? "switchToYellow" : "switchToWhite";
      play.messageVars = {};
      play.message = L(play.messageKey);
    } else {
      play.messageKey = "";
      play.messageVars = {};
      play.message = L("missDetail", { cushions: result.secondObject ? result.cushionsBeforeSecond : result.cushions, hit: result.hitObjects.length });
    }
    playShotOutcome(play, false);
    play.cue = play.mode === "duo" && play.turn === 1 ? "yellow" : "white";
  }
}

function spinSquirtRad(spin) {
  // simulateShot passes -angle into engine space and converts back, so screen-space squirt is negated.
  return -(Number(spin?.x) || 0) * 0.072;
}

function effectiveAimForTouch(p) {
  return (p.aim || 0) + spinSquirtRad(p.spin);
}

function aimAtRed(play) {
  const cueBall = play?.balls?.[play.cue];
  const redBall = play?.balls?.red;
  if (!cueBall || !redBall) return;
  play.aim = Math.atan2(redBall.y - cueBall.y, redBall.x - cueBall.x) - spinSquirtRad(play.spin);
  play.touchSide = touchSideFromAim(play.balls, play.cue, effectiveAimForTouch(play));
}

function shootPlay() {
  const p = state.play;
  if (!p || p.anim || p.winner != null) return;
  p.anim = { pending: true };
  p.outcomePlayed = false;
  if (p.clock) p.clock.running = false;
  const shoot = document.querySelector("#shoot");
  if (shoot) shoot.disabled = true;
  p.startBalls = cloneBalls(p.balls);
  p.undoSnap = {
    balls: cloneBalls(p.balls),
    scores: [...p.scores],
    runs: [...p.runs],
    lastRuns: [...(p.lastRuns || [0, 0])],
    high: [...p.high],
    innings: [...p.innings],
    turn: p.turn,
    inning: p.inning,
    cue: p.cue,
    message: p.message,
    breakShot: p.breakShot,
    winner: p.winner,
    runHistory: [...(p.runHistory || [])],
    shotCount: p.shotCount || 0,
  };
  const result = simulateShot(shotOpts(p));
  animateShot(p, result, (res) => {
    judgeGameShot(p, res);
    if (p.clock) resetClock(p.clock, false);
    if (p.winner == null) aimAtRed(p);
    p.preview = null;
    p.trails = null;
    p.trailHits = null;
    p.badgeAlpha = 0;
    refreshPreview();
    render();
  });
}

function saveLayoutNote(balls, extras = {}) {
  const note = blankNote();
  note.title = extras.title || L("saveLayout");
  note.balls = cloneBalls(balls);
  note.memo = extras.memo || "";
  state.notes.unshift(note);
  persistNotes();
  state.toast = L("savedNote");
}

function langSwitch() {
  return `
    <div class="lang-switch" role="group" aria-label="${L("language")}">
      <button data-lang="vi" class="${state.lang === "vi" ? "is-on" : ""}" type="button">VI</button>
      <button data-lang="en" class="${state.lang === "en" ? "is-on" : ""}" type="button">EN</button>
    </div>`;
}

function brandIcon(size = 24) {
  return `<svg viewBox="0 0 32 32" width="${size}" height="${size}" aria-hidden="true">
    <path d="M5 23 L16 7 L27 16" fill="none" stroke="#93C5FD" stroke-width="1.6" stroke-dasharray="2.5 2" stroke-linecap="round"></path>
    <circle cx="8.5" cy="21.5" r="4.2" fill="#FAF9F2"></circle>
    <circle cx="9.8" cy="20.7" r="0.9" fill="#DC2626"></circle>
    <circle cx="16.5" cy="10" r="4" fill="#FACC15"></circle>
    <circle cx="24" cy="18.5" r="4" fill="#EF4444"></circle>
  </svg>`;
}

function brandMark() {
  return `<a class="brand-lockup" href="/" data-home>
    <span class="brand-logo" aria-hidden="true">${brandIcon(24)}</span>
    <span class="brand-mark">${L("brandMark")}</span>
  </a>`;
}

function iconSvg(name) {
  const paths = {
    login: '<path d="M10 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4"/><path d="M14 12H8"/><path d="m12 9 3 3-3 3"/>',
    home: '<path d="M4 11.5 12 4l8 7.5V20a1 1 0 0 1-1 1h-5v-6H10v6H5a1 1 0 0 1-1-1z"/>',
    rotate: '<path d="M20 12a8 8 0 1 1-2.2-5.5"/><path d="M20 4v5h-5"/>',
    tune: '<path d="M4 7h10"/><path d="M18 7h2"/><circle cx="16" cy="7" r="2"/><path d="M4 17h2"/><path d="M10 17h10"/><circle cx="8" cy="17" r="2"/>',
    volume: '<path d="M4 10v4h3l4 3V7L7 10H4z"/><path d="M16 9.5a3.5 3.5 0 0 1 0 5"/><path d="M18.2 7.5a6.5 6.5 0 0 1 0 9"/>',
    mute: '<path d="M4 10v4h3l4 3V7L7 10H4z"/><path d="m16 10 5 5"/><path d="m21 10-5 5"/>',
    play: '<path d="M8 6.5v11l9-5.5z"/>',
    lock: '<rect x="6" y="11" width="12" height="9" rx="1.5"/><path d="M9 11V8a3 3 0 0 1 6 0v3"/>',
    close: '<path d="M7 7l10 10M17 7 7 17"/>',
    more: '<circle cx="6" cy="12" r="1.4" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none"/><circle cx="18" cy="12" r="1.4" fill="currentColor" stroke="none"/>',
    check: '<path d="m6 12 4 4 8-8"/>',
  };
  return `<svg class="ui-icon" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${paths[name] || ""}</svg>`;
}

function homeIconButton() {
  return `<button class="home-icon" id="goHome" type="button" aria-label="${L("home")}" title="${L("home")}">${iconSvg("home")}</button>`;
}

function muteButton() {
  const muted = sfx.state().muted;
  return `<button class="icon-btn" id="muteBtn" type="button" aria-label="${muted ? L("unmute") : L("mute")}" title="${muted ? L("unmute") : L("mute")}">${iconSvg(muted ? "mute" : "volume")}</button>`;
}

function isHomeMobile() {
  return window.innerWidth < 768;
}

function followLevel(stroke) {
  const num = Math.round((Number(stroke) || 0) * 100);
  if (num <= 12) return L("followStop");
  if (num <= 37) return L("followShort");
  if (num <= 62) return L("followMid");
  if (num <= 87) return L("followLong");
  return L("followPush");
}

function sessionElapsed(p) {
  const started = p.sessionStartedAt || Date.now();
  const sec = Math.max(0, Math.floor((Date.now() - started) / 1000));
  const mm = String(Math.floor(sec / 60)).padStart(2, "0");
  const ss = String(sec % 60).padStart(2, "0");
  return `${mm}:${ss}`;
}

function touchPercent(p) {
  const touch = touchFraction(p.balls, p.cue, p.aim);
  return touch ? touch.percent : 0;
}

function nestedBallSvg(p) {
  const ui = spinToUi(p.spin);
  const sx = 21 + ui.ux * 7;
  const sy = 22 - ui.uy * 7;
  return `<svg class="nested-balls" viewBox="0 0 56 44" aria-hidden="true">
    <circle cx="35" cy="22" r="16.5" fill="#FACC15" stroke="#CBD5E1" stroke-width="1"></circle>
    <circle cx="21" cy="22" r="17.5" fill="#FAF9F2" stroke="#0D47C5" stroke-width="2"></circle>
    <circle cx="21" cy="22" r="11" fill="none" stroke="#CBD5E1" stroke-width="0.75"></circle>
    <line x1="21" y1="5" x2="21" y2="39" stroke="#CBD5E1" stroke-width="0.75"></line>
    <line x1="4" y1="22" x2="38" y2="22" stroke="#CBD5E1" stroke-width="0.75"></line>
    <circle class="contact-dot" cx="${sx.toFixed(2)}" cy="${sy.toFixed(2)}" r="3.2" fill="#DC2626"></circle>
  </svg>`;
}

function powerRing(force, mobile) {
  const pct = Math.round((Number(force) || 0) * 100);
  const circ = 113.1;
  const size = mobile ? 48 : 56;
  return `<span class="power-ring" style="width:${size}px;height:${size}px">
    <svg viewBox="0 0 44 44" aria-hidden="true">
      <circle cx="22" cy="22" r="18" fill="#EFEEEA" stroke="#CBD5E1" stroke-width="3.5"></circle>
      <circle class="power-ring-fg" cx="22" cy="22" r="18" fill="none" stroke="#15803D" stroke-width="3.5" stroke-linecap="round" stroke-dasharray="${circ}" stroke-dashoffset="${(circ * (1 - pct / 100)).toFixed(1)}"></circle>
    </svg>
    <b id="powerVal">${pct}</b>
  </span>`;
}

function nav() {
  return `
    <div class="topbar">
      ${brandMark()}
      <div class="nav">
        ${state.route === "table" || state.route === "note" ? `${isMobilePlay() ? "" : `<button id="rotateTable" type="button">${L("rotateTable")} ${currentRotation()}°</button>`}<button id="tableSettings" type="button">${L("tableSettings")}</button>` : ""}
        ${langSwitch()}
        ${muteButton()}
      </div>
    </div>
  `;
}

function goHome() {
  state.route = "home";
  state.settingsOpen = false;
  state.loginOpen = false;
  state.storeOpen = false;
  state.langMenuOpen = false;
  state.mobileNavOpen = false;
  unlockLandscape();
  if (location.pathname !== "/") history.pushState({}, "", "/");
  render();
}

function enterFreePlay() {
  startPlay("free");
  if (location.pathname !== "/play") history.pushState({}, "", "/play");
}

function enterDuoMatch() {
  startPlay("duo", null, 25);
  if (location.pathname !== "/match") history.pushState({}, "", "/match");
}

function arenaLogoSvg() {
  return `<svg class="arena-logo-mark" viewBox="0 0 64 64" width="38" height="38" aria-hidden="true">
    <path d="M32 4 L60 32 L32 60 L4 32 Z" fill="#091f42" stroke="#f8fafc" stroke-width="2.6" stroke-linejoin="round"/>
    <path d="M32 11 L53 32 L32 53 L11 32 Z" fill="none" stroke="#38bdf8" stroke-width="2" stroke-linejoin="round"/>
    <polyline points="22,25 18,39 33,23 42,41 34,39" fill="none" stroke="#38bdf8" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
    <circle cx="22" cy="25" r="5" fill="#ffffff"/>
    <circle cx="33" cy="23" r="5" fill="#f5ca6c"/>
    <circle cx="34" cy="39" r="5" fill="#ef4444"/>
    <circle cx="32" cy="4" r="1.6" fill="#f5ca6c"/>
    <circle cx="60" cy="32" r="1.6" fill="#f5ca6c"/>
    <circle cx="32" cy="60" r="1.6" fill="#f5ca6c"/>
    <circle cx="4" cy="32" r="1.6" fill="#f5ca6c"/>
  </svg>`;
}

function arenaIcon(name) {
  const icons = {
    globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3a14 14 0 0 1 0 18"/><path d="M12 3a14 14 0 0 0 0 18"/>',
    chevronDown: '<path d="m6 9 6 6 6-6"/>',
    chevronRight: '<path d="m9 6 6 6-6 6"/>',
    arrowRight: '<path d="M5 12h14"/><path d="m13 6 6 6-6 6"/>',
    play: '<path d="M8.5 6.5v11l9-5.5-9-5.5Z"/>',
    users: '<circle cx="9.5" cy="8.5" r="3.2" fill="currentColor" stroke="none"/><path d="M3.5 18.5c0-3 2.7-5 6-5s6 2 6 5" fill="currentColor" stroke="none"/><circle cx="17" cy="9.5" r="2.4" fill="currentColor" stroke="none"/><path d="M15.6 13.8c2.6.2 4.9 1.8 4.9 4.5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
    tag: '<path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V4h9l8.6 8.6a2 2 0 0 1 0 2.8Z"/><circle cx="7.5" cy="8.5" r="1.4" fill="currentColor" stroke="none"/>',
    notes: '<rect x="5" y="4.5" width="14" height="16" rx="2"/><path d="M9 3.5h6v3H9z"/><path d="M8.5 10.5h7"/><path d="M8.5 14h7"/><path d="M8.5 17.5h4.5"/>',
    bag: '<path d="M6 8h12l1 12.5H5L6 8Z"/><path d="M9 8V6.5a3 3 0 0 1 6 0V8"/>',
    balls: '<circle cx="6.5" cy="12" r="2.4" fill="currentColor" stroke="none"/><circle cx="17.5" cy="6.5" r="2.4" fill="currentColor" stroke="none"/><circle cx="17.5" cy="17.5" r="2.4" fill="currentColor" stroke="none"/><path d="M8.8 10.8 15.2 7.7M8.8 13.2l6.4 3.1"/>',
    menu: '<path d="M4 7h16"/><path d="M4 12h16"/><path d="M4 17h16"/>',
    close: '<path d="M6 6l12 12M18 6 6 18"/>',
  };
  return `<svg class="arena-svg" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${icons[name] || ""}</svg>`;
}

function googleLogoSvg(size = 20) {
  return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true">
    <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82Z"/>
    <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24Z"/>
    <path fill="#FBBC05" d="M5.27 14.29A7.12 7.12 0 0 1 4.9 12c0-.79.14-1.56.37-2.29V6.62H1.29A11.96 11.96 0 0 0 0 12c0 1.92.46 3.74 1.29 5.38l3.98-3.09Z"/>
    <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96Z"/>
  </svg>`;
}

function featureLabel(action) {
  const map = {
    free: L("authFeatureFree"),
    duo: L("authFeatureDuo"),
    notes: L("authFeatureNotes"),
    store: L("authFeatureStore"),
    profile: L("authFeatureProfile"),
  };
  return map[action] || "";
}

function runHomeAction(action) {
  state.mobileNavOpen = false;
  state.langMenuOpen = false;
  state.userMenuOpen = false;
  if (action === "free") {
    enterFreePlay();
  } else if (action === "duo") {
    enterDuoMatch();
  } else if (action === "notes") {
    state.route = "notes";
    render();
  } else if (action === "store") {
    state.storeOpen = true;
    state.loginOpen = false;
    render();
  } else if (action === "profile") {
    state.userMenuOpen = true;
    render();
  }
}

function requireAuth(action) {
  if (state.user) {
    runHomeAction(action);
    return;
  }
  state.pendingAction = action;
  state.loginOpen = true;
  state.loginStep = "welcome";
  state.loginError = "";
  state.storeOpen = false;
  state.langMenuOpen = false;
  state.mobileNavOpen = false;
  state.userMenuOpen = false;
  render();
}

function completeGoogleLogin(account, demo = false) {
  const email = (account.email || "").trim().toLowerCase();
  const name = (account.name || email.split("@")[0] || "Player").trim();
  const user = {
    sub: account.sub || "",
    name,
    email,
    picture: account.picture || "",
    initials: userInitials(name, email),
    color: account.color || "#1d4ed8",
    provider: "google",
    demo: Boolean(demo),
  };
  state.user = user;
  saveUser(user);
  const next = state.pendingAction;
  state.pendingAction = null;
  state.loginOpen = false;
  state.loginStep = "welcome";
  state.loginError = "";
  if (next && next !== "profile") {
    runHomeAction(next);
  } else {
    render();
  }
}

function signOutUser() {
  const current = state.user;
  googleSignOut(current);
  state.user = null;
  saveUser(null);
  state.userMenuOpen = false;
  state.pendingAction = null;
  goHome();
}

function renderAvatar(user, sizeClass = "") {
  if (user.picture) {
    return `<img class="arena-user-avatar is-img${sizeClass}" src="${user.picture}" alt="" referrerpolicy="no-referrer" />`;
  }
  return `<span class="arena-user-avatar${sizeClass}" style="background:${user.color || "#1d4ed8"}">${user.initials}</span>`;
}

function renderHome() {
  const langLabel = state.lang === "vi" ? "VI" : "EN";
  const heroTitleText = `${L("homeHeroTitleLeft")}-${L("homeHeroTitleRight")}`;
  const titleMarkup = state.lang === "en"
    ? `<h1 class="arena-title-wrap" aria-label="3-CUSHION"><img class="arena-title-img" src="/title-3cushion-wordmark.png" alt="3-CUSHION" /></h1>`
    : `<h1 class="arena-title">${heroTitleText}</h1>`;
  const user = state.user;
  const authControl = user
    ? `<div class="arena-user-wrap">
        <button class="arena-user-btn" id="userMenuBtn" type="button" aria-expanded="${state.userMenuOpen ? "true" : "false"}">
          ${renderAvatar(user)}
          <span class="arena-user-name">${user.name}</span>
          ${arenaIcon("chevronDown")}
        </button>
        ${state.userMenuOpen ? `<div class="arena-user-menu" role="menu">
          <div class="arena-user-meta">
            ${renderAvatar(user, " is-lg")}
            <div>
              <b>${user.name}</b>
              <small>${user.email}</small>
            </div>
          </div>
          <div class="arena-user-badge">${googleLogoSvg(14)}<span>${user.demo ? L("authSignedInDemo") : L("authSignedInAs")}</span></div>
          <button type="button" class="arena-user-item" id="userOpenNotes">${arenaIcon("notes")}<span>${L("homeNotesTitle")}</span></button>
          <button type="button" class="arena-user-item is-danger" id="signOutBtn">${arenaIcon("close")}<span>${L("authSignOut")}</span></button>
        </div>` : ""}
      </div>`
    : `<button class="arena-login-btn" id="loginBtn" type="button">${L("navLogin")}</button>`;
  const pendingLabel = featureLabel(state.pendingAction);
  const authSub = pendingLabel
    ? L("authRequiredSub", { feature: pendingLabel })
    : L("loginLead");
  const googleReady = isGoogleOAuthConfigured();
  app.innerHTML = `
    <div class="arena-shell">
      <div class="arena-bg-glow" aria-hidden="true"></div>
      <div class="arena-visual" aria-hidden="true">
        <img class="arena-hero-img" src="/hero-table-cut.png" alt="" />
      </div>

      <header class="arena-header">
        <div class="arena-header-inner">
          <div class="arena-brand-group">
            <a class="arena-brand" href="/" data-home>
              ${arenaLogoSvg()}
              <span class="arena-brand-words">
                <b>CAROM</b>
                <small>3C LAB</small>
              </span>
            </a>
            <span class="arena-brand-divider" aria-hidden="true"></span>
            <span class="arena-brand-sub">${L("arenaSub")}</span>
          </div>

          <nav class="arena-nav" aria-label="Primary">
            <button class="arena-nav-link is-active" type="button" data-arena-nav="play">${L("navPlay")}</button>
            <button class="arena-nav-link is-disabled" type="button" data-arena-nav="notes" disabled aria-disabled="true">${L("navNotes")}</button>
            <button class="arena-nav-link is-disabled" type="button" data-arena-nav="store" disabled aria-disabled="true">${L("navStore")}</button>
            <button class="arena-nav-link is-disabled" type="button" data-arena-nav="profile" disabled aria-disabled="true">${L("navProfile")}</button>
          </nav>

          <div class="arena-actions">
            <div class="arena-lang-wrap">
              <button class="arena-lang-btn" id="arenaLangToggle" type="button" aria-expanded="${state.langMenuOpen ? "true" : "false"}">
                ${arenaIcon("globe")}
                <span>${langLabel}</span>
                ${arenaIcon("chevronDown")}
              </button>
              ${state.langMenuOpen ? `<div class="arena-lang-menu" role="menu">
                <button type="button" data-lang="en" class="${state.lang === "en" ? "is-on" : ""}">English (EN)</button>
                <button type="button" data-lang="vi" class="${state.lang === "vi" ? "is-on" : ""}">Tiếng Việt (VI)</button>
              </div>` : ""}
            </div>
            <button class="arena-login-btn is-disabled" id="loginBtn" type="button" disabled aria-disabled="true">${L("navLogin")}</button>
            <button class="arena-menu-btn" id="arenaMenuBtn" type="button" aria-label="Menu" aria-expanded="${state.mobileNavOpen ? "true" : "false"}">${arenaIcon(state.mobileNavOpen ? "close" : "menu")}</button>
          </div>
        </div>
        ${state.mobileNavOpen ? `<div class="arena-mobile-nav">
          <button class="arena-mobile-link is-active" type="button" data-arena-nav="play">${L("navPlay")}</button>
          <button class="arena-mobile-link is-disabled" type="button" data-arena-nav="notes" disabled aria-disabled="true">${L("navNotes")}</button>
          <button class="arena-mobile-link is-disabled" type="button" data-arena-nav="store" disabled aria-disabled="true">${L("navStore")}</button>
          <button class="arena-mobile-link is-disabled" type="button" data-arena-nav="profile" disabled aria-disabled="true">${L("navProfile")}</button>
          <button class="arena-mobile-link is-login is-disabled" type="button" disabled aria-disabled="true">${L("navLogin")}</button>
        </div>` : ""}
      </header>

      <main class="arena-main">
        <div class="arena-content">
          <p class="arena-eyebrow"><i></i><span>${L("homeEyebrow")}</span></p>
          ${titleMarkup}
          <p class="arena-tagline"><strong>${L("homeTaglineLead")}</strong> <span>${L("homeTaglineAccent")}</span></p>
          <p class="arena-desc">${L("homeHeroDesc")}</p>

          <div class="arena-modes">
            <button class="arena-card arena-card-free" id="enterFree" type="button">
              <svg class="arena-card-wm-svg" viewBox="0 0 140 140" aria-hidden="true">
                <polygon points="36,16 122,70 36,124" fill="rgba(56,189,248,0.08)" stroke="rgba(186,230,253,0.22)" stroke-width="1.8" />
                <polygon points="52,38 102,70 52,102" fill="none" stroke="rgba(167,139,250,0.22)" stroke-width="1.4" />
              </svg>
              <svg class="arena-card-aurora" viewBox="0 0 320 180" preserveAspectRatio="none" aria-hidden="true">
                <path d="M-20,165 C55,95 140,145 340,20" fill="none" stroke="rgba(139,92,246,0.28)" stroke-width="2" />
                <path d="M-10,185 C80,115 170,155 340,55" fill="none" stroke="rgba(56,189,248,0.28)" stroke-width="1.4" />
              </svg>
              <div class="arena-card-head">
                <span class="arena-icon-circle is-blue">${arenaIcon("play")}</span>
                <div class="arena-card-copy">
                  <h2>${L("homeFreeTitle")}</h2>
                  <p>${L("homeFreeDesc")}</p>
                </div>
              </div>
              <span class="arena-cta-lime">
                <span>${L("homeFreeCta")}</span>
                ${arenaIcon("arrowRight")}
              </span>
            </button>

            <button class="arena-card arena-card-duo is-temp-disabled" id="enterDuo" type="button" disabled aria-disabled="true">
              <span class="arena-lock-badge">${L("tempLockedBadge")}</span>
              <svg class="arena-card-silk" viewBox="0 0 320 180" preserveAspectRatio="none" aria-hidden="true">
                <path d="M60,180 C150,110 210,70 330,10" fill="none" stroke="rgba(56,189,248,0.25)" stroke-width="2.2" />
                <path d="M110,190 C190,120 250,90 340,38" fill="none" stroke="rgba(255,255,255,0.75)" stroke-width="3" />
                <path d="M140,195 C210,130 270,105 345,62" fill="none" stroke="rgba(125,211,252,0.38)" stroke-width="1.6" />
              </svg>
              <div class="arena-card-head">
                <span class="arena-icon-circle is-light">${arenaIcon("users")}</span>
                <div class="arena-card-copy">
                  <h2>${L("homeDuoTitle")}</h2>
                  <p>${L("homeDuoDesc")}</p>
                </div>
              </div>
              <div class="arena-price-bar">
                <span class="arena-price-main">
                  <span class="arena-price-tag">${arenaIcon("tag")}</span>
                  <b>${L("homeDuoPrice")}</b>
                  <small>${L("homeDuoPerRoom")}</small>
                </span>
                <span class="arena-price-split">
                  <small>${L("homeDuoSplitLabel")}</small>
                  <b>${L("homeDuoSplitVal")}</b>
                </span>
                <span class="arena-price-go">${arenaIcon("arrowRight")}</span>
              </div>
            </button>
          </div>

          <div class="arena-secondary">
            <button class="arena-mini-card is-temp-disabled" id="openNotes" type="button" disabled aria-disabled="true">
              <span class="arena-mini-icon">${arenaIcon("notes")}</span>
              <span class="arena-mini-copy">
                <strong>${L("homeNotesTitle")}</strong>
                <small>${L("homeNotesDesc")}</small>
              </span>
              <span class="arena-lock-badge is-mini">${L("tempLockedBadge")}</span>
            </button>
            <button class="arena-mini-card is-temp-disabled" id="openStore" type="button" disabled aria-disabled="true">
              <span class="arena-mini-icon">${arenaIcon("bag")}</span>
              <span class="arena-mini-copy">
                <strong>${L("homeStoreTitle")}</strong>
                <small>${L("homeStoreDesc")}</small>
              </span>
              <span class="arena-lock-badge is-mini">${L("tempLockedBadge")}</span>
            </button>
          </div>

          <div class="arena-formats">
            <div class="arena-format-pills">
              <span class="arena-pill"><strong>UMB</strong><small>- WORLD -</small></span>
              <span class="arena-pill"><strong>PBA</strong><small>PRO TOUR</small></span>
            </div>
            <div class="arena-format-note">
              <b>${L("homeFormatTitle")}</b>
              <span>${L("homeFormatNote")}</span>
            </div>
          </div>
        </div>
      </main>

      <footer class="arena-footer">
        <span>${L("homeBottomStrip")}</span>
      </footer>

      ${state.loginOpen ? `<div class="arena-modal gauth-modal" id="loginModal" role="dialog" aria-modal="true" aria-label="${L("authRequiredTitle")}">
        <div class="arena-modal-card gauth-card">
          <button class="gauth-close" id="closeLogin" type="button" aria-label="${L("close")}">${arenaIcon("close")}</button>
          ${state.loginStep === "accounts" ? `
            <div class="gauth-chooser-head">
              <button class="gauth-back" id="gauthBack" type="button">← ${L("authBack")}</button>
              <div class="gauth-google-brand">${googleLogoSvg(28)}</div>
              <h3>${L("authChooseTitle")}</h3>
              <p>${L("authChooseSub")}</p>
            </div>
            <div class="gauth-accounts">
              ${DEMO_GOOGLE_ACCOUNTS.map((acc, idx) => `
                <button class="gauth-account-row" type="button" data-demo-google="${idx}">
                  <span class="gauth-acc-avatar" style="background:${acc.color}">${userInitials(acc.name, acc.email)}</span>
                  <span class="gauth-acc-info">
                    <b>${acc.name}</b>
                    <small>${acc.email}</small>
                  </span>
                  <span class="gauth-acc-chev">${arenaIcon("chevronRight")}</span>
                </button>`).join("")}
            </div>
            <div class="gauth-divider"><span>${L("authOtherAccount")}</span></div>
            <form id="gauthCustomForm" class="gauth-custom-form">
              <input id="gauthName" type="text" placeholder="${L("authNamePh")}" autocomplete="name" />
              <input id="gauthEmail" type="email" placeholder="${L("authEmailPh")}" autocomplete="email" required />
              ${state.loginError ? `<p class="gauth-error">${state.loginError}</p>` : ""}
              <button class="gauth-submit-btn" type="submit">${L("authUseAccount")}</button>
            </form>
          ` : `
            <div class="gauth-hero">
              <div class="gauth-logo">
                ${arenaLogoSvg()}
                <span class="arena-brand-words"><b>CAROM</b><small>3C LAB</small></span>
              </div>
              <h3>${L("authRequiredTitle")}</h3>
              <p>${pendingLabel ? `<span class="gauth-feature-chip">${pendingLabel}</span>` : ""}${authSub}</p>
            </div>
            ${googleReady
              ? `<div class="gauth-gis-host" id="googleBtnHost"><span class="gauth-loading">${L("authLoadingGoogle")}</span></div>`
              : `<div class="gauth-setup-box">
                  <b>${L("authSetupTitle")}</b>
                  <ol>
                    <li>${L("authSetupStep1")}</li>
                    <li>${L("authSetupStep2")}</li>
                    <li>${L("authSetupStep3")}</li>
                  </ol>
                </div>
                <button class="gauth-demo-link" id="googleSignInBtn" type="button">${googleLogoSvg(16)}<span>${L("authTryDemo")}</span></button>`}
            ${state.loginError ? `<p class="gauth-error">${state.loginError}</p>` : ""}
          `}
        </div>
      </div>` : ""}

      ${state.storeOpen ? `<div class="arena-modal" id="storeModal" role="dialog" aria-modal="true">
        <div class="arena-modal-card">
          <div class="arena-modal-head">
            <div>
              <h3>${L("storeSoonTitle")}</h3>
              <p>${L("storeSoonLead")}</p>
            </div>
            <button class="arena-modal-close" id="closeStore" type="button" aria-label="${L("close")}">${arenaIcon("close")}</button>
          </div>
          <div class="arena-modal-actions">
            <button class="arena-modal-submit" id="storeGoPlay" type="button">${L("homeFreeCta")}</button>
          </div>
        </div>
      </div>` : ""}
    </div>
  `;

  app.querySelector("#enterFree").onclick = () => enterFreePlay();
  // Temporarily disabled while Free Play runs without login
  const langToggle = app.querySelector("#arenaLangToggle");
  if (langToggle) {
    langToggle.onclick = (event) => {
      event.stopPropagation();
      state.langMenuOpen = !state.langMenuOpen;
      state.userMenuOpen = false;
      render();
    };
  }
  const menuBtn = app.querySelector("#arenaMenuBtn");
  if (menuBtn) {
    menuBtn.onclick = () => {
      state.mobileNavOpen = !state.mobileNavOpen;
      render();
    };
  }
  app.querySelectorAll("[data-arena-nav]").forEach((btn) => {
    btn.onclick = () => {
      if (btn.disabled) return;
      if (btn.dataset.arenaNav === "play") enterFreePlay();
    };
  });
  const shell = app.querySelector(".arena-shell");
  if (shell && (state.langMenuOpen || state.userMenuOpen)) {
    shell.addEventListener("click", (event) => {
      if (state.langMenuOpen && !event.target.closest(".arena-lang-wrap")) {
        state.langMenuOpen = false;
        render();
      } else if (state.userMenuOpen && !event.target.closest(".arena-user-wrap")) {
        state.userMenuOpen = false;
        render();
      }
    });
  }
  const closeLogin = app.querySelector("#closeLogin");
  if (closeLogin) closeLogin.onclick = () => {
    state.loginOpen = false;
    state.loginStep = "welcome";
    state.pendingAction = null;
    state.loginError = "";
    render();
  };
  const loginModal = app.querySelector("#loginModal");
  if (loginModal) loginModal.onclick = (event) => {
    if (event.target === loginModal) {
      state.loginOpen = false;
      state.loginStep = "welcome";
      state.pendingAction = null;
      state.loginError = "";
      render();
    }
  };
  const googleBtnHost = app.querySelector("#googleBtnHost");
  if (googleBtnHost && state.loginOpen && state.loginStep === "welcome" && googleReady) {
    renderGoogleButton(googleBtnHost, {
      locale: state.lang,
      onSuccess: (googleUser) => completeGoogleLogin(googleUser, false),
      onError: () => {
        state.loginError = L("authGoogleError");
        render();
      },
    });
  }
  const googleSignInBtn = app.querySelector("#googleSignInBtn");
  if (googleSignInBtn) googleSignInBtn.onclick = () => {
    state.loginStep = "accounts";
    state.loginError = "";
    render();
  };
  const gauthBack = app.querySelector("#gauthBack");
  if (gauthBack) gauthBack.onclick = () => {
    state.loginStep = "welcome";
    state.loginError = "";
    render();
  };
  app.querySelectorAll("[data-demo-google]").forEach((btn) => {
    btn.onclick = () => {
      const acc = DEMO_GOOGLE_ACCOUNTS[Number(btn.dataset.demoGoogle)];
      if (acc) completeGoogleLogin(acc, true);
    };
  });
  const gauthCustomForm = app.querySelector("#gauthCustomForm");
  if (gauthCustomForm) gauthCustomForm.onsubmit = (event) => {
    event.preventDefault();
    const emailEl = app.querySelector("#gauthEmail");
    const nameEl = app.querySelector("#gauthName");
    const email = (emailEl?.value || "").trim();
    if (!email || !email.includes("@")) {
      state.loginError = state.lang === "vi" ? "Vui lòng nhập email hợp lệ." : "Please enter a valid email.";
      render();
      return;
    }
    completeGoogleLogin({ name: nameEl?.value || "", email, color: "#0284c7" }, true);
  };
  const closeStore = app.querySelector("#closeStore");
  if (closeStore) closeStore.onclick = () => {
    state.storeOpen = false;
    render();
  };
  const storeModal = app.querySelector("#storeModal");
  if (storeModal) storeModal.onclick = (event) => {
    if (event.target === storeModal) {
      state.storeOpen = false;
      render();
    }
  };
  const storeGoPlay = app.querySelector("#storeGoPlay");
  if (storeGoPlay) storeGoPlay.onclick = () => {
    state.storeOpen = false;
    enterFreePlay();
  };
}

function renderPlayLobby() {
  app.innerHTML = `
    <div class="shell">
      ${nav()}
      <div class="grid-2">
        <section class="card stack">
          <h2>${L("solo")}</h2>
          <p>${L("soloHint")}</p>
          <label class="field">${L("race")}<input id="raceSolo" type="number" min="1" max="50" value="10" /></label>
          <button class="btn btn-primary" id="startSolo">${L("startSolo")}</button>
        </section>
        <section class="card stack">
          <h2>${L("duo")}</h2>
          <p>${L("duoHint")}</p>
          <button class="btn btn-primary" id="startDuo">${L("startDuo")}</button>
        </section>
        <section class="card stack">
          <h2>${L("freeTable")}</h2>
          <p>${L("freeHint")}</p>
          <button class="btn" id="startFree">${L("startFree")}</button>
        </section>
      </div>
    </div>
  `;
  app.querySelector("#startSolo").onclick = () => {
    const race = Number(app.querySelector("#raceSolo")?.value) || 10;
    startPlay("solo", null, race);
  };
  app.querySelector("#startDuo").onclick = () => {
    state.checkout = { error: "", ok: null, name: "", card: "" };
    state.route = "checkout";
    render();
  };
  app.querySelector("#startFree").onclick = () => startPlay("free");
}

function renderCheckout() {
  const c = state.checkout || { error: "", ok: null, name: "", card: "" };
  app.innerHTML = `
    <div class="shell">
      ${nav()}
      <section class="card" style="max-width:520px">
        <h2>${L("checkoutTitle")}</h2>
        <p>${L("checkoutLead")}</p>
        <p><b>${L("amount")}:</b> 10.000</p>
        ${
          c.ok
            ? `<div class="banner ok">${L("payOk")}<br>${L("receipt")}: ${c.ok.id}</div>
               <button class="btn btn-primary" id="enterDuo">${L("continueGame")}</button>`
            : `<label class="field">${L("payer")}<input id="payer" value="${(c.name || "").replaceAll('"', "&quot;")}" /></label>
               <label class="field">${L("card")}<input id="card" inputmode="numeric" maxlength="19" value="${(c.card || "").replaceAll('"', "&quot;")}" /></label>
               <p class="muted">${L("cardHint")}</p>
               ${c.error ? `<div class="banner bad">${c.error}</div>` : ""}
               <div class="row">
                 <button class="btn btn-primary" id="payBtn">${L("pay")}</button>
                 <button class="btn" data-go="play">${L("cancel")}</button>
               </div>`
        }
      </section>
    </div>
  `;
  const payBtn = app.querySelector("#payBtn");
  if (payBtn) {
    payBtn.onclick = () => {
      const name = app.querySelector("#payer").value.trim();
      const card = app.querySelector("#card").value;
      const digits = card.replace(/\D/g, "");
      state.checkout = { ...(state.checkout || {}), name, card, error: "", ok: null };
      if (!name) {
        state.checkout.error = L("payNeedName");
        render();
        return;
      }
      if (digits.length !== 16) {
        state.checkout.error = L("payNeedCard");
        render();
        return;
      }
      if (digits.endsWith("0000")) {
        state.checkout.error = L("payFail");
        render();
        return;
      }
      const ticket = { id: `SIM-${Date.now().toString(36).toUpperCase()}`, name, amount: 10000 };
      saveDuoTicket(ticket);
      state.checkout = { error: "", ok: ticket, name, card };
      render();
    };
  }
  const enter = app.querySelector("#enterDuo");
  if (enter) {
    enter.onclick = () => {
      const ticket = loadDuoTicket();
      if (!ticket) {
        state.route = "checkout";
        render();
        return;
      }
      clearDuoTicket();
      startPlay("duo", ticket);
    };
  }
}

function nearEf(ux, n) {
  return Math.abs(Math.abs(ux) * 4 - n) < 0.02;
}

function nearVert(uy, n) {
  return Math.abs(uy * 4 - n) < 0.02;
}

function spinReadoutText(spin) {
  const { ux, uy } = spinToUi(spin);
  const tips = Math.hypot(ux, uy) * 4;
  const vi = state.lang === "vi";
  if (tips < 0.08) return vi ? "Tâm bi · 0 Ef" : "Center · 0 Ef";
  const th = 0.12;
  const v = uy > th ? (vi ? "Trên" : "Top") : uy < -th ? (vi ? "Dưới" : "Bottom") : "";
  const h = ux > th ? (vi ? "Phải" : "Right") : ux < -th ? (vi ? "Trái" : "Left") : "";
  const dir = v && h ? `${v}-${h}` : v || h;
  const shown = tips.toFixed(1);
  return `${shown} Ef · ${dir}`;
}

function spinOuterDialSvg() {
  const cx = 148;
  const rOuter = 132;
  const ticks = Array.from({ length: 60 }, (_, i) => {
    const a = ((i * 6 - 90) * Math.PI) / 180;
    const major = i % 5 === 0;
    const inner = major ? rOuter - 12 : rOuter - 7;
    const outer = rOuter - 2;
    const x1 = cx + Math.cos(a) * inner;
    const y1 = cx + Math.sin(a) * inner;
    const x2 = cx + Math.cos(a) * outer;
    const y2 = cx + Math.sin(a) * outer;
    return `<line class="${major ? "dial-tick-major" : "dial-tick-minor"}" x1="${x1.toFixed(2)}" y1="${y1.toFixed(2)}" x2="${x2.toFixed(2)}" y2="${y2.toFixed(2)}"></line>`;
  }).join("");
  return `<svg class="spin-outer-dial" viewBox="0 0 296 296" aria-hidden="true">
    <circle class="dial-halo" cx="${cx}" cy="${cx}" r="${rOuter}"></circle>
    ${ticks}
    <g class="dial-arc-arrow">
      <path d="M210,16 A142,142 0 0,1 278,94"></path>
      <polyline points="269,86 278,94 282,82"></polyline>
    </g>
    <g class="dial-arc-arrow">
      <path d="M86,280 A142,142 0 0,1 18,202"></path>
      <polyline points="27,210 18,202 14,214"></polyline>
    </g>
  </svg>`;
}

function arenaBallFaceMarkup() {
  const cx = SPIN_VIEW / 2;
  const rings = [0.25, 0.5, 0.75]
    .map((f) => `<circle class="arena-ball-ring" cx="${cx}" cy="${cx}" r="${(f * SPIN_TRAVEL).toFixed(2)}"></circle>`)
    .join("");
  const cross = [0, 30, 60, 90, 120, 150].map((deg) => {
    const a = ((deg - 90) * Math.PI) / 180;
    const major = deg % 90 === 0;
    const inner = 0.25 * SPIN_TRAVEL;
    const outer = SPIN_TRAVEL;
    const x1 = cx + Math.cos(a) * inner;
    const y1 = cx + Math.sin(a) * inner;
    const x2 = cx + Math.cos(a) * outer;
    const y2 = cx + Math.sin(a) * outer;
    const x3 = cx - Math.cos(a) * inner;
    const y3 = cx - Math.sin(a) * inner;
    const x4 = cx - Math.cos(a) * outer;
    const y4 = cx - Math.sin(a) * outer;
    const cls = major ? "arena-ball-spoke is-major" : "arena-ball-spoke";
    return `<line class="${cls}" x1="${x1.toFixed(2)}" y1="${y1.toFixed(2)}" x2="${x2.toFixed(2)}" y2="${y2.toFixed(2)}"></line><line class="${cls}" x1="${x3.toFixed(2)}" y1="${y3.toFixed(2)}" x2="${x4.toFixed(2)}" y2="${y4.toFixed(2)}"></line>`;
  }).join("");
  return `<svg class="spin-face arena-ball-face" viewBox="0 0 ${SPIN_VIEW} ${SPIN_VIEW}" aria-hidden="true">${rings}${cross}<circle class="arena-ball-rim" cx="${cx}" cy="${cx}" r="${SPIN_TRAVEL}"></circle></svg>`;
}

function spinPills(spin) {
  const { ux, uy } = spinToUi(spin);
  const side = [0, 0.5, 1, 1.5, 2];
  const sideMore = [2.5, 3, 3.5, 4];
  const row1 = side
    .map((n) => `<button class="spin-pill ${nearEf(ux, n) ? "is-on" : ""}" data-ef="${n}" type="button">${n} ef</button>`)
    .join("");
  const row2 = `${sideMore
    .map((n) => `<button class="spin-pill ${nearEf(ux, n) ? "is-on" : ""}" data-ef="${n}" type="button">${n} ef</button>`)
    .join("")}<button class="spin-pill is-flip" data-flip="x" type="button" aria-label="${L("flipEnglish")}" ${Math.abs(ux) <= 0.001 ? "disabled" : ""}>⇄</button>`;
  const row3 = `<button class="spin-pill ${nearVert(uy, 0) ? "is-on" : ""}" data-vert="0" type="button">0</button>${[1, 2, 3, 4]
    .map((n) => `<button class="spin-pill ${nearVert(uy, n) ? "is-on" : ""}" data-vert="${n}" type="button">▲ ${n}</button>`)
    .join("")}`;
  const row4 = `${[1, 2, 3, 4]
    .map((n) => `<button class="spin-pill ${nearVert(uy, -n) ? "is-on" : ""}" data-vert="${-n}" type="button">▼ ${n}</button>`)
    .join("")}<button class="spin-pill is-flip" data-flip="y" type="button" aria-label="${L("flipVertical")}" ${Math.abs(uy) <= 0.001 ? "disabled" : ""}>⇅</button>`;
  return { row1, row2, row3, row4 };
}

function spinTabBody(p) {
  const pills = spinPills(p.spin);
  return `
    <div class="spin-dial-stage">
      ${spinOuterDialSvg()}
      <button class="spin-pad spin-clock spin-clock-lg" id="spinTabPad" type="button" aria-label="${L("hitPoint")}">
        ${arenaBallFaceMarkup()}
        <span class="arena-ball-glare" aria-hidden="true"></span>
        <i style="${spinDotStyle(p.spin)}"></i>
      </button>
    </div>
    <div class="spin-readout" id="spinReadout">${spinReadoutText(p.spin)}</div>
    <div class="spin-pill-rows">
      <div class="spin-pill-row">${pills.row1}</div>
      <div class="spin-pill-row">${pills.row2}</div>
      <div class="spin-pill-row">${pills.row3}</div>
      <div class="spin-pill-row">${pills.row4}</div>
    </div>
    <p class="spin-caption">${L("spinCaption")}</p>
  `;
}

function touchWidget(p) {
  const tab = p.touchTab || "touch";
  const touch = touchFraction(p.balls, p.cue, effectiveAimForTouch(p));
  const slices = p.touchSlices || 8;
  const activeSlice = touch ? Math.round(touch.fraction * slices) : 0;
  const percent = activeSlice >= 1 && activeSlice <= slices ? Math.round((activeSlice / slices) * 100) : touch ? touch.percent : 0;
  const sliceButtons = [4, 8, 10, 12]
    .map((n) => `<button class="chip ${slices === n ? "is-on" : ""}" data-slices="${n}">${n} ${L("slices")}</button>`)
    .join("");
  const eighths = Array.from({ length: slices }, (_, i) => {
    const k = i + 1;
    return `<button class="chip ${activeSlice === k ? "is-on" : ""}" data-slice="${k}">${k}/${slices}</button>`;
  }).join("");
  const side = p.touchSide || "left";
  const body = tab === "spin"
    ? spinTabBody(p)
    : `
        <div class="touch-diagram-wrap">
          <svg id="touchCanvas" class="touch-3d-svg" viewBox="0 0 360 196" width="340" height="185" role="slider" aria-label="${L("touchPoint")}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${percent}"></svg>
        </div>
        <div class="touch-readout-row">
          <button class="chip touch-side-btn ${side === "left" ? "is-on" : ""}" data-side="left" type="button">${L("touchLeft")}</button>
          <div class="touch-percent" id="touchPercent">${percent}%</div>
          <button class="chip touch-side-btn ${side === "right" ? "is-on" : ""}" data-side="right" type="button">${L("touchRight")}</button>
        </div>
        <div class="dock-row touch-slice-modes">${sliceButtons}</div>
        <div class="touch-eighths is-count-${slices}">${eighths}</div>
        <p class="spin-caption">${L("touchCaption")}</p>
      `;
  return `
    <div class="touch-modal" id="touchModal" role="dialog" aria-modal="true">
      <div class="touch-card">
        <div class="touch-tabs">
          <div class="touch-seg">
            <button type="button" class="${tab === "spin" ? "is-on" : ""}" data-touch-tab="spin">${L("spin")}</button>
            <button type="button" class="${tab === "touch" ? "is-on" : ""}" data-touch-tab="touch">${L("touchPoint")}</button>
          </div>
        </div>
        ${body}
      </div>
    </div>
  `;
}

function applyTouchAim(p, fraction, side) {
  p.touchSide = side;
  const travelAim = aimForSlice(p.balls, p.cue, effectiveAimForTouch(p), fraction, side);
  // Compensate cue-tip squirt so the cue ball's actual travel line hits the exact requested slice.
  p.aim = travelAim - spinSquirtRad(p.spin);
  p.trails = null;
  p.trailHits = null;
  refreshPreview();
}

function touchDiagram(p) {
  const touch = touchFraction(p.balls, p.cue, effectiveAimForTouch(p));
  const frac = Math.max(0, Math.min(1, touch ? touch.fraction : 0));
  const r = 64;
  const cy = 94;
  const ox = 208;
  const side = p.touchSide || "left";
  const dir = side === "right" ? 1 : -1;
  // Center the pair cleanly so at 50% the red line sits near x=180
  const pairOffset = dir === -1 ? 0 : -56;
  const objX = ox + pairOffset;
  const gap = 2 * r * (1 - frac);
  const cueX = objX + dir * gap;
  const cutX = cueX - dir * r;
  const slices = p.touchSlices || 8;
  const objectId = touch?.objectId || "yellow";
  const cueIsYellow = p.cue === "yellow";

  const ballPalette = {
    yellow: ["#fff199", "#f8c834", "#d99814", "#8a5a04", "rgba(130, 78, 6, 0.34)"],
    red: ["#ff8a96", "#e6243f", "#b00e26", "#640514", "rgba(92, 8, 22, 0.32)"],
    white: ["#ffffff", "#f5f0e3", "#ddd4bf", "#a6987e", "rgba(95, 86, 70, 0.28)"],
  };
  const objPal = ballPalette[objectId] || ballPalette.yellow;
  const cuePal = cueIsYellow ? ballPalette.yellow : ["#ffffff", "#faf6eb", "#e3dac4", "#b0a287", "rgba(110, 96, 74, 0.22)"];

  // Vertical slice lines clipped to the object ball sphere
  const cuts = Array.from({ length: slices - 1 }, (_, i) => {
    const x = objX - r + (2 * r * (i + 1)) / slices;
    return `<line x1="${x.toFixed(2)}" y1="${cy - r}" x2="${x.toFixed(2)}" y2="${cy + r}" stroke="${objPal[4]}" stroke-width="1.35"></line>`;
  }).join("");

  // Soft cast shadow from cue ball onto object ball where they overlap
  const overlapShadowX = dir === -1 ? cueX + 8 : cueX - 8;

  return `
    <defs>
      <radialGradient id="tpObjGrad" cx="34%" cy="28%" r="74%">
        <stop offset="0%" stop-color="${objPal[0]}"/>
        <stop offset="38%" stop-color="${objPal[1]}"/>
        <stop offset="82%" stop-color="${objPal[2]}"/>
        <stop offset="100%" stop-color="${objPal[3]}"/>
      </radialGradient>
      <radialGradient id="tpCueGrad" cx="35%" cy="27%" r="74%">
        <stop offset="0%" stop-color="${cuePal[0]}"/>
        <stop offset="40%" stop-color="${cuePal[1]}"/>
        <stop offset="84%" stop-color="${cuePal[2]}"/>
        <stop offset="100%" stop-color="${cuePal[3]}"/>
      </radialGradient>
      <radialGradient id="tpShadow" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="#1e293b" stop-opacity="0.26"/>
        <stop offset="65%" stop-color="#1e293b" stop-opacity="0.09"/>
        <stop offset="100%" stop-color="#1e293b" stop-opacity="0"/>
      </radialGradient>
      <radialGradient id="tpCast" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="#0f172a" stop-opacity="0.34"/>
        <stop offset="70%" stop-color="#0f172a" stop-opacity="0.1"/>
        <stop offset="100%" stop-color="#0f172a" stop-opacity="0"/>
      </radialGradient>
      <clipPath id="tpObjClip">
        <circle cx="${objX}" cy="${cy}" r="${r - 0.5}"></circle>
      </clipPath>
    </defs>
    <!-- Ground contact shadows -->
    <ellipse cx="${objX}" cy="${cy + r + 4}" rx="${r * 0.92}" ry="11" fill="url(#tpShadow)"></ellipse>
    <ellipse cx="${cueX}" cy="${cy + r + 5}" rx="${r * 0.92}" ry="12" fill="url(#tpShadow)"></ellipse>
    <!-- Object ball with clipped vertical slice lines -->
    <circle cx="${objX}" cy="${cy}" r="${r}" fill="url(#tpObjGrad)"></circle>
    <g clip-path="url(#tpObjClip)">
      ${cuts}
      ${frac > 0.04 ? `<circle cx="${overlapShadowX}" cy="${cy + 3}" r="${r + 2}" fill="url(#tpCast)" opacity="0.62"></circle>` : ""}
    </g>
    <circle cx="${objX}" cy="${cy}" r="${r}" fill="none" stroke="rgba(255,255,255,0.28)" stroke-width="1"></circle>
    <!-- Cue ball in front -->
    <circle cx="${cueX}" cy="${cy}" r="${r}" fill="url(#tpCueGrad)"></circle>
    <ellipse cx="${cueX - r * 0.28}" cy="${cy - r * 0.34}" rx="${r * 0.32}" ry="${r * 0.18}" fill="rgba(255,255,255,0.55)" transform="rotate(-24 ${cueX - r * 0.28} ${cy - r * 0.34})"></ellipse>
    <circle cx="${cueX}" cy="${cy}" r="${r}" fill="none" stroke="rgba(148,136,115,0.22)" stroke-width="1"></circle>
    <!-- Vertical red contact line -->
    <line x1="${cutX.toFixed(2)}" y1="${cy - r - 14}" x2="${cutX.toFixed(2)}" y2="${cy + r + 14}" stroke="rgba(225, 29, 46, 0.28)" stroke-width="6" stroke-linecap="round"></line>
    <line x1="${cutX.toFixed(2)}" y1="${cy - r - 14}" x2="${cutX.toFixed(2)}" y2="${cy + r + 14}" stroke="#e11d2e" stroke-width="2.4" stroke-linecap="round"></line>
  `;
}

function drawTouchCanvas(p) {
  const svg = document.querySelector("#touchCanvas");
  if (!svg) return;
  svg.innerHTML = touchDiagram(p);
}

function applySpin(target, x, y, isPlay) {
  const next = clampTip(x, y);
  target.spin.x = next.x;
  target.spin.y = next.y;
  target.trails = null;
  target.trailHits = null;
  if (isPlay) refreshPreview();
  else refreshNotePreview(target);
  syncShootButton(target);
  paintActive();
  syncSpinUi(target);
}

function applyUiSpin(target, ux, uy, isPlay) {
  const next = uiToSpin(ux, uy);
  applySpin(target, next.x, next.y, isPlay);
}

function syncSpinUi(target) {
  const ui = spinToUi(target.spin);
  const left = ((SPIN_VIEW / 2 + ui.ux * SPIN_TRAVEL) / SPIN_VIEW) * 100;
  const top = ((SPIN_VIEW / 2 - ui.uy * SPIN_TRAVEL) / SPIN_VIEW) * 100;
  document.querySelectorAll(".spin-pad i").forEach((dot) => {
    dot.style.left = `${left}%`;
    dot.style.top = `${top}%`;
  });
  const badge = document.querySelector("#spinBadge");
  if (badge) badge.textContent = spinBadge(target.spin);
  const readout = document.querySelector("#spinReadout");
  if (readout) readout.textContent = spinReadoutText(target.spin);
  const mReadout = document.querySelector("#mSpinReadout");
  if (mReadout) {
    const tips = Math.hypot(target.spin?.x || 0, target.spin?.y || 0) / 0.125;
    mReadout.textContent = tips < 0.08 ? (state.lang === "vi" ? "Tâm · 0" : "Center · 0") : spinBadge(target.spin);
  }
  const contact = document.querySelector(".nested-balls .contact-dot");
  if (contact) {
    contact.setAttribute("cx", String(21 + ui.ux * 7));
    contact.setAttribute("cy", String(22 - ui.uy * 7));
  }
  const arenaContact = document.querySelector(".arena-contact-dot");
  if (arenaContact) {
    arenaContact.setAttribute("cx", String(32 + ui.ux * 14));
    arenaContact.setAttribute("cy", String(32 - ui.uy * 14));
  }
  const spinX = document.querySelector("#spinX");
  const spinY = document.querySelector("#spinY");
  if (spinX) spinX.value = String(target.spin.x);
  if (spinY) spinY.value = String(target.spin.y);
  const { ux, uy } = spinToUi(target.spin);
  document.querySelectorAll("[data-ef]").forEach((btn) => {
    btn.classList.toggle("is-on", nearEf(ux, Number(btn.dataset.ef)));
  });
  document.querySelectorAll("[data-vert]").forEach((btn) => {
    btn.classList.toggle("is-on", nearVert(uy, Number(btn.dataset.vert)));
  });
  const flipX = document.querySelector('[data-flip="x"]');
  const flipY = document.querySelector('[data-flip="y"]');
  if (flipX) flipX.disabled = Math.abs(ux) <= 0.001;
  if (flipY) flipY.disabled = Math.abs(uy) <= 0.001;
}

function bindTouchWidget(p) {
  if (!p.touchOpen) return;
  if ((p.touchTab || "touch") === "touch") {
    drawTouchCanvas(p);
    const svg = app.querySelector("#touchCanvas");
    if (svg) {
      let dragging = false;
      const updateFromPointer = (e) => {
        const pt = localPointer(svg, e.clientX, e.clientY);
        if (!pt.w) return;
        const x = (pt.x / pt.w) * 360;
        const side = p.touchSide || "left";
        const dir = side === "right" ? 1 : -1;
        const objX = 208 + (dir === -1 ? 0 : -56);
        const r = 64;
        const raw = dir === -1 ? (x - (objX - r)) / (2 * r) : ((objX + r) - x) / (2 * r);
        const slices = p.touchSlices || 8;
        const clamped = Math.max(1 / slices, Math.min(1, raw));
        const snapped = Math.max(1, Math.min(slices, Math.round(clamped * slices)));
        applyTouchAim(p, snapped / slices, side);
        drawTouchCanvas(p);
        const pct = Math.round((snapped / slices) * 100);
        const pctEl = app.querySelector("#touchPercent");
        if (pctEl) pctEl.textContent = `${pct}%`;
        svg.setAttribute("aria-valuenow", String(pct));
        app.querySelectorAll("[data-slice]").forEach((btn) => {
          btn.classList.toggle("is-on", Number(btn.dataset.slice) === snapped);
        });
        paintActive();
        syncShootButton(p);
      };
      svg.onpointerdown = (e) => {
        dragging = true;
        svg.setPointerCapture(e.pointerId);
        updateFromPointer(e);
      };
      svg.onpointermove = (e) => {
        if (!dragging) return;
        updateFromPointer(e);
      };
      svg.onpointerup = () => {
        if (!dragging) return;
        dragging = false;
      };
      svg.onpointercancel = () => {
        dragging = false;
      };
    }
  }
  const modal = app.querySelector("#touchModal");
  if (modal) {
    modal.onclick = (event) => {
      if (event.target === modal) {
        p.touchOpen = false;
        render();
      }
    };
  }
  app.querySelectorAll("[data-touch-tab]").forEach((btn) => {
    btn.onclick = () => {
      p.touchTab = btn.dataset.touchTab;
      render();
    };
  });
  bindSpinPad(app.querySelector("#spinTabPad"), p, true);
  app.querySelectorAll("[data-ef]").forEach((btn) => {
    btn.onclick = () => {
      const { ux, uy } = spinToUi(p.spin);
      const side = ux < 0 ? -1 : 1;
      const nextUx = side * (Number(btn.dataset.ef) / 4);
      const kept = clampAxis(nextUx, uy);
      applyUiSpin(p, kept.kept, kept.other, true);
      render();
    };
  });
  app.querySelectorAll("[data-vert]").forEach((btn) => {
    btn.onclick = () => {
      const { ux } = spinToUi(p.spin);
      const nextUy = Number(btn.dataset.vert) / 4;
      const kept = clampAxis(nextUy, ux);
      applyUiSpin(p, kept.other, kept.kept, true);
      render();
    };
  });
  app.querySelectorAll("[data-flip]").forEach((btn) => {
    btn.onclick = () => {
      const { ux, uy } = spinToUi(p.spin);
      if (btn.dataset.flip === "x") {
        if (Math.abs(ux) <= 0.001) return;
        applyUiSpin(p, -ux, uy, true);
      } else {
        if (Math.abs(uy) <= 0.001) return;
        applyUiSpin(p, ux, -uy, true);
      }
      render();
    };
  });
  app.querySelectorAll("[data-slices]").forEach((btn) => {
    btn.onclick = () => {
      p.touchSlices = Number(btn.dataset.slices);
      render();
    };
  });
  app.querySelectorAll("[data-slice]").forEach((btn) => {
    btn.onclick = () => {
      const slices = p.touchSlices || 8;
      applyTouchAim(p, Number(btn.dataset.slice) / slices, p.touchSide || "left");
      render();
    };
  });
  app.querySelectorAll("[data-side]").forEach((btn) => {
    btn.onclick = () => {
      const touch = touchFraction(p.balls, p.cue, effectiveAimForTouch(p));
      applyTouchAim(p, touch?.fraction || 0.5, btn.dataset.side);
      render();
    };
  });
  const canvas = app.querySelector("#touchCanvas");
  if (canvas) {
    const dragAim = (e) => {
      const pt = canvas.createSVGPoint();
      pt.x = e.clientX;
      pt.y = e.clientY;
      const local = pt.matrixTransform(canvas.getScreenCTM().inverse());
      const ox = 140;
      const r = 48;
      const side = local.x < ox ? "left" : "right";
      const frac = Math.max(1 / (p.touchSlices || 8), Math.min(1, 1 - Math.abs(local.x - ox) / (2 * r)));
      applyTouchAim(p, frac, side);
      const label = app.querySelector(".touch-percent");
      if (label) label.textContent = `${Math.round(frac * 100)}%`;
      drawTouchCanvas(p);
      paintActive();
    };
    canvas.onpointerdown = (e) => {
      canvas.setPointerCapture(e.pointerId);
      dragAim(e);
    };
    canvas.onpointermove = (e) => {
      if (e.buttons) dragAim(e);
    };
  }
}

function tableSceneFromPlay(p) {
  return {
    balls: p.balls,
    liveBalls: p.liveBalls,
    cue: p.cue,
    aim: p.aim,
    force: p.force,
    spin: p.spin,
    showSpinFace: !p.anim,
    showGuide: p.showGuide !== false,
    showPreview: Boolean(p.showPreview),
    preview: p.anim ? null : p.preview,
    trails: p.trails,
    trailHits: p.trailHits,
    badgeAlpha: p.badgeAlpha ?? 0,
    force: p.force,
    cueStick: p.cueStick || (p.anim ? null : { pull: p.pull || 0, gapRadii: 0.45 + (p.pull || 0) * 2.4 }),
    cueOrigin: p.cueOrigin || null,
    animating: Boolean(p.anim) && !p.cueStick,
    diamondValues: numberingFor("off"),
    rotation: currentRotation(),
    look: state.look,
  };
}

function arenaContactBallSvg(p) {
  const ui = spinToUi(p.spin);
  const sx = (32 + ui.ux * 14).toFixed(2);
  const sy = (32 - ui.uy * 14).toFixed(2);
  return `<svg class="arena-contact-svg" viewBox="0 0 64 64" width="60" height="60" aria-hidden="true">
    <defs>
      <radialGradient id="fpCueGrad" cx="38%" cy="32%" r="68%">
        <stop offset="0%" stop-color="#FFFDF8" />
        <stop offset="62%" stop-color="#EFE6D3" />
        <stop offset="100%" stop-color="#B9A789" />
      </radialGradient>
      <radialGradient id="fpDotGrad" cx="35%" cy="30%" r="65%">
        <stop offset="0%" stop-color="#FF5A4E" />
        <stop offset="100%" stop-color="#B91C1C" />
      </radialGradient>
    </defs>
    <circle cx="32" cy="32" r="27.5" fill="none" stroke="rgba(148,197,253,0.34)" stroke-width="0.9" />
    <line x1="2" y1="32" x2="9" y2="32" stroke="rgba(148,197,253,0.48)" stroke-width="1" />
    <line x1="55" y1="32" x2="62" y2="32" stroke="rgba(148,197,253,0.48)" stroke-width="1" />
    <line x1="32" y1="2" x2="32" y2="9" stroke="rgba(148,197,253,0.48)" stroke-width="1" />
    <line x1="32" y1="55" x2="32" y2="62" stroke="rgba(148,197,253,0.48)" stroke-width="1" />
    <circle cx="32" cy="32" r="21" fill="url(#fpCueGrad)" stroke="rgba(226,232,240,0.8)" stroke-width="0.9" />
    <ellipse cx="32" cy="32" rx="21" ry="7" fill="none" stroke="rgba(120,96,64,0.28)" stroke-width="0.7" />
    <ellipse cx="32" cy="32" rx="21" ry="14" fill="none" stroke="rgba(120,96,64,0.22)" stroke-width="0.7" />
    <ellipse cx="32" cy="32" rx="7" ry="21" fill="none" stroke="rgba(120,96,64,0.28)" stroke-width="0.7" />
    <ellipse cx="32" cy="32" rx="14" ry="21" fill="none" stroke="rgba(120,96,64,0.22)" stroke-width="0.7" />
    <line x1="11" y1="32" x2="53" y2="32" stroke="rgba(120,96,64,0.34)" stroke-width="0.8" />
    <line x1="32" y1="11" x2="32" y2="53" stroke="rgba(120,96,64,0.34)" stroke-width="0.8" />
    <circle class="arena-contact-dot" cx="${sx}" cy="${sy}" r="4.1" fill="url(#fpDotGrad)" stroke="#fff" stroke-width="0.9" />
  </svg>`;
}

function mobileSpinFaceMarkup() {
  const cx = SPIN_VIEW / 2;
  const ticks = [0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330].map((deg) => {
    const a = ((deg - 90) * Math.PI) / 180;
    const major = deg % 90 === 0;
    const r1 = SPIN_TRAVEL - (major ? 12 : 7);
    const r2 = SPIN_TRAVEL - 1;
    return `<line class="${major ? "mplay-tick-major" : "mplay-tick-minor"}" x1="${(cx + Math.cos(a) * r1).toFixed(1)}" y1="${(cx + Math.sin(a) * r1).toFixed(1)}" x2="${(cx + Math.cos(a) * r2).toFixed(1)}" y2="${(cx + Math.sin(a) * r2).toFixed(1)}"></line>`;
  }).join("");
  return `<svg class="spin-face mplay-spin-svg" viewBox="0 0 ${SPIN_VIEW} ${SPIN_VIEW}" aria-hidden="true">
    <circle class="mplay-spin-ring" cx="${cx}" cy="${cx}" r="${(SPIN_TRAVEL * 0.33).toFixed(1)}"></circle>
    <circle class="mplay-spin-ring" cx="${cx}" cy="${cx}" r="${(SPIN_TRAVEL * 0.66).toFixed(1)}"></circle>
    <line class="mplay-spin-axis" x1="${cx - SPIN_TRAVEL}" y1="${cx}" x2="${cx + SPIN_TRAVEL}" y2="${cx}"></line>
    <line class="mplay-spin-axis" x1="${cx}" y1="${cx - SPIN_TRAVEL}" x2="${cx}" y2="${cx + SPIN_TRAVEL}"></line>
    ${ticks}
    <circle class="mplay-spin-rim" cx="${cx}" cy="${cx}" r="${SPIN_TRAVEL}"></circle>
  </svg>`;
}

function mobilePowerTicksMarkup() {
  return Array.from({ length: 21 }, (_, i) => {
    const major = i % 5 === 0;
    return `<i class="${major ? "is-major" : ""}"></i>`;
  }).join("");
}

function bindVerticalPower(el, p) {
  if (!el) return;
  let activeId = null;
  const fill = el.querySelector(".mplay-power-fill");
  const thumb = el.querySelector(".mplay-power-thumb");
  const valEl = app.querySelector("#powerVal");
  const hiddenInput = app.querySelector("#force");
  const applyFromEvent = (e) => {
    const pt = localPointer(el, e.clientX, e.clientY);
    const ratio = Math.max(0, Math.min(1, 1 - pt.y / Math.max(1, pt.h)));
    const force = Math.max(0.15, Math.min(1, 0.15 + ratio * 0.85));
    p.force = Math.round(force * 100) / 100;
    p.pull = p.force;
    p.trails = null;
    p.trailHits = null;
    const pct = Math.round(p.force * 100);
    const fillPct = Math.round(((p.force - 0.15) / 0.85) * 100);
    if (fill) fill.style.height = `${fillPct}%`;
    if (thumb) thumb.style.bottom = `${fillPct}%`;
    if (valEl) valEl.textContent = String(pct);
    if (hiddenInput) hiddenInput.value = String(p.force);
    el.setAttribute("aria-valuenow", String(pct));
    refreshPreview();
    syncShootButton(p);
    paintActive();
  };
  el.onpointerdown = (e) => {
    activeId = e.pointerId;
    el.setPointerCapture(e.pointerId);
    applyFromEvent(e);
  };
  el.onpointermove = (e) => {
    if (activeId !== e.pointerId) return;
    applyFromEvent(e);
  };
  const end = (e) => {
    if (activeId === e.pointerId) activeId = null;
  };
  el.onpointerup = end;
  el.onpointercancel = end;
}

function renderMobilePlay(p) {
  const isDuo = p.mode === "duo";
  const powerPct = Math.round((Number(p.force) || 0) * 100);
  const powerFill = Math.round(((Math.max(0.15, Math.min(1, Number(p.force) || 0.15)) - 0.15) / 0.85) * 100);
  const muted = sfx.state().muted;
  const clock = p.clock || blankClock(40);
  const clockTone = clock.enabled ? shotClockTone(clock.left) : "is-off";
  const tips = Math.hypot(p.spin?.x || 0, p.spin?.y || 0) / 0.125;
  const mSpinText = tips < 0.08 ? (state.lang === "vi" ? "Tâm · 0" : "Center · 0") : spinBadge(p.spin);
  const strokeButtons = [
    ["followStop", 0],
    ["followShort", 0.25],
    ["followMid", 0.5],
    ["followLong", 0.75],
    ["followPush", 1],
  ].map(([key, val]) =>
    `<button type="button" class="fp-stroke-btn mplay-stroke-btn ${followLevel(p.stroke) === L(key) ? "is-on" : ""}" data-stroke="${val}">${L(key)}</button>`
  ).join("");
  const msgTone = p.lastShot?.valid || p.winner != null ? "is-good" : (p.shotCount > 0 ? "is-warn" : "is-info");
  const winnerOverlay = p.winner != null && isDuo ? `
    <div class="arena-modal" id="winnerModal" role="dialog" aria-modal="true">
      <div class="arena-modal-card fp-winner-card">
        <p class="fp-winner-kicker">${L("matchOverTitle")}</p>
        <div class="fp-winner-head">
          <span class="fp-winner-ball ${p.winner === 1 ? "is-yellow" : "is-white"}"></span>
          <h2>${p.winner === 0 ? L("p1MatchName") : L("p2MatchName")}</h2>
        </div>
        <p class="fp-winner-sub">${L("winnerLabel")} · ${p.scores[0]} – ${p.scores[1]}</p>
        <div class="fp-winner-stats">
          <div><small>${L("inning")}</small><b>${p.inning}</b></div>
          <div><small>${L("avg")}</small><b>${average(p, p.winner)}</b></div>
          <div><small>${L("highRun")}</small><b>${p.high[p.winner]}</b></div>
        </div>
        <div class="fp-winner-actions">
          <button class="arena-modal-submit" id="rematchBtn" type="button">${L("rematchBtn")}</button>
          <button class="fp-glass-btn" id="winnerHomeBtn" type="button">${L("backHomeBtn")}</button>
        </div>
      </div>
    </div>` : "";

  const hudInner = isDuo ? `
    <div class="mplay-hud-player ${p.turn === 0 ? "is-active" : ""}">
      <span class="mplay-hud-dot"></span>
      <span class="mplay-hud-label">${L("p1MatchName")}</span>
      <b>${p.scores[0]}</b>
    </div>
    <span class="mplay-hud-sep"></span>
    <span class="mplay-hud-stat">${L("inning")}: <b>${p.inning || 1}</b></span>
    <span class="mplay-hud-sep"></span>
    <div class="mplay-hud-player is-yellow ${p.turn === 1 ? "is-active" : ""}">
      <span class="mplay-hud-dot is-yellow"></span>
      <span class="mplay-hud-label">${L("p2MatchName")}</span>
      <b>${p.scores[1]}</b>
    </div>
    ${clock.enabled ? `<button class="mplay-clock-pill ${clockTone}" id="pauseClock" type="button" title="${clock.paused ? L("resumeClock") : L("pauseClock")}"><span class="clock-left ${clockTone}">${clock.left}</span>s</button>` : ""}
  ` : `
    <div class="mplay-hud-mode">
      <span class="mplay-hud-cue" aria-hidden="true"><i></i></span>
      <span>${L("you").toUpperCase()} · ${state.lang === "vi" ? "TỰ TẬP" : "PRACTICE MODE"}</span>
    </div>
    <div class="mplay-hud-stats">
      <span>${L("score")}: <b>${p.scores[0]}</b></span>
      <span>${L("inning")}: <b>${p.innings[0]}</b></span>
      <span>${L("avg").toUpperCase()}: <b>${average(p, 0)}</b></span>
      <span>${L("highRun")}: <b>${p.high[0]}</b></span>
    </div>
    ${clock.enabled ? `<button class="mplay-clock-pill ${clockTone}" id="pauseClock" type="button" title="${clock.paused ? L("resumeClock") : L("pauseClock")}"><span class="clock-left ${clockTone}">${clock.left}</span>s</button>` : ""}
  `;

  app.innerHTML = `
    <div class="${tableShellClass()}${isDuo ? " is-duo-match" : ""}">
      <div class="fp-arena-bg" aria-hidden="true"></div>
      <div class="mplay-layout">
        <div class="mplay-stage-col">
          <div class="mplay-hud${isDuo ? " is-duo" : ""}">
            ${hudInner}
          </div>
          <main class="fp-main fp-arena-main mplay-main">
            ${isDuo && (p.messageKey || p.message) ? `<div class="fp-match-toast ${msgTone}" role="status" aria-live="polite">${p.messageKey ? L(p.messageKey, p.messageVars || {}) : p.message}</div>` : ""}
            <div class="play-stage">
              <div class="play-main">
                <div class="table-wrap mplay-table-wrap"><canvas class="table" id="table"></canvas></div>
              </div>
            </div>
          </main>
        </div>

        <aside class="mplay-panel" aria-label="Controls">
          <div class="mplay-top-actions">
            <button class="fp-glass-btn mplay-reset-btn" id="resetBreak" type="button" title="${isDuo ? L("resetMatchLabel") : L("resetBreak")}">
              ${iconSvg("rotate")}
              <span>${L("resetShort")}</span>
            </button>
            <button class="fp-icon-glass mplay-icon-btn ${p.toolsOpen ? "is-on" : ""}" id="toolsOpen" type="button" aria-expanded="${p.toolsOpen ? "true" : "false"}" aria-label="${L("moreTools")}" title="${L("moreTools")}">${iconSvg("more")}</button>
            <button class="fp-icon-glass mplay-icon-btn" id="tableSettings" type="button" aria-label="${L("tableSettings")}" title="${L("tableSettings")}">${iconSvg("tune")}</button>
            <button class="fp-icon-glass mplay-exit-btn" id="goHome" type="button" aria-label="${L("exitTable")}" title="${L("exitTable")}">${iconSvg("login")}</button>
          </div>

          <div class="mplay-controls">
            <div class="mplay-power-col">
              <span class="mplay-col-label">${L("powerPct").replace(/\s*%$/, "").toUpperCase()}</span>
              <div class="mplay-power-body">
                <div class="mplay-power-ticks" aria-hidden="true">${mobilePowerTicksMarkup()}</div>
                <div class="mplay-power-track" id="mPowerTrack" role="slider" aria-label="${L("powerPct")}" aria-valuemin="15" aria-valuemax="100" aria-valuenow="${powerPct}">
                  <div class="mplay-power-rail">
                    <div class="mplay-power-fill" style="height:${powerFill}%"></div>
                    <div class="mplay-power-thumb" style="bottom:${powerFill}%"></div>
                  </div>
                </div>
                <b class="mplay-power-val"><span id="powerVal">${powerPct}</span><small>%</small></b>
              </div>
              <input id="force" type="range" min="0.15" max="1" step="0.01" value="${p.force}" hidden />
            </div>

            <div class="mplay-spin-col">
              <button class="mplay-spin-head" id="touchOpen" type="button" title="${L("contactLabel")}">
                <span>CONTACT / SPIN</span>
                <span class="mplay-spin-expand" aria-hidden="true">⤢</span>
              </button>
              <span class="mplay-english-arc is-top" aria-hidden="true">
                <svg viewBox="0 0 88 18" width="82" height="16"><path d="M12,15 Q44,2 76,15" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/><polyline points="16,9 12,15 19,16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/><polyline points="72,9 76,15 69,16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>
                <small>English</small>
              </span>
              <button class="spin-pad mplay-spin-ball" id="mobileSpinPad" type="button" aria-label="${L("hitPoint")}">
                ${mobileSpinFaceMarkup()}
                <span class="mplay-spin-glare" aria-hidden="true"></span>
                <i style="${spinDotStyle(p.spin)}"></i>
              </button>
              <div class="mplay-spin-readout" id="mSpinReadout">${mSpinText}</div>
            </div>
          </div>

          <div class="mplay-stroke-block">
            <span class="mplay-col-label">${L("stroke")}</span>
            <div class="fp-stroke-seg mplay-stroke-seg" role="group" aria-label="${L("stroke")}">
              ${strokeButtons}
            </div>
            <input id="stroke" type="range" min="0" max="1" step="0.01" value="${p.stroke}" hidden />
          </div>

          <button class="fp-shoot-btn mplay-shoot-btn ${p.preview?.valid ? "is-good" : ""}" id="shoot" type="button" ${p.anim || p.winner != null ? "disabled" : ""}>
            <span class="fp-shoot-inner mplay-shoot-inner">
              <span class="fp-shoot-ball${isDuo && p.turn === 1 ? " is-yellow" : ""}" aria-hidden="true"><i></i></span>
              <span>${L("shootUpper")}</span>
            </span>
          </button>

          <div class="tools-pop fp-arena-tools mplay-tools-pop" ${p.toolsOpen ? "" : "hidden"}>
            <button class="chip" id="touchPointQuick" type="button">${L("touchPoint")} · ${touchPercent(p)}%</button>
            <button class="chip" id="undoShot" type="button" ${p.undoSnap && !p.anim ? "" : "disabled"}>${L("undoBack")}</button>
            <button class="chip" id="muteBtn" type="button">${muted ? L("unmute") : L("mute")}</button>
            <button class="chip" id="aimLeft" type="button">−0.1°</button>
            <button class="chip" id="aimRight" type="button">+0.1°</button>
            ${isDuo ? "" : `<button class="chip ${p.breakSide === "left" ? "is-on" : ""}" id="sideLeft">${L("breakLeft")}</button>
            <button class="chip ${p.breakSide === "right" ? "is-on" : ""}" id="sideRight">${L("breakRight")}</button>
            <button class="chip ${p.movingBalls ? "is-on" : ""}" id="move">${L("moveBalls")}</button>`}
            <button class="chip ${p.showGuide !== false ? "is-on" : ""}" id="guide">${L("aimGuide")}</button>
            <button class="chip preview-toggle ${p.showPreview ? "is-on" : ""}" id="previewPath">${L("previewPath")}</button>
            ${clock.enabled ? `<button class="chip" id="extendClock" type="button" ${clock.extensions > 0 ? "" : "disabled"}>${L("extendClock")}</button>` : ""}
          </div>
        </aside>
      </div>

      ${p.touchOpen ? touchWidget(p) : ""}
      ${state.settingsOpen ? settingsPanel() : ""}
      ${winnerOverlay}
    </div>
  `;

  bindTable(app.querySelector("#table"), p, true);
  bindVerticalPower(app.querySelector("#mPowerTrack"), p);
  bindSpinPad(app.querySelector("#mobileSpinPad"), p, true, { direct: true });
  const touchPointQuick = app.querySelector("#touchPointQuick");
  if (touchPointQuick) touchPointQuick.onclick = () => {
    p.toolsOpen = false;
    p.touchOpen = true;
    p.touchTab = "touch";
    p.touchSide = touchSideFromAim(p.balls, p.cue, effectiveAimForTouch(p));
    render();
  };
  const stroke = app.querySelector("#stroke");
  const syncStrokeUi = () => {
    const level = followLevel(p.stroke);
    app.querySelectorAll(".fp-stroke-btn").forEach((btn) => {
      btn.classList.toggle("is-on", followLevel(Number(btn.dataset.stroke)) === level);
    });
  };
  app.querySelectorAll(".fp-stroke-btn").forEach((btn) => {
    btn.onclick = () => {
      p.stroke = Number(btn.dataset.stroke);
      if (stroke) stroke.value = String(p.stroke);
      refreshPreview();
      syncStrokeUi();
      paintActive();
    };
  });
  app.querySelector("#touchOpen").onclick = () => {
    p.toolsOpen = false;
    p.touchOpen = !p.touchOpen;
    if (p.touchOpen) {
      p.touchTab = "spin";
      p.touchSide = touchSideFromAim(p.balls, p.cue, effectiveAimForTouch(p));
    }
    render();
  };
  bindTouchWidget(p);
  const nudge = (deg) => {
    p.aim += (deg * Math.PI) / 180;
    p.trails = null;
    refreshPreview();
    paintActive();
  };
  const aimLeft = app.querySelector("#aimLeft");
  const aimRight = app.querySelector("#aimRight");
  if (aimLeft) aimLeft.onclick = () => nudge(-0.1);
  if (aimRight) aimRight.onclick = () => nudge(0.1);
  const move = app.querySelector("#move");
  if (move) move.onclick = () => {
    p.movingBalls = !p.movingBalls;
    render();
  };
  const guide = app.querySelector("#guide");
  if (guide) guide.onclick = () => {
    p.showGuide = !p.showGuide;
    render();
  };
  const previewPath = app.querySelector("#previewPath");
  if (previewPath) previewPath.onclick = () => {
    p.showPreview = !p.showPreview;
    render();
  };
  const toolsOpen = app.querySelector("#toolsOpen");
  if (toolsOpen) toolsOpen.onclick = () => {
    p.dockPop = "";
    p.touchOpen = false;
    p.toolsOpen = !p.toolsOpen;
    render();
  };
  const applyBreak = (side) => {
    p.breakSide = side;
    p.balls = breakBalls(side, p.cue);
    p.startBalls = cloneBalls(p.balls);
    aimAtRed(p);
    p.trails = null;
    p.trailHits = null;
    p.lastShot = null;
    p.message = "";
    p.breakShot = p.mode !== "free";
    refreshPreview();
    render();
  };
  const resetBreak = app.querySelector("#resetBreak");
  const sideLeft = app.querySelector("#sideLeft");
  const sideRight = app.querySelector("#sideRight");
  if (resetBreak) resetBreak.onclick = () => {
    if (isDuo) startPlay("duo", null, p.race || 25);
    else applyBreak(p.breakSide);
  };
  const rematchBtn = app.querySelector("#rematchBtn");
  if (rematchBtn) rematchBtn.onclick = () => startPlay("duo", null, p.race || 25);
  const winnerHomeBtn = app.querySelector("#winnerHomeBtn");
  if (winnerHomeBtn) winnerHomeBtn.onclick = () => goHome();
  if (sideLeft) sideLeft.onclick = () => applyBreak("left");
  if (sideRight) sideRight.onclick = () => applyBreak("right");
  app.querySelector("#shoot").onclick = shootPlay;
  const undo = app.querySelector("#undoShot");
  if (undo) undo.onclick = () => undoPlay();
  app.querySelectorAll("#goHome").forEach((homeBtn) => {
    homeBtn.onclick = () => goHome();
  });
  bindHud(p);
  paintActive();
  armAimClock();
}

function renderTable() {
  const p = state.play;
  if (!p) {
    if (PLAY_ONLY) {
      startPlay("free");
      return;
    }
    state.route = "play";
    render();
    return;
  }
  if (isMobilePlay()) {
    renderMobilePlay(p);
    return;
  }
  const mobile = isMobilePlay();
  const modeBanner = p.mode === "duo" ? L("modeBannerDuo") : p.mode === "solo" ? L("modeBannerSolo") : L("modeBannerFree");
  const langLabel = state.lang === "vi" ? "VI" : "EN";
  const powerPct = Math.round((Number(p.force) || 0) * 100);
  const powerFill = Math.round(((Math.max(0.15, Math.min(1, Number(p.force) || 0.15)) - 0.15) / 0.85) * 100);
  const strokeButtons = [
    ["followStop", 0],
    ["followShort", 0.25],
    ["followMid", 0.5],
    ["followLong", 0.75],
    ["followPush", 1],
  ].map(([key, val]) =>
    `<button type="button" class="fp-stroke-btn ${followLevel(p.stroke) === L(key) ? "is-on" : ""}" data-stroke="${val}">${L(key)}</button>`
  ).join("");
  const muted = sfx.state().muted;

  const isDuo = p.mode === "duo";
  const msgTone = p.lastShot?.valid || p.winner != null ? "is-good" : (p.shotCount > 0 ? "is-warn" : "is-info");
  const winnerOverlay = p.winner != null && isDuo ? `
    <div class="arena-modal" id="winnerModal" role="dialog" aria-modal="true">
      <div class="arena-modal-card fp-winner-card">
        <p class="fp-winner-kicker">${L("matchOverTitle")}</p>
        <div class="fp-winner-head">
          <span class="fp-winner-ball ${p.winner === 1 ? "is-yellow" : "is-white"}"></span>
          <h2>${p.winner === 0 ? L("p1MatchName") : L("p2MatchName")}</h2>
        </div>
        <p class="fp-winner-sub">${L("winnerLabel")} · ${p.scores[0]} – ${p.scores[1]}</p>
        <div class="fp-winner-stats">
          <div><small>${L("inning")}</small><b>${p.inning}</b></div>
          <div><small>${L("avg")}</small><b>${average(p, p.winner)}</b></div>
          <div><small>${L("highRun")}</small><b>${p.high[p.winner]}</b></div>
        </div>
        <div class="fp-winner-actions">
          <button class="arena-modal-submit" id="rematchBtn" type="button">${L("rematchBtn")}</button>
          <button class="fp-glass-btn" id="winnerHomeBtn" type="button">${L("backHomeBtn")}</button>
        </div>
      </div>
    </div>` : "";

  const earCapSvg = (side) => {
    const suffix = side === "left" ? "L" : "R";
    return `<svg class="fp-ear-cap is-${side}" width="48" height="60" viewBox="0 0 48 60" aria-hidden="true">
      <defs>
        <linearGradient id="fpEarFill${suffix}" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="58">
          <stop offset="0%" stop-color="#19345d"/>
          <stop offset="100%" stop-color="#0b1e3b"/>
        </linearGradient>
        <linearGradient id="fpEarStroke${suffix}" gradientUnits="userSpaceOnUse" x1="0" y1="58" x2="46" y2="0">
          <stop offset="0%" stop-color="#7dd3fc" stop-opacity="0.56"/>
          <stop offset="55%" stop-color="#bae6fd" stop-opacity="0.82"/>
          <stop offset="100%" stop-color="#bae6fd" stop-opacity="0.62"/>
        </linearGradient>
      </defs>
      <path d="M0,0 L46,0 L34,32 C28,48 18,58 0,58 Z" fill="url(#fpEarFill${suffix})"/>
      <path d="M0,58 C18,58 28,48 34,32 L46,0" fill="none" stroke="url(#fpEarStroke${suffix})" stroke-width="1.5"/>
    </svg>`;
  };
  const bannerCapSvg = (side) => {
    const suffix = side === "left" ? "L" : "R";
    return `<svg class="fp-banner-cap is-${side}" width="56" height="56" viewBox="0 0 56 56" aria-hidden="true">
      <defs>
        <linearGradient id="fpWing${suffix}" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="48" y2="48">
          <stop offset="0%" stop-color="#0f3d5e" stop-opacity="0.92"/>
          <stop offset="100%" stop-color="#22d3ee" stop-opacity="0.68"/>
        </linearGradient>
        <linearGradient id="fpBanFill${suffix}" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="52">
          <stop offset="0%" stop-color="#1d3c63" stop-opacity="0.98"/>
          <stop offset="100%" stop-color="#0e223f" stop-opacity="0.98"/>
        </linearGradient>
        <linearGradient id="fpBanStroke${suffix}" gradientUnits="userSpaceOnUse" x1="18" y1="0" x2="56" y2="52">
          <stop offset="0%" stop-color="#7dd3fc" stop-opacity="0.85"/>
          <stop offset="62%" stop-color="#f7dc96" stop-opacity="0.95"/>
          <stop offset="100%" stop-color="#ffeab3" stop-opacity="1"/>
        </linearGradient>
      </defs>
      <path d="M0,0 L56,0 L56,48 L36,48 Q26,48 19,37 Z" fill="url(#fpWing${suffix})" opacity="0.78"/>
      <path d="M18,0 L56,0 L56,52 L50,52 Q40,52 33,41 Z" fill="url(#fpBanFill${suffix})"/>
      <path d="M18,0 L33,41 Q40,52 50,52 L56,52" fill="none" stroke="url(#fpBanStroke${suffix})" stroke-width="2"/>
    </svg>`;
  };

  app.innerHTML = `
    <div class="${tableShellClass()}${isDuo ? " is-duo-match" : ""}">
      <div class="fp-arena-bg" aria-hidden="true"></div>
      <header class="fp-arena-bar">
        <div class="fp-header-rail" aria-hidden="true"></div>
        <div class="fp-bar-left-group">
          <div class="fp-bar-ear fp-ear-left">
            <div class="fp-ear-body is-left">
              <a class="fp-brand-pill" href="/" data-home>
                ${arenaLogoSvg()}
                <span class="arena-brand-words">
                  <b>CAROM</b>
                  <small>3C LAB <i class="fp-arena-dash"></i></small>
                </span>
              </a>
              <span class="fp-ear-divider fp-brand-sub-sep" aria-hidden="true"></span>
              <span class="fp-brand-sub">${L("arenaSub")}</span>
            </div>
            ${earCapSvg("left")}
          </div>
        </div>

        <div class="fp-mode-banner" aria-live="polite">
          ${bannerCapSvg("left")}
          <div class="fp-banner-body"><span>${modeBanner}</span></div>
          ${bannerCapSvg("right")}
        </div>

        <div class="fp-bar-right-group">
          ${isDuo ? "" : `<button class="fp-glass-btn fp-rotate-btn" id="rotateTable" type="button" title="${L("rotateTable")} ${currentRotation()}°" aria-label="${L("rotateTable")}">
            ${iconSvg("rotate")}
            ${mobile ? "" : `<span>${L("rotateShort")}</span>`}
          </button>`}
          <button class="fp-icon-glass fp-mute-btn" id="muteBtn" type="button" aria-label="${muted ? L("unmute") : L("mute")}" title="${muted ? L("unmute") : L("mute")}">${iconSvg(muted ? "mute" : "volume")}</button>
          <div class="fp-bar-ear fp-ear-right">
            ${earCapSvg("right")}
            <div class="fp-ear-body is-right">
              <div class="arena-lang-wrap">
                <button class="arena-lang-btn fp-lang-btn" id="fpLangToggle" type="button" aria-expanded="${state.langMenuOpen ? "true" : "false"}">
                  ${arenaIcon("globe")}
                  <span>${langLabel}</span>
                  ${arenaIcon("chevronDown")}
                </button>
                ${state.langMenuOpen ? `<div class="arena-lang-menu" role="menu">
                  <button type="button" data-lang="en" class="${state.lang === "en" ? "is-on" : ""}">English (EN)</button>
                  <button type="button" data-lang="vi" class="${state.lang === "vi" ? "is-on" : ""}">Tiếng Việt (VI)</button>
                </div>` : ""}
              </div>
              <span class="fp-ear-divider" aria-hidden="true"></span>
              <button class="fp-glass-btn fp-settings-btn" id="tableSettings" type="button" title="${L("tableSettings")}">
                ${iconSvg("tune")}
                ${mobile ? "" : `<span>${L("tableSettings")}</span>`}
              </button>
              <button class="fp-exit-btn" id="goHome" type="button" title="${L("exitTable")}">
                ${iconSvg("login")}
                ${mobile ? "" : `<span>${L("exitTable")}</span>`}
              </button>
            </div>
          </div>
        </div>
      </header>

      <div class="fp-workspace">
        ${mobile ? `<div class="mobile-cards fp-mobile-cards${isDuo ? " is-duo" : ""}">
          <section class="fp-clock-card">${playHud(p)}</section>
          ${scoreCard(p)}
        </div>` : `
        <aside class="fp-side fp-arena-side">
          <section class="fp-clock-card">
            ${playHud(p)}
          </section>
          ${scoreCard(p)}
        </aside>`}

        <main class="fp-main fp-arena-main">
          ${isDuo && (p.messageKey || p.message) ? `<div class="fp-match-toast ${msgTone}" role="status" aria-live="polite">${p.messageKey ? L(p.messageKey, p.messageVars || {}) : p.message}</div>` : ""}
          <div class="play-stage">
            <div class="play-main">
              <div class="table-wrap"><canvas class="table" id="table"></canvas></div>
            </div>
          </div>
        </main>
      </div>

      <footer class="fp-console-wrap">
        <div class="fp-console">
          <button class="fp-contact-btn ${p.touchOpen ? "is-on" : ""}" id="touchOpen" type="button" aria-label="${L("contactLabel")}" title="${L("touchPct", { n: touchPercent(p) })}">
            ${arenaContactBallSvg(p)}
          </button>

          <div class="fp-console-divider" aria-hidden="true"></div>

          <div class="fp-power-group">
            <div class="fp-power-head">
              <span>${L("powerPct")}</span>
              <b><span id="powerVal">${powerPct}</span><small>%</small></b>
            </div>
            <div class="fp-slider-wrap">
              <input id="force" class="fp-power-slider" type="range" min="0.15" max="1" step="0.01" value="${p.force}" style="--fill:${powerFill}%" />
              <div class="fp-slider-scale"><span>0</span><span>100</span></div>
            </div>
          </div>

          <div class="fp-console-divider" aria-hidden="true"></div>

          <div class="fp-stroke-group">
            <span class="fp-group-label">${L("stroke")}</span>
            <div class="fp-stroke-seg" role="group" aria-label="${L("stroke")}">
              ${strokeButtons}
            </div>
            <input id="stroke" type="range" min="0" max="1" step="0.01" value="${p.stroke}" hidden />
          </div>

          <div class="fp-console-actions">
            <button class="fp-glass-btn fp-reset-btn" id="resetBreak" type="button" title="${isDuo ? L("resetMatchLabel") : L("resetBreak")}">
              ${iconSvg("rotate")}
              <span>${L("resetShort")}</span>
            </button>
            <button class="fp-icon-glass fp-tools-btn ${p.toolsOpen ? "is-on" : ""}" id="toolsOpen" type="button" aria-expanded="${p.toolsOpen ? "true" : "false"}" aria-label="${L("moreTools")}" title="${L("moreTools")}">${iconSvg("more")}</button>
            <button class="fp-shoot-btn ${p.preview?.valid ? "is-good" : ""}" id="shoot" type="button" ${p.anim || p.winner != null ? "disabled" : ""}>
              <span class="fp-shoot-inner">
                <span class="fp-shoot-ball${isDuo && p.turn === 1 ? " is-yellow" : ""}" aria-hidden="true"><i></i></span>
                <span>${L("shootUpper")}</span>
              </span>
            </button>
          </div>

          <div class="tools-pop fp-arena-tools" ${p.toolsOpen ? "" : "hidden"}>
            <button class="chip" id="undoShot" type="button" ${p.undoSnap && !p.anim ? "" : "disabled"}>${L("undoBack")}</button>
            <button class="chip" id="aimLeft" type="button">−0.1°</button>
            <button class="chip" id="aimRight" type="button">+0.1°</button>
            ${isDuo ? `<button class="chip" id="rotateTable" type="button">${L("rotateTable")} ${currentRotation()}°</button>` : `<button class="chip ${p.breakSide === "left" ? "is-on" : ""}" id="sideLeft">${L("breakLeft")}</button>
            <button class="chip ${p.breakSide === "right" ? "is-on" : ""}" id="sideRight">${L("breakRight")}</button>
            <button class="chip ${p.movingBalls ? "is-on" : ""}" id="move">${L("moveBalls")}</button>`}
            <button class="chip ${p.showGuide !== false ? "is-on" : ""}" id="guide">${L("aimGuide")}</button>
            <button class="chip preview-toggle ${p.showPreview ? "is-on" : ""}" id="previewPath">${L("previewPath")}</button>
          </div>
        </div>
      </footer>

      ${p.touchOpen ? touchWidget(p) : ""}
      ${state.settingsOpen ? settingsPanel() : ""}
      ${winnerOverlay}
    </div>
  `;
  bindTable(app.querySelector("#table"), p, true);
  const fpLangToggle = app.querySelector("#fpLangToggle");
  if (fpLangToggle) {
    fpLangToggle.onclick = (event) => {
      event.stopPropagation();
      state.langMenuOpen = !state.langMenuOpen;
      render();
    };
  }
  const tableShell = app.querySelector(".is-arena-play");
  if (tableShell && state.langMenuOpen) {
    tableShell.addEventListener("click", (event) => {
      if (!event.target.closest(".arena-lang-wrap")) {
        state.langMenuOpen = false;
        render();
      }
    });
  }
  const force = app.querySelector("#force");
  force.oninput = () => {
    p.force = Number(force.value);
    p.pull = p.force;
    p.trails = null;
    p.trailHits = null;
    refreshPreview();
    const pct = Math.round(p.force * 100);
    const fill = Math.round(((Math.max(0.15, Math.min(1, p.force)) - 0.15) / 0.85) * 100);
    force.style.setProperty("--fill", `${fill}%`);
    const powerVal = app.querySelector("#powerVal");
    if (powerVal) powerVal.textContent = String(pct);
    const shoot = app.querySelector("#shoot");
    if (shoot) shoot.classList.toggle("is-good", Boolean(p.preview?.valid));
    paintActive();
  };
  const stroke = app.querySelector("#stroke");
  const syncStrokeUi = () => {
    const level = followLevel(p.stroke);
    app.querySelectorAll(".fp-stroke-btn").forEach((btn) => {
      btn.classList.toggle("is-on", followLevel(Number(btn.dataset.stroke)) === level);
    });
  };
  app.querySelectorAll(".fp-stroke-btn").forEach((btn) => {
    btn.onclick = () => {
      p.stroke = Number(btn.dataset.stroke);
      if (stroke) stroke.value = String(p.stroke);
      refreshPreview();
      syncStrokeUi();
      paintActive();
    };
  });
  app.querySelector("#touchOpen").onclick = () => {
    p.toolsOpen = false;
    p.touchOpen = !p.touchOpen;
    if (p.touchOpen) {
      p.touchTab = "spin";
      p.touchSide = touchSideFromAim(p.balls, p.cue, effectiveAimForTouch(p));
    }
    render();
  };
  bindTouchWidget(p);
  const nudge = (deg) => {
    p.aim += (deg * Math.PI) / 180;
    p.trails = null;
    refreshPreview();
    paintActive();
  };
  const aimLeft = app.querySelector("#aimLeft");
  const aimRight = app.querySelector("#aimRight");
  if (aimLeft) aimLeft.onclick = () => nudge(-0.1);
  if (aimRight) aimRight.onclick = () => nudge(0.1);
  const spinCenter = app.querySelector("#spinCenter");
  if (spinCenter) spinCenter.onclick = () => {
    p.spin = { x: 0, y: 0 };
    refreshPreview();
    render();
  };
  const move = app.querySelector("#move");
  if (move) move.onclick = () => {
    p.movingBalls = !p.movingBalls;
    render();
  };
  const guide = app.querySelector("#guide");
  if (guide) guide.onclick = () => {
    p.showGuide = !p.showGuide;
    render();
  };
  const previewPath = app.querySelector("#previewPath");
  if (previewPath) previewPath.onclick = () => {
    p.showPreview = !p.showPreview;
    render();
  };
  const toolsOpen = app.querySelector("#toolsOpen");
  if (toolsOpen) toolsOpen.onclick = () => {
    p.dockPop = "";
    p.touchOpen = false;
    p.toolsOpen = !p.toolsOpen;
    render();
  };
  const applyBreak = (side) => {
    p.breakSide = side;
    p.balls = breakBalls(side, p.cue);
    p.startBalls = cloneBalls(p.balls);
    aimAtRed(p);
    p.trails = null;
    p.trailHits = null;
    p.lastShot = null;
    p.message = "";
    p.breakShot = p.mode !== "free";
    refreshPreview();
    render();
  };
  const resetBreak = app.querySelector("#resetBreak");
  const sideLeft = app.querySelector("#sideLeft");
  const sideRight = app.querySelector("#sideRight");
  if (resetBreak) resetBreak.onclick = () => {
    if (isDuo) startPlay("duo", null, p.race || 25);
    else applyBreak(p.breakSide);
  };
  const rematchBtn = app.querySelector("#rematchBtn");
  if (rematchBtn) rematchBtn.onclick = () => startPlay("duo", null, p.race || 25);
  const winnerHomeBtn = app.querySelector("#winnerHomeBtn");
  if (winnerHomeBtn) winnerHomeBtn.onclick = () => goHome();
  if (sideLeft) sideLeft.onclick = () => applyBreak("left");
  if (sideRight) sideRight.onclick = () => applyBreak("right");
  bindSpinPad(app.querySelector("#spinPad"), p, true);
  app.querySelector("#shoot").onclick = shootPlay;
  const undo = app.querySelector("#undoShot");
  if (undo) undo.onclick = () => undoPlay();
  app.querySelectorAll("#goHome").forEach((homeBtn) => {
    homeBtn.onclick = () => goHome();
  });
  bindHud(p);
  paintActive();
  armAimClock();
}

function undoPlay() {
  const p = state.play;
  if (!p || p.anim || !p.undoSnap) return;
  const snap = p.undoSnap;
  p.balls = cloneBalls(snap.balls);
  p.startBalls = cloneBalls(snap.balls);
  p.scores = [...snap.scores];
  p.runs = [...snap.runs];
  p.lastRuns = [...(snap.lastRuns || [0, 0])];
  p.high = [...snap.high];
  p.innings = [...snap.innings];
  p.turn = snap.turn;
  p.inning = snap.inning;
  p.cue = snap.cue;
  p.message = snap.message;
  p.breakShot = snap.breakShot;
  p.winner = snap.winner;
  p.runHistory = [...(snap.runHistory || [])];
  p.shotCount = snap.shotCount || 0;
  p.trails = null;
  p.trailHits = null;
  p.lastShot = null;
  p.undoSnap = null;
  refreshPreview();
  render();
}

function syncShootButton(target) {
  const shoot = document.querySelector("#shoot");
  if (shoot) shoot.classList.toggle("is-good", Boolean(target.preview?.valid));
}

function bindTable(canvas, target, isPlay) {
  let drag = null;
  const pos = (e) => toTable(canvas, e.clientX, e.clientY, currentRotation());

  canvas.onpointerdown = (e) => {
    if (target.anim) return;
    canvas.setPointerCapture(e.pointerId);
    const p = pos(e);
    const ball = hitBall(target.balls, p.x, p.y, isMobilePlay() ? 54 : 16);
    if ((isPlay ? target.movingBalls : target.tool === "place") && ball) {
      drag = { type: "ball", id: ball };
      return;
    }
    if (!isPlay && target.tool === "path") {
      target.paths.push({ points: [{ x: p.x, y: p.y }], dashed: target.pathDashed, color: "#f4f7ff", width: 2.5 });
      drag = { type: "path" };
      return;
    }
    if (!isPlay && target.tool === "text") {
      const text = prompt(L("text"), "") || "";
      if (text) target.texts.push({ x: p.x, y: p.y, text, size: 16, bold: true, color: "#fff" });
      persistCurrentNote();
      render();
      return;
    }
    if (!isPlay && target.tool === "contact") {
      const object = ball && ball !== target.cue ? ball : "red";
      target.contacts = [{ object, cue: target.cue }];
      persistCurrentNote();
      paintActive();
      return;
    }
    if (!isPlay && target.tool === "diamonds") {
      const d = hitDiamond(p.x, p.y);
      if (d) {
        const typed = prompt(L("tapDiamond"), target.diamondValues[d.id] ?? "");
        if (typed !== null) {
          target.diamondMode = "own";
          target.diamondValues = { ...target.diamondValues, [d.id]: typed };
          persistCurrentNote();
          paintActive();
        }
      }
      return;
    }
    const cueBall = target.balls[target.cue];
    const dist = Math.hypot(p.x - cueBall.x, p.y - cueBall.y);
    if (dist < 90) {
      drag = { type: "pull", x: e.clientX, y: e.clientY };
    } else {
      drag = { type: "aim", x: p.x, y: p.y };
      const ang = Math.atan2(p.y - cueBall.y, p.x - cueBall.x);
      target.aim = target.fine ? target.aim + (ang - target.aim) * 0.25 : ang;
      target.trails = null;
      target.trailHits = null;
      if (isPlay) refreshPreview();
      else refreshNotePreview(target);
      syncShootButton(target);
      paintActive();
    }
  };

  canvas.onpointermove = (e) => {
    if (!drag || target.anim) return;
    const p = pos(e);
    if (drag.type === "ball") {
      target.balls[drag.id] = { x: p.x, y: p.y };
      target.balls = separateBalls(target.balls);
      if (isPlay) refreshPreview();
      else refreshNotePreview(target);
      syncShootButton(target);
      paintActive();
    } else if (drag.type === "path") {
      target.paths[target.paths.length - 1].points.push({ x: p.x, y: p.y });
      paintActive();
    } else if (drag.type === "aim") {
      const cueBall = target.balls[target.cue];
      const ang = Math.atan2(p.y - cueBall.y, p.x - cueBall.x);
      if (target.fine) target.aim += (ang - target.aim) * 0.18;
      else target.aim = ang;
      target.trails = null;
      target.trailHits = null;
      if (isPlay) refreshPreview();
      else refreshNotePreview(target);
      syncShootButton(target);
      paintActive();
    } else if (drag.type === "pull") {
      const cueBall = target.balls[target.cue];
      const pull = Math.min(1, Math.hypot(p.x - cueBall.x, p.y - cueBall.y) / 420);
      target.force = Math.max(0.15, pull);
      target.pull = pull;
      const back = Math.atan2(cueBall.y - p.y, cueBall.x - p.x);
      target.aim = back;
      if (isPlay) refreshPreview();
      else refreshNotePreview(target);
      syncShootButton(target);
      paintActive();
    }
  };

  canvas.onpointerup = () => {
    if (drag?.type === "pull" && target.force > 0.18) {
      target.pull = 0;
      if (isPlay) shootPlay();
      else playNoteShot();
    }
    if (drag?.type === "path" || drag?.type === "ball") persistCurrentNote();
    drag = null;
    if (target.pull) target.pull = 0;
  };
}

function persistCurrentNote() {
  const note = currentNote();
  if (!note) return;
  note.updated = Date.now();
  persistNotes();
}

function playNoteShot() {
  const note = currentNote();
  if (!note || note.anim) return;
  note.anim = { pending: true };
  note.outcomePlayed = false;
  note.startBalls = cloneBalls(note.balls);
  const tip = clampTip(note.spin?.x, note.spin?.y);
  const result = simulateShot({
    balls: note.balls,
    cue: note.cue,
    angle: note.aim,
    force: note.force,
    spinX: tip.x,
    spinY: tip.y,
    stroke: note.stroke,
  });
  animateShot(note, result, (res) => {
    playShotOutcome(note, shotIsValid("umb", res), { points: 1, run: 0 });
    note.balls = note.startBalls;
    note.trails = null;
    note.trailHits = null;
    refreshNotePreview(note);
    render();
  });
}

function renderNotes() {
  const q = state.query.trim().toLowerCase();
  const list = state.notes.filter((n) => !q || `${n.title} ${n.memo}`.toLowerCase().includes(q));
  app.innerHTML = `
    <div class="shell">
      ${nav()}
      ${state.storageOk ? "" : `<div class="banner bad">${L("noStorage")}</div>`}
      <div class="row" style="margin-bottom:12px">
        <button class="btn btn-primary" id="newNote">${L("newNote")}</button>
        <input class="title-input" id="search" placeholder="${L("search")}" value="${state.query}" />
        <span class="muted">${L("noteCount", { n: state.notes.length })}</span>
      </div>
      ${
        state.notes.length === 0
          ? `<div class="empty">${L("emptyNotes")}</div>`
          : list.length === 0
            ? `<div class="empty">${L("noMatch")}</div>`
            : `<div class="note-list">${list
                .map(
                  (n) => `<button class="note-item" data-open="${n.id}"><b>${n.title || L("untitled")}</b><div class="muted">${new Date(n.updated).toLocaleString()}</div></button>`,
                )
                .join("")}</div>`
      }
    </div>
  `;
  app.querySelector("#newNote").onclick = () => {
    const note = blankNote();
    state.notes.unshift(note);
    persistNotes();
    state.noteId = note.id;
    state.route = "note";
    refreshNotePreview(note);
    render();
  };
  app.querySelector("#search").oninput = (e) => {
    state.query = e.target.value;
    renderNotes();
    app.querySelector("#search").focus();
  };
  app.querySelectorAll("[data-open]").forEach((btn) => {
    btn.onclick = () => {
      state.noteId = btn.dataset.open;
      state.route = "note";
      refreshNotePreview(currentNote());
      render();
    };
  });
}

function renderNote() {
  const note = currentNote();
  if (!note) {
    state.route = "notes";
    render();
    return;
  }
  app.innerHTML = `
    <div class="shell">
      ${nav()}
      <div class="row">
        <button class="btn" data-go="notes">${L("back")}</button>
        <input class="title-input" id="title" value="${note.title.replaceAll('"', "&quot;")}" />
        <span class="muted">${state.storageOk ? L("saved") : L("saveFailed")}</span>
        <button class="btn btn-danger" id="del">${L("delete")}</button>
      </div>
      <div class="table-wrap" style="margin-top:12px"><canvas class="table" id="table"></canvas></div>
      <div class="dock">
        ${["place", "path", "text", "contact", "diamonds", "shot"]
          .map((tool) => `<button class="chip ${note.tool === tool ? "is-on" : ""}" data-tool="${tool}">${tool === "place" ? L("moveBalls") : L(tool === "diamonds" ? "diamonds" : tool)}</button>`)
          .join("")}
        <button class="chip" data-num="off">${L("off")}</button>
        <button class="chip" data-num="five">${L("five")}</button>
        <button class="chip" data-num="plus">${L("plus")}</button>
        <button class="chip" data-num="equal">${L("equal")}</button>
        <button class="chip" data-num="own">${L("own")}</button>
        <label>${L("force")}<input id="force" type="range" min="0.15" max="1" step="0.01" value="${note.force}" /></label>
        <label>${L("stroke")}<input id="stroke" type="range" min="0" max="1" step="0.01" value="${note.stroke}" /></label>
        <label>${L("spin")} X<input id="spinX" type="range" min="-0.5" max="0.5" step="0.01" value="${note.spin.x}" /></label>
        <label>${L("spin")} Y<input id="spinY" type="range" min="-0.5" max="0.5" step="0.01" value="${note.spin.y}" /></label>
        <button class="chip ${note.cue === "white" ? "is-on" : ""}" data-cue="white">${L("white")}</button>
        <button class="chip ${note.cue === "yellow" ? "is-on" : ""}" data-cue="yellow">${L("yellow")}</button>
        <button class="play-btn ${note.preview?.valid ? "is-good" : ""}" id="shoot">▶</button>
      </div>
      <label class="field">${L("memo")}<textarea id="memo" rows="2" placeholder="${L("memoPh")}">${note.memo || ""}</textarea></label>
      <p class="muted">${
        note.tool === "path" ? L("drawPath") : note.tool === "text" ? L("tapText") : note.tool === "diamonds" ? L("tapDiamond") : L("placeBalls")
      }</p>
    </div>
  `;
  bindTable(app.querySelector("#table"), note, false);
  app.querySelector("#title").onchange = (e) => {
    note.title = e.target.value.trim() || L("untitled");
    persistCurrentNote();
  };
  app.querySelector("#memo").onchange = (e) => {
    note.memo = e.target.value;
    persistCurrentNote();
  };
  app.querySelector("#del").onclick = () => {
    if (!confirm(L("deleteAsk"))) return;
    state.notes = state.notes.filter((n) => n.id !== note.id);
    persistNotes();
    state.route = "notes";
    render();
  };
  app.querySelectorAll("[data-tool]").forEach((btn) => {
    btn.onclick = () => {
      note.tool = btn.dataset.tool;
      render();
    };
  });
  app.querySelectorAll("[data-num]").forEach((btn) => {
    btn.onclick = () => {
      note.diamondMode = btn.dataset.num;
      if (note.diamondMode !== "own") note.diamondValues = numberingFor(note.diamondMode);
      persistCurrentNote();
      paintActive();
    };
  });
  const sync = () => {
    const force = app.querySelector("#force");
    const stroke = app.querySelector("#stroke");
    const spinX = app.querySelector("#spinX");
    const spinY = app.querySelector("#spinY");
    if (!force || !stroke || !spinX || !spinY) return;
    note.force = Number(force.value);
    note.stroke = Number(stroke.value);
    const tip = clampTip(Number(spinX.value), Number(spinY.value));
    note.spin.x = tip.x;
    note.spin.y = tip.y;
    note.trails = null;
    note.trailHits = null;
    refreshNotePreview(note);
    persistCurrentNote();
    const shoot = app.querySelector("#shoot");
    if (shoot) shoot.classList.toggle("is-good", Boolean(note.preview?.valid));
    paintActive();
  };
  ["force", "stroke", "spinX", "spinY"].forEach((id) => {
    app.querySelector(`#${id}`).oninput = sync;
  });
  app.querySelectorAll("[data-cue]").forEach((btn) => {
    btn.onclick = () => {
      note.cue = btn.dataset.cue;
      refreshNotePreview(note);
      persistCurrentNote();
      render();
    };
  });
  app.querySelector("#shoot").onclick = playNoteShot;
  paintActive();
}

function syncArenaSidebarAlign() {
  const ws = document.querySelector(".fp-workspace");
  const side = document.querySelector(".fp-arena-side");
  const canvas = document.querySelector("#table");
  if (!ws || !side || !canvas) return;
  if (window.innerWidth <= 960) {
    side.style.paddingTop = "";
    return;
  }
  const wsTop = ws.getBoundingClientRect().top;
  const wsH = ws.getBoundingClientRect().height;
  const canvasTop = canvas.getBoundingClientRect().top;
  const targetTop = Math.max(0, Math.round(canvasTop - wsTop));
  const gap = parseFloat(getComputedStyle(side).gap || "0");
  const children = [...side.children];
  const contentH = children.reduce((sum, el) => sum + el.getBoundingClientRect().height, 0)
    + gap * Math.max(0, children.length - 1);
  const maxTop = Math.max(0, Math.floor(wsH - contentH));
  side.style.paddingTop = `${Math.min(targetTop, maxTop)}px`;
}

function paintActive() {
  const canvas = document.querySelector("#table");
  if (!canvas) return;
  if (state.route === "table" && state.play) {
    if (!state.play.anim) {
      state.play.trailHits = null;
      state.play.badgeAlpha = 0;
    }
    paintCanvas(canvas, tableSceneFromPlay(state.play));
    requestAnimationFrame(syncArenaSidebarAlign);
  } else if (state.route === "note") {
    const note = currentNote();
    if (!note) return;
    paintCanvas(canvas, {
      balls: note.balls,
      liveBalls: note.liveBalls,
      cue: note.cue,
      aim: note.aim,
      force: note.force,
      spin: note.spin,
      showSpinFace: !note.anim,
      showGuide: true,
      showPreview: true,
      preview: note.anim ? null : note.preview,
      trails: note.trails,
      trailHits: note.trailHits,
      paths: note.paths,
      texts: note.texts,
      contacts: note.contacts,
      diamondValues: note.diamondValues,
      rotation: currentRotation(),
      look: state.look,
      force: note.force,
      cuePull: note.pull || 0,
      cueStick: note.cueStick || (note.anim ? null : { pull: note.pull || 0, gapRadii: 0.45 + (note.pull || 0) * 2.4 }),
      cueOrigin: note.cueOrigin || null,
      animating: Boolean(note.anim) && !note.cueStick,
    });
  }
}

function shotClockColor(left) {
  if (left <= 10) return "#EF4444";
  if (left <= 15) return "#FACC15";
  return "#22C55E";
}

function shotClockTone(left) {
  if (left <= 10) return "is-red";
  if (left <= 15) return "is-amber";
  return "is-green";
}

function clockTotalSeconds(clock) {
  return Math.max(1, clock.duration || 0, clock.left || 0);
}

function clockSecondsOf(clock) {
  return clock?.enabled ? clock.duration : 0;
}

function setPlayClock(seconds) {
  const p = state.play;
  if (!p) return;
  if (clockSecondsOf(p.clock) === seconds) {
    if (state.settingsDraft) state.settingsDraft.clockSeconds = seconds;
    return;
  }
  const extensions = p.clock?.extensions ?? 2;
  const resume = Boolean(p.clock?.running) && seconds !== 0;
  p.clock = blankClock(seconds);
  p.clock.extensions = extensions;
  if (resume && !p.anim && p.winner == null) p.clock.running = true;
  if (state.settingsDraft) state.settingsDraft.clockSeconds = seconds;
}

function playHud(p) {
  const clock = p.clock || blankClock(40);
  const left = clock.enabled ? clock.left : 0;
  const total = clock.enabled ? clockTotalSeconds(clock) : 1;
  const pct = clock.enabled ? Math.max(0, Math.min(1, left / total)) : 0;
  const ring = 2 * Math.PI * 62;
  const tone = clock.enabled ? shotClockTone(left) : "is-off";
  const ringColor = clock.enabled
    ? (left > 15 ? "#22e37d" : left > 10 ? "#facc15" : "#ef4444")
    : "#475569";
  const mobile = isMobilePlay();
  if (mobile) {
    return `
      <div class="fp-clock-mobile">
        <div class="fp-clock-head">
          <span class="fp-clock-title">${L("clockTitle")}</span>
          <b class="clock-left ${tone}">${clock.enabled ? left : L("clockOff")}</b>
        </div>
        <div class="fp-clock-btns">
          <button class="fp-clock-btn" id="pauseClock" type="button" ${clock.enabled ? "" : "disabled"}>${clock.paused ? L("resumeClock") : L("pauseClock")}</button>
          <button class="fp-clock-btn" id="extendClock" type="button" ${clock.enabled && clock.extensions > 0 ? "" : "disabled"}>${L("extendClock")}</button>
        </div>
      </div>`;
  }
  const pills = [33, 40, 50].map((seconds) =>
    `<button class="fp-clock-pill ${clock.enabled && clock.duration === seconds ? "is-on" : ""}" data-clock-pill="${seconds}" type="button">${seconds}</button>`
  ).join("");
  return `
    <div class="fp-clock-wrap">
      <div class="fp-clock-head">
        <span class="fp-clock-title">${L("clockTitle")}</span>
        <div class="fp-clock-pills">${pills}</div>
      </div>
      ${clock.enabled ? `
      <div class="fp-ring-wrap" aria-label="${L("clockTitle")}">
        <svg viewBox="0 0 144 144" class="fp-ring-svg">
          <circle cx="72" cy="72" r="62" class="fp-ring-bg"></circle>
          <circle cx="72" cy="72" r="62" class="hud-ring-fg fp-ring-fg" stroke="${ringColor}" stroke-dasharray="${ring}" stroke-dashoffset="${ring * (1 - pct)}"></circle>
        </svg>
        <div class="fp-ring-center">
          <b class="clock-left ${tone}">${left}</b>
        </div>
      </div>` : `
      <div class="fp-clock-off">
        <b>${L("clockOff")}</b>
        <span>${L("clockOffHint")}</span>
      </div>`}
      <div class="fp-clock-btns">
        <button class="fp-clock-btn" id="pauseClock" type="button" ${clock.enabled ? "" : "disabled"}>${clock.paused ? L("resumeClock") : L("pauseClock")}</button>
        <button class="fp-clock-btn" id="extendClock" type="button" ${clock.enabled && clock.extensions > 0 ? "" : "disabled"}>${L("extendClock")}</button>
      </div>
    </div>`;
}

function scoreCard(p) {
  const mobile = isMobilePlay();
  if (p.mode === "duo") {
    const p1Active = p.turn === 0;
    const p2Active = p.turn === 1;
    const lastRuns = p.lastRuns || [0, 0];
    const fmtRun = (n) => (n > 0 ? `+${n}` : String(n));
    const cardHtml = (idx, name, isYellow, active) => {
      const stat3Label = active ? L("currentLabel") : L("lastRunLabel");
      const stat3Val = active ? fmtRun(p.runs[idx]) : fmtRun(lastRuns[idx]);
      return `
      <section class="fp-score-card ${isYellow ? "is-yellow" : "is-white"} ${active ? "is-active" : "is-waiting"}">
        <div class="fp-score-top">
          <span class="fp-player-name"><i class="fp-cue-dot ${isYellow ? "is-yellow" : ""}"></i>${name}</span>
          <span class="fp-at-table ${active ? "" : "is-waiting"}">${active ? L("atTable") : L("waitingLabel")}</span>
        </div>
        <div class="fp-score-main">
          <b class="fp-score-num">${p.scores[idx]}</b>
          <span class="fp-score-sub">${L("raceToLabel", { n: p.race || 25 })}</span>
        </div>
        <div class="fp-score-stats">
          <span><small>${L("avg").toUpperCase()}</small><b>${average(p, idx)}</b></span>
          <span><small>${L("highRun")}</small><b>${p.high[idx]}</b></span>
          <span><small>${stat3Label}</small><b>${stat3Val}</b></span>
        </div>
      </section>`;
    };
    return `
      <div class="fp-score-wrap fp-duo-wrap">
        ${mobile ? "" : `<div class="fp-score-head-row"><p class="fp-score-label">${L("scoreboardUpper")}</p><span class="fp-inning-pill">${L("inningBadge", { n: p.inning || 1 })}</span></div>`}
        ${cardHtml(0, L("p1MatchName"), false, p1Active)}
        ${cardHtml(1, L("p2MatchName"), true, p2Active)}
      </div>`;
  }
  const run = p.runs[0] > 0 ? `+${p.runs[0]}` : String(p.runs[0]);
  return `
    <div class="fp-score-wrap">
      ${mobile ? "" : `<p class="fp-score-label">${L("scoreboardUpper")}</p>`}
      <section class="fp-score-card">
        <div class="fp-score-top">
          <span class="fp-player-name"><i class="fp-cue-dot"></i>${L("you")}</span>
          <span class="fp-at-table">${L("atTable")}</span>
        </div>
        <div class="fp-score-main">
          <b class="fp-score-num">${p.scores[0]}</b>
          <span class="fp-score-sub">${p.mode === "free" ? L("freePlayPoints") : L("raceToLabel", { n: p.race })}</span>
        </div>
        <div class="fp-score-stats">
          <span><small>${L("avg").toUpperCase()}</small><b>${average(p, 0)}</b></span>
          <span><small>${L("highRun")}</small><b>${p.high[0]}</b></span>
          <span><small>${L("currentLabel")}</small><b>${run}</b></span>
        </div>
      </section>
    </div>`;
}

function configPopover(p) {
  const clock = p.clock;
  const chip = (group, value, label, on) =>
    `<button class="chip ${on ? "is-on" : ""}" data-${group}="${value}" type="button">${label}</button>`;
  const seconds = clock.enabled ? clock.duration : 0;
  return `
    <div class="hud-config" id="hudConfig">
      <div class="settings-group"><b>${L("playersLabel")}</b>
        ${chip("players", "solo", L("onePlayer"), p.mode !== "duo")}
        ${chip("players", "duo", L("twoPlayer"), p.mode === "duo")}
      </div>
      <label class="field">${L("race")}<input id="hudRace" type="number" min="1" max="100" value="${p.race}" /></label>
      <div class="settings-group"><b>${L("ruleset")}</b>
        ${chip("ruleset", "libre", L("libre"), p.ruleset === "libre")}
        ${chip("ruleset", "umb", L("umb"), p.ruleset === "umb")}
        ${chip("ruleset", "pba", L("pba"), p.ruleset === "pba")}
      </div>
      <div class="settings-group"><b>${L("shotClock")}</b>
        ${chip("clock", "33", "33", seconds === 33)}
        ${chip("clock", "40", "40", seconds === 40)}
        ${chip("clock", "50", "50", seconds === 50)}
        ${chip("clock", "0", L("clockOff"), !clock.enabled)}
      </div>
    </div>`;
}

function armAimClock() {
  const p = state.play;
  if (!p || state.route !== "table" || p.anim || p.winner != null || !p.clock) return;
  if (!p.clock.enabled || p.clock.paused) {
    p.clock.running = false;
    return;
  }
  p.clock.running = true;
}

function paintClock() {
  const p = state.play;
  if (!p?.clock || state.route !== "table") return;
  const clock = p.clock;
  const left = clock.enabled ? clock.left : 0;
  document.querySelectorAll(".session-elapsed").forEach((node) => {
    node.textContent = sessionElapsed(p);
  });
  const ring = document.querySelector(".hud-ring-fg");
  const total = clock.enabled ? clockTotalSeconds(clock) : 1;
  const pct = clock.enabled ? Math.max(0, Math.min(1, left / total)) : 0;
  if (ring) {
    const circ = 2 * Math.PI * 62;
    const strokeCol = clock.enabled ? shotClockColor(left) : "#94a3b8";
    ring.setAttribute("stroke", strokeCol);
    ring.setAttribute("stroke-dashoffset", String(circ * (1 - pct)));
    const ringSvg = ring.closest(".fp-ring-svg");
    if (ringSvg) {
      ringSvg.style.filter = clock.enabled ? `drop-shadow(0 0 12px ${strokeCol}66)` : "none";
    }
  }
  document.querySelectorAll(".clock-left").forEach((node) => {
    node.textContent = clock.enabled ? String(left) : L("clockOff");
    node.classList.toggle("is-green", clock.enabled && left > 15);
    node.classList.toggle("is-amber", clock.enabled && left <= 15 && left >= 11);
    node.classList.toggle("is-red", clock.enabled && left <= 10);
    node.classList.toggle("is-off", !clock.enabled);
  });
}

function tickMatchClock() {
  const p = state.play;
  if (p && state.route === "table") {
    document.querySelectorAll(".session-elapsed").forEach((node) => {
      node.textContent = sessionElapsed(p);
    });
  }
  const clock = p?.clock;
  if (!clock?.running || state.route !== "table") return;
  if (clock.left <= 0) {
    clock.running = false;
    return;
  }
  clock.left -= 1;
  if (clock.left === 10 || (clock.left >= 1 && clock.left <= 5)) sfx.beep(clock.left <= 5 ? 980 : 760);
  if (clock.left === 0) {
    clock.running = false;
    sfx.buzzer();
  }
  paintClock();
}

function bindHud(p) {
  const pause = app.querySelector("#pauseClock");
  if (pause) pause.onclick = () => {
    if (!p.clock.enabled) return;
    p.clock.paused = !p.clock.paused;
    p.clock.running = !p.clock.paused && !p.anim && p.winner == null;
    render();
  };
  const reset = app.querySelector("#resetClock");
  if (reset) reset.onclick = () => {
    if (p.clock?.enabled) resetClock(p.clock, !p.anim && p.winner == null);
    p.shotCount = 0;
    p.sessionStartedAt = Date.now();
    render();
  };
  app.querySelectorAll("[data-clock-pill]").forEach((btn) => {
    btn.onclick = () => {
      setPlayClock(Number(btn.dataset.clockPill));
      render();
    };
  });
  const extend = app.querySelector("#extendClock");
  if (extend) extend.onclick = () => {
    if (!p.clock.enabled || p.clock.extensions <= 0) return;
    p.clock.extensions -= 1;
    p.clock.left += 40;
    if (p.clock.left > 0 && !p.clock.paused && !p.anim) p.clock.running = true;
    render();
  };
  const open = app.querySelector("#openConfig");
  if (open) open.onclick = () => {
    p.configOpen = !p.configOpen;
    render();
  };
  app.querySelectorAll("[data-players]").forEach((btn) => {
    btn.onclick = () => {
      const next = btn.dataset.players;
      p.mode = next === "duo" ? "duo" : "solo";
      if (p.mode === "solo") {
        p.turn = 0;
        p.cue = "white";
      }
      render();
    };
  });
  const race = app.querySelector("#hudRace");
  if (race) race.onchange = () => {
    p.race = Math.max(1, Number(race.value) || p.race);
    render();
  };
  app.querySelectorAll("[data-ruleset]").forEach((btn) => {
    btn.onclick = () => {
      p.ruleset = btn.dataset.ruleset;
      render();
    };
  });
  app.querySelectorAll("[data-clock]").forEach((btn) => {
    btn.onclick = () => {
      setPlayClock(Number(btn.dataset.clock));
      render();
    };
  });
}

function settingsLook() {
  return state.look;
}

function activePresetId(look) {
  return Object.entries(PRESETS).find(([, p]) =>
    p.rail === look.rail && p.cloth === look.cloth && p.balls === look.balls
  )?.[0] || "";
}

function settingsPanel() {
  const look = settingsLook();
  const activePreset = activePresetId(look);
  const clockSeconds = state.play?.clock?.enabled ? state.play.clock.duration : 0;
  const previewOn = state.play ? Boolean(state.play.showPreview) : true;

  const themeSwatches = {
    simonis: "#1b4d8e",
    nordic: "#9ab5cc",
    club: "#4c2c1a",
    pba: "#1c2238",
  };
  const railSwatches = {
    black: "#181c22",
    walnut: "#5c3b24",
    oak: "#c8a472",
    silver: "#b6bec8",
  };
  const clothSwatches = {
    simonis: "#1557d0",
    green: "#1f7a3a",
    nordic: "#4d7394",
    pba: "#5b2d8e",
    burgundy: "#7a1e32",
  };
  const ballSwatches = {
    procup: "radial-gradient(circle at 60% 56%, #d81828 0 18%, transparent 19%), radial-gradient(circle at 35% 30%, #fffdf5 0%, #f1ebd9 68%, #b3a488 100%)",
    pbaRed: "linear-gradient(140deg, transparent 58%, #ffffff 60% 76%, transparent 78%), radial-gradient(circle at 35% 30%, #ff6b6b 0%, #bd1426 62%, #680b16 100%)",
    pbaBlue: "linear-gradient(140deg, transparent 58%, #ffffff 60% 76%, transparent 78%), radial-gradient(circle at 35% 30%, #5b8fe0 0%, #1f4280 62%, #0e2042 100%)",
  };

  const presetChip = (id, label) =>
    `<button class="chip st-pill ${activePreset === id ? "is-on" : ""}" data-preset-look="${id}" type="button"><i class="st-swatch" style="background:${themeSwatches[id]}"></i><span>${label}</span></button>`;
  const chip = (group, id, label, swatch) =>
    `<button class="chip st-pill ${look[group] === id ? "is-on" : ""}" data-look="${group}" data-value="${id}" type="button"><i class="st-swatch${group === "balls" ? " is-ball" : ""}" style="background:${swatch}"></i><span>${label}</span></button>`;
  const clockChip = (value, label) =>
    `<button class="chip st-clock-pill ${clockSeconds === value ? "is-on" : ""}" data-draft-clock="${value}" type="button">${label}</button>`;
  const toggle = (id, on, label) => `
    <label class="setting-row st-toggle-row">
      <span>${label}</span>
      <button id="${id}" class="setting-toggle st-switch ${on ? "is-on" : ""}" type="button" role="switch" aria-checked="${on ? "true" : "false"}"><i></i></button>
    </label>`;

  return `
    <div class="settings-panel st-modal" id="settingsPanel" role="dialog" aria-modal="true" aria-label="${L("tableSettings")}">
      <div class="settings-card st-card">
        <div class="settings-head st-head">
          <div class="settings-title st-title">
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <circle cx="12" cy="12" r="3"/>
              <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09c-.66 0-1.25.4-1.51 1z"/>
            </svg>
            <b>${L("tableSettings")}</b>
          </div>
          <button type="button" id="closeSettings" class="st-close" aria-label="${L("close")}">
            <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>
          </button>
        </div>

        <div class="settings-body st-body">
          <section class="st-section">
            <p class="st-kicker">${L("themesGroup")}</p>
            <div class="st-pill-row">
              ${presetChip("simonis", L("presetSimonis"))}
              ${presetChip("nordic", L("presetNordic"))}
              ${presetChip("club", L("presetClub"))}
              ${presetChip("pba", L("presetPba"))}
            </div>
          </section>

          <section class="st-section">
            <p class="st-kicker">${L("tableCustomGroup")}</p>
            <div class="st-sub">
              <span class="st-sub-label">${L("railGroup")}</span>
              <div class="st-pill-row">
                ${chip("rail", "black", L("railBlackMatte"), railSwatches.black)}
                ${chip("rail", "walnut", L("railWalnut"), railSwatches.walnut)}
                ${chip("rail", "oak", L("railOak"), railSwatches.oak)}
                ${chip("rail", "silver", L("railSilver"), railSwatches.silver)}
              </div>
            </div>
            <div class="st-sub">
              <span class="st-sub-label">${L("clothGroup")}</span>
              <div class="st-pill-row">
                ${chip("cloth", "simonis", L("clothSimonis"), clothSwatches.simonis)}
                ${chip("cloth", "green", L("clothGreen"), clothSwatches.green)}
                ${chip("cloth", "nordic", L("clothNordic"), clothSwatches.nordic)}
                ${chip("cloth", "pba", L("clothPba"), clothSwatches.pba)}
                ${chip("cloth", "burgundy", L("clothBurgundy"), clothSwatches.burgundy)}
              </div>
            </div>
            <div class="st-sub">
              <span class="st-sub-label">${L("ballGroup")}</span>
              <div class="st-pill-row">
                ${chip("balls", "procup", L("ballsProcup"), ballSwatches.procup)}
                ${chip("balls", "pbaRed", L("ballsPbaRed"), ballSwatches.pbaRed)}
                ${chip("balls", "pbaBlue", L("ballsPbaBlue"), ballSwatches.pbaBlue)}
              </div>
            </div>
          </section>

          <section class="st-section">
            <p class="st-kicker">${L("aimAssist")}</p>
            <div class="st-assist-card">
              ${toggle("objectRayToggle", look.showObjectRay, L("objectLine"))}
              ${toggle("previewPathToggle", previewOn, L("previewPathSetting"))}
              <div class="st-clock-block">
                <span class="st-sub-label">${L("clockPerTurn")}</span>
                <div class="st-clock-grid">
                  ${clockChip(33, "33s")}
                  ${clockChip(40, "40s")}
                  ${clockChip(50, "50s")}
                  ${clockChip(0, L("clockOff"))}
                </div>
              </div>
            </div>
          </section>
        </div>

        <div class="settings-actions st-footer">
          <button class="st-reset-btn" id="resetSettings" type="button">
            ${iconSvg("rotate")}
            <span>${L("resetToDefault")}</span>
          </button>
        </div>
      </div>
    </div>
  `;
}

function paintSettingsPreview() {
  /* Live table behind the modal serves as the instant preview. */
}

function setLook(next) {
  state.look = normalizeLook(next);
  saveLook(state.look);
  paintActive();
  render();
}

function openSettingsDraft() {
  state.settingsDraft = null;
}

function bindSettings() {
  if (!state.settingsOpen) return;
  const panel = app.querySelector("#settingsPanel");
  if (panel) {
    panel.onclick = (event) => {
      if (event.target === panel) {
        state.settingsOpen = false;
        render();
      }
    };
  }
  const close = app.querySelector("#closeSettings");
  if (close) close.onclick = () => {
    state.settingsOpen = false;
    render();
  };
  const applyLookNow = (nextLook) => {
    state.look = normalizeLook(nextLook);
    saveLook(state.look);
    refreshPreview();
    render();
  };
  app.querySelectorAll("[data-look]").forEach((btn) => {
    btn.onclick = () => applyLookNow({ ...state.look, [btn.dataset.look]: btn.dataset.value });
  });
  const rayToggle = app.querySelector("#objectRayToggle");
  if (rayToggle) rayToggle.onclick = () => applyLookNow({ ...state.look, showObjectRay: !state.look.showObjectRay });
  const previewToggle = app.querySelector("#previewPathToggle");
  if (previewToggle) previewToggle.onclick = () => {
    if (state.play) {
      state.play.showPreview = !state.play.showPreview;
      refreshPreview();
    }
    render();
  };
  app.querySelectorAll("[data-preset-look]").forEach((btn) => {
    btn.onclick = () => applyLookNow({ ...PRESETS[btn.dataset.presetLook], markers: state.look.markers, showObjectRay: state.look.showObjectRay });
  });
  app.querySelectorAll("[data-draft-clock]").forEach((btn) => {
    btn.onclick = () => {
      setPlayClock(Number(btn.dataset.draftClock));
      render();
    };
  });
  const resetSettings = app.querySelector("#resetSettings");
  if (resetSettings) resetSettings.onclick = () => {
    state.look = defaultLook();
    saveLook(state.look);
    if (state.play) {
      state.play.showPreview = true;
      state.play.showGuide = true;
      setPlayClock(40);
      refreshPreview();
    }
    render();
  };
}

function render() {
  syncMobileOrientation();
  document.documentElement.lang = state.lang;
  if (state.route === "table" && !state.play) {
    startPlay("free");
    return;
  }
  if (state.route === "home") renderHome();
  else if (state.route === "play") renderPlayLobby();
  else if (state.route === "checkout") renderCheckout();
  else if (state.route === "table") renderTable();
  else if (state.route === "notes") renderNotes();
  else if (state.route === "note") renderNote();
  if (state.settingsOpen && state.route === "note" && !document.querySelector("#settingsPanel")) {
    app.insertAdjacentHTML("beforeend", settingsPanel());
  }
  bindNav();
}

function bindNav() {
  app.querySelectorAll("[data-go]").forEach((btn) => {
    btn.onclick = () => {
      if (btn.dataset.go === "home") {
        goHome();
        return;
      }
      state.route = btn.dataset.go;
      render();
    };
  });
  app.querySelectorAll("[data-home]").forEach((link) => {
    link.onclick = (event) => {
      event.preventDefault();
      goHome();
    };
  });
  app.querySelectorAll("[data-lang]").forEach((btn) => {
    btn.onclick = () => {
      state.lang = btn.dataset.lang;
      state.langMenuOpen = false;
      saveLang(state.lang);
      render();
    };
  });
  const muteBtn = app.querySelector("#muteBtn");
  if (muteBtn) {
    muteBtn.onclick = () => {
      sfx.unlock();
      sfx.toggleMute();
      render();
    };
  }
  const rotate = app.querySelector("#rotateTable");
  if (rotate) {
    rotate.onclick = () => {
      state.tableRotation = (currentRotation() + 90) % 360;
      state.manualRotation = isMobilePlay();
      render();
    };
  }
  const tableSettings = app.querySelector("#tableSettings");
  if (tableSettings) {
    tableSettings.onclick = () => {
      state.settingsOpen = !state.settingsOpen;
      state.settingsDraft = null;
      render();
    };
  }
  bindSettings();
  const volume = app.querySelector("#volume");
  if (volume) {
    volume.oninput = () => {
      sfx.unlock();
      sfx.setVolume(Number(volume.value));
      const btn = app.querySelector("#muteBtn");
      if (btn) btn.textContent = sfx.state().muted ? L("unmute") : L("mute");
    };
  }
}

function bindSpinPad(pad, target, isPlay, opts = {}) {
  if (!pad) return;
  const direct = Boolean(opts.direct);
  let activeId = null;
  let lastTap = 0;
  let dragging = false;
  let startX = 0;
  let startY = 0;
  let startUx = 0;
  let startUy = 0;
  const uiFromEvent = (e) => {
    const pt = localPointer(pad, e.clientX, e.clientY);
    const travel = Math.max(1, pt.w * (SPIN_TRAVEL / SPIN_VIEW));
    return clampUi(
      (pt.x - pt.w / 2) / travel,
      (pt.h / 2 - pt.y) / travel,
    );
  };
  const resetCenter = () => {
    applyUiSpin(target, 0, 0, isPlay);
    if (target.touchOpen && target.touchTab === "spin") render();
  };
  pad.onpointerdown = (e) => {
    activeId = e.pointerId;
    pad.setPointerCapture(e.pointerId);
    dragging = false;
    const now = performance.now();
    if (now - lastTap < 320) {
      lastTap = 0;
      activeId = null;
      resetCenter();
      return;
    }
    lastTap = now;
    const pt = localPointer(pad, e.clientX, e.clientY);
    startX = pt.x;
    startY = pt.y;
    const ui = uiFromEvent(e);
    startUx = ui.ux;
    startUy = ui.uy;
    applyUiSpin(target, ui.ux, ui.uy, isPlay);
  };
  pad.onpointermove = (e) => {
    if (activeId !== e.pointerId) return;
    if (direct) {
      const ui = uiFromEvent(e);
      applyUiSpin(target, ui.ux, ui.uy, isPlay);
      return;
    }
    const pt = localPointer(pad, e.clientX, e.clientY);
    if (!dragging && Math.hypot(pt.x - startX, pt.y - startY) < 3) return;
    dragging = true;
    const travel = Math.max(1, pt.w * (SPIN_TRAVEL / SPIN_VIEW));
    const next = clampUi(
      startUx + ((pt.x - startX) / travel) * 0.55,
      startUy - ((pt.y - startY) / travel) * 0.55,
    );
    applyUiSpin(target, next.ux, next.uy, isPlay);
  };
  const end = (e) => {
    if (activeId !== e.pointerId) return;
    activeId = null;
    if (target.touchOpen && target.touchTab === "spin") render();
  };
  pad.onpointerup = end;
  pad.onpointercancel = end;
  pad.ondblclick = (e) => {
    e.preventDefault();
    resetCenter();
  };
}

window.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && state.route === "home" && (state.loginOpen || state.storeOpen || state.userMenuOpen || state.langMenuOpen)) {
    event.preventDefault();
    state.loginOpen = false;
    state.loginStep = "welcome";
    state.pendingAction = null;
    state.storeOpen = false;
    state.userMenuOpen = false;
    state.langMenuOpen = false;
    render();
    return;
  }
  if (state.route !== "table" || !state.play || state.play.anim) return;
  if (event.key === "Escape" && state.settingsOpen) {
    event.preventDefault();
    state.settingsOpen = false;
    render();
    return;
  }
  if (event.key === "Escape" && state.play.touchOpen) {
    event.preventDefault();
    state.play.touchOpen = false;
    render();
    return;
  }
  const spinOpen = state.play.touchOpen && (state.play.touchTab || "touch") === "spin";
  if (spinOpen && (event.code === "ArrowLeft" || event.code === "ArrowRight" || event.code === "ArrowUp" || event.code === "ArrowDown" || event.code === "Home")) {
    event.preventDefault();
    const { ux, uy } = spinToUi(state.play.spin);
    if (event.code === "Home") applyUiSpin(state.play, 0, 0, true);
    else if (event.code === "ArrowLeft") applyUiSpin(state.play, ux - 0.125, uy, true);
    else if (event.code === "ArrowRight") applyUiSpin(state.play, ux + 0.125, uy, true);
    else if (event.code === "ArrowUp") applyUiSpin(state.play, ux, uy + 0.125, true);
    else applyUiSpin(state.play, ux, uy - 0.125, true);
    render();
    return;
  }
  if (event.code === "Space") {
    event.preventDefault();
    shootPlay();
  } else if (event.code === "ArrowLeft" || event.code === "ArrowRight") {
    event.preventDefault();
    const step = ((event.code === "ArrowLeft" ? -0.1 : 0.1) * Math.PI) / 180;
    state.play.aim += step;
    state.play.trails = null;
    refreshPreview();
    paintActive();
  }
});

bootNotes();
if (location.pathname.startsWith("/match")) {
  startPlay("duo", null, 25);
} else if (location.pathname.startsWith("/play")) {
  state.route = "table";
}
window.addEventListener("popstate", () => {
  if (location.pathname.startsWith("/match")) {
    startPlay("duo", null, 25);
  } else {
    state.route = location.pathname.startsWith("/play") ? "table" : "home";
  }
  state.settingsOpen = false;
  render();
});

function viewportKey() {
  return `${isMobilePlay() ? "m" : "d"}:${isHomeMobile() ? "h" : "H"}:${isForceLandscape() ? "f" : "n"}:${window.innerWidth}x${window.innerHeight}`;
}

function onViewportChange() {
  const key = viewportKey();
  const modeChanged = key !== state.layoutMode;
  state.layoutMode = key;
  const onTable = state.route === "table" || state.route === "note";
  if (state.route === "home" && modeChanged) {
    render();
    return;
  }
  if (onTable && modeChanged) {
    if (isMobilePlay()) {
      state.tableRotation = 0;
      state.manualRotation = false;
      lockLandscape();
    }
    render();
    return;
  }
  paintActive();
}

window.addEventListener("resize", onViewportChange);
window.addEventListener("orientationchange", () => {
  state.manualRotation = false;
  onViewportChange();
  requestAnimationFrame(onViewportChange);
});
window.visualViewport?.addEventListener("resize", onViewportChange);
setInterval(tickMatchClock, 1000);
render();
