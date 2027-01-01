import type { AudioMixer, SoundVec3 } from "../mixer.js";

export class DungeonAmbience {
  private ambientGain: GainNode | null = null;
  private waterGain: GainNode | null = null;
  private waterPanner: StereoPannerNode | null = null;
  private waterFilter: BiquadFilterNode | null = null;
  private vistaGain: GainNode | null = null;
  private vistaPanner: StereoPannerNode | null = null;
  private vistaFilter: BiquadFilterNode | null = null;
  private lastDripTime = -Infinity;

  constructor(
    private ctx: AudioContext,
    private masterGain: GainNode,
    private mixer?: AudioMixer
  ) {
    this.startAmbientDrone();
  }

  /** Set subtle subterranean ambience intensity (0 in passthrough lobby, ~0.07 in dungeon). */
  setDungeonAmbience(level: number): void {
    if (!this.ambientGain) return;
    this.ambientGain.gain.setTargetAtTime(Math.max(0, Math.min(0.15, level)), this.ctx.currentTime, 0.35);
    if (level <= 0.001) {
      this.setWaterProximity(null);
      this.setVistaProximity(0, null);
    }
  }

  /**
   * Lazily starts and spatializes a subtle looping culvert water stream when an `iron_grate`
   * tile is mounted nearby (zero nodes created until first water tile is encountered).
   */
  setWaterProximity(nearestWaterPos: SoundVec3 | null): void {
    if (!nearestWaterPos) {
      if (this.waterGain) {
        this.waterGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.25);
      }
      return;
    }
    this.ensureWaterStream();
    if (!this.waterGain || !this.mixer) return;
    const sp = this.mixer.spatialize(nearestWaterPos);
    const level = Math.max(0, Math.min(0.085, 0.075 * sp.distGain * sp.distGain));
    const t = this.ctx.currentTime;
    this.waterGain.gain.setTargetAtTime(level, t, 0.18);
    if (this.waterPanner) {
      this.waterPanner.pan.setTargetAtTime(sp.pan, t, 0.12);
    }
    if (this.waterFilter) {
      this.waterFilter.frequency.setTargetAtTime(Math.min(1800, 480 + sp.distGain * 980), t, 0.2);
    }
  }

  /**
   * Subtle procedural subterranean chasm draft & distant hollow waterfall rumble
   * modulated by active vista portal proximity (`0..1`) and optional world-space direction.
   */
  setVistaProximity(proximity: number, nearestPortalPos: SoundVec3 | null): void {
    const p = Math.max(0, Math.min(1, proximity));
    if (p <= 0.01) {
      if (this.vistaGain) {
        this.vistaGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.32);
      }
      return;
    }
    this.ensureVistaDraft();
    if (!this.vistaGain || !this.mixer) return;
    const t = this.ctx.currentTime;
    const level = 0.048 * p * p;
    this.vistaGain.gain.setTargetAtTime(level, t, 0.28);
    if (this.vistaFilter) {
      this.vistaFilter.frequency.setTargetAtTime(210 + p * 310, t, 0.3);
    }
    if (this.vistaPanner && nearestPortalPos) {
      const sp = this.mixer.spatialize(nearestPortalPos);
      this.vistaPanner.pan.setTargetAtTime(sp.pan * 0.75, t, 0.16);
    } else if (this.vistaPanner) {
      this.vistaPanner.pan.setTargetAtTime(0, t, 0.16);
    }
  }

  /**
   * Short, lightweight procedural ceiling water-drop "plip" routed into the shared
   * stone-crypt reverb bus (1 sine bubble chirp, auto-stopped after 70 ms).
   */
  playWaterDrip(pos?: SoundVec3, intoWater = false): void {
    const t = this.ctx.currentTime;
    if (t - this.lastDripTime < 0.22) return;
    this.lastDripTime = t;
    if (!this.mixer) return;

    const sp = this.mixer.spatialize(pos);
    const amp = (intoWater ? 0.095 : 0.07) * sp.distGain;
    if (amp < 0.004) return;

    const bus = this.mixer.createVoiceBus(sp.pan, 0.44 * sp.reverbScale);
    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();
    osc.type = "sine";
    const baseHz = intoWater ? 560 + ((t * 397) % 190) : 880 + ((t * 521) % 240);
    osc.frequency.setValueAtTime(baseHz, t);
    osc.frequency.exponentialRampToValueAtTime(baseHz * (intoWater ? 2.45 : 1.95), t + 0.048);

    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(amp, t + 0.005);
    env.gain.exponentialRampToValueAtTime(0.0001, t + 0.068);

    osc.connect(env);
    env.connect(bus);
    osc.start(t);
    osc.stop(t + 0.075);
  }

  private ensureWaterStream(): void {
    if (this.waterGain || !this.mixer) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.mixer.noiseBuffer;
    src.loop = true;

    const bp = this.ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = 920;
    bp.Q.value = 0.75;

    const lp = this.ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 1400;
    this.waterFilter = lp;

    const gain = this.ctx.createGain();
    gain.gain.value = 0;
    this.waterGain = gain;

    src.connect(bp);
    bp.connect(lp);
    lp.connect(gain);

    if (typeof this.ctx.createStereoPanner === "function") {
      this.waterPanner = this.ctx.createStereoPanner();
      gain.connect(this.waterPanner);
      this.waterPanner.connect(this.masterGain);
    } else {
      gain.connect(this.masterGain);
    }
    src.start(this.ctx.currentTime);
  }

  private ensureVistaDraft(): void {
    if (this.vistaGain || !this.mixer) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.mixer.noiseBuffer;
    src.loop = true;

    const hp = this.ctx.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = 95;

    const lp = this.ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 380;
    lp.Q.value = 0.9;
    this.vistaFilter = lp;

    const gain = this.ctx.createGain();
    gain.gain.value = 0;
    this.vistaGain = gain;

    src.connect(hp);
    hp.connect(lp);
    lp.connect(gain);

    if (typeof this.ctx.createStereoPanner === "function") {
      this.vistaPanner = this.ctx.createStereoPanner();
      gain.connect(this.vistaPanner);
      this.vistaPanner.connect(this.masterGain);
    } else {
      gain.connect(this.masterGain);
    }
    src.start(this.ctx.currentTime);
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
