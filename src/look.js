export const RAILS = {
  black: {
    outer: "#22262c",
    inner: "#2c313a",
    diamond: "#ffffff",
    diamondStroke: null,
    grain: null,
  },
  walnut: {
    outer: "#3e291b",
    inner: "#553a27",
    diamond: "#fffff0",
    diamondStroke: "#2a1b12",
    grain: ["#705038", "#553a27", "#3e291b"],
    cap: "#2a1b12",
  },
  oak: {
    outer: "#c4a574",
    inner: "#d7bc8e",
    diamond: "#3b2a1c",
    diamondStroke: "#1c140e",
    grain: ["#e6d3ae", "#c4a574", "#8d6a3e"],
    cap: "#6e5130",
  },
  silver: {
    outer: "#8e98a6",
    inner: "#c5ced8",
    diamond: "#111111",
    diamondStroke: "#000000",
    grain: null,
    cap: "#5c6672",
  },
};

export const CLOTHS = {
  simonis: { cloth: "#1557d0", cushions: ["#2f74ea", "#1d5fd4", "#174eae", "#2468dc"] },
  green: { cloth: "#1f7a3a", cushions: ["#2f9a4e", "#1d8642", "#166b34", "#248a46"] },
  nordic: { cloth: "#4d7394", cushions: ["#6d93b3", "#547ea0", "#3e6484", "#5a86a8"] },
  pba: { cloth: "#5b2d8e", cushions: ["#7546ad", "#623494", "#4a2474", "#6a3aa0"] },
  burgundy: { cloth: "#7a1e32", cushions: ["#9a3148", "#86263c", "#641828", "#8c2c42"] },
};

export const BALL_SETS = ["procup", "pbaRed", "pbaBlue"];

export const PRESETS = {
  simonis: { rail: "black", cloth: "simonis", balls: "procup" },
  nordic: { rail: "oak", cloth: "nordic", balls: "pbaBlue" },
  club: { rail: "walnut", cloth: "green", balls: "procup" },
  pba: { rail: "silver", cloth: "pba", balls: "pbaRed" },
};

export function defaultLook() {
  return { rail: "black", cloth: "simonis", balls: "procup", markers: "circle", showObjectRay: false };
}

export function normalizeLook(raw) {
  const base = defaultLook();
  if (!raw || typeof raw !== "object") return base;
  return {
    rail: RAILS[raw.rail] ? raw.rail : base.rail,
    cloth: CLOTHS[raw.cloth] ? raw.cloth : base.cloth,
    balls: BALL_SETS.includes(raw.balls) ? raw.balls : base.balls,
    markers: raw.markers === "rhombus" ? "rhombus" : "circle",
    showObjectRay: raw.showObjectRay === true,
  };
}

export function breakSpot(n) {
  const i = Math.max(1, Math.min(9, n)) - 1;
  const col = i % 3;
  const row = Math.floor(i / 3);
  return {
    n,
    x: 2840 * (0.22 + col * 0.28),
    y: 1420 * (0.28 + row * 0.22),
  };
}

export function drawBreak() {
  const pick = (lo) => lo + Math.floor(Math.random() * 3);
  return { white: pick(1), yellow: pick(4), red: pick(7) };
}
