const NOTES_KEY = "carom-clone-notes-v1";
const LANG_KEY = "carom-clone-lang";
const TICKET_KEY = "carom-clone-duo-ticket";
const RAIL_KEY = "carom-clone-rail";
const LOOK_KEY = "carom-clone-look";

export function canStore() {
  try {
    const k = "__carom_probe__";
    localStorage.setItem(k, "1");
    localStorage.removeItem(k);
    return true;
  } catch {
    return false;
  }
}

export function loadLang() {
  try {
    const v = localStorage.getItem(LANG_KEY);
    return v === "en" || v === "vi" ? v : "vi";
  } catch {
    return "vi";
  }
}

export function loadRailTheme() {
  try {
    return localStorage.getItem(RAIL_KEY) === "wood" ? "wood" : "black";
  } catch {
    return "black";
  }
}

export function loadLook() {
  try {
    const raw = localStorage.getItem(LOOK_KEY);
    if (raw) return JSON.parse(raw);
    if (localStorage.getItem(RAIL_KEY) === "wood") return { rail: "walnut", cloth: "simonis", balls: "procup" };
  } catch {
    /* ignore */
  }
  return null;
}

export function saveLook(look) {
  try {
    localStorage.setItem(LOOK_KEY, JSON.stringify(look));
  } catch {
    /* ignore */
  }
}

export function saveRailTheme(theme) {
  try {
    localStorage.setItem(RAIL_KEY, theme === "wood" ? "wood" : "black");
  } catch {
    /* ignore */
  }
}

export function saveLang(lang) {
  try {
    localStorage.setItem(LANG_KEY, lang);
  } catch {
    /* ignore */
  }
}

export function loadNotes() {
  if (!canStore()) return { ok: false, notes: [] };
  try {
    const raw = localStorage.getItem(NOTES_KEY);
    if (!raw) return { ok: true, notes: [] };
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return { ok: true, notes: [] };
    return { ok: true, notes: parsed };
  } catch {
    return { ok: false, notes: [] };
  }
}

export function saveNotes(notes) {
  if (!canStore()) return false;
  try {
    localStorage.setItem(NOTES_KEY, JSON.stringify(notes));
    return true;
  } catch {
    return false;
  }
}

export function saveDuoTicket(ticket) {
  try {
    sessionStorage.setItem(TICKET_KEY, JSON.stringify(ticket));
    return true;
  } catch {
    return false;
  }
}

export function loadDuoTicket() {
  try {
    const raw = sessionStorage.getItem(TICKET_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function clearDuoTicket() {
  try {
    sessionStorage.removeItem(TICKET_KEY);
  } catch {
    /* ignore */
  }
}

export function uid() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}
