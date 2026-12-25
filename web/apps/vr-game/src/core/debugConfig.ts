import type { BiomeId } from "../world/nodeMetadata.js";

export type BiomeOverride = "auto" | BiomeId;

export const BIOME_CYCLE: readonly BiomeOverride[] = [
  "auto",
  "hewn_crypt",
  "timber_catacombs",
  "mossy_cistern",
  "ancient_sanctum",
];

export const BIOME_LABELS: Readonly<Record<BiomeOverride, string>> = {
  auto: "Auto (Depth)",
  hewn_crypt: "Hewn Crypt",
  timber_catacombs: "Timber Catacombs",
  mossy_cistern: "Mossy Cistern",
  ancient_sanctum: "Ancient Sanctum",
};

export interface DebugConfig {
  debugMode: boolean;
  skipElevator: boolean;
  biomeOverride: BiomeOverride;
  showcaseKits: boolean;
  inspectorLight: boolean;
}

const STORAGE_KEY = "impossible_descent_debug_v1";

/**
 * Load initial DebugConfig from localStorage + URL query params:
 *   ?debug=1&skip=1&biome=mossy_cistern&showcase=1&light=1
 */
export function loadDebugConfig(search = typeof window !== "undefined" ? window.location.search : ""): DebugConfig {
  const cfg: DebugConfig = {
    debugMode: false,
    skipElevator: false,
    biomeOverride: "auto",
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
        if (parsed.biomeOverride && BIOME_CYCLE.includes(parsed.biomeOverride)) {
          cfg.biomeOverride = parsed.biomeOverride;
        }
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
    const b = params.get("biome") as BiomeOverride | null;
    if (b && BIOME_CYCLE.includes(b)) {
      cfg.debugMode = true;
      cfg.biomeOverride = b;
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

export function nextBiomeOverride(current: BiomeOverride): BiomeOverride {
  const idx = BIOME_CYCLE.indexOf(current);
  return BIOME_CYCLE[(idx + 1) % BIOME_CYCLE.length]!;
}
