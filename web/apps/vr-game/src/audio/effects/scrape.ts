import type { AudioMixer, SoundVec3 } from "../mixer.js";

/** A continuous stone rub. The source buffer is shared, each gesture owns its envelope. */
export interface ContinuousCue {
  setIntensity(value: number): void;
  stop(): void;
}

export class Scrape {
  constructor(private readonly mixer: AudioMixer) {}

  /** One moving leaf, one shared-noise reader. The posts resonate below the brighter iron guides. */
  startGate(pos: SoundVec3) {
    const { mixer } = this, { ctx } = mixer;
    const route = mixer.follow(pos);
    const source = ctx.createBufferSource(), gain = ctx.createGain();
    source.buffer = mixer.noiseBuffer;
    source.loop = true;
    const frame = ctx.createBiquadFilter(), rail = ctx.createBiquadFilter();
    frame.type = rail.type = "bandpass";
    frame.frequency.value = 165;
    frame.Q.value = 2.4;
    rail.frequency.value = 750;
    rail.Q.value = 7;
    gain.gain.value = 0;
    source.connect(frame).connect(gain);
    source.connect(rail).connect(gain);
    gain.connect(route.input);
    source.start(ctx.currentTime, mixer.random() * mixer.noiseBuffer.duration);
    let stopped = false, previous = 0;
    return {
      update(speed: number) {
        if (stopped) return;
        route.update();
        if (Math.abs(speed - previous) < 0.015) return;
        previous = speed;
        const load = Math.min(1, Math.sqrt(Math.abs(speed) / 1.5));
        const now = ctx.currentTime;
        // A loaded ascent groans. On the way down the runners hiss as the leaf accelerates.
        source.playbackRate.setTargetAtTime(0.52 + load * 0.82, now, 0.04);
        rail.frequency.setTargetAtTime((speed < 0 ? 720 : 360) + 540 * load, now, 0.035);
        gain.gain.setTargetAtTime(0.24 + 1.05 * load, now, 0.025);
      },
      stop() {
        if (stopped) return;
        stopped = true;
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
