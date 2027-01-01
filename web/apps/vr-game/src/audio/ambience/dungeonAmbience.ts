import type { AudioMixer, SoundVec3 } from "../mixer.js";

export class DungeonAmbience {
  private ambientGain!: GainNode;
  private waterGain!: GainNode;
  private waterPanner: StereoPannerNode | null = null;
  private waterFilter!: BiquadFilterNode;
  private vistaGain!: GainNode;
  private vistaPanner: StereoPannerNode | null = null;
  private vistaFilter!: BiquadFilterNode;
  private waterLevel = 0;
  private waterPan = 0;
  private vistaLevel = 0;
  private vistaPan = 0;
  private lastDripTime = -Infinity;

  constructor(
    private ctx: BaseAudioContext,
    private masterGain: GainNode,
    private mixer: AudioMixer
  ) {
    // Build the continuous graph at unlock, never on a tile boundary.
    this.startAmbientDrone();
    this.startWaterStream();
    this.startVistaDraft();
  }

  /** Set subtle subterranean ambience intensity (0 in passthrough lobby, ~0.07 in dungeon). */
  setDungeonAmbience(level: number): void {
    this.ambientGain.gain.setTargetAtTime(Math.max(0, Math.min(0.15, level)), this.ctx.currentTime, 0.35);
    if (level <= 0.001) {
      this.setWaterProximity(null);
      this.setVistaProximity(0, null);
    }
  }

  /** Smooth motion on the audio thread. Avoid writing identical automation every XR frame. */
  setWaterProximity(pos: SoundVec3 | null): void {
    const sp = pos && this.mixer.spatialize(pos);
    const distanceGain = sp?.distGain ?? 0;
    const pan = sp?.pan ?? 0;
    const t = this.ctx.currentTime;
    if (Math.abs(distanceGain - this.waterLevel) > 0.003 || (!pos && this.waterLevel)) {
      this.waterLevel = distanceGain;
      this.waterGain.gain.setTargetAtTime(0.18 * distanceGain ** 2, t, pos ? 0.18 : 0.25);
      this.waterFilter.frequency.setTargetAtTime(480 + distanceGain * 1250, t, 0.2);
    }
    if (Math.abs(pan - this.waterPan) > 0.01) {
      this.waterPan = pan;
      this.waterPanner?.pan.setTargetAtTime(pan * 0.85, t, 0.08);
    }
  }

  setVistaProximity(proximity: number, pos: SoundVec3 | null): void {
    const p = proximity > 0.01 ? Math.min(1, proximity) : 0;
    const t = this.ctx.currentTime;
    if (Math.abs(p - this.vistaLevel) > 0.003 || (!p && this.vistaLevel)) {
      this.vistaLevel = p;
      this.vistaGain.gain.setTargetAtTime(0.12 * p * p, t, 0.28);
      this.vistaFilter.frequency.setTargetAtTime(210 + p * 310, t, 0.3);
    }
    const pan = p && pos ? this.mixer.spatialize(pos).pan : 0;
    if (Math.abs(pan - this.vistaPan) > 0.01) {
      this.vistaPan = pan;
      this.vistaPanner?.pan.setTargetAtTime(pan * 0.75, t, 0.12);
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

    const sp = this.mixer.spatialize(pos);
    const amp = (intoWater ? 0.15 : 0.115) * sp.distGain;
    if (amp < 0.004) return;

    const bus = this.mixer.createVoiceBus(sp.pan, 0.78 * sp.reverbScale);
    // Stone has a sharp splash, a pool a softer onset and a longer rising bubble.
    this.mixer.playNoiseBurst(bus, t, intoWater ? 0.066 : 0.031, intoWater ? 1350 : 3600, 0.9, amp * (intoWater ? 1.5 : 2.8));
    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();
    osc.type = "sine";
    const baseHz = intoWater ? 560 + ((t * 397) % 190) : 880 + ((t * 521) % 240);
    osc.frequency.setValueAtTime(baseHz, t);
    osc.frequency.exponentialRampToValueAtTime(baseHz * (intoWater ? 2.45 : 1.95), t + (intoWater ? 0.048 : 0.022));

    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(amp * (intoWater ? 0.85 : 0.42), t + 0.003);
    env.gain.exponentialRampToValueAtTime(0.0001, t + 0.068);

    osc.connect(env);
    env.connect(bus);
    osc.start(t);
    osc.stop(t + 0.075);
  }

  private startWaterStream(): void {
    const src = this.ctx.createBufferSource();
    src.buffer = this.mixer.noiseBuffer;
    src.loop = true;

    const bp = this.ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = 920;
    bp.Q.value = 0.95;
    this.modulate(bp.frequency, 0.67, 270);
    this.modulate(src.playbackRate, 0.21, 0.085);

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

  private startVistaDraft(): void {
    const src = this.ctx.createBufferSource();
    src.buffer = this.mixer.noiseBuffer;
    src.loop = true;

    const hp = this.ctx.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = 95;
    this.modulate(hp.frequency, 0.12, 38);
    this.modulate(src.playbackRate, 0.073, 0.14);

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

  /** Slow independent drift keeps the short noise loops from pulsing in lockstep. */
  private modulate(param: AudioParam, rate: number, depth: number): void {
    const lfo = this.ctx.createOscillator();
    const scale = this.ctx.createGain();
    lfo.frequency.value = rate;
    scale.gain.value = depth;
    lfo.connect(scale).connect(param);
    lfo.start();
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

    // A restrained low fifth under two independent drafts moving through the stone.
    this.modulate(filter.frequency, 0.057, 32);
    this.modulate(osc2.frequency, 0.091, 0.42);
    const bed = this.ctx.createGain();
    bed.gain.value = 0.24;
    osc1.connect(filter);
    osc2.connect(filter);
    filter.connect(bed).connect(this.ambientGain);
    for (const side of [-1, 1]) {
      const wind = this.ctx.createBufferSource();
      wind.buffer = this.mixer.noiseBuffer;
      wind.loop = true;
      wind.playbackRate.value = side < 0 ? 0.63 : 0.82;
      const stone = this.ctx.createBiquadFilter();
      stone.type = "bandpass";
      stone.frequency.value = 315 + side * 68;
      stone.Q.value = 1.35;
      this.modulate(stone.frequency, side < 0 ? 0.083 : 0.131, 105);
      wind.connect(stone);
      if (typeof this.ctx.createStereoPanner === "function") {
        const pan = this.ctx.createStereoPanner();
        pan.pan.value = side * 0.72;
        stone.connect(pan).connect(this.ambientGain);
      } else {
        stone.connect(this.ambientGain);
      }
      wind.start(0, side < 0 ? 0 : 0.47);
    }
    this.ambientGain.connect(this.masterGain);
    osc1.start();
    osc2.start();
  }
}
