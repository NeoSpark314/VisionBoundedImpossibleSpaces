import type { AudioMixer, SoundVec3 } from "../mixer.js";

export class ItemSounds {
  private readonly noiseBuf: AudioBuffer;
  private readonly fracture: AudioBuffer;
  private lastSloshTime = -Infinity;

  private readonly ctx: BaseAudioContext;

  constructor(private readonly mixer: AudioMixer) {
    this.ctx = mixer.ctx;
    this.noiseBuf = mixer.noiseBuffer;
    this.fracture = this.buildFracture();
  }

  /**
   * Dungeons-of-Eternity-style rising-pitch antique gold coin chime ("pling-pling-pling!").
   * `streakIndex` climbs a bright pentatonic scale across staggered force-pull arrivals.
   */
  playCoinPling(streakIndex = 0, pos?: SoundVec3): void {
    const output = this.mixer.roomOutput(pos);
    const now = this.ctx.currentTime;
    // D6 major pentatonic climb: D6, E6, F#6, A6, B6, D7, E7, F#7
    const scale = [1174.66, 1318.51, 1479.98, 1760.0, 1975.53, 2349.32, 2637.02, 2959.96];
    const base = scale[Math.min(scale.length - 1, Math.max(0, Math.floor(streakIndex)))]!;
    const shimmer = [1, 2.01, 3.04];

    for (let i = 0; i < shimmer.length; i++) {
      const osc = this.ctx.createOscillator();
      const env = this.ctx.createGain();
      osc.type = i === 0 ? "sine" : "triangle";
      osc.frequency.setValueAtTime(base * shimmer[i]!, now);
      const amp = i === 0 ? 0.22 : i === 1 ? 0.1 : 0.045;
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(amp, now + 0.003);
      env.gain.exponentialRampToValueAtTime(0.0001, now + (i === 0 ? 0.24 : 0.11));
      osc.connect(env);
      env.connect(output);
      osc.start(now);
      this.mixer.stop(osc, output, now + 0.26);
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

  /** Crisp terracotta pottery smash + staggered ceramic shard clinks. */
  playCeramicShatter(intensity = 0.8, pos?: SoundVec3): void {
    const now = this.ctx.currentTime;
    const bus = this.mixer.atPosition(pos, 0.8);
    const gain = Math.min(1, Math.max(0.25, intensity));

    // Initial dry clay crack noise burst
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuf;
    const bp = this.ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = 1450;
    bp.Q.value = 0.9;
    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(gain * 0.58, now);
    nGain.gain.exponentialRampToValueAtTime(gain * 0.14, now + 0.037);
    nGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);
    noise.connect(bp);
    bp.connect(nGain);
    nGain.connect(bus);
    noise.start(now, this.mixer.random() * 0.5);
    this.mixer.stop(noise, bus, now + 0.12);

    // Brittle fragments scatter and settle over a lower, grainy fracture.
    const shardFreqs = [1160, 2340, 2980, 1920, 1470, 2530];
    for (let i = 0; i < shardFreqs.length; i++) {
      this.mixer.later(now + i * 0.044 + this.mixer.random() * 0.015, t => {
        const osc = this.ctx.createOscillator();
        const env = this.ctx.createGain();
        osc.type = "triangle";
        osc.frequency.setValueAtTime(shardFreqs[i]! * (0.94 + this.mixer.random() * 0.12), t);
        osc.frequency.exponentialRampToValueAtTime(shardFreqs[i]! * 0.96, t + 0.06);
        env.gain.setValueAtTime(0.0001, t);
        env.gain.linearRampToValueAtTime(gain * 0.19 * 0.82 ** i, t + 0.002);
        env.gain.exponentialRampToValueAtTime(0.0001, t + 0.065);
        osc.connect(env);
        env.connect(bus);
        osc.start(t);
        this.mixer.stop(osc, bus, t + 0.075);
      });
    }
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

    // Layer 2: Staggered crystalline shard pings & stone skitter (8 partials over ~260 ms)
    const shardFreqs = [3250, 4820, 6140, 3960, 5480, 7120, 4340, 5920];
    for (let i = 0; i < shardFreqs.length; i++) {
      this.mixer.later(now + (i < 3 ? i * 0.009 : 0.042 + (i - 3) * 0.049 + this.mixer.random() * 0.018), t => {
        const osc = this.ctx.createOscillator();
        const env = this.ctx.createGain();
        osc.type = i % 2 === 0 ? "sine" : "triangle";
        const f = shardFreqs[i]! * (0.93 + this.mixer.random() * 0.14);
        osc.frequency.setValueAtTime(f, t);
        osc.frequency.exponentialRampToValueAtTime(f * 0.94, t + 0.07);
        const amp = gain * (i < 3 ? 0.11 : 0.068 * Math.pow(0.86, i - 3));
        env.gain.setValueAtTime(0.0001, t);
        env.gain.linearRampToValueAtTime(amp, t + 0.0015);
        env.gain.exponentialRampToValueAtTime(0.0001, t + 0.085 + (i % 3) * 0.032);
        osc.connect(env);
        env.connect(bus);
        osc.start(t);
        this.mixer.stop(osc, bus, t + 0.16);
      });
    }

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
