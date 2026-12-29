/** A continuous stone rub. The source buffer is shared, each gesture owns its envelope. */
export interface ContinuousCue {
  setIntensity(value: number): void;
  stop(): void;
}

export class Scrape {
  private readonly noise: AudioBuffer;

  constructor(private ctx: AudioContext, private output: GainNode) {
    this.noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const samples = this.noise.getChannelData(0);
    for (let i=0; i<samples.length; i++) samples[i] = Math.random()*2 - 1;
  }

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
        gain.gain.setTargetAtTime(level * .052, ctx.currentTime, .02);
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
