const LOGOUT_KEY = "cu_logout_in_flight";
const LOGOUT_TTL_MS = 8000;

let moduleLoggingOut = false;

export function markLoggingOut(): void {
  moduleLoggingOut = true;
  if (typeof window !== "undefined") {
    try {
      window.sessionStorage.setItem(LOGOUT_KEY, String(Date.now()));
    } catch {
      // Ignore storage failures in private browsing.
    }
  }
}

export function isLoggingOut(): boolean {
  if (moduleLoggingOut) return true;
  if (typeof window === "undefined") return false;
  try {
    const raw = window.sessionStorage.getItem(LOGOUT_KEY);
    if (!raw) return false;
    const ts = Number(raw);
    if (!Number.isFinite(ts) || Date.now() - ts > LOGOUT_TTL_MS) {
      window.sessionStorage.removeItem(LOGOUT_KEY);
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function clearLoggingOut(): void {
  moduleLoggingOut = false;
  if (typeof window !== "undefined") {
    try {
      window.sessionStorage.removeItem(LOGOUT_KEY);
    } catch {
      // Ignore storage failures.
    }
  }
}

export function clearClientWorkspaceCaches(): void {
  if (typeof window === "undefined") return;
  try {
    const preserve = new Set(["cu_theme_mode", "cu_theme_accent", "cu_theme_high_contrast"]);
    const keysToRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (!k || preserve.has(k)) continue;
      if (k.startsWith("cu_") || k.startsWith("sb-") || k.includes("workspace") || k.includes("supabase")) {
        keysToRemove.push(k);
      }
    }
    keysToRemove.forEach((k) => window.localStorage.removeItem(k));
  } catch {
    // Ignore storage errors.
  }
}
