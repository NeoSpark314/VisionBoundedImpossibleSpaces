export class DungeonAmbience {
  constructor(private ctx: AudioContext, private masterGain: GainNode) { this.startAmbientDrone(); }

  private ambientGain: GainNode | null = null;
  /** Set subtle subterranean ambience intensity (0 in passthrough lobby, ~0.07 in dungeon). */
  setDungeonAmbience(level: number): void {
    if (!this.ambientGain) return;
    this.ambientGain.gain.setTargetAtTime(Math.max(0, Math.min(0.15, level)), this.ctx.currentTime, 0.35);
  }

  private startAmbientDrone(): void {
    const osc1 = this.ctx.createOscillator();
    const osc2 = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    this.ambientGain = this.ctx.createGain();

    osc1.type = "sine";
    osc1.frequency.value = 55;
    osc2.type = "triangle";
    osc2.frequency.value = 82.4;
    filter.type = "lowpass";
    filter.frequency.value = 120;
    this.ambientGain.gain.value = 0.0;

    osc1.connect(filter);
    osc2.connect(filter);
    filter.connect(this.ambientGain);
    this.ambientGain.connect(this.masterGain);
    osc1.start();
    osc2.start();
  }
}
