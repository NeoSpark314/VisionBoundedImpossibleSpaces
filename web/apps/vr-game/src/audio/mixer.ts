import { gateDebris } from "./effects/gateDebris.js";

const ROOM_SEND = 0.52;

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

/** Way of one voice bus into the mix, and the source that ends last on it. */
interface Route {
  readonly wires: readonly (readonly [from: AudioNode, to: AudioNode])[];
  open: boolean;
  until: number;
  last?: AudioScheduledSourceNode;
}

/**
 * Shared Quest-friendly Web Audio mixer:
 * - Single shared master gain + gentle compressor
 * - Single shared procedural stone-crypt ConvolverNode reverb bus (zero per-voice convolution)
 * - Pre-allocated shared white noise buffer (zero per-impact AudioBuffer GC allocations)
 * - Lightweight head-relative stereo panner & distance attenuation (avoids heavy per-source HRTF)
 */
export class AudioMixer {
  readonly masterGain: GainNode;
  readonly reverbSend: GainNode;
  readonly noiseBuffer: AudioBuffer;
  readonly impactBody: AudioBuffer;

  // Independent of gameplay randomness. Replaying a cue sequence repeats its timbral variations.
  private seed = 0x7d13a625;
  random(): number {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }

  private readonly routes = new WeakMap<AudioNode, Route>();
  private readonly hasReverb: boolean;
  private wet = 0;
  private readonly hall: AudioBuffer;
  private readonly debris: readonly ReturnType<typeof gateDebris>[];
  private echo?: { until: number; update: () => void; gain: AudioParam };
  private listenerX = 0;
  private listenerY = 1.6;
  private listenerZ = 0;
  private forwardX = 0;
  private forwardZ = -1;
  private rightX = 1;
  private rightZ = 0;
  private hasListener = false;

  constructor(readonly ctx: BaseAudioContext) {
    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = 0.6;

    // A compressor can overshoot on coincident attacks. One shared soft knee
    // passes ordinary samples unchanged and rounds exceptional peaks below full scale.
    let output: AudioNode = ctx.destination;
    if (typeof ctx.createWaveShaper === "function") {
      const curve = new Float32Array(2049);
      for (let i = 0; i < curve.length; i++) {
        const x = i / 1024 - 1;
        const excess = Math.max(0, Math.abs(x) - 0.72);
        curve[i] = Math.sign(x) * (Math.min(0.72, Math.abs(x)) + 0.23 * Math.tanh(excess / 0.23));
      }
      const ceiling = ctx.createWaveShaper();
      ceiling.curve = curve;
      ceiling.connect(ctx.destination);
      output = ceiling;
    }
    if (typeof ctx.createDynamicsCompressor === "function") {
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -6;
      comp.knee.value = 10;
      comp.ratio.value = 6;
      comp.attack.value = 0.003;
      comp.release.value = 0.085;
      this.masterGain.connect(comp);
      comp.connect(output);
    } else {
      this.masterGain.connect(output);
    }

    // Shared subterranean stone-corridor reverb send bus
    this.reverbSend = ctx.createGain();
    this.reverbSend.gain.value = 0;
    if (typeof ctx.createConvolver === "function") {
      const convolver = ctx.createConvolver();
      convolver.normalize = false;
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
      data[i] = this.random() * 2 - 1;
    }
    this.impactBody = this.buildImpactBody();
    this.hall = this.buildHall();
    this.debris = [0, 1].map(i => gateDebris(ctx, data, i));
  }

  /** One distant return for the whole room. Keep it anchored as the listener turns. */
  answerHeavyHit(pan: number, level: number, locked = false, weight = 1): boolean {
    const now = this.ctx.currentTime;
    if (!this.wet || level < 0.06 || (this.echo && now < this.echo.until)) return false;
    const fall = !locked && weight >= 0.65 ? this.debris[this.random() < 0.5 ? 0 : 1] : undefined;
    const side = pan > 0 ? -1 : 1;
    if (fall) {
      // The slack chain stays near the gate while the delayed answer crosses the room.
      const links = this.ctx.createBufferSource(), bus = this.createVoiceBus(pan * 0.76, 0.68);
      links.buffer = fall.links;
      links.playbackRate.value = 1.15 - weight * 0.24 + 0.14 * this.random();
      bus.gain.value = level * 0.78;
      const at = now + 0.071 + 0.018 * this.random();
      links.connect(bus);
      links.start(at);
      this.stop(links, bus, at + fall.links.duration / links.playbackRate.value);
    }
    const route = this.follow({
      x: this.listenerX + 2 * this.forwardX + 3 * side * this.rightX,
      y: this.listenerY,
      z: this.listenerZ + 2 * this.forwardZ + 3 * side * this.rightZ,
    }, 0);
    const src = this.ctx.createBufferSource(), gain = this.ctx.createGain();
    src.buffer = fall?.passage ?? this.hall;
    // The successful catch rings a fifth higher than the falling load.
    src.playbackRate.value = locked ? 1.5 : fall ? 1.1 - weight * 0.22 + 0.18 * this.random() : 1;
    gain.gain.value = level * (locked ? 0.52 : 1) * this.wet / 0.24;
    src.connect(gain).connect(route.input);
    const start = now + (locked ? 0.22 : fall ? 0.38 + 0.09 * this.random() : 0.135);
    src.start(start);
    const until = start + src.buffer.duration / src.playbackRate.value;
    this.stop(src, route.input, until);
    this.echo = { until, update: route.update, gain: gain.gain };
    return !!fall;
  }

  /** Pre-render a dark corridor response once. No second convolver or per-grain voices. */
  private buildHall(): AudioBuffer {
    const sr = 24000, buffer = this.ctx.createBuffer(1, sr * 2.4, sr);
    const out = buffer.getChannelData(0), noise = this.noiseBuffer.getChannelData(0);
    let low = 0, dark = 0;
    for (let i = 0; i < out.length; i++) {
      const t = i / sr, phase = 2 * Math.PI * t;
      const white = noise[i % noise.length]!;
      low += 0.13 * (white - low);
      dark += 0.055 * (low - dark);
      const bloom = Math.min(1, t * 80) * Math.exp(-1.55 * t);
      const bars = Math.sin(110 * phase) + 0.48 * Math.sin(165 * phase) + 0.3 * Math.sin(223 * phase);
      const wall = t < 0.19 ? Math.exp(-20 * t) : 0.55 * Math.exp(-14 * (t - 0.19));
      out[i] = bloom * Math.min(1, (2.4 - t) * 5) * (1.7 * dark + 1.3 * wall * low + 0.14 * bars);
    }
    // Loose grit arrives after the rebound, with a few isolated late skips.
    for (const at of [0.26, 0.303, 0.32, 0.49, 0.56, 0.85, 1.12]) {
      const start = Math.round(at * sr);
      for (let i = 0; i < 960; i++) {
        const k = start + i;
        out[k] = out[k]! + noise[k % noise.length]! * 0.38 * Math.exp(-2 * at - i / 145);
      }
    }
    return buffer;
  }

  /** Bake the short compression pulse and uneven frame vibrations once, in place of a pure sine kick. */
  private buildImpactBody(): AudioBuffer {
    const { sampleRate } = this.ctx;
    const body = this.ctx.createBuffer(1, Math.ceil(sampleRate * 0.145), sampleRate);
    const out = body.getChannelData(0), noise = this.noiseBuffer.getChannelData(0);
    const smooth = 1 - Math.exp(-2 * Math.PI * 390 / sampleRate);
    let grit = 0;
    for (let i = 0; i < out.length; i++) {
      const t = i / sampleRate;
      grit += smooth * (noise[i]! - grit);
      // The first few milliseconds flex sharply. Higher modes carry the blow on small speakers.
      const phase = 2 * Math.PI * (96 * t + 0.39 * (1 - Math.exp(-120 * t)));
      const attack = Math.min(1, t / 0.003);
      const release = Math.max(0, Math.min(1, (body.duration - t) / 0.025));
      out[i] = attack * release * (
        0.78 * Math.sin(phase) * Math.exp(-30 * t)
        + (0.46 * Math.sin(1.81 * phase + 1) + 1.9 * grit) * Math.exp(-42 * t)
        + 0.28 * Math.sin(3.13 * phase) * Math.exp(-68 * t)
      );
    }
    return body;
  }

  /**
   * Create a voice that starts at `start` shortly before it is heard, so that a rattle of many voices does not
   * hold up one frame. Rendering to a file has no frames and creates everything at once.
   */
  later(start: number, voice: (start: number) => void): void {
    const ahead = start - this.ctx.currentTime;
    if (ahead < 0.01 || "startRendering" in this.ctx) voice(start);
    else setTimeout(() => {
      const now = this.ctx.currentTime;
      // Discard stale detail after a stall instead of replaying a burst in one frame.
      if (this.ctx.state !== "closed" && now - start < 0.045) voice(Math.max(start, now));
    }, Math.max(0, ahead * 1000 - 12));
  }

  /** Set shared stone-chamber reverb wet level (`0` in open lobby, `~0.22` in dungeon). */
  setReverbLevel(level: number): void {
    if (!this.hasReverb) return;
    const clamped = Math.max(0, Math.min(0.6, level));
    this.wet = clamped;
    if (!clamped && this.echo) {
      this.echo.gain.setTargetAtTime(0, this.ctx.currentTime, 0.035);
      this.echo = undefined;
    }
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
    if (this.echo) {
      if (this.ctx.currentTime >= this.echo.until) this.echo = undefined;
      else this.echo.update();
    }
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
    // A soft head shadow distinguishes rear strikes from equally panned front strikes.
    const rear = Math.max(0, -(dx * this.forwardX + dz * this.forwardZ) / Math.max(0.35, dist));
    const airCutoffHz = Math.max(2100, 15000 / (1 + d * 1.1 + rear * 3));
    const reverbScale = Math.min(1.55, 0.85 + d * 0.35);
    return { pan, distGain, airCutoffHz, reverbScale };
  }

  /**
   * Stop `source` at `at`, and take `bus` out of the graph once nothing sounds on it any more.
   * Every voice has to end here. Browsers keep computing the nodes of finished voices until the next garbage
   * collection, which can take minutes, and the audio thread of a headset chokes on them long before.
   */
  stop(source: AudioScheduledSourceNode, bus: GainNode, at: number): void {
    source.stop(at);
    const route = this.routes.get(bus)!;
    this.open(route);
    if (at < route.until) return;
    if (route.last) route.last.onended = null;
    route.until = at;
    route.last = source;
    source.onended = () => {
      for (const [from] of route.wires) from.disconnect();
      route.open = false;
      route.until = 0;
      route.last = undefined;
    };
  }

  /** A late detail may reopen a bus that has already left. */
  private open(route: Route): void {
    if (route.open) return;
    route.open = true;
    for (const [from, to] of route.wires) from.connect(to);
  }

  /** Bus for menu sounds, straight into the mix without pan or room. */
  createDryBus(): GainNode {
    const input = this.ctx.createGain();
    this.routes.set(input, { wires: [[input, this.masterGain]], open: false, until: 0 });
    return input;
  }

  /** Route a voice output node into stereo dry bus + optional shared stone-chamber reverb bus. */
  createVoiceBus(pan: number, reverbAmount: number): GainNode {
    const input = this.ctx.createGain();
    this.route(input, pan, reverbAmount);
    return input;
  }

  private route(input: GainNode, pan: number, reverbAmount: number): StereoPannerNode | undefined {
    const panner = this.ctx.createStereoPanner?.();
    const wires: [AudioNode, AudioNode][] = [];
    if (panner) {
      panner.pan.value = Math.max(-1, Math.min(1, pan));
      wires.push([input, panner], [panner, this.masterGain]);
    } else {
      wires.push([input, this.masterGain]);
    }
    if (this.hasReverb && reverbAmount > 0.01) {
      const send = this.ctx.createGain();
      send.gain.value = Math.min(1, reverbAmount);
      wires.push([input, send], [send, this.reverbSend]);
    }
    this.routes.set(input, { wires, open: false, until: 0 });
    return panner;
  }

  /** Output of a sustained cue, open until its sources stop. A located one stays in place while the listener turns. */
  follow(position?: SoundVec3, send = ROOM_SEND) {
    const pos = position && { x: position.x, y: position.y, z: position.z };
    const sp = this.spatialize(pos);
    const input = this.ctx.createGain();
    input.gain.value = sp.distGain;
    const panner = this.route(input, sp.pan, send * sp.reverbScale);
    this.open(this.routes.get(input)!);
    let pan = sp.pan, level = sp.distGain;
    return {
      input,
      update: () => {
        const next = this.spatialize(pos);
        const t = this.ctx.currentTime;
        if (Math.abs(next.pan - pan) > 0.004) {
          pan = next.pan;
          panner?.pan.setTargetAtTime(pan, t, 0.025);
        }
        if (Math.abs(next.distGain - level) > 0.004) {
          level = next.distGain;
          input.gain.setTargetAtTime(level, t, 0.025);
        }
      },
    };
  }

  /** Bus for one event with the ordinary room feed, centered without a position. */
  roomOutput(pos?: SoundVec3): GainNode {
    return this.atPosition(pos, ROOM_SEND);
  }

  /** One panner and send per event, shared by all shards, splashes and resonances. */
  atPosition(pos: SoundVec3 | undefined, send: number): GainNode {
    const sp = this.spatialize(pos);
    const bus = this.createVoiceBus(sp.pan, send * sp.reverbScale);
    bus.gain.value = sp.distGain;
    return bus;
  }

  /** Play a short filtered burst from the pre-allocated noise buffer. */
  playNoiseBurst(
    bus: GainNode,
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
    // Keep grit audible behind the initial edge before the fast release.
    env.gain.exponentialRampToValueAtTime(peak * 0.24, start + duration * 0.45);
    env.gain.exponentialRampToValueAtTime(0.0001, start + Math.max(0.006, duration));

    source.connect(filter);
    filter.connect(env);
    env.connect(bus);

    const maxOffset = Math.max(0, this.noiseBuffer.duration - duration - 0.02);
    const offset = this.random() * maxOffset;
    source.start(start, offset);
    this.stop(source, bus, start + duration + 0.01);
  }

  /**
   * Generate a compact 0.62 s stereo stone-corridor impulse response:
   * - Crisp discrete early reflections (7–45 ms) modeling narrow stone walls/floor/ceiling
   * - Distant returns and a diffuse dark tail (damped high frequencies)
   */
  private buildDungeonImpulse(ctx: BaseAudioContext): AudioBuffer {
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
      [0.083, 0.19, 0.11],
      [0.127, 0.09, 0.16],
    ];

    for (let ch = 0; ch < 2; ch++) {
      const out = ir.getChannelData(ch);
      for (const [sec, lAmp, rAmp] of taps) {
        // Offset the side-wall arrivals between ears, leaving the floor bounce centered.
        const skew = ch === 0 || sec === 0.007 ? 0 : lAmp > rAmp ? 0.00051 : -0.00036;
        const idx = Math.min(length - 1, Math.floor((sec + skew) * sr));
        out[idx] = (out[idx] ?? 0) + (ch === 0 ? lAmp : rAmp);
      }
      // Simple 1-pole damped diffuse tail starting after early reflections
      let lp = 0;
      const tailStart = Math.floor(0.014 * sr);
      for (let i = tailStart; i < length; i++) {
        const t = i / length;
        // Reflections build behind the direct attack, then decay into the same fixed-length IR.
        const bloom = Math.min(1, (i - tailStart) / (0.032 * sr));
        const env = bloom * Math.pow(1 - t, 1.15) * 0.052;
        const white = this.random() * 2 - 1;
        const damping = 0.58 + 0.32 * t;
        lp += (white - lp) * (1 - damping);
        out[i] = (out[i] ?? 0) + lp * env;
      }
      // Keep total reflection energy independent of sample rate and browser normalization.
      let energy = 0;
      for (const sample of out) energy += sample * sample;
      const scale = 1.52 / Math.sqrt(energy);
      for (let i = 0; i < length; i++) out[i] = out[i]! * scale;
    }
    return ir;
  }
}
