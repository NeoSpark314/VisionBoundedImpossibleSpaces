import type { AudioMixer, SoundVec3 } from "../mixer.js";

/** Continuous procedural electric arc cue owned by an active trace gesture. */
export interface ElectricArcCue {
  /**
   * Modulate the live electric conduit hum and crackle each frame.
   * @param speed normalized fingertip motion intensity in `[0, 1]`
   * @param progress normalized puzzle completion in `[0, 1]`
   * @param tension tether strain in `[0, 1]` approaching the break/restart threshold
   */
  setState(speed: number, progress: number, tension: number): void;
  stop(): void;
}

/**
 * Procedural Web Audio synthesizer for the Eulerian trace puzzle's electric conduit:
 * - Lush low-mid plasma hum + dual-band crystalline high-voltage crackle (`startElectricArc`)
 * - Crisp spark ignition on touching any stud (`playTraceStart`)
 * - Musical rising electric snap on locking an edge/vertex (`playTraceNodeSnap`)
 * - Tactile downward discharge fizzle when breaking/restarting (`playTraceBreak`)
 * - Energized harmonic surge when completing the circuit (`playTraceSolve`)
 */
export class TraceSounds {
  private readonly crackleBuf: AudioBuffer;
  private readonly sparkBuf: AudioBuffer;

  private readonly ctx: BaseAudioContext;

  constructor(private readonly mixer: AudioMixer) {
    const { ctx } = mixer;
    this.ctx = ctx;
    this.sparkBuf = mixer.noiseBuffer;
    // Shared 1.0 s crackle buffer: subtle continuous hiss + realistic clustered static ticks
    const len = Math.max(1024, Math.floor(ctx.sampleRate * 1.0));
    this.crackleBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const ch = this.crackleBuf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      const w = this.mixer.random() * 2 - 1;
      const burst = this.mixer.random() < 0.0065 ? (this.mixer.random() < 0.5 ? -1 : 1) * (0.75 + this.mixer.random() * 0.25) : 0;
      const micro = this.mixer.random() < 0.03 ? (this.mixer.random() < 0.5 ? -1 : 1) * 0.35 : 0;
      ch[i] = Math.max(-1, Math.min(1, w * 0.16 + burst + micro));
    }
  }

  startElectricArc(pos?: SoundVec3): ElectricArcCue {
    const ctx = this.ctx;
    const { mixer } = this;
    const follow = mixer.follow(pos);
    const output = follow.input;
    const now = ctx.currentTime;

    // Layer 1: Smooth warm voltaic plasma hum (pure sine fundamental + soft triangle overtone, zero harsh buzz)
    const humOsc = ctx.createOscillator();
    humOsc.type = "sine";
    humOsc.frequency.setValueAtTime(110, now);

    const humGain = ctx.createGain();
    humGain.gain.setValueAtTime(0.0001, now);
    humGain.gain.setTargetAtTime(0.055, now, 0.025);

    // Subtle crystalline harmonic shimmer (5th harmonic)
    const shimmerOsc = ctx.createOscillator();
    shimmerOsc.type = "triangle";
    shimmerOsc.frequency.setValueAtTime(330, now);
    const shimmerFilter = ctx.createBiquadFilter();
    shimmerFilter.type = "bandpass";
    shimmerFilter.frequency.setValueAtTime(680, now);
    shimmerFilter.Q.setValueAtTime(1.8, now);
    const shimmerGain = ctx.createGain();
    shimmerGain.gain.setValueAtTime(0.0001, now);
    shimmerGain.gain.setTargetAtTime(0.024, now, 0.03);

    // Gentle flutter LFO for living electric shimmer
    const lfo = ctx.createOscillator();
    lfo.type = "sine";
    lfo.frequency.setValueAtTime(18, now);
    const lfoDepth = ctx.createGain();
    lfoDepth.gain.setValueAtTime(0.012, now);
    lfo.connect(lfoDepth);
    lfoDepth.connect(humGain.gain);

    // Layer 2: Mid-high electric plasma sizzle (3.4 - 5.4 kHz)
    const crackleSrc = ctx.createBufferSource();
    crackleSrc.buffer = this.crackleBuf;
    crackleSrc.loop = true;

    const crackleBp = ctx.createBiquadFilter();
    crackleBp.type = "bandpass";
    crackleBp.frequency.setValueAtTime(3800, now);
    crackleBp.Q.setValueAtTime(1.1, now);

    const crackleGain = ctx.createGain();
    crackleGain.gain.setValueAtTime(0.0001, now);
    crackleGain.gain.setTargetAtTime(0.085, now, 0.02);

    // Layer 3: High-frequency delicate spark ticks (7.5 kHz+ high-pass)
    const tickHp = ctx.createBiquadFilter();
    tickHp.type = "highpass";
    tickHp.frequency.setValueAtTime(6800, now);
    const tickGain = ctx.createGain();
    tickGain.gain.setValueAtTime(0.0001, now);
    tickGain.gain.setTargetAtTime(0.065, now, 0.02);

    humOsc.connect(humGain).connect(output);
    shimmerOsc.connect(shimmerFilter).connect(shimmerGain).connect(output);
    crackleSrc.connect(crackleBp).connect(crackleGain).connect(output);
    crackleSrc.connect(tickHp).connect(tickGain).connect(output);

    humOsc.start(now);
    shimmerOsc.start(now);
    lfo.start(now);
    crackleSrc.start(now);

    let stopped = false;
    return {
      setState(speed, progress, tension) {
        if (stopped) return;
        const t = ctx.currentTime;
        follow.update();
        const sp = Math.max(0, Math.min(1, speed));
        const pr = Math.max(0, Math.min(1, progress));
        const tn = Math.max(0, Math.min(1, tension));

        const baseHz = 108 + pr * 56 + tn * 38;
        humOsc.frequency.setTargetAtTime(baseHz, t, 0.035);
        shimmerOsc.frequency.setTargetAtTime(baseHz * 3.006, t, 0.035);
        shimmerFilter.frequency.setTargetAtTime(620 + sp * 420 + pr * 360 + tn * 320, t, 0.03);
        humGain.gain.setTargetAtTime(0.048 + sp * 0.028 + tn * 0.025, t, 0.025);
        shimmerGain.gain.setTargetAtTime(0.020 + pr * 0.026 + sp * 0.014, t, 0.03);

        lfo.frequency.setTargetAtTime(16 + sp * 14 + tn * 26, t, 0.04);
        lfoDepth.gain.setTargetAtTime(0.010 + tn * 0.022, t, 0.04);

        crackleBp.frequency.setTargetAtTime(3400 + sp * 1900 + tn * 1400, t, 0.025);
        crackleGain.gain.setTargetAtTime(0.068 + sp * 0.095 + tn * 0.085, t, 0.02);
        tickGain.gain.setTargetAtTime(0.052 + sp * 0.075 + tn * 0.070, t, 0.02);
      },
      stop() {
        if (stopped) return;
        stopped = true;
        const t = ctx.currentTime;
        lfoDepth.gain.setTargetAtTime(0, t, 0.01);
        humGain.gain.setTargetAtTime(0, t, 0.012);
        shimmerGain.gain.setTargetAtTime(0, t, 0.012);
        crackleGain.gain.setTargetAtTime(0, t, 0.010);
        tickGain.gain.setTargetAtTime(0, t, 0.010);
        const endAt = t + 0.08;
        mixer.stop(humOsc, output, endAt);
        mixer.stop(shimmerOsc, output, endAt);
        mixer.stop(lfo, output, endAt);
        mixer.stop(crackleSrc, output, endAt);
      },
    };
  }

  /** Crisp magnetic spark ignition when touching any node to begin tracing. */
  playTraceStart(pos?: SoundVec3): void {
    const output = this.mixer.roomOutput(pos);
    const now = this.ctx.currentTime;

    // Crisp air-gap spark transient
    const spark = this.ctx.createBufferSource();
    spark.buffer = this.sparkBuf;
    const hp = this.ctx.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.setValueAtTime(3400, now);
    const sGain = this.ctx.createGain();
    sGain.gain.setValueAtTime(0.0001, now);
    sGain.gain.linearRampToValueAtTime(0.32, now + 0.0015);
    sGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.042);
    spark.connect(hp).connect(sGain).connect(output);
    spark.start(now, this.mixer.random() * 0.15);
    this.mixer.stop(spark, output, now + 0.05);

    // Rising conductive lock chirp
    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(330, now);
    osc.frequency.exponentialRampToValueAtTime(659.25, now + 0.052);
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(0.22, now + 0.003);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.095);
    osc.connect(env).connect(output);
    osc.start(now);
    this.mixer.stop(osc, output, now + 0.105);
  }

  /**
   * Crisp electric arc snap + rising D-major pentatonic harmonic ping when locking onto a node.
   */
  playTraceNodeSnap(completedEdges = 1, totalEdges = 4, pos?: SoundVec3): void {
    const output = this.mixer.roomOutput(pos);
    const now = this.ctx.currentTime;
    const scale = [587.33, 659.25, 739.99, 880.0, 987.77, 1174.66, 1318.51, 1479.98];
    const frac = Math.max(0, Math.min(1, (completedEdges - 1) / Math.max(1, totalEdges - 1)));
    const idx = Math.min(scale.length - 1, Math.floor(frac * (scale.length - 1) + 0.001));
    const base = scale[idx]!;

    // Layer 1: Sharp air-gap spark snap transient
    const spark = this.ctx.createBufferSource();
    spark.buffer = this.sparkBuf;
    const bp = this.ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.setValueAtTime(4800, now);
    bp.Q.setValueAtTime(0.95, now);
    const sGain = this.ctx.createGain();
    sGain.gain.setValueAtTime(0.0001, now);
    sGain.gain.linearRampToValueAtTime(0.42, now + 0.0012);
    sGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.045);
    spark.connect(bp).connect(sGain).connect(output);
    spark.start(now, this.mixer.random() * 0.15);
    this.mixer.stop(spark, output, now + 0.055);

    // Layer 2: Harmonic electric conduit lock ping (fundamental + shimmering overtones)
    for (const [ratio, amp, dur, type] of [
      [1, 0.25, 0.18, "sine"],
      [2.006, 0.13, 0.10, "triangle"],
      [3.012, 0.06, 0.06, "sine"],
    ] as const) {
      const osc = this.ctx.createOscillator();
      const env = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(base * ratio * 0.95, now);
      osc.frequency.exponentialRampToValueAtTime(base * ratio, now + 0.011);
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(amp, now + 0.002);
      env.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      osc.connect(env).connect(output);
      osc.start(now);
      this.mixer.stop(osc, output, now + dur + 0.015);
    }
  }

  /** Tactile electric discharge / power-down fizzle when pulling past the restart threshold. */
  playTraceBreak(pos?: SoundVec3): void {
    const output = this.mixer.roomOutput(pos);
    const now = this.ctx.currentTime;

    const noise = this.ctx.createBufferSource();
    noise.buffer = this.crackleBuf;
    const bp = this.ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.setValueAtTime(3100, now);
    bp.frequency.exponentialRampToValueAtTime(520, now + 0.11);
    bp.Q.setValueAtTime(1.2, now);
    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(0.0001, now);
    nGain.gain.linearRampToValueAtTime(0.28, now + 0.003);
    nGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.125);
    noise.connect(bp).connect(nGain).connect(output);
    noise.start(now, this.mixer.random() * 0.4);
    this.mixer.stop(noise, output, now + 0.135);

    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(440, now);
    osc.frequency.exponentialRampToValueAtTime(125, now + 0.12);
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(0.19, now + 0.003);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.13);
    osc.connect(env).connect(output);
    osc.start(now);
    this.mixer.stop(osc, output, now + 0.14);
  }

  /** Triumphant energized electric chord surge on solving the trace seal (D major). */
  playTraceSolve(pos?: SoundVec3): void {
    const output = this.mixer.roomOutput(pos);
    const now = this.ctx.currentTime;

    // Bright electric crackle cascade
    const spark = this.ctx.createBufferSource();
    spark.buffer = this.crackleBuf;
    const bp = this.ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.setValueAtTime(5600, now);
    bp.frequency.exponentialRampToValueAtTime(2200, now + 0.28);
    bp.Q.setValueAtTime(1.0, now);
    const sGain = this.ctx.createGain();
    sGain.gain.setValueAtTime(0.0001, now);
    sGain.gain.linearRampToValueAtTime(0.30, now + 0.005);
    sGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.30);
    spark.connect(bp).connect(sGain).connect(output);
    spark.start(now, 0.08);
    this.mixer.stop(spark, output, now + 0.32);

    // Rising D-major energized harmonic chord (D5, F#5, A5, D6)
    const notes = [587.33, 739.99, 880.0, 1174.66];
    for (let i = 0; i < notes.length; i++) {
      const t = now + i * 0.028;
      const osc = this.ctx.createOscillator();
      const env = this.ctx.createGain();
      osc.type = i % 2 === 0 ? "triangle" : "sine";
      osc.frequency.setValueAtTime(notes[i]!, t);
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(0.15 - i * 0.015, t + 0.008);
      env.gain.exponentialRampToValueAtTime(0.0001, t + 0.48);
      osc.connect(env).connect(output);
      osc.start(t);
      this.mixer.stop(osc, output, t + 0.50);
    }
  }
}
