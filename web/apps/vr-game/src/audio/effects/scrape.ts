import type { AudioMixer } from "../mixer.js";

/** A continuous stone rub. The source buffer is shared, each gesture owns its envelope. */
export interface ContinuousCue {
  setIntensity(value: number): void;
  stop(): void;
}

export class Scrape {
  constructor(private readonly mixer: AudioMixer) {}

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
