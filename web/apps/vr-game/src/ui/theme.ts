export const THEME = {
  panels: {
    lobby: [.56, .31, false] as const,
    adjust: [.54, .74, false] as const,
    pause: [.52, .46, true] as const,
    debug: [.56, .5, true, true] as const,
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
    handleIdle: 0x26221e,
    handleHover: 0x3b3329,
    handleActive: 0x4f412f,
    handleGlyphIdle: 0xe6d4b3,
    handleGlyphHover: 0xf7dfaa,
    handleGlyphActive: 0xfff0c9,
    warnCrimson: 0xc25242,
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
