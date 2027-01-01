/** A continuous stone rub. The source buffer is shared, each gesture owns its envelope. */
export interface ContinuousCue {
  setIntensity(value: number): void;
  stop(): void;
}

export class Scrape {
  constructor(private ctx: BaseAudioContext, private output: GainNode, private noise: AudioBuffer) {}

  start(): ContinuousCue {
    const ctx = this.ctx;
    const source = ctx.createBufferSource();
    source.buffer = this.noise;
    source.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.value = 930;
    filter.Q.value = 1.8;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    source.connect(filter).connect(gain).connect(this.output);
    source.start();
    let stopped = false;
    return {
      setIntensity(value) {
        if (stopped) return;
        const level = Math.max(0, Math.min(1, value));
        gain.gain.setTargetAtTime(level * .115, ctx.currentTime, .02);
        source.playbackRate.setTargetAtTime(0.55 + level * 0.7, ctx.currentTime, .045);
        filter.frequency.setTargetAtTime(730 + level * 650, ctx.currentTime, .04);
      },
      stop() {
        if (stopped) return;
        stopped = true;
        gain.gain.setTargetAtTime(0, ctx.currentTime, .012);
        source.stop(ctx.currentTime + .075);
      },
    };
  }
}
