/**
 * Procedural Web Audio synthesizer for Impossible Descent.
 * Zero external audio assets needed: generates realistic metallic lantern clanks
 * scaled by Rapier collision impulse, elevator descent rumble + mechanical chime,
 * subtle subterranean drone, and clean spatial UI clicks.
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private ambientGain: GainNode | null = null;
  private lastClankTime = 0;

  /** Must be called from a user gesture (click / VR trigger) to unlock Web Audio. */
  unlock(): void {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.6;
      this.masterGain.connect(this.ctx.destination);
      this.startAmbientDrone();
    }
    if (this.ctx.state === "suspended") {
      void this.ctx.resume();
    }
  }

  /** Set subtle subterranean ambience intensity (0 in passthrough lobby, ~0.07 in dungeon). */
  setDungeonAmbience(level: number): void {
    if (!this.ctx || !this.ambientGain) return;
    this.ambientGain.gain.setTargetAtTime(Math.max(0, Math.min(0.15, level)), this.ctx.currentTime, 0.35);
  }

  /** Metallic brass lantern vs. stone wall clank scaled by normalized impact speed (0..1). */
  playLanternClank(intensity: number): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    if (now - this.lastClankTime < 0.09) return; // debounce rapid micro-contacts
    this.lastClankTime = now;

    const gain = Math.min(0.85, Math.max(0.08, intensity));
    // Inharmonic brass bell partials + short stone thud noise burst
    const partials = [520, 1140, 1890, 2670];
    for (let i = 0; i < partials.length; i++) {
      const osc = this.ctx.createOscillator();
      const env = this.ctx.createGain();
      osc.type = i === 0 ? "triangle" : "sine";
      const jitter = 0.96 + Math.random() * 0.08;
      osc.frequency.setValueAtTime(partials[i]! * jitter, now);
      osc.frequency.exponentialRampToValueAtTime(partials[i]! * jitter * 0.92, now + 0.18);

      const amp = (gain * 0.24) / (i + 1);
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(amp, now + 0.004);
      env.gain.exponentialRampToValueAtTime(0.0001, now + 0.12 + 0.08 / (i + 1));

      osc.connect(env);
      env.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.28);
    }

    // Short filtered stone knock
    const bufLen = Math.floor(this.ctx.sampleRate * 0.045);
    const noiseBuf = this.ctx.createBuffer(1, bufLen, this.ctx.sampleRate);
    const ch = noiseBuf.getChannelData(0);
    for (let i = 0; i < bufLen; i++) {
      ch[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufLen * 0.25));
    }
    const noise = this.ctx.createBufferSource();
    noise.buffer = noiseBuf;
    const filter = this.ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.value = 420;
    filter.Q.value = 1.4;
    const nGain = this.ctx.createGain();
    nGain.gain.value = gain * 0.45;
    noise.connect(filter);
    filter.connect(nGain);
    nGain.connect(this.masterGain);
    noise.start(now);
  }

  /** Crisp subtle click for SpatialPanel UI interactions. */
  playUiClick(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(760, now);
    osc.frequency.exponentialRampToValueAtTime(420, now + 0.04);
    env.gain.setValueAtTime(0.14, now);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.045);
    osc.connect(env);
    env.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.05);
  }

  /** Deep mechanical rumble + arrival chime for the elevator descent sequence. */
  playElevatorDescent(durationSec = 3.2): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;

    // Low mechanical motor rumble
    const osc = this.ctx.createOscillator();
    const lfo = this.ctx.createOscillator();
    const lfoGain = this.ctx.createGain();
    const env = this.ctx.createGain();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(52, now);
    osc.frequency.linearRampToValueAtTime(38, now + durationSec);

    lfo.frequency.value = 7;
    lfoGain.gain.value = 6;
    lfo.connect(lfoGain);
    lfoGain.connect(osc.frequency);

    const lowpass = this.ctx.createBiquadFilter();
    lowpass.type = "lowpass";
    lowpass.frequency.value = 150;

    env.gain.setValueAtTime(0.001, now);
    env.gain.linearRampToValueAtTime(0.28, now + 0.4);
    env.gain.setValueAtTime(0.24, now + durationSec - 0.5);
    env.gain.exponentialRampToValueAtTime(0.001, now + durationSec);

    osc.connect(lowpass);
    lowpass.connect(env);
    env.connect(this.masterGain);
    osc.start(now);
    lfo.start(now);
    osc.stop(now + durationSec + 0.05);
    lfo.stop(now + durationSec + 0.05);

    // Arrival brass bell chime at the end of descent
    const tBell = now + durationSec - 0.15;
    for (const freq of [330, 660, 995]) {
      const bOsc = this.ctx.createOscillator();
      const bEnv = this.ctx.createGain();
      bOsc.type = "sine";
      bOsc.frequency.value = freq;
      bEnv.gain.setValueAtTime(0.0001, tBell);
      bEnv.gain.linearRampToValueAtTime(0.11, tBell + 0.015);
      bEnv.gain.exponentialRampToValueAtTime(0.0001, tBell + 1.1);
      bOsc.connect(bEnv);
      bEnv.connect(this.masterGain);
      bOsc.start(tBell);
      bOsc.stop(tBell + 1.15);
    }
  }

  private startAmbientDrone(): void {
    if (!this.ctx || !this.masterGain) return;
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
