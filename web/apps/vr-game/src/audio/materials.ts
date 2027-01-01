/**
 * Pure data acoustic material profiles for real-time modal impact synthesis.
 * Each material defines its surface hardness (governing exciter transient brightness),
 * reference fundamental frequency (scaled automatically by object mass), inharmonic
 * eigenmodes, noise transient shaping, and stone-chamber reverb send.
 */
export type AcousticMaterial =
  | "glove"
  | "stone"
  | "hollow"
  | "wood"
  | "iron"
  | "ratchet"
  | "brass"
  | "chain"
  | "ceramic"
  | "glass"
  | "bone"
  | "coin"
  | "scrape";

export interface AcousticMode {
  readonly ratio: number;
  readonly amp: number;
  readonly decay: number;
  readonly type?: OscillatorType;
  /** Optional slight detune multiplier on a twin oscillator for metallic shimmer/beating. */
  readonly beat?: number;
}

export interface MaterialAcousticProfile {
  /** 0 = soft/damped (leather glove), 1 = ultra-hard rigid surface (steel/glass). */
  readonly hardness: number;
  /** Reference base resonance (Hz) around 0.6 kg. */
  readonly baseHz: number;
  readonly modes: readonly AcousticMode[];
  /** Bandpass/highpass transient noise center frequency (Hz). */
  readonly noiseHz: number;
  readonly noiseQ: number;
  readonly noiseGain: number;
  readonly noiseDuration: number;
  /** Optional low-end impact body thump (gives fist hits & heavy drops physical weight). */
  readonly thumpHz?: number;
  readonly thumpGain?: number;
  /** Wet send multiplier into the shared subterranean stone reverb (0..1). */
  readonly reverbSend: number;
}

export const MATERIAL_PROFILES: Readonly<Record<AcousticMaterial, MaterialAcousticProfile>> = {
  glove: {
    hardness: 0.22,
    baseHz: 112,
    modes: [
      { ratio: 1.0, amp: 0.28, decay: 0.055, type: "sine" },
      { ratio: 1.84, amp: 0.12, decay: 0.036, type: "triangle" },
    ],
    noiseHz: 620,
    noiseQ: 0.9,
    noiseGain: 0.58,
    noiseDuration: 0.028,
    thumpHz: 84,
    thumpGain: 0.34,
    reverbSend: 0.28,
  },
  stone: {
    hardness: 0.85,
    baseHz: 132,
    modes: [
      { ratio: 1.0, amp: 0.26, decay: 0.068, type: "sine" },
      { ratio: 2.38, amp: 0.18, decay: 0.052, type: "triangle" },
      { ratio: 4.12, amp: 0.11, decay: 0.038, type: "sine" },
      { ratio: 6.45, amp: 0.06, decay: 0.024, type: "sine" },
    ],
    noiseHz: 1180,
    noiseQ: 1.15,
    noiseGain: 1.08,
    noiseDuration: 0.049,
    thumpHz: 96,
    thumpGain: 0.32,
    reverbSend: 0.55,
  },
  hollow: {
    hardness: 0.76,
    baseHz: 128,
    modes: [
      { ratio: 1.0, amp: 0.34, decay: 0.34, type: "sine" },
      { ratio: 1.73, amp: 0.22, decay: 0.23, type: "triangle" },
      { ratio: 2.48, amp: 0.15, decay: 0.13, type: "sine" },
      { ratio: 3.71, amp: 0.07, decay: 0.075, type: "sine" },
    ],
    noiseHz: 740,
    noiseQ: 1.5,
    noiseGain: 0.48,
    noiseDuration: 0.026,
    thumpHz: 118,
    thumpGain: 0.36,
    reverbSend: 0.72,
  },
  wood: {
    hardness: 0.54,
    baseHz: 215,
    modes: [
      { ratio: 1.0, amp: 0.34, decay: 0.115, type: "sine" },
      { ratio: 1.86, amp: 0.22, decay: 0.088, type: "triangle" },
      { ratio: 2.94, amp: 0.12, decay: 0.062, type: "sine" },
      { ratio: 4.52, amp: 0.06, decay: 0.036, type: "sine" },
    ],
    noiseHz: 980,
    noiseQ: 1.35,
    noiseGain: 0.55,
    noiseDuration: 0.035,
    thumpHz: 112,
    thumpGain: 0.28,
    reverbSend: 0.48,
  },
  iron: {
    hardness: 0.95,
    baseHz: 425,
    modes: [
      { ratio: 1.0, amp: 0.19, decay: 0.24, type: "sine", beat: 1.012 },
      { ratio: 1.61, amp: 0.16, decay: 0.18, type: "sine" },
      { ratio: 2.54, amp: 0.16, decay: 0.15, type: "sine" },
      { ratio: 3.82, amp: 0.15, decay: 0.13, type: "sine" },
      { ratio: 5.47, amp: 0.11, decay: 0.095, type: "sine" },
      { ratio: 7.36, amp: 0.07, decay: 0.065, type: "sine" },
    ],
    noiseHz: 3150,
    noiseQ: 1.05,
    noiseGain: 1.12,
    noiseDuration: 0.027,
    thumpHz: 132,
    thumpGain: 0.24,
    reverbSend: 0.85,
  },
  // The pawl stays pressed against the next tooth, damping the iron almost immediately.
  ratchet: {
    hardness: 0.91,
    baseHz: 286,
    modes: [
      { ratio: 1, amp: 0.25, decay: 0.095 },
      { ratio: 2.71, amp: 0.15, decay: 0.064 },
      { ratio: 5.86, amp: 0.13, decay: 0.042 },
    ],
    noiseHz: 2180,
    noiseQ: 0.82,
    noiseGain: 1.24,
    noiseDuration: 0.036,
    thumpHz: 109,
    thumpGain: 0.18,
    reverbSend: 0.62,
  },
  brass: {
    hardness: 0.94,
    baseHz: 520,
    modes: [
      { ratio: 1.0, amp: 0.28, decay: 0.29, type: "triangle", beat: 1.005 },
      { ratio: 2.18, amp: 0.22, decay: 0.23, type: "sine" },
      { ratio: 3.63, amp: 0.16, decay: 0.18, type: "sine", beat: 1.007 },
      { ratio: 5.14, amp: 0.12, decay: 0.13, type: "sine" },
      { ratio: 6.88, amp: 0.07, decay: 0.085, type: "sine" },
    ],
    noiseHz: 3900,
    noiseQ: 1.7,
    noiseGain: 0.45,
    noiseDuration: 0.014,
    reverbSend: 0.82,
  },
  chain: {
    hardness: 0.98,
    baseHz: 1780,
    modes: [
      { ratio: 1.0, amp: 0.22, decay: 0.16, type: "sine", beat: 1.008 },
      { ratio: 1.43, amp: 0.24, decay: 0.145, type: "triangle" },
      { ratio: 2.09, amp: 0.22, decay: 0.125, type: "sine", beat: 1.011 },
      { ratio: 2.86, amp: 0.17, decay: 0.10, type: "sine" },
      { ratio: 3.67, amp: 0.13, decay: 0.075, type: "sine" },
      { ratio: 4.52, amp: 0.09, decay: 0.055, type: "sine" },
    ],
    noiseHz: 6200,
    noiseQ: 2.1,
    noiseGain: 0.72,
    noiseDuration: 0.009,
    reverbSend: 0.78,
  },
  ceramic: {
    hardness: 0.88,
    baseHz: 760,
    modes: [
      { ratio: 1.0, amp: 0.28, decay: 0.145, type: "sine" },
      { ratio: 1.74, amp: 0.22, decay: 0.115, type: "triangle" },
      { ratio: 2.91, amp: 0.14, decay: 0.082, type: "sine" },
      { ratio: 4.38, amp: 0.08, decay: 0.048, type: "sine" },
    ],
    noiseHz: 2600,
    noiseQ: 1.5,
    noiseGain: 0.62,
    noiseDuration: 0.015,
    reverbSend: 0.65,
  },
  glass: {
    hardness: 0.96,
    baseHz: 1640,
    modes: [
      { ratio: 1.0, amp: 0.26, decay: 0.22, type: "sine", beat: 1.004 },
      { ratio: 1.58, amp: 0.21, decay: 0.17, type: "sine" },
      { ratio: 2.47, amp: 0.15, decay: 0.125, type: "sine" },
      { ratio: 3.61, amp: 0.1, decay: 0.085, type: "sine" },
    ],
    noiseHz: 5400,
    noiseQ: 2.2,
    noiseGain: 0.42,
    noiseDuration: 0.01,
    reverbSend: 0.78,
  },
  bone: {
    hardness: 0.72,
    baseHz: 560,
    modes: [
      { ratio: 1.0, amp: 0.28, decay: 0.072, type: "triangle" },
      { ratio: 1.72, amp: 0.2, decay: 0.055, type: "sine" },
      { ratio: 2.84, amp: 0.11, decay: 0.038, type: "sine" },
    ],
    noiseHz: 1850,
    noiseQ: 1.6,
    noiseGain: 0.56,
    noiseDuration: 0.016,
    thumpHz: 145,
    thumpGain: 0.18,
    reverbSend: 0.52,
  },
  coin: {
    hardness: 0.96,
    baseHz: 2260,
    modes: [
      { ratio: 1.0, amp: 0.26, decay: 0.11, type: "sine", beat: 1.005 },
      { ratio: 1.48, amp: 0.2, decay: 0.088, type: "sine" },
      { ratio: 2.31, amp: 0.13, decay: 0.065, type: "sine" },
      { ratio: 3.18, amp: 0.08, decay: 0.045, type: "sine" },
    ],
    noiseHz: 5800,
    noiseQ: 2.0,
    noiseGain: 0.35,
    noiseDuration: 0.009,
    reverbSend: 0.7,
  },
  scrape: {
    hardness: 0.74,
    baseHz: 290,
    modes: [
      { ratio: 1.0, amp: 0.14, decay: 0.11, type: "triangle" },
      { ratio: 3.1, amp: 0.1, decay: 0.08, type: "sine" },
    ],
    noiseHz: 1450,
    noiseQ: 1.4,
    noiseGain: 0.78,
    noiseDuration: 0.11,
    reverbSend: 0.45,
  },
};

/** Scale modal pitch inversely with physical mass (light props ring higher, heavy blocks deeper). */
export function massPitchScale(massKg?: number): number {
  if (!massKg || !Number.isFinite(massKg) || massKg <= 0) return 1;
  const raw = Math.pow(0.6 / massKg, 0.24);
  return Math.max(0.65, Math.min(1.45, raw));
}
