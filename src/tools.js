export const CLOCK_PRESETS = {
  pba: 33,
  umb: 40,
  clb: 50,
};

export function clockForRuleset(ruleset) {
  if (ruleset === "pba") return CLOCK_PRESETS.pba;
  if (ruleset === "libre") return CLOCK_PRESETS.clb;
  return CLOCK_PRESETS.umb;
}

export function blankClock(duration = 40) {
  const enabled = duration !== 0;
  const seconds = enabled ? duration : 40;
  return {
    enabled,
    duration: seconds,
    left: seconds,
    running: false,
    paused: false,
    extensions: 2,
  };
}

export function average(play, i) {
  return (play.scores[i] / Math.max(1, play.innings[i])).toFixed(3);
}

export function resetClock(clock, start = false) {
  clock.left = clock.duration;
  clock.paused = false;
  clock.running = Boolean(start) && clock.enabled;
}

export function ringColor(left) {
  if (left <= 5) return "#dc2626";
  if (left <= 10) return "#d97706";
  return "#16a34a";
}

export function isBankShot(result) {
  return (result?.cushionsBeforeFirst || 0) > 0;
}

export function shotPoints(ruleset, result) {
  if (ruleset === "pba" && isBankShot(result)) return 2;
  return 1;
}

export function shotIsValid(ruleset, result) {
  if (ruleset === "libre") return (result.hitObjects || []).length === 2;
  return Boolean(result.valid);
}

export function applyMatchShot(play, result) {
  const ruleset = play.ruleset || "umb";
  const valid = shotIsValid(ruleset, result);
  if (play.mode === "free") return { valid, points: 0, scored: false };
  if (valid) {
    const points = shotPoints(ruleset, result);
    play.scores[play.turn] += points;
    play.runs[play.turn] += points;
    play.high[play.turn] = Math.max(play.high[play.turn], play.runs[play.turn]);
    return { valid: true, points, scored: true };
  }
  const shooter = play.turn;
  play.runs[shooter] = 0;
  play.innings[shooter] += 1;
  if (play.mode === "duo") {
    play.turn = 1 - shooter;
    if (play.turn === 0) play.inning = (play.inning || 1) + 1;
  } else {
    play.inning = (play.inning || 1) + 1;
  }
  return { valid: false, points: 0, scored: false };
}
