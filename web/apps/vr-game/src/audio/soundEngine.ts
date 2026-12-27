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
  private lastHoverTime = 0;
  private lastChargeBucket = -1;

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

  /** Crisp tactile click for SpatialPanel UI interactions (carved stone/brass latch feel). */
  playUiClick(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(620, now);
    osc.frequency.exponentialRampToValueAtTime(340, now + 0.045);
    env.gain.setValueAtTime(0.14, now);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);
    osc.connect(env);
    env.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.06);
  }

  /** Whisper-soft wooden/brass hover tick when entering a button or floor handle. */
  playUiHover(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    if (now - this.lastHoverTime < 0.055) return;
    this.lastHoverTime = now;
    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(880, now);
    osc.frequency.exponentialRampToValueAtTime(640, now + 0.022);
    env.gain.setValueAtTime(0.035, now);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.026);
    osc.connect(env);
    env.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.03);
  }

  /** Subtle warm brass-stone detent click when a handle magnetically snaps or a tile resizes. */
  playHandleSnap(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    for (const [freq, amp] of [
      [390, 0.11],
      [780, 0.05],
    ] as const) {
      const osc = this.ctx.createOscillator();
      const env = this.ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, now);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.78, now + 0.05);
      env.gain.setValueAtTime(amp, now);
      env.gain.exponentialRampToValueAtTime(0.0001, now + 0.06);
      osc.connect(env);
      env.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.065);
    }
  }

  /** Subtle two-note brass chime confirming the hidden Dev Drawer toggle. */
  playDebugToggle(enabled: boolean): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const notes = enabled ? [440, 660] : [587, 392];
    notes.forEach((freq, idx) => {
      const t = now + idx * 0.065;
      const osc = this.ctx!.createOscillator();
      const env = this.ctx!.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, t);
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(0.09, t + 0.01);
      env.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
      osc.connect(env);
      env.connect(this.masterGain!);
      osc.start(t);
      osc.stop(t + 0.15);
    });
  }

  /** Gentle rising resonant tick as the Brass Lift Seal charges up (0..1). */
  updateChargeCue(progress: number): void {
    if (progress <= 0.02) {
      this.lastChargeBucket = -1;
      return;
    }
    const bucket = Math.min(4, Math.floor(progress * 5));
    if (bucket <= this.lastChargeBucket) return;
    this.lastChargeBucket = bucket;
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();
    osc.type = "sine";
    const freq = 280 + bucket * 55;
    osc.frequency.setValueAtTime(freq, now);
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(0.06, now + 0.015);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
    osc.connect(env);
    env.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.2);
  }

  /** Deep mechanical winch rumble (slow start, steady middle, soft stop) + arrival brass chime. */
  playElevatorDescent(durationSec = 5.4): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;

    // Gate latch clack at t = 0.55s
    const tLatch = now + Math.min(0.6, durationSec * 0.11);
    const lOsc = this.ctx.createOscillator();
    const lEnv = this.ctx.createGain();
    lOsc.type = "triangle";
    lOsc.frequency.setValueAtTime(240, tLatch);
    lOsc.frequency.exponentialRampToValueAtTime(110, tLatch + 0.09);
    lEnv.gain.setValueAtTime(0.001, tLatch);
    lEnv.gain.linearRampToValueAtTime(0.18, tLatch + 0.01);
    lEnv.gain.exponentialRampToValueAtTime(0.001, tLatch + 0.11);
    lOsc.connect(lEnv);
    lEnv.connect(this.masterGain);
    lOsc.start(tLatch);
    lOsc.stop(tLatch + 0.13);

    // Low mechanical winch rumble following the slow-in / slow-out shaft velocity curve
    const tStart = now + durationSec * 0.1;
    const tEnd = now + durationSec * 0.88;
    const osc = this.ctx.createOscillator();
    const lfo = this.ctx.createOscillator();
    const lfoGain = this.ctx.createGain();
    const env = this.ctx.createGain();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(34, tStart);
    osc.frequency.linearRampToValueAtTime(52, now + durationSec * 0.48);
    osc.frequency.linearRampToValueAtTime(30, tEnd);

    lfo.frequency.value = 6.5;
    lfoGain.gain.value = 5;
    lfo.connect(lfoGain);
    lfoGain.connect(osc.frequency);

    const lowpass = this.ctx.createBiquadFilter();
    lowpass.type = "lowpass";
    lowpass.frequency.value = 145;

    env.gain.setValueAtTime(0.001, tStart);
    env.gain.linearRampToValueAtTime(0.24, now + durationSec * 0.35);
    env.gain.setValueAtTime(0.24, now + durationSec * 0.65);
    env.gain.exponentialRampToValueAtTime(0.001, tEnd);

    osc.connect(lowpass);
    lowpass.connect(env);
    env.connect(this.masterGain);
    osc.start(tStart);
    lfo.start(tStart);
    osc.stop(tEnd + 0.06);
    lfo.stop(tEnd + 0.06);

    // Warm arrival brass bell chime right as the iron gates open into the Start Chamber
    const tBell = now + durationSec * 0.86;
    for (const freq of [330, 660, 995]) {
      const bOsc = this.ctx.createOscillator();
      const bEnv = this.ctx.createGain();
      bOsc.type = "sine";
      bOsc.frequency.value = freq;
      bEnv.gain.setValueAtTime(0.0001, tBell);
      bEnv.gain.linearRampToValueAtTime(0.11, tBell + 0.015);
      bEnv.gain.exponentialRampToValueAtTime(0.0001, tBell + 1.15);
      bOsc.connect(bEnv);
      bEnv.connect(this.masterGain);
      bOsc.start(tBell);
      bOsc.stop(tBell + 1.2);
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
