const USER_KEY = "carom-arena-user";
const GSI_SRC = "https://accounts.google.com/gsi/client";

let gsiPromise = null;
let initializedClientId = null;

export function getGoogleClientId() {
  const id = (import.meta.env?.VITE_GOOGLE_CLIENT_ID || "").trim();
  if (!id || id.includes("your-client-id")) return "";
  return id;
}

export function isGoogleOAuthConfigured() {
  return Boolean(getGoogleClientId());
}

export function loadUser() {
  try {
    const raw = localStorage.getItem(USER_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.email === "string" && parsed.email.trim()) return parsed;
    return null;
  } catch {
    return null;
  }
}

export function saveUser(user) {
  try {
    if (user) localStorage.setItem(USER_KEY, JSON.stringify(user));
    else localStorage.removeItem(USER_KEY);
  } catch {
    /* ignore */
  }
}

export function userInitials(name, email) {
  const src = (name || email || "U").trim();
  const parts = src.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  return src.slice(0, 2).toUpperCase();
}

export function decodeJwtPayload(token) {
  const parts = String(token || "").split(".");
  if (parts.length < 2) throw new Error("Invalid Google ID token");
  const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  const json = new TextDecoder("utf-8").decode(bytes);
  return JSON.parse(json);
}

export function loadGoogleScript() {
  if (typeof window === "undefined") return Promise.reject(new Error("Browser only"));
  if (window.google?.accounts?.id) return Promise.resolve(window.google);
  if (gsiPromise) return gsiPromise;
  gsiPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[src="${GSI_SRC}"]`);
    if (existing) {
      existing.addEventListener("load", () => resolve(window.google));
      existing.addEventListener("error", () => {
        gsiPromise = null;
        reject(new Error("Failed to load Google Identity Services"));
      });
      return;
    }
    const script = document.createElement("script");
    script.src = GSI_SRC;
    script.async = true;
    script.defer = true;
    script.onload = () => {
      if (window.google?.accounts?.id) resolve(window.google);
      else {
        gsiPromise = null;
        reject(new Error("Google Identity Services unavailable"));
      }
    };
    script.onerror = () => {
      gsiPromise = null;
      reject(new Error("Failed to load Google Identity Services"));
    };
    document.head.appendChild(script);
  });
  return gsiPromise;
}

export function userFromGoogleCredential(credential) {
  const payload = decodeJwtPayload(credential);
  const email = (payload.email || "").trim().toLowerCase();
  const name = (payload.name || payload.given_name || email.split("@")[0] || "Player").trim();
  return {
    sub: payload.sub || "",
    name,
    email,
    picture: payload.picture || "",
    initials: userInitials(name, email),
    color: "#1d4ed8",
    provider: "google",
    demo: false,
  };
}

export async function renderGoogleButton(container, { onSuccess, onError, locale = "vi" } = {}) {
  const clientId = getGoogleClientId();
  if (!clientId || !container) return false;
  try {
    const google = await loadGoogleScript();
    if (initializedClientId !== clientId) {
      google.accounts.id.initialize({
        client_id: clientId,
        callback: (response) => {
          try {
            if (!response?.credential) throw new Error("Missing Google credential");
            onSuccess?.(userFromGoogleCredential(response.credential));
          } catch (err) {
            onError?.(err);
          }
        },
        auto_select: false,
        cancel_on_tap_outside: true,
        ux_mode: "popup",
      });
      initializedClientId = clientId;
    }
    container.innerHTML = "";
    const width = Math.min(348, Math.max(240, Math.floor(container.clientWidth || 340)));
    google.accounts.id.renderButton(container, {
      theme: "outline",
      size: "large",
      type: "standard",
      shape: "pill",
      text: "continue_with",
      logo_alignment: "left",
      width,
      locale: locale === "vi" ? "vi" : "en",
    });
    return true;
  } catch (err) {
    onError?.(err);
    return false;
  }
}

export function googleSignOut(user) {
  try {
    if (typeof window !== "undefined" && window.google?.accounts?.id) {
      window.google.accounts.id.disableAutoSelect();
      if (user?.email && !user.demo) {
        window.google.accounts.id.revoke(user.email, () => {});
      }
    }
  } catch {
    /* ignore */
  }
}
