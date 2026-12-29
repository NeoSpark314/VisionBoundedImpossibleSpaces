/**
 * Centralized visual design tokens for Impossible Descent.
 * Inspired by warm tabletop dark-fantasy craftsmanship (carved obsidian slate,
 * aged parchment ivory, burnished antique brass, and warm lantern amber).
 */
export const THEME = {
  panels: {
    lobby: [.86, .54, false, 768, 490] as const,
    pause: [.64, .53, true, 640, 530] as const,
  },
  css: {
    highlight: "#fff0c9",
    dangerHover: "#f2a082",
    dangerBorder: "rgba(200, 110, 88, 0.55)",
    bgDeep: "#14110f",
    surfaceTop: "#201b17",
    surfaceBottom: "#14110e",
    surfaceRaised: "rgba(42, 35, 29, 0.92)",
    surfaceRaisedHover: "rgba(68, 55, 40, 0.94)",
    surfaceDisabled: "rgba(44, 40, 36, 0.48)",
    brass: "#c89b4b",
    brassBright: "#ecc97e",
    brassDim: "rgba(200, 155, 75, 0.45)",
    brassSoft: "rgba(200, 155, 75, 0.24)",
    goldFillTop: "#d9ab5b",
    goldFillBottom: "#ae7f34",
    goldHoverTop: "#ecc476",
    goldHoverBottom: "#c49343",
    inkPrimary: "#f4ecdc",
    inkSecondary: "#b8ab96",
    inkMuted: "#7e7364",
    inkDark: "#17120c",
    readyBg: "rgba(92, 134, 96, 0.22)",
    readyBorder: "rgba(140, 192, 144, 0.55)",
    readyText: "#b8e0ba",
    warnBg: "rgba(176, 74, 58, 0.24)",
    warnBorder: "rgba(232, 126, 98, 0.62)",
    warnText: "#f2b082",
    neutralBg: "rgba(200, 155, 75, 0.14)",
    neutralBorder: "rgba(200, 155, 75, 0.42)",
    neutralText: "#e5d5b7",
  },
  hex: {
    bgFallback: 0x13100e,
    floorFallback: 0x181411,
    floorFallbackRim: 0x3b3127,
    tileFillAr: 0x1d1814,
    tileFillDesktop: 0x241e19,
    tileEdge: 0x9d7a42,
    tileEdgeSubtle: 0x6f5835,
    tileBlockedFill: 0x5c2722,
    tileBlockedEdge: 0xa64a3e,
    brass: 0xc89b4b,
    brassBright: 0xecc97e,
    amberGlow: 0xffc66d,
    amberWarm: 0xffb24c,
    ironDark: 0x26211d,
    handleIdle: 0xc89b4b,
    handleHover: 0xf4d284,
    handleActive: 0xffe4a3,
    warnCrimson: 0xc25242,
    panelBack: 0x15110e,
  },
  font: {
    badge: '600 18px Inter, system-ui, -apple-system, "Segoe UI", sans-serif',
    display: '600 34px Georgia, "Palatino Linotype", "Book Antiqua", serif',
    displayCompact: '600 28px Georgia, "Palatino Linotype", "Book Antiqua", serif',
    subtitle: '400 18px Inter, system-ui, -apple-system, "Segoe UI", sans-serif',
    body: '400 20px Inter, system-ui, -apple-system, "Segoe UI", sans-serif',
    mono: '400 18px ui-monospace, Menlo, Consolas, monospace',
    button: '500 21px Inter, system-ui, -apple-system, "Segoe UI", sans-serif',
    buttonPrimary: '600 22px Georgia, "Palatino Linotype", serif',
    stamp: '500 15px ui-monospace, Menlo, Consolas, monospace',
  },
} as const;

/**
 * Reusable N-tap detector used by the subtle panel version stamp to toggle the hidden
 * Debug Layer in VR and Desktop without exposing any player-facing debug button.
 */
export class MultiTapTrigger {
  private readonly requiredTaps: number;
  private readonly windowMs: number;
  private readonly timestamps: number[] = [];

  constructor(requiredTaps = 3, windowMs = 1500) {
    this.requiredTaps = requiredTaps;
    this.windowMs = windowMs;
  }

  recordTap(nowMs = performance.now()): boolean {
    const cutoff = nowMs - this.windowMs;
    while (this.timestamps.length > 0 && this.timestamps[0]! < cutoff) {
      this.timestamps.shift();
    }
    this.timestamps.push(nowMs);
    if (this.timestamps.length >= this.requiredTaps) {
      this.timestamps.length = 0;
      return true;
    }
    return false;
  }

  reset(): void {
    this.timestamps.length = 0;
  }
}
