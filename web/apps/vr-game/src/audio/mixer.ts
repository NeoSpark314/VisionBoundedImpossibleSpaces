export interface SoundVec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface SpatialResult {
  readonly pan: number;
  readonly distGain: number;
  readonly airCutoffHz: number;
  readonly reverbScale: number;
}

/**
 * Shared Quest-friendly Web Audio mixer:
 * - Single shared master gain + gentle safety limiter (prevents clipping on shatters/clanks)
 * - Single shared procedural stone-crypt ConvolverNode reverb bus (zero per-voice convolution)
 * - Pre-allocated shared white noise buffer (zero per-impact AudioBuffer GC allocations)
 * - Lightweight head-relative stereo panner & distance attenuation (avoids heavy per-source HRTF)
 */
export class AudioMixer {
  readonly masterGain: GainNode;
  readonly dryBus: GainNode;
  readonly reverbSend: GainNode;
  readonly noiseBuffer: AudioBuffer;

  private readonly hasReverb: boolean;
  private listenerX = 0;
  private listenerY = 1.6;
  private listenerZ = 0;
  private forwardX = 0;
  private forwardZ = -1;
  private rightX = 1;
  private rightZ = 0;
  private hasListener = false;

  constructor(readonly ctx: AudioContext) {
    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = 0.6;

    // Gentle safety limiter so simultaneous pottery shatters + chain whips never clip
    if (typeof ctx.createDynamicsCompressor === "function") {
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -6;
      comp.knee.value = 10;
      comp.ratio.value = 6;
      comp.attack.value = 0.003;
      comp.release.value = 0.085;
      this.masterGain.connect(comp);
      comp.connect(ctx.destination);
    } else {
      this.masterGain.connect(ctx.destination);
    }

    // Dry bus routes straight to masterGain (also lets legacy voices connect directly to masterGain)
    this.dryBus = this.masterGain;

    // Shared subterranean stone-corridor reverb send bus
    this.reverbSend = ctx.createGain();
    this.reverbSend.gain.value = 0;
    if (typeof ctx.createConvolver === "function") {
      const convolver = ctx.createConvolver();
      convolver.buffer = this.buildDungeonImpulse(ctx);
      const damp = ctx.createBiquadFilter();
      damp.type = "lowpass";
      damp.frequency.value = 3400;
      this.reverbSend.connect(convolver);
      convolver.connect(damp);
      damp.connect(this.masterGain);
      this.hasReverb = true;
    } else {
      this.hasReverb = false;
    }

    // One-time 1.5 s shared white-noise buffer sliced by random offsets on every transient
    const noiseLen = Math.max(1024, Math.floor(ctx.sampleRate * 1.5));
    this.noiseBuffer = ctx.createBuffer(1, noiseLen, ctx.sampleRate);
    const data = this.noiseBuffer.getChannelData(0);
    for (let i = 0; i < noiseLen; i++) {
      data[i] = Math.random() * 2 - 1;
    }
  }

  /**
   * Create a voice that starts at `start` shortly before it is heard, so that a rattle of many voices does not
   * hold up one frame. Rendering to a file has no frames and creates everything at once.
   */
  later(start: number, voice: (start: number) => void): void {
    const ahead = start - this.ctx.currentTime;
    if (ahead < 0.01 || "startRendering" in this.ctx) voice(start);
    else setTimeout(() => voice(Math.max(start, this.ctx.currentTime)), Math.max(0, ahead * 1000 - 12));
  }

  /** Set shared stone-chamber reverb wet level (`0` in open lobby, `~0.22` in dungeon). */
  setReverbLevel(level: number): void {
    if (!this.hasReverb) return;
    const clamped = Math.max(0, Math.min(0.6, level));
    const param = this.reverbSend.gain;
    if (typeof param.setTargetAtTime === "function") {
      param.setTargetAtTime(clamped, this.ctx.currentTime, 0.2);
    } else {
      param.value = clamped;
    }
  }

  /** Update head-relative listener pose once per frame (zero allocations). */
  setListener(headPos: SoundVec3, forwardXZ: SoundVec3): void {
    this.listenerX = headPos.x;
    this.listenerY = headPos.y;
    this.listenerZ = headPos.z;
    const len = Math.hypot(forwardXZ.x, forwardXZ.z);
    if (len > 1e-4) {
      this.forwardX = forwardXZ.x / len;
      this.forwardZ = forwardXZ.z / len;
      // Right-handed Y-up: right = forward × up = (-forwardZ, 0, forwardX)
      this.rightX = -this.forwardZ;
      this.rightZ = this.forwardX;
    }
    this.hasListener = true;
  }

  /** Compute lightweight stereo pan, distance attenuation, air damping, and wet boost. */
  spatialize(pos?: SoundVec3, explicitPan = 0): SpatialResult {
    if (!pos || !this.hasListener) {
      return {
        pan: Math.max(-1, Math.min(1, explicitPan)),
        distGain: 1,
        airCutoffHz: 16000,
        reverbScale: 1,
      };
    }
    const dx = pos.x - this.listenerX;
    const dy = pos.y - this.listenerY;
    const dz = pos.z - this.listenerZ;
    const dist = Math.hypot(dx, dy, dz);
    const horiz = Math.hypot(dx, dz);
    const pan = horiz > 0.04
      ? Math.max(-1, Math.min(1, ((dx * this.rightX + dz * this.rightZ) / horiz) * Math.min(1, horiz * 2.2)))
      : Math.max(-1, Math.min(1, explicitPan));
    // Smooth near-field rolloff (0..0.35 m = full gain; gentle attenuation out to ~3 m)
    const d = Math.max(0, dist - 0.32);
    const distGain = 1 / (1 + d * 0.65);
    const airCutoffHz = Math.max(2400, 15000 / (1 + d * 1.1));
    const reverbScale = Math.min(1.55, 0.85 + d * 0.35);
    return { pan, distGain, airCutoffHz, reverbScale };
  }

  /** Route a voice output node into stereo dry bus + optional shared stone-chamber reverb bus. */
  createVoiceBus(pan: number, reverbAmount: number): GainNode {
    const input = this.ctx.createGain();
    if (typeof this.ctx.createStereoPanner === "function") {
      const panner = this.ctx.createStereoPanner();
      panner.pan.value = Math.max(-1, Math.min(1, pan));
      input.connect(panner);
      panner.connect(this.dryBus);
    } else {
      input.connect(this.dryBus);
    }
    if (this.hasReverb && reverbAmount > 0.01) {
      const send = this.ctx.createGain();
      send.gain.value = Math.min(1, reverbAmount);
      input.connect(send);
      send.connect(this.reverbSend);
    }
    return input;
  }

  /** Play a short filtered burst from the pre-allocated noise buffer (zero GC allocations). */
  playNoiseBurst(
    dest: AudioNode,
    start: number,
    duration: number,
    freqHz: number,
    q: number,
    gain: number,
    filterType: BiquadFilterType = "bandpass"
  ): void {
    const ctx = this.ctx;
    if (typeof ctx.createBufferSource !== "function") return;
    const source = ctx.createBufferSource();
    source.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.value = Math.max(80, Math.min(12000, freqHz));
    filter.Q.value = q;
    const env = ctx.createGain();
    const peak = Math.max(0.0002, gain);
    env.gain.setValueAtTime(0.0001, start);
    env.gain.linearRampToValueAtTime(peak, start + Math.min(0.0025, duration * 0.25));
    env.gain.exponentialRampToValueAtTime(0.0001, start + Math.max(0.006, duration));

    source.connect(filter);
    filter.connect(env);
    env.connect(dest);

    const maxOffset = Math.max(0, this.noiseBuffer.duration - duration - 0.02);
    const offset = Math.random() * maxOffset;
    source.start(start, offset, duration + 0.01);
  }

  /**
   * Generate a compact 0.62 s stereo stone-corridor impulse response:
   * - Crisp discrete early reflections (7–42 ms) modeling narrow stone walls/floor/ceiling
   * - Exponentially decaying diffuse dark tail (damped high frequencies)
   */
  private buildDungeonImpulse(ctx: AudioContext): AudioBuffer {
    const sr = ctx.sampleRate;
    const duration = 0.62;
    const length = Math.max(256, Math.floor(sr * duration));
    const ir = ctx.createBuffer(2, length, sr);

    // Deterministic early reflections for tight stone corridor acoustics
    const taps: readonly (readonly [number, number, number])[] = [
      [0.007, 0.58, 0.42],
      [0.012, 0.44, 0.56],
      [0.019, 0.38, 0.31],
      [0.027, 0.27, 0.35],
      [0.036, 0.21, 0.24],
      [0.045, 0.17, 0.15],
    ];

    for (let ch = 0; ch < 2; ch++) {
      const out = ir.getChannelData(ch);
      for (const [sec, lAmp, rAmp] of taps) {
        const idx = Math.min(length - 1, Math.floor(sec * sr));
        out[idx] = (out[idx] ?? 0) + (ch === 0 ? lAmp : rAmp);
      }
      // Simple 1-pole damped diffuse tail starting after early reflections
      let lp = 0;
      const tailStart = Math.floor(0.014 * sr);
      for (let i = tailStart; i < length; i++) {
        const t = i / length;
        const env = Math.pow(1 - t, 2.75) * 0.28;
        const white = Math.random() * 2 - 1;
        lp = lp * 0.68 + white * 0.32;
        out[i] = (out[i] ?? 0) + lp * env;
      }
    }
    return ir;
  }
}
