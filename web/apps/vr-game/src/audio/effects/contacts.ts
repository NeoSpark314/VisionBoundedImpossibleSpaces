import {
  MATERIAL_PROFILES,
  massPitchScale,
  type AcousticMaterial,
  type MaterialAcousticProfile,
} from "../materials.js";
import type { AudioMixer, SoundVec3 } from "../mixer.js";

export type ChainSoundMode = "brush" | "tug" | "strike" | "hook";

export interface ImpactOptions {
  readonly pan?: number;
  readonly pos?: SoundVec3;
  readonly delay?: number;
  readonly massA?: number;
  readonly massB?: number;
}

const MAX_ACTIVE_VOICES = 14;
/** Seconds until a leaf that has slammed settles for good. */
export const LEAF_REBOUND = 0.17;

/**
 * Physical modal impact & forged-iron chain synthesizer.
 *
 * Every impact combines Exciter hardness (`min(hardnessA, hardnessB)`) with the
 * modal resonators of both colliding bodies, scaled by mass and velocity-to-timbre,
 * and routes through the shared AudioMixer (stereo pan + stone-crypt reverb).
 */
export class Contacts {
  private lastClankTime = -Infinity;
  private lastChainClankTime = -Infinity;
  private readonly ends = new Float64Array(MAX_ACTIVE_VOICES);
  private windowStart = -Infinity;
  private started = 0;

  constructor(private readonly mixer: AudioMixer) {}

  /** Reserve two slots for strong hits. Never evict bookkeeping for a still-ringing voice. */
  private claimVoice(start: number, duration: number, priority = false): boolean {
    const now = "startRendering" in this.mixer.ctx ? start : this.mixer.ctx.currentTime;
    if (now - this.windowStart >= 0.01) {
      this.windowStart = now;
      this.started = 0;
    }
    if (this.started >= 3) return false;
    const limit = priority ? this.ends.length : this.ends.length - 2;
    for (let i = 0; i < limit; i++) {
      if (this.ends[i]! > now) continue;
      this.ends[i] = start + duration;
      this.started++;
      return true;
    }
    return false;
  }

  /**
   * True two-body physical impact: Exciter(min hardness) × (Resonator A + Resonator B).
   * Example: `playImpact("glove", "stone", 0.7)` produces a warm meaty fist thud,
   * while `playImpact("stone", "iron", 0.7)` rings out with a bright metallic clang.
   */
  playImpact(
    matA: AcousticMaterial,
    matB: AcousticMaterial,
    strength: number,
    opts?: ImpactOptions
  ): void {
    if (!(strength > 0)) return;
    const delay = opts?.delay ?? 0;
    if (!(delay > 0)) {
      this.impactAt(this.mixer.ctx.currentTime, matA, matB, strength, opts);
      return;
    }
    // Callers reuse scratch vectors as soon as the physics step returns.
    const pos = opts?.pos;
    const snapshot = pos ? { ...opts, pos: { x: pos.x, y: pos.y, z: pos.z } } : opts;
    this.mixer.later(this.mixer.ctx.currentTime + delay, start => this.impactAt(start, matA, matB, strength, snapshot));
  }

  private impactAt(start: number, matA: AcousticMaterial, matB: AcousticMaterial, strength: number, opts?: ImpactOptions): void {
    const ctx = this.mixer.ctx;
    const energy = Math.min(1, Math.max(0.04, strength));
    const spatial = this.mixer.spatialize(opts?.pos, opts?.pan ?? 0);
    const level = energy * spatial.distGain;
    if (level < 0.025) return;

    const profA = MATERIAL_PROFILES[matA];
    const profB = MATERIAL_PROFILES[matB];
    const hardness = Math.min(profA.hardness, profB.hardness);
    const bright = 0.32 + 0.68 * Math.pow(energy, 0.65);

    // Lower playback rates let the same frame vibration linger under a heavier load.
    const mass = Math.max(opts?.massA ?? 0, opts?.massB ?? 0);
    const massScale = massPitchScale(mass);
    const bodyHz = profA.thumpHz && profB.thumpHz
      ? (profA.thumpHz + profB.thumpHz) * 0.5
      : profA.thumpHz ?? profB.thumpHz;
    const minRate = bodyHz && level > 0.08
      ? Math.max(0.72, bodyHz / 96 * massScale * (1.14 - 0.14 * energy)) : 0;
    const maxDecay = Math.max(
      profA.modes[0]?.decay ?? 0.08,
      profB.modes[0]?.decay ?? 0.08,
      profA.noiseDuration, profB.noiseDuration
    ) * 1.25 + 0.012;
    const bodyDuration = minRate ? this.mixer.impactBody.duration / minRate : 0;
    if (!this.claimVoice(start, Math.max(maxDecay, bodyDuration), energy > 0.65)) return;

    // Keep detail close to the hand distinct from the gate and the far wall.
    const near = opts?.pos && (matA === "glove" || matA === "ratchet" || (matA === "wood" && matB === "wood"));
    const detail = near ? Math.min(1, 1.65 - spatial.distGain) : 1;
    const reverbAmount = Math.max(profA.reverbSend, profB.reverbSend) * spatial.reverbScale * detail;
    const bus = this.mixer.createVoiceBus(spatial.pan, reverbAmount);

    // Hertzian contact pulse cutoff: softer exciters (gloves) naturally roll off sharp highs.
    const exciterCutoff = Math.min(
      spatial.airCutoffHz,
      (680 + hardness * hardness * 9800) * (0.55 + 0.55 * bright)
    );

    // Weight both resonators (if glove hits stone, stone rings loudly while glove adds soft body).
    const sameMat = matA === matB;
    const weightA = sameMat ? 1.0 : matA === "glove" ? 0.36 : matB === "glove" ? 0.92 : 0.68;
    const weightB = sameMat ? 0 : matB === "glove" ? 0.36 : matA === "glove" ? 0.92 : 0.68;

    this.triggerResonator(bus, profA, level * weightA, hardness, bright, exciterCutoff, start, massPitchScale(opts?.massA));
    if (weightB > 0) {
      this.triggerResonator(bus, profB, level * weightB, hardness, bright, exciterCutoff, start, massPitchScale(opts?.massB));
    }

    // Contact transient noise burst shaped by the exciter hardness & surface grit
    const dominantNoise = profB.hardness >= profA.hardness ? profB : profA;
    const noiseFreq = Math.min(
      exciterCutoff * 1.15,
      Math.max(260, dominantNoise.noiseHz * (0.5 + 0.65 * hardness) * (0.75 + 0.35 * bright))
    );
    const noiseDur = dominantNoise.noiseDuration * (1.25 - 0.45 * hardness);
    const noiseGain = level * dominantNoise.noiseGain * (0.52 + 0.55 * energy);
    this.mixer.playNoiseBurst(bus, start, noiseDur, noiseFreq, dominantNoise.noiseQ, noiseGain);

    if (minRate) {
      const source = ctx.createBufferSource();
      source.buffer = this.mixer.impactBody;
      // Tiny changes in contact point keep repeated hits from phasing together.
      const variation = 1 + this.mixer.random() * 0.07;
      source.playbackRate.value = minRate * variation;
      const env = ctx.createGain();
      const coupling = Math.max(profA.thumpGain ?? 0, profB.thumpGain ?? 0);
      env.gain.value = Math.min(0.56, level * coupling * (0.6 + 0.78 * energy) / massScale);
      source.connect(env).connect(bus);
      source.start(start);
      this.mixer.stop(source, bus, start + bodyDuration / variation);
    }
  }

  private triggerResonator(
    bus: GainNode,
    profile: MaterialAcousticProfile,
    level: number,
    hardness: number,
    bright: number,
    exciterCutoff: number,
    start: number,
    pitchScale: number
  ): void {
    const ctx = this.mixer.ctx;
    const nyquist = ctx.sampleRate * 0.44;
    const jitter = (0.94 + this.mixer.random() * 0.12) * pitchScale;

    for (let i = 0; i < profile.modes.length; i++) {
      const mode = profile.modes[i]!;
      const hz = profile.baseHz * mode.ratio * jitter;
      if (hz < 45 || hz > nyquist) continue;

      // Soft exciters naturally attenuate modes well above the contact-pulse cutoff
      const cutoffRatio = hz / Math.max(200, exciterCutoff);
      const atten = cutoffRatio <= 1 ? 1 : 1 / (1 + (cutoffRatio - 1) * (2.6 - hardness * 1.2));
      const modeAmp = level * mode.amp * atten * (i === 0 ? 1 : 0.45 + 0.65 * bright);
      if (modeAmp < 0.0025) continue;

      const dur = Math.max(0.02, mode.decay * (0.76 + 0.36 * bright) * (0.92 + this.mixer.random() * 0.16));
      this.spawnPartial(bus, mode.type ?? "sine", hz, modeAmp, start, dur);

      // Detuned twin oscillator on metallic/glass primary modes creates realistic ring beating
      if (mode.beat && modeAmp > 0.012) {
        this.spawnPartial(bus, "sine", hz * mode.beat, modeAmp * 0.52, start, dur * 0.92);
      }
    }
  }

  private spawnPartial(
    bus: GainNode,
    type: OscillatorType,
    hz: number,
    amp: number,
    start: number,
    dur: number
  ): void {
    const ctx = this.mixer.ctx;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(hz, start);
    if (hz < 900) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, hz * 0.975), start + dur);
    }
    env.gain.setValueAtTime(0.0001, start);
    env.gain.linearRampToValueAtTime(Math.max(0.0002, Math.min(0.45, amp)), start + 0.0018);
    if (hz > 900) env.gain.exponentialRampToValueAtTime(amp * 0.15, start + dur * 0.36);
    env.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    osc.connect(env);
    env.connect(bus);
    osc.start(start);
    this.mixer.stop(osc, bus, start + dur + 0.012);
  }

  /** Backward-compatible single-material contact cue (routes through the two-body modal engine). */
  playContact(
    kind: "stone" | "hollow" | "wood" | "iron" | "ratchet" | "ceramic" | "glass" | "coin" | "scrape",
    strength: number,
    pan = 0,
    delay = 0,
    pos?: SoundVec3
  ): void {
    const exciter: AcousticMaterial =
      kind === "coin" || kind === "scrape" || kind === "iron" || kind === "ratchet" ? kind : "glove";
    this.playImpact(exciter, kind, strength, { pan, delay, pos });
  }

  /** A heavy catch falls shut: bright iron, then the deep frame that takes the load, then the rattle that follows. */
  playLatch(weight: number, pos?: SoundVec3): void {
    this.playImpact("iron", "iron", weight, { pos, massA: 1 + 9 * weight });
    this.playImpact("wood", "stone", weight, { pos, delay: 0.06, massA: 2 + 20 * weight });
    this.playImpact("iron", "wood", weight * 0.6, { pos, delay: 0.13, massA: 1.5 });
    this.playImpact("iron", "iron", weight * 0.3, { pos, delay: 0.19, massA: 0.5 });
    if (weight >= 1) {
      const sp = this.mixer.spatialize(pos);
      this.mixer.answerHeavyHit(sp.pan, sp.distGain, true);
    }
  }

  /**
   * An iron leaf as tall as a man falls on stone. The floor takes the blow, the bars ring long after it, the leaf
   * settles once more, and a distant passage answers.
   */
  playSlam(weight: number, pos?: SoundVec3): boolean {
    const { mixer } = this, start = mixer.ctx.currentTime;
    const spatial = mixer.spatialize(pos, 0), level = weight * spatial.distGain;
    if (level < 0.025) return false;
    const bus = mixer.createVoiceBus(spatial.pan, spatial.reverbScale);
    // A headset plays little below 100 Hz, so the blow lives on its way down there and in the noise above it.
    for (const [hz, amp, decay] of [[74, 0.45, 0.6], [118, 0.45, 0.42], [187, 0.32, 0.26]] as const)
      this.spawnPartial(bus, "sine", hz, level * amp, start, decay);
    mixer.playNoiseBurst(bus, start, 0.19, 560, 0.6, level * 2.8, "lowpass");
    mixer.playNoiseBurst(bus, start, 0.068, 2300, 0.8, level * 1.48);
    // Long bars ring low. The high modes die first.
    for (const [hz, amp, decay] of [[163, 0.12, 2.15], [253, 0.12, 1.85], [481, 0.1, 1.65], [709, 0.09, 1.25], [1130, 0.06, 1], [1790, 0.04, 0.6]] as const) {
      const ring = decay * (0.6 + 0.4 * weight), f = hz * (0.98 + mixer.random() * 0.04);
      this.spawnPartial(bus, "sine", f, level * amp, start, ring);
      // Neighbouring bars seat a few milliseconds apart. Keep the beating pair on the long modes only.
      if (hz < 500) this.spawnPartial(bus, "sine", f * 1.015, level * amp * 0.6, start + 0.006 + mixer.random() * 0.018, ring * 0.9);
    }
    this.playImpact("iron", "stone", weight * 0.55, { pos, delay: LEAF_REBOUND, massA: 16 });
    this.playImpact("iron", "wood", weight * 0.3, { pos, delay: LEAF_REBOUND + 0.07, massA: 5 });
    this.spawnPartial(bus, "sine", 92, level * 0.16, start + 0.065, 0.4);
    return weight > 0.4 && mixer.answerHeavyHit(spatial.pan, level, false, weight);
  }

  /** Metallic brass-and-glass lantern impact against a real surface (stone, wood, iron, etc.). */
  playLanternClank(
    intensity: number,
    surface: AcousticMaterial = "stone",
    pos?: SoundVec3
  ): void {
    const now = this.mixer.ctx.currentTime;
    if (now - this.lastClankTime < 0.085) return;
    this.lastClankTime = now;

    const gain = Math.min(0.9, Math.max(0.08, intensity));
    this.playImpact("brass", surface, gain, { pos, massA: 0.8 });
    // Subtle secondary glass cage rattle on firm bumps
    if (gain > 0.24) {
      this.playImpact("glass", "brass", gain * 0.34, { pos, delay: 0.014, massA: 0.25 });
    }
  }

  /**
   * Forged-iron hanging chain acoustics with dense high-Q steel link modes,
   * twin-oscillator beating shimmer, sharp steel-on-steel clicks, and multi-link rattles.
   */
  playChainClank(
    intensity = 0.5,
    pan = 0,
    wall = false,
    mode?: ChainSoundMode,
    pos?: SoundVec3
  ): void {
    const now = this.mixer.ctx.currentTime;
    const resolvedMode: ChainSoundMode = mode ?? (wall ? "strike" : "brush");
    const minInterval = resolvedMode === "strike" ? 0.04 : resolvedMode === "hook" ? 0.05 : 0.075;
    if (now - this.lastChainClankTime < minInterval) return;
    this.lastChainClankTime = now;

    const energy = Math.min(1, Math.max(0.08, intensity));
    const spatial = this.mixer.spatialize(pos, pan);
    const level = energy * spatial.distGain;
    if (level < 0.025) return;

    if (resolvedMode === "hook") {
      this.playImpact("brass", "iron", energy * 0.85, { pan: spatial.pan, pos, massA: 0.6 });
      this.link(now + 0.012, level * 0.68, spatial.pan + 0.04, 1.08, spatial.reverbScale, false);
      this.link(now + 0.036, level * 0.42, spatial.pan - 0.04, 0.94, spatial.reverbScale, false);
      return;
    }

    if (resolvedMode === "strike") {
      // Heavy iron-against-stone wall whack + bright forged-steel clang + cascading link rattle
      this.playImpact("iron", "stone", energy * 0.92, { pan: spatial.pan, pos, massA: 0.9 });
      this.link(now + 0.004, level * 0.95, spatial.pan, 0.92, spatial.reverbScale, true);
      let delay = 0.018;
      const rattleCount = energy > 0.45 ? 5 : 3;
      for (let i = 0; i < rattleCount; i++) {
        const spread = (this.mixer.random() - 0.5) * 0.16;
        const pitch = 0.86 + this.mixer.random() * 0.34;
        this.link(
          now + delay,
          level * Math.pow(0.68, i + 1),
          spatial.pan + spread,
          pitch,
          spatial.reverbScale,
          i === 0 && energy > 0.6
        );
        delay += 0.021 + this.mixer.random() * 0.036;
      }
      return;
    }

    if (resolvedMode === "tug") {
      // Tight metallic double-clack as links lock taut + bright tension shimmer
      this.link(now, level * 0.9, spatial.pan, 0.88, spatial.reverbScale, true);
      this.link(now + 0.016, level * 0.72, spatial.pan + 0.05, 1.12, spatial.reverbScale, true);
      this.link(now + 0.042, level * 0.44, spatial.pan - 0.05, 1.03, spatial.reverbScale, false);
      this.link(now + 0.074, level * 0.26, spatial.pan, 0.95, spatial.reverbScale, false);
      return;
    }

    // "brush": shimmering multi-link steel jingle/rattle cascade
    const linkCount = energy > 0.45 ? 6 : 4;
    let delay = 0;
    for (let i = 0; i < linkCount; i++) {
      const spread = (this.mixer.random() - 0.5) * 0.16;
      const pitch = 0.85 + this.mixer.random() * 0.36;
      const amp = level * (i === 0 ? 0.82 : Math.pow(0.74, i));
      this.link(
        now + delay,
        amp,
        spatial.pan + spread,
        pitch,
        spatial.reverbScale,
        i === 0 && energy > 0.55
      );
      delay += 0.018 + this.mixer.random() * 0.034;
    }
  }

  private link(start: number, ...rest: [level: number, pan: number, pitchScale: number, reverbScale: number, heavy: boolean]): void {
    this.mixer.later(start, at => this.playMetallicLink(at, ...rest));
  }

  /** Single forged-steel chain link clink: crisp high-passed click + dense beating steel modes. */
  private playMetallicLink(
    start: number,
    level: number,
    pan: number,
    pitchScale: number,
    reverbScale: number,
    heavy: boolean
  ): void {
    if (level < 0.02) return;
    const nyquist = this.mixer.ctx.sampleRate * 0.44;
    const durScale = heavy ? 1.55 : 1.12;
    if (!this.claimVoice(start, 0.21 * durScale * 1.1 + 0.012, heavy)) return;

    const bus = this.mixer.createVoiceBus(pan, 0.78 * reverbScale);

    // Broad steel-on-steel attack
    this.mixer.playNoiseBurst(
      bus,
      start,
      heavy ? 0.024 : 0.011,
      Math.min(nyquist, (3900 + this.mixer.random() * 2100) * pitchScale),
      1.15,
      level * (heavy ? 1.08 : 0.72),
      "bandpass"
    );

    // Forged steel link eigenmodes (dense inharmonic upper cluster + beating twin partials)
    const base = (heavy ? 940 : 1680) * pitchScale * (0.95 + this.mixer.random() * 0.1);
    const modes: readonly (readonly [number, number, number, number?])[] = heavy
      ? [
          [0.31, 0.28, 0.21],
          [0.57, 0.21, 0.15],
          [1.0, 0.18, 0.18],
          [1.46, 0.22, 0.15],
          [2.13, 0.2, 0.125, 1.012],
          [2.89, 0.16, 0.095],
          [4.82, 0.08, 0.052],
        ]
      : [
          [1.0, 0.22, 0.14, 1.008],
          [1.44, 0.24, 0.125],
          [2.08, 0.21, 0.105, 1.011],
          [2.84, 0.16, 0.08],
          [3.69, 0.11, 0.06],
        ];

    for (let i = 0; i < modes.length; i++) {
      const [ratio, amp, decay, beat] = modes[i]!;
      const hz = base * ratio;
      if (hz > nyquist) continue;
      const a = level * amp * (hz > 4800 ? 0.46 : 0.72);
      const d = decay * durScale * (0.9 + this.mixer.random() * 0.2);
      this.spawnPartial(bus, i === 1 ? "triangle" : "sine", hz, a, start, d);
      if (beat && a > 0.025) {
        this.spawnPartial(bus, "sine", hz * beat, a * 0.56, start, d * 0.9);
      }
    }
  }
}
