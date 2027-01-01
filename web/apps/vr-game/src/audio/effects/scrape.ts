import type { AudioMixer, SoundVec3 } from "../mixer.js";
import { GateChain } from "./gateChain.js";

/** A continuous stone rub. The source buffer is shared, each gesture owns its envelope. */
export interface ContinuousCue {
  setIntensity(value: number): void;
  stop(): void;
}

// Frame resonance and sliding contact on the outward and return strokes, in Hz.
// The last two columns control how much the contact brightens at speed and its level.
const TRAVEL = {
  axle:    { frame: 146, frameQ: 5, railQ: 18, out: 285, back: 196, sweep: 140, gain: 0.95 },
  gate:    { frame: 165, frameQ: 2.4, railQ: 7,   out: 360, back: 720, sweep: 540, gain: 1 },
  grille:  { frame: 210, frameQ: 3,   railQ: 9,   out: 490, back: 810, sweep: 440, gain: 0.8 },
  hinge:   { frame: 205, frameQ: 9,   railQ: 36,  out: 510, back: 330, sweep: 185, gain: 1.65 },
  shutter: { frame: 124, frameQ: 3,   railQ: 10,  out: 260, back: 185, sweep: 105, gain: 1.45 },
  brick:   { frame: 165, frameQ: 1.2, railQ: 2.8, out: 490, back: 350, sweep: 390, gain: 0.6 },
  drawer:  { frame: 118, frameQ: 1.5, railQ: 4,   out: 240, back: 210, sweep: 190, gain: 0.86 },
} as const;

export type TravelKind = keyof typeof TRAVEL;

export class Scrape {
  private readonly rough: AudioBuffer;
  private readonly iron: AudioBuffer;
  private readonly chain: GateChain;

  constructor(private readonly mixer: AudioMixer) {
    this.chain = new GateChain(mixer);
    // Uneven stick-slip pulses excite both timber and stone. One short loop shared by every mechanism.
    const { ctx, noiseBuffer } = mixer;
    const sr = ctx.sampleRate, noise = noiseBuffer.getChannelData(0);
    this.rough = ctx.createBuffer(1, Math.ceil(sr * 0.94), sr);
    const out = this.rough.getChannelData(0);
    let next = 0, envelope = 0;
    const decay = Math.exp(-420 / sr);
    for (let i = 0; i < out.length; i++) {
      if (i >= next) {
        next = i + sr * (0.011 + 0.006 * noise[i]!);
        envelope = 1.65 + noise[i + 1]!;
      }
      out[i] = noise[i]! * (0.22 + envelope);
      envelope *= decay;
    }
    // The same reader can carry rail chatter and flexing bars. Integer cycles close the loop.
    this.iron = ctx.createBuffer(1, sr, sr);
    const iron = this.iron.getChannelData(0);
    for (let i = 0; i < iron.length; i++) {
      const phase = 2 * Math.PI * i / sr;
      const strain = Math.sin(phase * 3) + 0.6 * Math.sin(phase * 7);
      const bars = Math.sin(phase * 164 + strain) + 0.55 * Math.sin(phase * 251 - strain)
        + 0.34 * Math.sin(phase * 487 + 2 * strain);
      iron[i] = noise[i]! * (0.72 + 0.22 * strain) + (0.095 + 0.035 * strain) * bars;
    }
  }

  /** One reader drives a low frame resonance and a higher friction band. */
  startTravel(pos: SoundVec3, kind: TravelKind) {
    const { mixer } = this, { ctx } = mixer;
    const axle = kind === "axle", gate = kind === "gate" || kind === "grille";
    const link = kind === "gate" ? this.chain.track(pos) : undefined;
    const route = mixer.follow(pos, axle ? 0.16 : undefined);
    const source = ctx.createBufferSource(), gain = ctx.createGain();
    const profile = TRAVEL[kind];
    source.buffer = gate || axle ? this.iron : this.rough;
    source.loop = true;
    const frame = ctx.createBiquadFilter(), rail = ctx.createBiquadFilter();
    frame.type = rail.type = "bandpass";
    frame.frequency.value = profile.frame;
    frame.Q.value = profile.frameQ;
    rail.frequency.value = profile.out;
    rail.Q.value = profile.railQ;
    gain.gain.value = 0;
    source.connect(frame).connect(gain);
    source.connect(rail).connect(gain);
    gain.connect(route.input);
    source.start(ctx.currentTime, mixer.random() * source.buffer.duration);
    let stopped = false, previous = 0, lastPosition = -1;
    return {
      update(speed: number, position = 0) {
        if (stopped) return;
        route.update();
        link?.(speed, position);
        const hinge = kind === "hinge";
        const spacing = axle || gate ? 0.007 : hinge ? 0.035 : Infinity;
        if (Math.abs(speed - previous) < 0.015 && Math.abs(position - lastPosition) < spacing) return;
        previous = speed;
        lastPosition = position;
        const load = Math.min(1, Math.sqrt(Math.abs(speed) / 1.5));
        const now = ctx.currentTime;
        // The axle tightens briefly before a loaded tooth seats, then the strain lets go.
        const phase = position * 3;
        const tension = axle ? Math.max(0, Math.cos(2 * Math.PI * phase + Math.sign(speed) * 0.48)) ** 4 : 0;
        const bind = axle ? 1.65 * tension - 0.64 + 0.3 * Math.sin(position * 47)
          : gate ? 0.6 * Math.sin(position * 23) + 0.38 * Math.sin(position * 61)
          : hinge ? Math.sin(position * 9) + 0.45 * Math.sin(position * 31) : 0;
        const band = (speed < 0 ? profile.back : profile.out) + profile.sweep * load + bind * 92;
        const level = profile.gain * (1 + bind * (axle ? 0.67 : 0.36));
        const rate = axle ? 0.72 + load * 0.35 + bind * 0.09
          : gate ? 0.8 + load * 0.42 + bind * 0.04 : 0.52 + load * 0.82;
        source.playbackRate.setTargetAtTime(rate, now, 0.04);
        rail.frequency.setTargetAtTime(band, now, 0.035);
        gain.gain.setTargetAtTime(level * (0.24 + 1.05 * load), now, 0.025);
      },
      stop(seated = false) {
        if (stopped) return;
        stopped = true;
        if (seated) link?.(0, 1, true);
        gain.gain.setTargetAtTime(0, ctx.currentTime, 0.012);
        mixer.stop(source, route.input, ctx.currentTime + 0.075);
      },
    };
  }

  /** `pitch` is 1 for stone on stone. Chalk is small and dry, so it sounds much higher. */
  start(pitch = 1): ContinuousCue {
    const { mixer } = this, { ctx } = mixer;
    const output = mixer.follow().input;
    const source = ctx.createBufferSource();
    source.buffer = mixer.noiseBuffer;
    source.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.value = 930 * pitch;
    filter.Q.value = 1.8;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    source.connect(filter).connect(gain).connect(output);
    source.start();
    let stopped = false;
    return {
      setIntensity(value) {
        if (stopped) return;
        const level = Math.max(0, Math.min(1, value));
        gain.gain.setTargetAtTime(level * .115 / Math.sqrt(pitch), ctx.currentTime, .02);
        source.playbackRate.setTargetAtTime(0.55 + level * 0.7, ctx.currentTime, .045);
        filter.frequency.setTargetAtTime((730 + level * 650) * pitch, ctx.currentTime, .04);
      },
      stop() {
        if (stopped) return;
        stopped = true;
        gain.gain.setTargetAtTime(0, ctx.currentTime, .012);
        mixer.stop(source, output, ctx.currentTime + .075);
      },
    };
  }
}
