import { resonator } from "./resonator.js";
import type { AudioMixer, SoundVec3 } from "../mixer.js";

const GOLD_NOTES = [1174.66, 1318.51, 1479.98, 1760, 1975.53, 2349.32];

export class ItemSounds {
  private readonly gold: AudioBuffer;
  private lastGold = -Infinity;
  private readonly noiseBuf: AudioBuffer;
  private readonly fracture: AudioBuffer;
  private readonly clay: AudioBuffer;
  private readonly glass: AudioBuffer;
  private lastSloshTime = -Infinity;

  private readonly ctx: BaseAudioContext;

  constructor(private readonly mixer: AudioMixer) {
    this.ctx = mixer.ctx;
    this.noiseBuf = mixer.noiseBuffer;
    this.gold = this.ctx.createBuffer(1, 4800, 24000);
    const out = this.gold.getChannelData(0), ring = resonator(out, 24000);
    const noise = this.noiseBuf.getChannelData(0);
    // Rim strike, then a smaller coin skips against its neighbour.
    for (const [at, pitch, force] of [[0, 1, 1], [0.026, 1.17, 0.54]] as const) {
      for (const hz of [863, 1723, 2440, 3218, 3971, 4012, 5765]) {
        ring(at, hz * pitch, 0.028 * force, 0.024);
      }
      const start = Math.round(at * 24000);
      for (let i = 0; i < 480; i++) out[start + i] = out[start + i]! + noise[i]! * 0.16 * force * Math.exp(-i / 90);
    }
    this.fracture = this.buildFracture();
    this.clay = this.buildShards(false);
    this.glass = this.buildShards(true);
  }

  // Resolve on the octave once. A large handful keeps clinking without repeating the top note.
  playCoinPling(streakIndex = 0, pos?: SoundVec3): void {
    const now = this.ctx.currentTime;
    if (now - this.lastGold < 0.032) return;
    this.lastGold = now;
    const output = this.mixer.roomOutput(pos);
    const coin = this.ctx.createBufferSource();
    coin.buffer = this.gold;
    coin.playbackRate.value = 0.83 + this.mixer.random() * 0.32;
    coin.connect(output);
    coin.start(now);
    this.mixer.stop(coin, output, now + this.gold.duration / coin.playbackRate.value);

    const index = Math.max(0, Math.floor(streakIndex)), base = GOLD_NOTES[index];
    if (!base) return;
    const resolve = index === GOLD_NOTES.length - 1;
    for (const ratio of [1, resolve ? 0.5 : 2.01]) {
      const osc = this.ctx.createOscillator(), env = this.ctx.createGain();
      const amp = (ratio === 1 ? 0.185 : resolve ? 0.084 : 0.044) / (1 + index * 0.19);
      const end = now + (resolve ? 0.55 : ratio === 1 ? 0.29 : 0.115);
      osc.frequency.setValueAtTime(base * ratio, now);
      env.gain.setValueAtTime(0, now);
      env.gain.linearRampToValueAtTime(amp, now + 0.008);
      env.gain.exponentialRampToValueAtTime(0.0001, end);
      osc.connect(env).connect(output);
      osc.start(now);
      this.mixer.stop(osc, output, end);
    }
  }

  /**
   * Sparkling crystalline arpeggio fanfare reserved exclusively for puzzle-vault gems.
   */
  playGemPickup(): void {
    const output = this.mixer.roomOutput();
    const now = this.ctx.currentTime;
    // Shimmering D-major 9th crystalline arpeggio: D6, F#6, A6, E7
    const notes = [1174.66, 1479.98, 1760.0, 2637.02];
    for (let i = 0; i < notes.length; i++) {
      const t = now + i * 0.036;
      const base = notes[i]!;
      for (const [ratio, amp, dur, type] of [
        [1, 0.19 - i * 0.015, 0.36, "sine"],
        [2.004, 0.085, 0.20, "triangle"],
        [3.012, 0.038, 0.12, "sine"],
      ] as const) {
        const osc = this.ctx.createOscillator();
        const env = this.ctx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(base * ratio, t);
        env.gain.setValueAtTime(0.0001, t);
        env.gain.linearRampToValueAtTime(amp, t + 0.004);
        env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        osc.connect(env);
        env.connect(output);
        osc.start(t);
        this.mixer.stop(osc, output, t + dur + 0.02);
      }
    }
  }

  /** Bake the vessel and a loose fan of skipping fragments into one voice per break. */
  private buildShards(glass: boolean): AudioBuffer {
    const sr = this.ctx.sampleRate, noise = this.noiseBuf.getChannelData(0);
    const buffer = this.ctx.createBuffer(1, Math.ceil(sr * 0.76), sr);
    const out = buffer.getChannelData(0);
    // Each contact excites a pair of inharmonic modes. The grit dies before the ring.
    const strike = (at: number, hz: number, level: number, decay: number) => {
      const start = Math.floor(at * sr), step = 2 * Math.PI * hz / sr;
      const fall = Math.exp(-1 / (sr * decay)), damp = Math.exp(-190 / sr);
      let ring = level, grit = level;
      for (let i = 0; i < 6 * decay * sr && start + i < out.length; i++) {
        const k = start + i;
        out[k] = out[k]! + ring * (Math.sin(step * i) + 0.52 * Math.sin(1.723 * step * i))
          + grit * noise[k]! * 1.4;
        ring *= fall;
        grit *= damp;
      }
    };
    strike(0, glass ? 1320 : 278, glass ? 0.19 : 0.39, 0.026);
    strike(0.006, glass ? 2860 : 655, 0.24, 0.018);
    for (let i = 0; i < 13; i++) {
      const t = 0.012 + i * i * 0.0026 + 0.018 * (1 + noise[31 * i]!);
      const hz = (glass ? 3550 : 1270) * (1 + 0.48 * noise[57 + i]!);
      const level = (glass ? 0.12 : 0.19) / (1 + i * 0.18);
      strike(t, hz, level, glass ? 0.034 : 0.017);
      strike(t + 0.085 + noise[93 + i]! * 0.055, hz, level * 0.45, 0.014);
    }
    return buffer;
  }

  private scatter(bus: GainNode, buffer: AudioBuffer, gain: number): void {
    const source = this.ctx.createBufferSource(), level = this.ctx.createGain();
    source.buffer = buffer;
    source.playbackRate.value = 0.9 + this.mixer.random() * 0.2;
    level.gain.value = gain;
    source.connect(level).connect(bus);
    const now = this.ctx.currentTime;
    source.start(now);
    this.mixer.stop(source, bus, now + buffer.duration / source.playbackRate.value);
  }

  playCeramicShatter(intensity = 0.8, pos?: SoundVec3): void {
    this.scatter(this.mixer.atPosition(pos, 0.8), this.clay, Math.min(1, Math.max(0.25, intensity)));
  }

  /**
   * 4-layer physical glass flask shatter & wet fluid splat:
   * 1) crisp high-frequency glass fracture snap,
   * 2) staggered crystalline shard skitter across stone,
   * 3) downward-swept wet fluid splash + low body thump,
   * 4) settling droplet blips on the fresh puddle.
   */
  playGlassPop(intensity = 0.85, pos?: SoundVec3): void {
    const now = this.ctx.currentTime;
    const bus = this.mixer.atPosition(pos, 0.74);
    const gain = Math.min(1, Math.max(0.25, intensity));

    // Layer 1: Crisp glass fracture crack (high-passed broadband transient)
    const crack = this.ctx.createBufferSource();
    crack.buffer = this.noiseBuf;
    const hp = this.ctx.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.setValueAtTime(2900, now);
    const crackGain = this.ctx.createGain();
    crackGain.gain.setValueAtTime(0.0001, now);
    crackGain.gain.linearRampToValueAtTime(gain * 0.44, now + 0.002);
    crackGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.048);
    crack.connect(hp);
    hp.connect(crackGain);
    crackGain.connect(bus);
    crack.start(now, this.mixer.random() * 0.25);
    this.mixer.stop(crack, bus, now + 0.055);

    this.scatter(bus, this.glass, gain);

    // Layer 3: Weighty wet fluid splat (downward-sweeping resonant bandpass noise + low thump)
    const splat = this.ctx.createBufferSource();
    splat.buffer = this.noiseBuf;
    const bp = this.ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.Q.setValueAtTime(2.3, now + 0.004);
    bp.frequency.setValueAtTime(1650, now + 0.004);
    bp.frequency.exponentialRampToValueAtTime(340, now + 0.14);
    const splatGain = this.ctx.createGain();
    splatGain.gain.setValueAtTime(0.0001, now + 0.004);
    splatGain.gain.linearRampToValueAtTime(gain * 0.56, now + 0.014);
    splatGain.gain.exponentialRampToValueAtTime(gain * 0.16, now + 0.082);
    splatGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.17);
    splat.connect(bp);
    bp.connect(splatGain);
    splatGain.connect(bus);
    splat.start(now + 0.004, this.mixer.random() * 0.25);
    this.mixer.stop(splat, bus, now + 0.185);

    const thump = this.ctx.createOscillator();
    const thumpEnv = this.ctx.createGain();
    thump.type = "sine";
    thump.frequency.setValueAtTime(195, now);
    thump.frequency.exponentialRampToValueAtTime(64, now + 0.075);
    thumpEnv.gain.setValueAtTime(gain * 0.28, now);
    thumpEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.085);
    thump.connect(thumpEnv);
    thumpEnv.connect(bus);
    thump.start(now);
    this.mixer.stop(thump, bus, now + 0.09);

    // Layer 4: Settling liquid droplet blips on the fresh stone puddle
    const drops = [
      [0.095, 480, 980],
      [0.165, 640, 1280],
      [0.245, 530, 1090],
    ] as const;
    for (const [delay, f0, f1] of drops) {
      this.mixer.later(now + delay + this.mixer.random() * 0.025, t => {
        const osc = this.ctx.createOscillator();
        const env = this.ctx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(f0, t);
        osc.frequency.exponentialRampToValueAtTime(f1, t + 0.038);
        env.gain.setValueAtTime(0.0001, t);
        env.gain.linearRampToValueAtTime(gain * 0.065, t + 0.004);
        env.gain.exponentialRampToValueAtTime(0.0001, t + 0.045);
        osc.connect(env);
        env.connect(bus);
        osc.start(t);
        this.mixer.stop(osc, bus, t + 0.05);
      });
    }
  }

  /** Soft enclosed liquid slosh & gentle glug when shaking a held potion flask. */
  playLiquidSlosh(intensity = 0.5, pos?: SoundVec3): void {
    const now = this.ctx.currentTime;
    if (now - this.lastSloshTime < 0.2) return;
    this.lastSloshTime = now;
    const bus = this.mixer.atPosition(pos, 0.32);
    const gain = Math.min(0.85, Math.max(0.12, intensity));

    const swish = this.ctx.createBufferSource();
    swish.buffer = this.noiseBuf;
    const bp = this.ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.Q.value = 3.2;
    bp.frequency.setValueAtTime(420, now);
    bp.frequency.exponentialRampToValueAtTime(920, now + 0.075);
    bp.frequency.exponentialRampToValueAtTime(480, now + 0.16);
    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(gain * 0.24, now + 0.032);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.17);
    swish.connect(bp);
    bp.connect(env);
    env.connect(bus);
    swish.start(now, this.mixer.random() * 0.3);
    this.mixer.stop(swish, bus, now + 0.18);

    const glug = this.ctx.createOscillator();
    const glugEnv = this.ctx.createGain();
    glug.type = "sine";
    glug.frequency.setValueAtTime(340, now + 0.025);
    glug.frequency.exponentialRampToValueAtTime(620, now + 0.085);
    glugEnv.gain.setValueAtTime(0.0001, now + 0.025);
    glugEnv.gain.linearRampToValueAtTime(gain * 0.08, now + 0.038);
    glugEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.095);
    glug.connect(glugEnv);
    glugEnv.connect(bus);
    glug.start(now + 0.025);
    this.mixer.stop(glug, bus, now + 0.105);
  }

  /** Bake one train of short cracks and scattering grit. Detached chunks land through physics separately. */
  private buildFracture(): AudioBuffer {
    const sr = this.ctx.sampleRate;
    const buffer = this.ctx.createBuffer(1, Math.ceil(0.66 * sr), sr);
    const out = buffer.getChannelData(0), noise = this.noiseBuf.getChannelData(0);
    // Use existing noise for spacing as well as texture so other cues keep their seeded variations.
    for (let n = 0; n < 52; n++) {
      const t = n / 52;
      const start = Math.floor(sr * (0.57 * t * t + 0.006 * (1 + noise[n]!)));
      const length = Math.floor(sr * (0.014 + 0.027 * (1 - t) * (1 + noise[60 + n]!)));
      const level = (n < 5 ? 0.52 : 0.26) * (1 - t) * (0.7 + 0.3 * noise[120 + n]!);
      const cutoff = 1 - Math.exp(-2 * Math.PI * (1200 + 2600 * t + 800 * noise[180 + n]!) / sr);
      let low = 0;
      for (let j = 0; j < length; j++) {
        low += cutoff * (noise[start + j + n * 79]! - low);
        const envelope = Math.min(1, j / (sr * 0.0006)) * (1 - j / length) ** 3;
        out[start + j] = out[start + j]! + level * envelope * low;
      }
    }
    return buffer;
  }

  playStoneBreak(intensity: number, pos?: SoundVec3): void {
    const { ctx, mixer } = this, now = ctx.currentTime;
    const through = intensity >= 1;
    const bus = mixer.atPosition(pos, 0.75);
    const source = ctx.createBufferSource(), gain = ctx.createGain();
    source.buffer = this.fracture;
    source.playbackRate.value = (through ? 0.88 : 1.14) * (0.96 + mixer.random() * 0.08);
    // The first blow stops at the seam. The second exposes the cavity and sheds loose grit.
    const duration = through ? this.fracture.duration / source.playbackRate.value : 0.19;
    gain.gain.value = through ? 1.7 : 1.15;
    gain.gain.setValueAtTime(gain.gain.value, now + duration * 0.65);
    gain.gain.linearRampToValueAtTime(0, now + duration);
    source.connect(gain).connect(bus);
    source.start(now);
    mixer.stop(source, bus, now + duration);
  }

  /** Subtle tactile pop when grabbing or releasing a physical prop. */
  playGrabPop(isGrab: boolean, pos?: SoundVec3): void {
    const output = this.mixer.roomOutput(pos);
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(isGrab ? 240 : 340, now);
    osc.frequency.exponentialRampToValueAtTime(isGrab ? 410 : 210, now + 0.045);
    env.gain.setValueAtTime(0.09, now);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.05);
    osc.connect(env);
    env.connect(output);
    osc.start(now);
    this.mixer.stop(osc, output, now + 0.055);
  }
}
