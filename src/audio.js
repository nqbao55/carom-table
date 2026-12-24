const AUDIO_KEY = "carom-clone-audio";
const TABLE_W = 2840;

const SAMPLE_FILES = [
  "ball-ball-light.wav",
  "ball-ball-light2.wav",
  "ball-ball-medium.wav",
  "ball-ball-medium2.wav",
  "ball-ball-hard.wav",
  "ball-ball-hard2.wav",
  "ball-edge-medium1.wav",
  "ball-edge-medium2.wav",
  "ball-edge-hard1.wav",
  "stick-cue-light1.wav",
  "stick-cue-medium1.wav",
  "stick-cue-hard1.wav",
];

const LAYERS = {
  ball: {
    light: ["ball-ball-light.wav", "ball-ball-light2.wav"],
    medium: ["ball-ball-medium.wav", "ball-ball-medium2.wav"],
    hard: ["ball-ball-hard.wav", "ball-ball-hard2.wav"],
  },
  cushion: {
    light: ["ball-edge-hard1.wav"],
    medium: ["ball-edge-hard1.wav", "ball-edge-medium1.wav", "ball-edge-medium2.wav"],
    hard: ["ball-edge-hard1.wav"],
  },
  cue: {
    light: ["stick-cue-light1.wav"],
    medium: ["stick-cue-medium1.wav"],
    hard: ["stick-cue-hard1.wav"],
  },
};

// Per-sample loudness trim so cushion hits never boom louder than ball clicks.
// Measured active RMS: ball-ball ~ -26 dB, ball-edge-medium1/2 ~ -8 dB (boomy 80-120 Hz),
// ball-edge-hard1 ~ -15 dB (tighter transient).
const SAMPLE_TRIM = {
  "ball-edge-medium1.wav": 0.22,
  "ball-edge-medium2.wav": 0.2,
  "ball-edge-hard1.wav": 0.38,
};
let lastCushionAt = 0;

let ctx;
let master;
let volume = 0.8;
let muted = false;
const history = [];
const buffers = {};
let loadState = "idle";
let loadPromise = null;
let decodeErrors = 0;

function loadPrefs() {
  try {
    const raw = localStorage.getItem(AUDIO_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (typeof parsed.volume === "number") volume = Math.max(0, Math.min(1, parsed.volume));
    muted = Boolean(parsed.muted);
  } catch {
    /* ignore */
  }
}

function savePrefs() {
  try {
    localStorage.setItem(AUDIO_KEY, JSON.stringify({ volume, muted }));
  } catch {
    /* ignore */
  }
}

loadPrefs();

function ac() {
  if (!ctx) {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : volume;
    master.connect(ctx.destination);
  }
  if (ctx.state === "suspended") ctx.resume();
  master.gain.setTargetAtTime(muted ? 0 : volume, ctx.currentTime, 0.01);
  return ctx;
}

function note(kind, detail) {
  history.push({ kind, detail, t: Date.now(), muted, volume });
  if (history.length > 40) history.shift();
  if (typeof window !== "undefined") window.__caromAudio = history;
}

function envGain(c, peak, attack, decay) {
  const g = c.createGain();
  const now = c.currentTime;
  g.gain.setValueAtTime(0.0001, now);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), now + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, now + attack + decay);
  g.connect(master);
  return g;
}

function noiseBuffer(c, seconds) {
  const n = Math.max(1, Math.floor(c.sampleRate * seconds));
  const buf = c.createBuffer(1, n, c.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < n; i++) data[i] = Math.random() * 2 - 1;
  return buf;
}

function playNoise(c, { peak, attack, decay, type, freq, q }) {
  const src = c.createBufferSource();
  src.buffer = noiseBuffer(c, attack + decay + 0.02);
  const filter = c.createBiquadFilter();
  filter.type = type;
  filter.frequency.value = freq;
  filter.Q.value = q;
  const g = envGain(c, peak, attack, decay);
  src.connect(filter);
  filter.connect(g);
  src.start();
  src.stop(c.currentTime + attack + decay + 0.02);
}

export function outcomeSoundPlan({ valid, points = 0, run = 0 } = {}) {
  if (!valid) {
    return {
      kind: "miss",
      notes: 0,
      fromHz: 190,
      toHz: 135,
      durationMs: 200,
      ballRatio: 0.22,
    };
  }
  const extra = points >= 2 || run >= 3;
  return {
    kind: "point",
    notes: extra ? 3 : 2,
    attackMs: 10,
    decayMs: 420,
    freqs: extra ? [523.25, 659.25, 783.99] : [523.25, 659.25],
  };
}

function playTone(c, { freq, peak, attack, decay, type = "sine", slide = 0 }) {
  const o = c.createOscillator();
  const g = envGain(c, peak, attack, decay);
  o.type = type;
  o.frequency.setValueAtTime(freq, c.currentTime);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(40, freq + slide), c.currentTime + attack + decay);
  o.connect(g);
  o.start();
  o.stop(c.currentTime + attack + decay + 0.02);
}

function speedMs(speed) {
  return Math.max(0, Number(speed) || 0);
}

function layerFor(speed) {
  if (speed < 0.8) return "light";
  if (speed < 2.2) return "medium";
  return "hard";
}

function impactGain(speed, kind = "ball") {
  const v = Math.max(0, speed);
  if (kind === "cushion") {
    return Math.max(0.05, Math.min(0.88, (v / 3.8) ** 1.05));
  }
  return Math.max(0.08, Math.min(1, (v / 3.5) ** 0.7));
}

function panFor(x) {
  if (x == null || Number.isNaN(Number(x))) return 0;
  const t = Math.max(0, Math.min(1, Number(x) / TABLE_W));
  return -0.6 + t * 1.2;
}

function pick(list) {
  return list[Math.floor(Math.random() * list.length)];
}

async function preload() {
  if (loadState === "ready" || loadState === "failed") return loadState;
  if (loadPromise) return loadPromise;
  loadState = "loading";
  loadPromise = (async () => {
    const c = ac();
    decodeErrors = 0;
    try {
      await Promise.all(
        SAMPLE_FILES.map(async (name) => {
          const res = await fetch(`/sounds/${name}`);
          if (!res.ok) throw new Error(`${name} ${res.status}`);
          const data = await res.arrayBuffer();
          try {
            buffers[name] = await c.decodeAudioData(data.slice(0));
          } catch (err) {
            decodeErrors += 1;
            throw err;
          }
        }),
      );
      loadState = "ready";
    } catch {
      loadState = "failed";
    }
    if (typeof window !== "undefined") {
      window.__caromSoundLoad = { state: loadState, decodeErrors, files: Object.keys(buffers) };
    }
    return loadState;
  })();
  return loadPromise;
}

function playBuffer(name, speed, x, kind = "ball") {
  const c = ac();
  const src = c.createBufferSource();
  src.buffer = buffers[name];
  const trim = SAMPLE_TRIM[name] ?? 1;
  const isCushion = kind === "cushion";
  const sNorm = Math.max(0, Math.min(1, speed / 3.8));
  src.playbackRate.value = isCushion
    ? 0.9 + sNorm * 0.18 + (Math.random() - 0.5) * 0.05
    : 0.97 + Math.random() * 0.06;

  const gain = c.createGain();
  const targetGain = impactGain(speed, kind) * trim;
  const now = c.currentTime;
  const panner = c.createStereoPanner();
  panner.pan.value = panFor(x);

  if (isCushion) {
    // Cut muddy 60-115 Hz boom and soften harsh upper artifacts, then fade tail tightly
    // so multi-cushion shots stay crisp instead of stacking low-frequency rumble.
    const hpf = c.createBiquadFilter();
    hpf.type = "highpass";
    hpf.frequency.value = 135;
    hpf.Q.value = 0.7;

    const lpf = c.createBiquadFilter();
    lpf.type = "lowpass";
    lpf.frequency.value = 880 + sNorm * 680;
    lpf.Q.value = 0.6;

    const fadeMs = speed < 0.8 ? 0.13 : speed < 2.2 ? 0.17 : 0.22;
    gain.gain.setValueAtTime(Math.max(0.0001, targetGain * 0.85), now);
    gain.gain.linearRampToValueAtTime(Math.max(0.0002, targetGain), now + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + fadeMs);

    src.connect(hpf);
    hpf.connect(lpf);
    lpf.connect(gain);
    gain.connect(panner);
    panner.connect(master);
    src.start(now);
    src.stop(now + fadeMs + 0.03);
    return;
  }

  gain.gain.value = targetGain;
  src.connect(gain);
  gain.connect(panner);
  panner.connect(master);
  src.start();
}

function synthBall(speed) {
  const s = Math.max(0.12, Math.min(1, speed / 4.2));
  const c = ac();
  playNoise(c, {
    peak: 0.04 + s * 0.2,
    attack: 0.002,
    decay: 0.028 + s * 0.02,
    type: "highpass",
    freq: 1800,
    q: 0.7,
  });
  playTone(c, { freq: 1680 + s * 520, peak: 0.03 + s * 0.12, attack: 0.0015, decay: 0.045, type: "sine" });
  playTone(c, { freq: 2460 + s * 380, peak: 0.015 + s * 0.06, attack: 0.0015, decay: 0.03, type: "triangle" });
}

function synthCushion(speed) {
  const s = Math.max(0.08, Math.min(1, speed / 3.8));
  const c = ac();
  playNoise(c, {
    peak: 0.015 + s * 0.055,
    attack: 0.005,
    decay: 0.055 + s * 0.03,
    type: "bandpass",
    freq: 360 + s * 220,
    q: 0.9,
  });
  playTone(c, {
    freq: 158 - s * 16,
    peak: 0.02 + s * 0.055,
    attack: 0.004,
    decay: 0.065 + s * 0.028,
    type: "sine",
    slide: -28,
  });
}

function synthCue(speed) {
  const p = Math.max(0.15, Math.min(1, speed / 4.65));
  const c = ac();
  playNoise(c, {
    peak: 0.05 + p * 0.16,
    attack: 0.004,
    decay: 0.035 + p * 0.03,
    type: "bandpass",
    freq: 1400 + p * 900,
    q: 1.1,
  });
  playTone(c, {
    freq: 210 - p * 40,
    peak: 0.04 + p * 0.1,
    attack: 0.003,
    decay: 0.07 + p * 0.04,
    type: "triangle",
    slide: -80,
  });
}

function playImpact(kind, rawSpeed, x, synth) {
  const speed = speedMs(rawSpeed);
  const layer = layerFor(speed);
  const gain = impactGain(speed, kind);
  const finish = (source, file) => {
    note(kind, { speed, layer, file, source, x, pan: panFor(x), gain });
  };
  if (muted || volume <= 0) {
    finish("muted", null);
    return;
  }
  if (kind === "cushion") {
    const nowMs = performance.now();
    if (nowMs - lastCushionAt < 28) {
      finish("throttled", null);
      return;
    }
    lastCushionAt = nowMs;
  }
  const run = async () => {
    try {
      const state = await preload();
      if (state === "ready") {
        const file = pick(LAYERS[kind][layer]);
        playBuffer(file, speed, x, kind);
        finish("sample", file);
        return;
      }
    } catch {
      /* fall through to synth */
    }
    try {
      synth(speed);
      finish("synth", null);
    } catch {
      finish("failed", null);
    }
  };
  run();
}

export const sfx = {
  unlock() {
    try {
      ac();
      preload();
    } catch {
      /* audio optional */
    }
  },
  state() {
    return { volume, muted, history: history.slice(), loadState, decodeErrors };
  },
  setVolume(next) {
    volume = Math.max(0, Math.min(1, next));
    if (volume > 0) muted = false;
    savePrefs();
    try {
      ac();
    } catch {
      /* audio optional */
    }
  },
  setMuted(next) {
    muted = Boolean(next);
    savePrefs();
    try {
      ac();
    } catch {
      /* audio optional */
    }
  },
  toggleMute() {
    this.setMuted(!muted);
    return muted;
  },
  shoot(speed = 2.4, x) {
    playImpact("cue", speed, x, synthCue);
  },
  ball(speed = 1.2, x) {
    playImpact("ball", speed, x, synthBall);
  },
  cushion(speed = 1.2, x) {
    playImpact("cushion", speed, x, synthCushion);
  },
  point(plan = {}) {
    const spec = outcomeSoundPlan({ valid: true, points: plan.points, run: plan.run });
    note("point", spec);
    if (muted || volume <= 0) return;
    try {
      const c = ac();
      const decay = spec.decayMs / 1000;
      const attack = spec.attackMs / 1000;
      spec.freqs.forEach((freq, index) => {
        const start = c.currentTime + index * 0.12;
        for (const [type, scale] of [["sine", 1], ["triangle", 0.34]]) {
          const osc = c.createOscillator();
          const gain = c.createGain();
          osc.type = type;
          osc.frequency.setValueAtTime(freq, start);
          gain.gain.setValueAtTime(0.0001, start);
          gain.gain.exponentialRampToValueAtTime(0.042 * scale, start + attack);
          gain.gain.exponentialRampToValueAtTime(0.0001, start + attack + decay);
          osc.connect(gain);
          gain.connect(master);
          osc.start(start);
          osc.stop(start + attack + decay + 0.02);
        }
      });
    } catch {
      /* audio optional */
    }
  },
  beep(freq = 880) {
    note("beep", { freq });
    if (muted || volume <= 0) return;
    try {
      playTone(ac(), { freq, peak: 0.05, attack: 0.008, decay: 0.09, type: "square" });
    } catch {
      /* audio optional */
    }
  },
  buzzer() {
    note("buzzer", {});
    if (muted || volume <= 0) return;
    try {
      playTone(ac(), { freq: 140, peak: 0.08, attack: 0.01, decay: 0.45, type: "sawtooth", slide: -40 });
    } catch {
      /* audio optional */
    }
  },
  miss() {
    const spec = outcomeSoundPlan({ valid: false });
    note("miss", spec);
    if (muted || volume <= 0) return;
    try {
      const c = ac();
      const duration = spec.durationMs / 1000;
      // A medium ball sample plays near gain 0.55. The miss thud stays near 22% of that hit.
      const peak = 0.55 * spec.ballRatio;
      playTone(c, {
        freq: spec.fromHz,
        peak,
        attack: 0.008,
        decay: duration - 0.008,
        type: "sine",
        slide: spec.toHz - spec.fromHz,
      });
      playTone(c, {
        freq: spec.fromHz * 0.5,
        peak: peak * 0.45,
        attack: 0.006,
        decay: duration - 0.02,
        type: "triangle",
        slide: (spec.toHz - spec.fromHz) * 0.5,
      });
      playNoise(c, {
        peak: peak * 0.35,
        attack: 0.004,
        decay: 0.07,
        type: "lowpass",
        freq: 280,
        q: 0.7,
      });
    } catch {
      /* audio optional */
    }
  },
};

if (typeof window !== "undefined") {
  const arm = () => {
    sfx.unlock();
    window.removeEventListener("pointerdown", arm);
    window.removeEventListener("keydown", arm);
  };
  window.addEventListener("pointerdown", arm);
  window.addEventListener("keydown", arm);
}
