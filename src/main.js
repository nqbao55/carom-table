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
  normalizeRotation,
  toTable,
} from "./draw.js";
import { PRESETS, defaultLook, normalizeLook } from "./look.js";
import { clampAxis, clampTip, clampUi, clockFaceMarkup, spinBadge, spinDotStyle, spinToUi, uiToSpin, SPIN_TRAVEL, SPIN_VIEW } from "./spin.js";
import { sfx } from "./audio.js";
import { applyMatchShot, average, blankClock, resetClock, shotIsValid } from "./tools.js";

const app = document.querySelector("#app");
const PLAY_ONLY = false;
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
    showPreview: false,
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
    high: [0, 0],
    turn: 0,
    inning: 1,
    ruleset: "umb",
    clock: blankClock(40),
    configOpen: false,
    breakShot: mode !== "free",
    message: "",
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

function isMobilePlay() {
  return window.innerWidth < 1024;
}

function mobilePortrait() {
  return window.innerHeight >= window.innerWidth;
}

function currentRotation() {
  return normalizeRotation(state.tableRotation);
}

function syncMobileOrientation() {
  if (!isMobilePlay()) return;
  if (state.route !== "table" && state.route !== "note") return;
  if (state.manualRotation) return;
  // Mobile keeps auto orientation only: portrait → 90°, landscape → 0°.
  state.tableRotation = mobilePortrait() ? 90 : 0;
}

function tableShellClass() {
  const mobile = isMobilePlay();
  const portrait = mobilePortrait();
  const vertical = isVerticalRotation(currentRotation());
  return [
    "shell",
    "shell-table",
    vertical ? "is-vertical" : "",
    mobile ? "is-mobile" : "",
    mobile ? (portrait ? "is-portrait" : "is-landscape") : "",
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
  const rect = canvas.getBoundingClientRect();
  let width = Math.max(1, Math.floor(rect.width * dpr));
  let height = Math.max(1, Math.floor(rect.height * dpr));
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

function sampleLiveBalls(result, tNorm) {
  const frames = result.frames;
  const last = frames.length - 1;
  const f = Math.max(0, Math.min(last, tNorm * last));
  const i = Math.min(last - 1, Math.floor(f));
  const u = f - i;
  const a = liveFromFrame(frames[i]);
  const b = liveFromFrame(frames[Math.min(last, i + 1)]);
  const live = {};
  for (const id of ["white", "yellow", "red"]) {
    if (!a[id] || !b[id]) continue;
    const q = nlerpQuat(a[id], b[id], u);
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
  const outcome = applyMatchShot(play, result);
  if (!outcome.scored) play.runHistory = [...(play.runHistory || []), runBefore].slice(-8);
  if (outcome.scored) {
    play.message = L("scoredPill", { n: outcome.points, cushions: result.cushionsBeforeSecond });
    playShotOutcome(play, true, { points: outcome.points, run: play.runs[play.turn] });
    if (play.scores[play.turn] >= play.race) {
      play.winner = play.turn;
      play.message = `${play.mode === "solo" ? L("you") : play.turn === 0 ? L("p1") : L("p2")} ${L("winner")}`;
    }
  } else {
    play.message = `${L("missDetail", { cushions: result.secondObject ? result.cushionsBeforeSecond : result.cushions, hit: result.hitObjects.length })}${
      play.mode === "duo" ? ` · ${L("passPhone")}` : ""
    }`;
    playShotOutcome(play, false);
    play.cue = play.mode === "duo" && play.turn === 1 ? "yellow" : "white";
  }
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
  if (location.pathname !== "/") history.pushState({}, "", "/");
  render();
}

function enterFreePlay() {
  startPlay("free");
  if (location.pathname !== "/play") history.pushState({}, "", "/play");
}

function renderHome() {
  const mobile = isHomeMobile();
  app.innerHTML = `
    <div class="home-shell ${mobile ? "is-mobile-home" : ""}">
      <header class="home-header">
        <div class="home-header-inner">
          ${brandMark()}
          <div class="home-header-actions">
            <button class="login-pill" id="loginBtn" type="button">${iconSvg("login")}<span>${L("login")}</span></button>
            ${langSwitch()}
          </div>
        </div>
      </header>
      <main class="home-hero">
        <div class="home-wash home-wash-a" aria-hidden="true"></div>
        <div class="home-wash home-wash-b" aria-hidden="true"></div>
        <div class="home-hero-inner">
          <section class="home-intro">
            <p class="hero-badge"><b>${L("heroNew")}</b><span>${mobile ? L("heroReadyMobile") : L("heroReady")}</span></p>
            <h1>${L("titleLead")} <span class="title-hl">${L("titleHighlight")}</span></h1>
            <p class="hero-sub">${mobile ? L("heroSubMobile") : L("heroSub")}</p>
            <div class="hero-cluster">
              <svg viewBox="0 0 88 32" class="hero-balls-svg" aria-hidden="true">
                <defs>
                  <radialGradient id="c3cWhite" cx="35%" cy="30%" r="65%"><stop offset="0%" stop-color="#FFFFFF"></stop><stop offset="100%" stop-color="#E2E0D5"></stop></radialGradient>
                  <radialGradient id="c3cYellow" cx="35%" cy="30%" r="65%"><stop offset="0%" stop-color="#FEF08A"></stop><stop offset="100%" stop-color="#EAB308"></stop></radialGradient>
                  <radialGradient id="c3cRed" cx="35%" cy="30%" r="65%"><stop offset="0%" stop-color="#FCA5A5"></stop><stop offset="100%" stop-color="#DC2626"></stop></radialGradient>
                </defs>
                <circle cx="18" cy="16" r="13" fill="url(#c3cWhite)" stroke="#CBD5E1" stroke-width="1"></circle>
                <circle cx="21" cy="14" r="2" fill="#DC2626"></circle>
                <circle cx="44" cy="16" r="13" fill="url(#c3cYellow)" stroke="#CA8A04" stroke-width="1"></circle>
                <circle cx="70" cy="16" r="13" fill="url(#c3cRed)" stroke="#991B1B" stroke-width="1"></circle>
              </svg>
              <span class="modes-open">${mobile ? L("modesOpenMobile") : L("modesOpen")}</span>
            </div>
          </section>
          <div class="mode-grid">
            <article class="mode-card is-open">
              <div class="mode-top">
                <div class="mode-lead">
                  <div class="mode-icon">${brandIcon(40)}</div>
                  <div>
                    <h2>${L("freeModeTitle")}</h2>
                    <p class="mode-meta">${L("freeModeMeta")}</p>
                  </div>
                </div>
                <span class="mode-badge is-open"><i></i>${L("freeModeOpen")}</span>
              </div>
              ${mobile
                ? `<button class="btn btn-primary enter-wide" id="enterFree" type="button">${iconSvg("play")}<span>${L("enterTable")}</span></button>`
                : `<div class="mode-foot"><span>${L("freeModeFoot")}</span><button class="btn btn-primary" id="enterFree" type="button">${iconSvg("play")}<span>${L("enterTable")}</span></button></div>`}
            </article>
            <article class="mode-card is-locked">
              <div class="mode-top">
                <div class="mode-lead">
                  <div class="mode-icon is-muted">
                    <svg viewBox="0 0 56 56" width="32" height="32" aria-hidden="true">
                      <circle cx="20" cy="29" r="9" fill="#E4E2DE" stroke="#94A3B8" stroke-width="1.5"></circle>
                      <circle cx="36" cy="27" r="9" fill="#CBD5E1" stroke="#64748B" stroke-width="1.5"></circle>
                    </svg>
                  </div>
                  <div>
                    <h2>${L("versus")}</h2>
                    <p class="mode-meta">${mobile ? L("versusMetaMobile") : L("versusMeta")}</p>
                  </div>
                </div>
                <span class="mode-badge is-locked">${iconSvg("lock")}${mobile ? L("versusClosed") : L("versusLocked")}</span>
              </div>
              ${mobile ? "" : `<div class="mode-foot"><span>${L("versusSoon")}</span><button class="btn" type="button" disabled>${iconSvg("lock")}<span>${L("versusClosed")}</span></button></div>`}
            </article>
          </div>
        </div>
      </main>
      ${mobile ? "" : `<footer class="home-footer"><div class="home-footer-inner"><span>${L("footerLeft")}</span><span>${L("footerRight")}</span></div></footer>`}
      ${state.loginOpen ? `<div class="login-modal" id="loginModal" role="dialog" aria-modal="true">
        <div class="login-card">
          <div class="login-head">
            <div>
              <h3>${L("login")}</h3>
              <p>${L("loginLead")}</p>
            </div>
            <button class="icon-btn" id="closeLogin" type="button" aria-label="${L("close")}">${iconSvg("close")}</button>
          </div>
          <form id="loginForm">
            <label>${L("loginUser")}<input id="loginUser" type="text" placeholder="VD: Khoa Nguyễn" /></label>
            <label>${L("loginPass")}<input id="loginPass" type="password" placeholder="••••••••" /></label>
            <button class="btn btn-primary" type="submit">${iconSvg("login")}<span>${L("login")}</span></button>
          </form>
          ${state.loginNote ? `<p class="login-note-text">${L("loginNote")}</p>` : ""}
        </div>
      </div>` : ""}
    </div>
  `;
  app.querySelector("#enterFree").onclick = () => enterFreePlay();
  app.querySelector("#loginBtn").onclick = () => {
    state.loginOpen = true;
    state.loginNote = false;
    render();
  };
  const closeLogin = app.querySelector("#closeLogin");
  if (closeLogin) closeLogin.onclick = () => {
    state.loginOpen = false;
    state.loginNote = false;
    render();
  };
  const loginModal = app.querySelector("#loginModal");
  if (loginModal) loginModal.onclick = (event) => {
    if (event.target === loginModal) {
      state.loginOpen = false;
      state.loginNote = false;
      render();
    }
  };
  const loginForm = app.querySelector("#loginForm");
  if (loginForm) loginForm.onsubmit = (event) => {
    event.preventDefault();
    state.loginNote = true;
    render();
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

function spinPills(spin) {
  const { ux, uy } = spinToUi(spin);
  const side = [0, 0.5, 1, 1.5, 2];
  const sideMore = [2.5, 3, 3.5, 4];
  const row1 = side
    .map((n) => `<button class="spin-pill ${nearEf(ux, n) ? "is-on" : ""}" data-ef="${n}" type="button">${n}ef</button>`)
    .join("");
  const row2 = `${sideMore
    .map((n) => `<button class="spin-pill ${nearEf(ux, n) ? "is-on" : ""}" data-ef="${n}" type="button">${n}ef</button>`)
    .join("")}<button class="spin-pill" data-flip="x" type="button" aria-label="${L("flipEnglish")}" ${Math.abs(ux) <= 0.001 ? "disabled" : ""}>⇄</button>`;
  const row3 = `<button class="spin-pill ${nearVert(uy, 0) ? "is-on" : ""}" data-vert="0" type="button">0</button>${[1, 2, 3, 4]
    .map((n) => `<button class="spin-pill ${nearVert(uy, n) ? "is-on" : ""}" data-vert="${n}" type="button">▲${n}</button>`)
    .join("")}`;
  const row4 = `${[1, 2, 3, 4]
    .map((n) => `<button class="spin-pill ${nearVert(uy, -n) ? "is-on" : ""}" data-vert="${-n}" type="button">▼${n}</button>`)
    .join("")}<button class="spin-pill" data-flip="y" type="button" aria-label="${L("flipVertical")}" ${Math.abs(uy) <= 0.001 ? "disabled" : ""}>⇅</button>`;
  return { row1, row2, row3, row4 };
}

function spinTabBody(p) {
  const pills = spinPills(p.spin);
  return `
    <button class="spin-pad spin-clock spin-clock-lg" id="spinTabPad" type="button" aria-label="${L("hitPoint")}">
      ${clockFaceMarkup()}
      <i style="${spinDotStyle(p.spin)}"></i>
    </button>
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
  const touch = touchFraction(p.balls, p.cue, p.aim);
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
        <svg id="touchCanvas" viewBox="-28 -28 336 176" width="300" height="158" aria-hidden="true"></svg>
        <div class="touch-percent">${percent}%</div>
        <div class="dock-row">
          <button class="chip ${side === "left" ? "is-on" : ""}" data-side="left">${L("touchLeft")}</button>
          <button class="chip ${side === "right" ? "is-on" : ""}" data-side="right">${L("touchRight")}</button>
        </div>
        <div class="dock-row">${sliceButtons}</div>
        <div class="touch-eighths">${eighths}</div>
      `;
  return `
    <div class="touch-modal" id="touchModal">
      <div class="touch-card">
        <div class="touch-tabs">
          <div class="touch-seg">
            <button type="button" class="${tab === "spin" ? "is-on" : ""}" data-touch-tab="spin">${L("spin")}</button>
            <button type="button" class="${tab === "touch" ? "is-on" : ""}" data-touch-tab="touch">${L("touchPoint")}</button>
          </div>
          <button type="button" id="touchClose">×</button>
        </div>
        ${body}
      </div>
    </div>
  `;
}

function applyTouchAim(p, fraction, side) {
  p.touchSide = side;
  p.aim = aimForSlice(p.balls, p.cue, p.aim, fraction, side);
  p.trails = null;
  p.trailHits = null;
  refreshPreview();
}

function touchDiagram(p) {
  const touch = touchFraction(p.balls, p.cue, p.aim);
  const frac = touch ? touch.fraction : 0;
  const r = 48;
  const cy = 60;
  const ox = 140;
  const gap = 2 * r * (1 - frac);
  const cueX = (p.touchSide === "right" ? 1 : -1) * gap + ox;
  const slices = p.touchSlices || 8;
  const rings = [1, 2, 3, 4]
    .map((i) => `<circle cx="${cueX}" cy="${cy}" r="${(r * i) / 4}" fill="none" stroke="#c5cede" stroke-width="1"></circle>`)
    .join("");
  const objectId = touch?.objectId || "yellow";
  const objectFill = objectId === "red" ? "#e31c3a" : objectId === "white" ? "#f7f4ee" : "#f0c419";
  const objectStroke = objectId === "red" ? "#9d1230" : objectId === "white" ? "#8b93a3" : "#c9a227";
  const cutStroke = objectId === "white" ? "rgba(70,78,92,0.45)" : objectId === "red" ? "rgba(90,10,24,0.45)" : "rgba(120,80,10,0.45)";
  const cuts = Array.from({ length: slices - 1 }, (_, i) => {
    const x = ox - r + (2 * r * (i + 1)) / slices;
    return `<line x1="${x}" y1="${cy - r}" x2="${x}" y2="${cy + r}" stroke="${cutStroke}" stroke-width="1"></line>`;
  }).join("");
  return `
    ${rings}
    <circle cx="${ox}" cy="${cy}" r="${r}" fill="${objectFill}"></circle>
    ${cuts}
    <circle cx="${ox}" cy="${cy}" r="${r}" fill="none" stroke="${objectStroke}" stroke-width="${objectId === "white" ? 2.2 : 1.5}"></circle>
    <line x1="${cueX + (p.touchSide === "right" ? -r : r)}" y1="${cy - r}" x2="${cueX + (p.touchSide === "right" ? -r : r)}" y2="${cy + r}" stroke="#e23b2f" stroke-width="2"></line>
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
  const contact = document.querySelector(".nested-balls .contact-dot");
  if (contact) {
    contact.setAttribute("cx", String(21 + ui.ux * 7));
    contact.setAttribute("cy", String(22 - ui.uy * 7));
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
  if ((p.touchTab || "touch") === "touch") drawTouchCanvas(p);
  const close = app.querySelector("#touchClose");
  if (close) close.onclick = () => {
    p.touchOpen = false;
    render();
  };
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
      const touch = touchFraction(p.balls, p.cue, p.aim);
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
  const mobile = isMobilePlay();
  app.innerHTML = `
    <div class="${tableShellClass()}">
      ${mobile ? "" : `
      <aside class="fp-side">
        <div class="side-brand">
          ${brandMark()}
          ${homeIconButton()}
        </div>
        <section class="side-card practice-card">
          ${playHud(p)}
        </section>
        ${scoreCard(p)}
      </aside>`}
      <div class="fp-main">
        <div class="fp-top">
          ${mobile
            ? `<div class="mobile-brand"><a class="brand-lockup" href="/" data-home><span class="brand-logo" aria-hidden="true">${brandIcon(20)}</span></a><div class="mobile-brand-text"><span class="brand-mark">${L("brandMark")}</span><span class="mobile-mode">${L("mobileMode")}</span></div></div>`
            : `<div class="fp-mode-line"><span class="fp-mode-pill">${L("modePill")}</span><span class="fp-mode-meta">${L("modeMeta")}</span></div>`}
          <div class="nav">
            ${mobile
              ? `<button class="icon-btn" id="rotateTable" type="button" aria-label="${L("rotateTable")}" title="${L("rotateTable")}">${iconSvg("rotate")}</button>
                 <button class="icon-btn" id="tableSettings" type="button" aria-label="${L("tableSettings")}" title="${L("tableSettings")}">${iconSvg("tune")}</button>`
              : `<button class="bar-btn" id="rotateTable" type="button">${iconSvg("rotate")}<span>${L("rotateTable")} ${currentRotation()}°</span></button>
                 <button class="bar-btn" id="tableSettings" type="button">${iconSvg("tune")}<span>${L("tableSettings")}</span></button>`}
            ${langSwitch()}
            ${muteButton()}
            ${mobile ? homeIconButton() : ""}
          </div>
        </div>
        ${mobile ? `<div class="mobile-cards">
          <section class="side-card practice-card">${playHud(p)}</section>
          ${scoreCard(p)}
        </div>` : ""}
        <div class="play-stage">
          <div class="play-main">
            <div class="table-wrap"><canvas class="table" id="table"></canvas></div>
          </div>
        </div>
        <div class="dock-wrap">
          <div class="dock dock-play">
            <div class="dock-pop" id="forcePop" ${p.dockPop === "force" ? "" : "hidden"}>
              <div class="dock-pop-head"><span>${L("forceHit")} · <strong id="powerPopVal">${Math.round(p.force * 100)}%</strong></span></div>
              <input id="force" type="range" min="0.15" max="1" step="0.01" value="${p.force}" />
              <p>${L("forceHint")}</p>
            </div>
            <div class="dock-pop" id="strokePop" ${p.dockPop === "stroke" ? "" : "hidden"}>
              <div class="dock-pop-head"><span>${L("follow")} · <strong id="followLevel">${followLevel(p.stroke)}</strong></span><span id="followPct">${Math.round(p.stroke * 100)}%</span></div>
              <input id="stroke" type="range" min="0" max="1" step="0.01" value="${p.stroke}" />
              <div class="follow-levels">
                ${[["followStop", 0], ["followShort", 0.25], ["followMid", 0.5], ["followLong", 0.75], ["followPush", 1]].map(([key, val]) =>
                  `<button type="button" class="follow-level ${followLevel(p.stroke) === L(key) ? "is-on" : ""}" data-stroke="${val}">${L(key)}</button>`).join("")}
              </div>
              <p>${L("followHint")}</p>
            </div>
            <button class="dock-item ${p.touchOpen ? "is-on" : ""}" id="touchOpen" type="button">
              ${nestedBallSvg(p)}
              <span>${L("touchPct", { n: touchPercent(p) })}</span>
            </button>
            <div class="dock-divider" aria-hidden="true"></div>
            <button class="dock-item ${p.dockPop === "force" ? "is-on" : ""}" id="forceOpen" type="button">
              ${powerRing(p.force, mobile)}
              <span>${L("forceHit")}</span>
            </button>
            <button class="dock-item ${p.dockPop === "stroke" ? "is-on" : ""}" id="strokeOpen" type="button">
              <span class="follow-dial" id="followDial">${followLevel(p.stroke)}</span>
              <span>${L("follow")}</span>
            </button>
            <button class="play-btn play-round ${p.preview?.valid ? "is-good" : ""}" id="shoot" type="button" aria-label="${L("shoot")}" ${p.anim || p.winner != null ? "disabled" : ""}>${iconSvg("play")}</button>
          </div>
          <button class="tools-fab icon-btn" id="toolsOpen" type="button" aria-expanded="${p.toolsOpen ? "true" : "false"}" aria-label="${L("moreTools")}">${iconSvg("more")}</button>
        <div class="tools-pop" ${p.toolsOpen ? "" : "hidden"}>
          <button class="chip" id="undoShot" type="button" ${p.undoSnap && !p.anim ? "" : "disabled"}>${L("undoBack")}</button>
          <button class="chip" id="aimLeft" type="button">−0.1°</button>
          <button class="chip" id="aimRight" type="button">+0.1°</button>
          <button class="chip" id="resetBreak" type="button">${L("resetBreak")}</button>
          <button class="chip ${p.breakSide === "left" ? "is-on" : ""}" id="sideLeft">${L("breakLeft")}</button>
          <button class="chip ${p.breakSide === "right" ? "is-on" : ""}" id="sideRight">${L("breakRight")}</button>
          <button class="chip ${p.movingBalls ? "is-on" : ""}" id="move">${L("moveBalls")}</button>
          <button class="chip ${p.showGuide !== false ? "is-on" : ""}" id="guide">${L("aimGuide")}</button>
          <button class="chip preview-toggle ${p.showPreview ? "is-on" : ""}" id="previewPath">${L("previewPath")}</button>
        </div>
        </div>
      </div>
      ${p.touchOpen ? touchWidget(p) : ""}
      ${state.settingsOpen ? settingsPanel() : ""}
    </div>
  `;
  bindTable(app.querySelector("#table"), p, true);
  const force = app.querySelector("#force");
  force.oninput = () => {
    p.force = Number(force.value);
    p.pull = p.force;
    p.trails = null;
    p.trailHits = null;
    refreshPreview();
    const pct = Math.round(p.force * 100);
    const powerVal = app.querySelector("#powerVal");
    const powerPopVal = app.querySelector("#powerPopVal");
    const ring = app.querySelector(".power-ring-fg");
    if (powerVal) powerVal.textContent = String(pct);
    if (powerPopVal) powerPopVal.textContent = `${pct}%`;
    if (ring) ring.setAttribute("stroke-dashoffset", String((113.1 * (1 - pct / 100)).toFixed(1)));
    const shoot = app.querySelector("#shoot");
    if (shoot) shoot.classList.toggle("is-good", Boolean(p.preview?.valid));
    paintActive();
  };
  const stroke = app.querySelector("#stroke");
  const syncStrokeUi = () => {
    const level = followLevel(p.stroke);
    const dial = app.querySelector("#followDial");
    const followLevelNode = app.querySelector("#followLevel");
    const followPct = app.querySelector("#followPct");
    if (dial) dial.textContent = level;
    if (followLevelNode) followLevelNode.textContent = level;
    if (followPct) followPct.textContent = `${Math.round(p.stroke * 100)}%`;
    app.querySelectorAll(".follow-level").forEach((btn) => {
      btn.classList.toggle("is-on", followLevel(Number(btn.dataset.stroke)) === level);
    });
  };
  stroke.oninput = () => {
    p.stroke = Number(stroke.value);
    refreshPreview();
    syncStrokeUi();
    paintActive();
  };
  app.querySelectorAll(".follow-level").forEach((btn) => {
    btn.onclick = () => {
      p.stroke = Number(btn.dataset.stroke);
      stroke.value = String(p.stroke);
      refreshPreview();
      syncStrokeUi();
      paintActive();
    };
  });
  const closeDockPops = () => {
    p.dockPop = "";
  };
  if (window.__caromDockCloser) document.removeEventListener("pointerdown", window.__caromDockCloser);
  window.__caromDockCloser = (event) => {
    if (!p.dockPop) return;
    if (event.target.closest("#forcePop, #strokePop, #forceOpen, #strokeOpen")) return;
    p.dockPop = "";
    render();
  };
  document.addEventListener("pointerdown", window.__caromDockCloser);
  app.querySelector("#forceOpen").onclick = () => {
    p.touchOpen = false;
    p.toolsOpen = false;
    p.dockPop = p.dockPop === "force" ? "" : "force";
    render();
  };
  app.querySelector("#strokeOpen").onclick = () => {
    p.touchOpen = false;
    p.toolsOpen = false;
    p.dockPop = p.dockPop === "stroke" ? "" : "stroke";
    render();
  };
  app.querySelector("#touchOpen").onclick = () => {
    closeDockPops();
    p.toolsOpen = false;
    p.touchOpen = !p.touchOpen;
    if (p.touchOpen) {
      p.touchTab = "spin";
      p.touchSide = touchSideFromAim(p.balls, p.cue, p.aim);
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
    p.aim = Math.atan2(p.balls.red.y - p.balls[p.cue].y, p.balls.red.x - p.balls[p.cue].x);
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
  if (resetBreak) resetBreak.onclick = () => applyBreak(p.breakSide);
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
    const ball = hitBall(target.balls, p.x, p.y);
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

function paintActive() {
  const canvas = document.querySelector("#table");
  if (!canvas) return;
  if (state.route === "table" && state.play) {
    if (!state.play.anim) {
      state.play.trailHits = null;
      state.play.badgeAlpha = 0;
    }
    paintCanvas(canvas, tableSceneFromPlay(state.play));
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
  const mobile = isMobilePlay();
  if (mobile) {
    return `
      <div class="play-hud is-solo is-mobile-hud">
        <div class="practice-head">
          <p class="side-kicker">${L("clockTitle")}</p>
          <span class="session-elapsed">${sessionElapsed(p)}</span>
        </div>
        <div class="mobile-shot-count">
          <b class="hud-score clock-left ${tone}">${clock.enabled ? left : L("clockOff")}</b>
          ${clock.enabled ? `<span>${L("secondsShort")}</span>` : ""}
        </div>
        <button class="chip reset-wide" id="resetClock" type="button">${L("resetClock")}</button>
      </div>`;
  }
  const pills = [33, 40, 50].map((seconds) =>
    `<button class="clock-pill ${clock.enabled && clock.duration === seconds ? "is-on" : ""}" data-clock-pill="${seconds}" type="button">${seconds}</button>`
  ).join("");
  return `
    <div class="play-hud is-solo">
      <div class="hud-center">
        <div class="practice-head">
          <p class="side-kicker">${L("clockTitle")}</p>
          <div class="clock-pills">${pills}</div>
        </div>
        ${clock.enabled ? `
        <div class="hud-ring-wrap" aria-label="${L("clockTitle")}">
          <svg viewBox="0 0 144 144" class="hud-ring">
            <circle cx="72" cy="72" r="62" class="hud-ring-bg"></circle>
            <circle cx="72" cy="72" r="62" class="hud-ring-fg" stroke="${shotClockColor(left)}" stroke-dasharray="${ring}" stroke-dashoffset="${ring * (1 - pct)}"></circle>
          </svg>
          <div class="ring-center">
            <b class="hud-score clock-left">${left}</b>
            <span>${L("secondsLeft")}</span>
          </div>
        </div>
        <p class="clock-caption">${L("clockBeepHint")}</p>` : `
        <div class="clock-off-state">
          <b>${L("clockOff")}</b>
          <span>${clock.paused ? L("clockPaused") : L("clockOffHint")}</span>
        </div>`}
        <div class="hud-actions">
          <button class="chip" id="pauseClock" type="button" ${clock.enabled ? "" : "disabled"}>${clock.paused ? L("resumeClock") : L("pauseClock")}</button>
          <button class="chip" id="resetClock" type="button">${L("resetClock")}</button>
        </div>
      </div>
    </div>`;
}

function scoreCard(p) {
  const mobile = isMobilePlay();
  const history = (p.runHistory || []).slice(-5);
  while (history.length < 5) history.unshift(null);
  const chips = history.map((n, i) => {
    if (n == null) return `<span class="run-chip is-empty">—</span>`;
    const latest = i === history.length - 1;
    const label = n > 0 ? `+${n}` : String(n);
    return `<span class="run-chip ${latest && n > 0 ? "is-hot" : ""}">${label}</span>`;
  }).join("");
  const run = p.runs[0] > 0 ? `+${p.runs[0]}` : String(p.runs[0]);
  return `
    <div class="score-block">
      ${mobile ? "" : `<p class="score-label">${L("scoreBoard")}</p>`}
      <section class="side-card score-card">
        <div class="score-head">
          <b><i class="cue-dot"></i>${L("you")}</b>
          <span class="practice-pill">${L("practicePill")}</span>
        </div>
        <div class="score-main">
          <b class="score-num">${p.scores[0]}</b>
          <p class="score-free">${p.mode === "free" ? L("freeRace") : `${L("race")} ${p.race}`}</p>
        </div>
        <div class="score-cols">
          <span><small>${L("avg")}</small>${average(p, 0)}</span>
          <span><small>${mobile ? L("serieShort") : L("highRun")}</small>${p.high[0]}</span>
          <span><small>${mobile ? L("runShort") : L("thisRun")}</small>${run}</span>
        </div>
      </section>
      ${mobile ? "" : `<section class="recent-card"><p class="recent-label">${L("recentRuns")}</p><div class="run-chips">${chips}</div></section>`}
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
    ring.setAttribute("stroke", clock.enabled ? shotClockColor(left) : "#94a3b8");
    ring.setAttribute("stroke-dashoffset", String(circ * (1 - pct)));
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
  return state.settingsDraft?.look || state.look;
}

function settingsPanel() {
  const look = settingsLook();
  const clockSeconds = state.settingsDraft?.clockSeconds ?? (state.play?.clock?.enabled ? state.play.clock.duration : 0);
  const previewOn = state.settingsDraft?.showPreview ?? Boolean(state.play?.showPreview);
  const chip = (group, id, label) =>
    `<button class="chip ${look[group] === id ? "is-on" : ""}" data-look="${group}" data-value="${id}" type="button">${label}</button>`;
  const clockChip = (value, label) =>
    `<button class="chip ${clockSeconds === value ? "is-on" : ""}" data-draft-clock="${value}" type="button">${label}</button>`;
  const toggle = (id, on, label) => `
    <label class="setting-row">
      <span>${label}</span>
      <button id="${id}" class="setting-toggle ${on ? "is-on" : ""}" type="button" role="switch" aria-checked="${on ? "true" : "false"}"><i></i></button>
    </label>`;
  return `
    <div class="settings-panel" id="settingsPanel">
      <div class="settings-card">
        <div class="settings-head">
          <div class="settings-title"><span class="settings-tune">${iconSvg("tune")}</span><b>${L("tableSettings")}</b></div>
          <button type="button" id="closeSettings" aria-label="${L("close")}">${iconSvg("close")}</button>
        </div>
        <div class="settings-body">
        <div class="settings-preview-wrap"><canvas id="settingsPreview" width="420" height="230"></canvas></div>
        <div class="preset-row">
          <button class="chip" data-preset-look="simonis" type="button">${L("presetSimonis")}</button>
          <button class="chip" data-preset-look="nordic" type="button">${L("presetNordic")}</button>
          <button class="chip" data-preset-look="club" type="button">${L("presetClub")}</button>
          <button class="chip" data-preset-look="pba" type="button">${L("presetPba")}</button>
        </div>
        <div class="settings-group"><b>${L("railGroup")}</b>
          ${chip("rail", "black", L("railBlackMatte"))}
          ${chip("rail", "walnut", L("railWalnut"))}
          ${chip("rail", "oak", L("railOak"))}
          ${chip("rail", "silver", L("railSilver"))}
        </div>
        <div class="settings-group"><b>${L("clothGroup")}</b>
          ${chip("cloth", "simonis", L("clothSimonis"))}
          ${chip("cloth", "green", L("clothGreen"))}
          ${chip("cloth", "nordic", L("clothNordic"))}
          ${chip("cloth", "pba", L("clothPba"))}
          ${chip("cloth", "burgundy", L("clothBurgundy"))}
        </div>
        <div class="settings-group"><b>${L("ballGroup")}</b>
          ${chip("balls", "procup", L("ballsProcup"))}
          ${chip("balls", "classic", L("ballsClassic"))}
          ${chip("balls", "modern", L("ballsModern"))}
        </div>
        <section class="settings-assist">
          <p class="settings-kicker">${L("aimAssist")}</p>
          <div class="settings-assist-card">
            ${toggle("objectRayToggle", look.showObjectRay, L("objectLine"))}
            ${toggle("previewPathToggle", previewOn, L("previewPathSetting"))}
            <div class="settings-clock">
              <span>${L("clockPerTurn")}</span>
              <div class="clock-grid">
                ${clockChip(33, "33s")}
                ${clockChip(40, "40s")}
                ${clockChip(50, "50s")}
                ${clockChip(0, L("clockOff"))}
              </div>
            </div>
          </div>
        </section>
        <div class="settings-group"><b>${L("markerGroup")}</b>
          ${chip("markers", "circle", L("markerCircle"))}
          ${chip("markers", "rhombus", L("markerRhombus"))}
        </div>
        </div>
        <div class="settings-actions">
          <button class="btn" id="resetSettings" type="button">${L("settingsDefault")}</button>
          <button class="btn btn-primary" id="saveSettings" type="button">${iconSvg("check")}<span>${L("saveSettings")}</span></button>
        </div>
      </div>
    </div>
  `;
}

function paintSettingsPreview() {
  const canvas = document.querySelector("#settingsPreview");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  drawTable(ctx, canvas, {
    balls: defaultBalls(),
    cue: "white",
    aim: 0,
    showGuide: false,
    look: settingsLook(),
    diamondValues: {},
  });
}

function setLook(next) {
  state.look = normalizeLook(next);
  saveLook(state.look);
  paintActive();
  paintSettingsPreview();
  render();
}

function openSettingsDraft() {
  state.settingsDraft = {
    look: normalizeLook(state.look),
    clockSeconds: state.play?.clock?.enabled ? state.play.clock.duration : 0,
    showPreview: Boolean(state.play?.showPreview),
  };
}

function bindSettings() {
  if (!state.settingsOpen) return;
  if (!state.settingsDraft) openSettingsDraft();
  paintSettingsPreview();
  const close = app.querySelector("#closeSettings");
  if (close) close.onclick = () => {
    state.settingsOpen = false;
    state.settingsDraft = null;
    render();
  };
  const patchDraft = (nextLook) => {
    if (!state.settingsDraft) openSettingsDraft();
    state.settingsDraft.look = normalizeLook(nextLook);
    render();
  };
  app.querySelectorAll("[data-look]").forEach((btn) => {
    btn.onclick = () => patchDraft({ ...settingsLook(), [btn.dataset.look]: btn.dataset.value });
  });
  const rayToggle = app.querySelector("#objectRayToggle");
  if (rayToggle) rayToggle.onclick = () => patchDraft({ ...settingsLook(), showObjectRay: !settingsLook().showObjectRay });
  const previewToggle = app.querySelector("#previewPathToggle");
  if (previewToggle) previewToggle.onclick = () => {
    if (!state.settingsDraft) openSettingsDraft();
    state.settingsDraft.showPreview = !state.settingsDraft.showPreview;
    render();
  };
  app.querySelectorAll("[data-preset-look]").forEach((btn) => {
    btn.onclick = () => patchDraft({ ...PRESETS[btn.dataset.presetLook], markers: settingsLook().markers, showObjectRay: settingsLook().showObjectRay });
  });
  app.querySelectorAll("[data-draft-clock]").forEach((btn) => {
    btn.onclick = () => {
      if (!state.settingsDraft) openSettingsDraft();
      const seconds = Number(btn.dataset.draftClock);
      state.settingsDraft.clockSeconds = seconds;
      setPlayClock(seconds);
      render();
    };
  });
  const resetSettings = app.querySelector("#resetSettings");
  if (resetSettings) resetSettings.onclick = () => {
    state.settingsDraft = { look: defaultLook(), clockSeconds: 40, showPreview: false };
    setPlayClock(40);
    render();
  };
  const saveSettings = app.querySelector("#saveSettings");
  if (saveSettings) saveSettings.onclick = () => {
    const draft = state.settingsDraft || { look: state.look, clockSeconds: 40, showPreview: Boolean(state.play?.showPreview) };
    state.look = normalizeLook(draft.look);
    saveLook(state.look);
    if (state.play) {
      const extensions = state.play.clock?.extensions ?? 1;
      state.play.clock = blankClock(draft.clockSeconds);
      state.play.clock.extensions = extensions;
      state.play.showPreview = Boolean(draft.showPreview);
    }
    state.settingsOpen = false;
    state.settingsDraft = null;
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
      state.settingsDraft = state.settingsOpen ? {
        look: normalizeLook(state.look),
        clockSeconds: state.play?.clock?.enabled ? state.play.clock.duration : 0,
        showPreview: Boolean(state.play?.showPreview),
      } : null;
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

function bindSpinPad(pad, target, isPlay) {
  if (!pad) return;
  let lastTap = 0;
  let dragging = false;
  let startX = 0;
  let startY = 0;
  let startUx = 0;
  let startUy = 0;
  const travelPx = () => pad.getBoundingClientRect().width * (SPIN_TRAVEL / SPIN_VIEW);
  const uiFromEvent = (e) => {
    const rect = pad.getBoundingClientRect();
    const travel = rect.width * (SPIN_TRAVEL / SPIN_VIEW);
    return clampUi(
      (e.clientX - (rect.left + rect.width / 2)) / travel,
      ((rect.top + rect.height / 2) - e.clientY) / travel,
    );
  };
  const resetCenter = () => {
    applyUiSpin(target, 0, 0, isPlay);
    if (target.touchOpen && target.touchTab === "spin") render();
  };
  pad.onpointerdown = (e) => {
    pad.setPointerCapture(e.pointerId);
    dragging = false;
    const now = performance.now();
    if (now - lastTap < 320) {
      lastTap = 0;
      resetCenter();
      return;
    }
    lastTap = now;
    startX = e.clientX;
    startY = e.clientY;
    const ui = uiFromEvent(e);
    startUx = ui.ux;
    startUy = ui.uy;
    applyUiSpin(target, ui.ux, ui.uy, isPlay);
  };
  pad.onpointermove = (e) => {
    if (!e.buttons) return;
    if (!dragging && Math.hypot(e.clientX - startX, e.clientY - startY) < 3) return;
    dragging = true;
    const travel = travelPx();
    const next = clampUi(
      startUx + ((e.clientX - startX) / travel) * 0.55,
      startUy - ((e.clientY - startY) / travel) * 0.55,
    );
    applyUiSpin(target, next.ux, next.uy, isPlay);
  };
  pad.onpointerup = () => {
    if (target.touchOpen && target.touchTab === "spin") render();
  };
  pad.ondblclick = (e) => {
    e.preventDefault();
    resetCenter();
  };
}

window.addEventListener("keydown", (event) => {
  if (state.route !== "table" || !state.play || state.play.anim) return;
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
if (location.pathname.startsWith("/play")) {
  state.route = "table";
}
window.addEventListener("popstate", () => {
  state.route = location.pathname.startsWith("/play") ? "table" : "home";
  state.settingsOpen = false;
  render();
});

function viewportKey() {
  return `${isMobilePlay() ? "m" : "d"}:${isHomeMobile() ? "h" : "H"}:${mobilePortrait() ? "p" : "l"}:${window.innerWidth}x${window.innerHeight}`;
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
  if (
    onTable &&
    (modeChanged || (isMobilePlay() && !state.manualRotation && currentRotation() !== (mobilePortrait() ? 90 : 0)))
  ) {
    if (isMobilePlay()) state.manualRotation = false;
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
