import type { AudioMixer, SoundVec3 } from "../mixer.js";

interface AmbientLoop {
  readonly gain: AudioParam;
  readonly cutoff: AudioParam;
  readonly pan?: AudioParam;
  level: number;
  direction: number;
}

export class DungeonAmbience {
  private readonly ctx: BaseAudioContext;
  private readonly ambientGain: GainNode;
  private readonly water: AmbientLoop;
  private readonly vista: AmbientLoop;
  private lastDripTime = -Infinity;
  private nextFall = Infinity;
  private level = 0;
  private fall = 0;

  constructor(private readonly mixer: AudioMixer, private readonly link: AudioBuffer) {
    // Build the continuous graph at unlock, never on a tile boundary.
    this.ctx = mixer.ctx;
    this.ambientGain = this.startAmbientDrone();
    this.water = this.startLoop("water");
    this.vista = this.startLoop("vista");
  }

  /** Set subtle subterranean ambience intensity (0 in passthrough lobby, ~0.07 in dungeon). */
  setDungeonAmbience(level: number): void {
    this.level = Math.max(0, Math.min(0.15, level));
    this.ambientGain.gain.cancelScheduledValues(this.ctx.currentTime);
    this.ambientGain.gain.setTargetAtTime(this.level, this.ctx.currentTime, 0.35);
    if (level <= 0.001) {
      this.nextFall = Infinity;
      this.setWaterProximity(null);
      this.setVistaProximity(0, null);
    } else if (this.nextFall === Infinity) {
      this.nextFall = this.ctx.currentTime + 5.2;
    }
  }

  /** Briefly clear the wind behind a heavy landing. Water, hands and other cues stay live. */
  afterDrop(weight: number): void {
    if (!this.level) return;
    const now = this.ctx.currentTime, gain = this.ambientGain.gain;
    gain.cancelScheduledValues(now);
    gain.setTargetAtTime(this.level * (1 - 0.52 * weight), now, 0.14);
    gain.setTargetAtTime(this.level, now + 1.55, 0.68);
    this.nextFall = Math.max(this.nextFall, now + 4);
  }

  /** Leave gaps between distant sounds. Only the listener tick can start a new one. */
  listen(head: SoundVec3): void {
    const now = this.ctx.currentTime;
    if (now < this.nextFall) return;
    const angle = ++this.fall * 2.4;
    this.nextFall = now + 12 + 4 * Math.sin(angle * 3);
    const range = 4.6 + 1.4 * Math.cos(angle);
    const pos = { x: head.x + range * Math.cos(angle), y: head.y + 2, z: head.z + range * Math.sin(angle) };
    // A distant drip into a puddle. A nearby pool already supplies its own droplets.
    if (this.fall % 3 === 2 && this.water.level < 0.1) {
      this.playWaterDrip(pos, true);
      return;
    }
    if (this.fall % 4 === 3) {
      // Muffle a distant settling link so it cannot be confused with a local pull.
      const source = this.ctx.createBufferSource(), stone = this.ctx.createBiquadFilter();
      source.buffer = this.link;
      source.playbackRate.value = 0.59 + 0.08 * Math.cos(angle);
      stone.type = "lowpass";
      stone.frequency.value = 680;
      const bus = this.mixer.atPosition(pos, 1);
      bus.gain.value *= this.level * 3.8;
      source.connect(stone).connect(bus);
      source.start(now);
      this.mixer.stop(source, bus, now + this.link.duration / source.playbackRate.value);
      return;
    }
    const sp = this.mixer.spatialize(pos);
    const bus = this.mixer.createVoiceBus(sp.pan, 1);
    const level = this.level * sp.distGain;
    const stone = 480 + 160 * Math.cos(angle);
    this.mixer.playNoiseBurst(bus, now, 0.68, stone, 1.8, level * 10);
    this.mixer.playNoiseBurst(bus, now + 0.11, 0.14, 1770, 2, level * 4);
    this.mixer.playNoiseBurst(bus, now + 0.32 + 0.1 * Math.sin(angle), 0.09, 1280, 2, level * 3);
  }

  setWaterProximity(pos: SoundVec3 | null): void {
    const sp = pos && this.mixer.spatialize(pos);
    this.updateLoop(this.water, sp?.distGain ?? 0, sp?.pan ?? 0);
  }

  setVistaProximity(proximity: number, pos: SoundVec3 | null): void {
    const level = proximity > 0.01 ? Math.min(1, proximity) : 0;
    const pan = level && pos ? this.mixer.spatialize(pos).pan : 0;
    this.updateLoop(this.vista, level, pan);
  }

  /** Smooth motion on the audio thread. Always reach silence, even after a tiny final step. */
  private updateLoop(loop: AmbientLoop, level: number, pan: number): void {
    const t = this.ctx.currentTime;
    const water = loop === this.water;
    if (Math.abs(level - loop.level) > 0.003 || (level === 0 && loop.level !== 0)) {
      loop.level = level;
      const gain = water ? 0.18 : 0.12;
      const fade = water ? (level ? 0.18 : 0.25) : 0.28;
      const cutoff = water ? 480 + level * 1250 : 210 + level * 310;
      loop.gain.setTargetAtTime(gain * level ** 2, t, fade);
      loop.cutoff.setTargetAtTime(cutoff, t, water ? 0.2 : 0.3);
    }
    if (Math.abs(pan - loop.direction) > 0.01) {
      loop.direction = pan;
      loop.pan?.setTargetAtTime(pan * (water ? 0.85 : 0.75), t, water ? 0.08 : 0.12);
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
    this.mixer.stop(osc, bus, t + 0.075);
  }

  private startLoop(kind: "water" | "vista"): AmbientLoop {
    const src = this.ctx.createBufferSource();
    src.buffer = this.mixer.noiseBuffer;
    src.loop = true;
    const tone = this.ctx.createBiquadFilter();
    const lowpass = this.ctx.createBiquadFilter();
    lowpass.type = "lowpass";
    if (kind === "water") {
      tone.type = "bandpass";
      tone.frequency.value = 920;
      tone.Q.value = 0.95;
      lowpass.frequency.value = 1400;
      this.modulate(tone.frequency, 0.67, 270);
      this.modulate(src.playbackRate, 0.21, 0.085);
    } else {
      tone.type = "highpass";
      tone.frequency.value = 95;
      lowpass.frequency.value = 380;
      lowpass.Q.value = 0.9;
      this.modulate(tone.frequency, 0.12, 38);
      this.modulate(src.playbackRate, 0.073, 0.14);
    }

    const gain = this.ctx.createGain();
    gain.gain.value = 0;
    const panner = this.ctx.createStereoPanner?.();
    src.connect(tone).connect(lowpass).connect(gain);
    gain.connect(panner ?? this.mixer.masterGain);
    panner?.connect(this.mixer.masterGain);
    src.start(this.ctx.currentTime);
    return { gain: gain.gain, cutoff: lowpass.frequency, pan: panner?.pan, level: 0, direction: 0 };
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

  private startAmbientDrone(): GainNode {
    const osc1 = this.ctx.createOscillator();
    const osc2 = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const ambientGain = this.ctx.createGain();

    osc1.type = "sine";
    osc1.frequency.value = 55;
    osc2.type = "triangle";
    osc2.frequency.value = 82.4;
    filter.type = "lowpass";
    filter.frequency.value = 120;
    ambientGain.gain.value = 0.0;

    // A restrained low fifth under two independent drafts moving through the stone.
    this.modulate(filter.frequency, 0.057, 32);
    this.modulate(osc2.frequency, 0.091, 0.42);
    const bed = this.ctx.createGain();
    bed.gain.value = 0.24;
    osc1.connect(filter);
    osc2.connect(filter);
    filter.connect(bed).connect(ambientGain);
    // Let the moving wind filters uncover distant upper fifths of the drone.
    // Both readers share the same loop. Their rates put the 264 Hz mode at E3 and A3.
    const sr = this.ctx.sampleRate, draft = this.ctx.createBuffer(1, sr * 1.5, sr);
    const air = draft.getChannelData(0), noise = this.mixer.noiseBuffer.getChannelData(0);
    for (let i = 0; i < air.length; i++) {
      const phase = 2 * Math.PI * i / air.length;
      air[i] = noise[i]! + 0.065 * Math.sin(396 * phase) + 0.035 * Math.sin(594 * phase);
    }
    // Slow independent lulls reveal the low fifth and the spaces between impacts.
    for (const side of [-1, 1]) {
      const wind = this.ctx.createBufferSource();
      wind.buffer = draft;
      wind.loop = true;
      wind.playbackRate.value = side < 0 ? 0.625 : 5 / 6;
      this.modulate(wind.playbackRate, side < 0 ? 0.037 : 0.051, 0.0025);
      const stone = this.ctx.createBiquadFilter();
      stone.type = "bandpass";
      stone.frequency.value = 315 + side * 68;
      stone.Q.value = 1.35;
      this.modulate(stone.frequency, side < 0 ? 0.083 : 0.131, 105);
      const draftGain = this.ctx.createGain();
      draftGain.gain.value = 0.64;
      this.modulate(draftGain.gain, side < 0 ? 0.048 : 0.069, 0.36);
      wind.connect(stone).connect(draftGain);
      if (typeof this.ctx.createStereoPanner === "function") {
        const pan = this.ctx.createStereoPanner();
        pan.pan.value = side * 0.72;
        draftGain.connect(pan).connect(ambientGain);
      } else {
        draftGain.connect(ambientGain);
      }
      wind.start(0, side < 0 ? 0 : 0.47);
    }
    ambientGain.connect(this.mixer.masterGain);
    osc1.start();
    osc2.start();
    return ambientGain;
  }
}
