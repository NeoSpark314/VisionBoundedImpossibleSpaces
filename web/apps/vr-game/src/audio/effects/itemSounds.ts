export class ItemSounds {
  constructor(private ctx: AudioContext, private masterGain: GainNode) {  }

  private lastBoneTime = 0;
  /**
   * Dungeons-of-Eternity-style rising-pitch antique gold coin chime ("pling-pling-pling!").
   * `streakIndex` climbs a bright pentatonic scale across staggered force-pull arrivals.
   */
  playCoinPling(streakIndex = 0): void {
    const now = this.ctx.currentTime;
    // D6 major pentatonic climb: D6, E6, F#6, A6, B6, D7, E7, F#7
    const scale = [1174.66, 1318.51, 1479.98, 1760.0, 1975.53, 2349.32, 2637.02, 2959.96];
    const base = scale[Math.min(scale.length - 1, Math.max(0, streakIndex))]!;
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
      env.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.26);
    }
  }

  /** Crisp terracotta pottery smash + staggered ceramic shard clinks. */
  playCeramicShatter(intensity = 0.8): void {
    const now = this.ctx.currentTime;
    const gain = Math.min(1, Math.max(0.25, intensity));

    // Initial dry clay crack noise burst
    const bufLen = Math.floor(this.ctx.sampleRate * 0.11);
    const noiseBuf = this.ctx.createBuffer(1, bufLen, this.ctx.sampleRate);
    const ch = noiseBuf.getChannelData(0);
    for (let i = 0; i < bufLen; i++) {
      ch[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufLen * 0.28));
    }
    const noise = this.ctx.createBufferSource();
    noise.buffer = noiseBuf;
    const bp = this.ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = 1450;
    bp.Q.value = 0.9;
    const nGain = this.ctx.createGain();
    nGain.gain.value = gain * 0.6;
    noise.connect(bp);
    bp.connect(nGain);
    nGain.connect(this.masterGain);
    noise.start(now);

    // 4 staggered ceramic shard clinks
    const shardFreqs = [1680, 2340, 2980, 1920];
    for (let i = 0; i < shardFreqs.length; i++) {
      const t = now + i * 0.024 + Math.random() * 0.015;
      const osc = this.ctx.createOscillator();
      const env = this.ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(shardFreqs[i]! * (0.94 + Math.random() * 0.12), t);
      osc.frequency.exponentialRampToValueAtTime(shardFreqs[i]! * 0.82, t + 0.06);
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(gain * 0.14, t + 0.003);
      env.gain.exponentialRampToValueAtTime(0.0001, t + 0.065);
      osc.connect(env);
      env.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.075);
    }
  }

  /** Bright glass vial pop + sparkling tinkle + soft potion mist hiss. */
  playGlassPop(intensity = 0.8): void {
    const now = this.ctx.currentTime;
    const gain = Math.min(1, Math.max(0.25, intensity));

    // Crisp pop transient
    const pop = this.ctx.createOscillator();
    const popEnv = this.ctx.createGain();
    pop.type = "sine";
    pop.frequency.setValueAtTime(520, now);
    pop.frequency.exponentialRampToValueAtTime(140, now + 0.045);
    popEnv.gain.setValueAtTime(gain * 0.34, now);
    popEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.05);
    pop.connect(popEnv);
    popEnv.connect(this.masterGain);
    pop.start(now);
    pop.stop(now + 0.06);

    // Sparkling crystalline shards
    const glassFreqs = [3420, 4680, 5890, 4120];
    for (let i = 0; i < glassFreqs.length; i++) {
      const t = now + i * 0.018;
      const osc = this.ctx.createOscillator();
      const env = this.ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = glassFreqs[i]! * (0.95 + Math.random() * 0.1);
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(gain * 0.1, t + 0.002);
      env.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
      osc.connect(env);
      env.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.1);
    }
  }

  /** Hollow bone/skull knock on stone flagstones. */
  playBoneClatter(intensity = 0.6): void {
    const now = this.ctx.currentTime;
    if (now - this.lastBoneTime < 0.075) return;
    this.lastBoneTime = now;

    const gain = Math.min(0.85, Math.max(0.1, intensity));
    for (const freq of [640, 1080]) {
      const osc = this.ctx.createOscillator();
      const env = this.ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq * (0.94 + Math.random() * 0.12), now);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.72, now + 0.055);
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(gain * 0.18, now + 0.003);
      env.gain.exponentialRampToValueAtTime(0.0001, now + 0.065);
      osc.connect(env);
      env.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.075);
    }
  }

  /** Subtle tactile pop when grabbing or releasing a physical prop. */
  playGrabPop(isGrab: boolean): void {
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(isGrab ? 240 : 340, now);
    osc.frequency.exponentialRampToValueAtTime(isGrab ? 410 : 210, now + 0.045);
    env.gain.setValueAtTime(0.09, now);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.05);
    osc.connect(env);
    env.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.055);
  }
}
