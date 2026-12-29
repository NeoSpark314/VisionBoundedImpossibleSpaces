export interface DebugConfig {
  debugMode: boolean;
  skipElevator: boolean;
  showcaseKits: boolean;
  inspectorLight: boolean;
}

const STORAGE_KEY = "impossible_descent_debug_v2";

/**
 * Load initial DebugConfig from localStorage + URL query params:
 *   ?debug=1&skip=1&showcase=1&light=1
 */
export function loadDebugConfig(search = typeof window !== "undefined" ? window.location.search : ""): DebugConfig {
  const cfg: DebugConfig = {
    debugMode: false,
    skipElevator: false,
    showcaseKits: false,
    inspectorLight: false,
  };

  try {
    if (typeof window !== "undefined" && window.localStorage) {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<DebugConfig>;
        if (typeof parsed.debugMode === "boolean") cfg.debugMode = parsed.debugMode;
        if (typeof parsed.skipElevator === "boolean") cfg.skipElevator = parsed.skipElevator;
        if (typeof parsed.showcaseKits === "boolean") cfg.showcaseKits = parsed.showcaseKits;
        if (typeof parsed.inspectorLight === "boolean") cfg.inspectorLight = parsed.inspectorLight;
      }
    }
  } catch {
    // Ignore storage access errors in restricted contexts
  }

  if (search) {
    const params = new URLSearchParams(search);
    if (params.get("debug") === "1" || params.get("debug") === "true") cfg.debugMode = true;
    if (params.get("debug") === "0" || params.get("debug") === "false") cfg.debugMode = false;
    if (params.get("skip") === "1") {
      cfg.debugMode = true;
      cfg.skipElevator = true;
    }
    if (params.get("showcase") === "1") {
      cfg.debugMode = true;
      cfg.showcaseKits = true;
    }
    if (params.get("light") === "1") {
      cfg.debugMode = true;
      cfg.inspectorLight = true;
    }
  }

  return cfg;
}

export function saveDebugConfig(cfg: DebugConfig): void {
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg));
    }
  } catch {
    // Ignore storage access errors
  }
}
