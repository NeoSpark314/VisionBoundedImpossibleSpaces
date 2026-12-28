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
  private lastChainClankTime = 0;
  private lastBoneTime = 0;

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

  /** Satisfying heavy mechanical brass button press detent (used on Lift Pedestal & future switches). */
  playPedestalPress(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    for (const [freq, endFreq, dur, amp] of [
      [210, 92, 0.14, 0.28],
      [680, 420, 0.08, 0.14],
    ] as const) {
      const osc = this.ctx.createOscillator();
      const env = this.ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, now);
      osc.frequency.exponentialRampToValueAtTime(endFreq, now + dur);
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(amp, now + 0.008);
      env.gain.exponentialRampToValueAtTime(0.0001, now + dur + 0.02);
      osc.connect(env);
      env.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + dur + 0.03);
    }
  }

  /**
   * Deep mechanical winch choreography matching the slow-breakaway 7.6 s descent:
   * - Gate latch clack -> slow accelerating gear ratchet ticks -> steady deep winch rumble
   *   -> heavy iron brake -> warm arrival brass bell chime.
   */
  playElevatorDescent(durationSec = 7.6): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;

    // 1. Iron gate latch clack at t = 0.11 * dur
    const tLatch = now + durationSec * 0.11;
    const lOsc = this.ctx.createOscillator();
    const lEnv = this.ctx.createGain();
    lOsc.type = "triangle";
    lOsc.frequency.setValueAtTime(220, tLatch);
    lOsc.frequency.exponentialRampToValueAtTime(88, tLatch + 0.12);
    lEnv.gain.setValueAtTime(0.001, tLatch);
    lEnv.gain.linearRampToValueAtTime(0.24, tLatch + 0.01);
    lEnv.gain.exponentialRampToValueAtTime(0.001, tLatch + 0.15);
    lOsc.connect(lEnv);
    lEnv.connect(this.masterGain);
    lOsc.start(tLatch);
    lOsc.stop(tLatch + 0.17);

    // 2. Rhythmic mechanical winch ratchet ticks accelerating during slow breakaway (t = 0.14..0.52)
    const tickTimes = [0.14, 0.21, 0.27, 0.32, 0.365, 0.405, 0.44, 0.47, 0.5, 0.53, 0.56];
    for (const frac of tickTimes) {
      const tt = now + durationSec * frac;
      const tOsc = this.ctx.createOscillator();
      const tEnv = this.ctx.createGain();
      tOsc.type = "triangle";
      tOsc.frequency.setValueAtTime(165, tt);
      tOsc.frequency.exponentialRampToValueAtTime(72, tt + 0.045);
      tEnv.gain.setValueAtTime(0.0001, tt);
      tEnv.gain.linearRampToValueAtTime(0.11, tt + 0.004);
      tEnv.gain.exponentialRampToValueAtTime(0.0001, tt + 0.05);
      tOsc.connect(tEnv);
      tEnv.connect(this.masterGain);
      tOsc.start(tt);
      tOsc.stop(tt + 0.06);
    }

    // 3. Low mechanical winch rumble following the deliberate slow-start velocity curve
    const tStart = now + durationSec * 0.13;
    const tEnd = now + durationSec * 0.88;
    const osc = this.ctx.createOscillator();
    const lfo = this.ctx.createOscillator();
    const lfoGain = this.ctx.createGain();
    const env = this.ctx.createGain();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(28, tStart);
    osc.frequency.linearRampToValueAtTime(36, now + durationSec * 0.36);
    osc.frequency.linearRampToValueAtTime(56, now + durationSec * 0.62);
    osc.frequency.linearRampToValueAtTime(26, tEnd);

    lfo.frequency.setValueAtTime(3.2, tStart);
    lfo.frequency.linearRampToValueAtTime(8.5, now + durationSec * 0.58);
    lfo.frequency.linearRampToValueAtTime(2.8, tEnd);
    lfoGain.gain.value = 4.5;
    lfo.connect(lfoGain);
    lfoGain.connect(osc.frequency);

    const lowpass = this.ctx.createBiquadFilter();
    lowpass.type = "lowpass";
    lowpass.frequency.value = 140;

    env.gain.setValueAtTime(0.001, tStart);
    env.gain.linearRampToValueAtTime(0.14, now + durationSec * 0.30);
    env.gain.linearRampToValueAtTime(0.26, now + durationSec * 0.55);
    env.gain.setValueAtTime(0.24, now + durationSec * 0.72);
    env.gain.exponentialRampToValueAtTime(0.001, tEnd);

    osc.connect(lowpass);
    lowpass.connect(env);
    env.connect(this.masterGain);
    osc.start(tStart);
    lfo.start(tStart);
    osc.stop(tEnd + 0.06);
    lfo.stop(tEnd + 0.06);

    // 4. Warm arrival brass bell chime right as the iron gates open into the Start Chamber
    const tBell = now + durationSec * 0.87;
    for (const freq of [330, 660, 995]) {
      const bOsc = this.ctx.createOscillator();
      const bEnv = this.ctx.createGain();
      bOsc.type = "sine";
      bOsc.frequency.value = freq;
      bEnv.gain.setValueAtTime(0.0001, tBell);
      bEnv.gain.linearRampToValueAtTime(0.12, tBell + 0.015);
      bEnv.gain.exponentialRampToValueAtTime(0.0001, tBell + 1.25);
      bOsc.connect(bEnv);
      bEnv.connect(this.masterGain);
      bOsc.start(tBell);
      bOsc.stop(tBell + 1.3);
    }
  }

  /**
   * Dungeons-of-Eternity-style rising-pitch antique gold coin chime ("pling-pling-pling!").
   * `streakIndex` climbs a bright pentatonic scale across staggered force-pull arrivals.
   */
  playCoinPling(streakIndex = 0): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    // D6 major pentatonic climb: D6, E6, F#6, A6, B6, D7, E7, F#7
    const scale = [1174.66, 1318.51, 1479.98, 1760.0, 1975.53, 2349.32, 2637.02, 2959.96];
    const base = scale[Math.min(scale.length - 1, Math.max(0, streakIndex))]!;
    const shimmer = [1, 2.01, 3.04];

    for (let i = 0; i < shimmer.length; i++) {
      const osc = this.ctx.createOscillator();
      const env = this.ctx.createGain();
      osc.type = i === 0 ? "sine" : "triangle";
      osc.frequency.setValueAtTime(base * shimmer[i]!, now);
      const amp = i === 0 ? 0.22 : i === 1 ? 0.1 : 0.045;
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(amp, now + 0.003);
      env.gain.exponentialRampToValueAtTime(0.0001, now + (i === 0 ? 0.24 : 0.11));
      osc.connect(env);
      env.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.26);
    }
  }

  /** Crisp terracotta pottery smash + staggered ceramic shard clinks. */
  playCeramicShatter(intensity = 0.8): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const gain = Math.min(1, Math.max(0.25, intensity));

    // Initial dry clay crack noise burst
    const bufLen = Math.floor(this.ctx.sampleRate * 0.11);
    const noiseBuf = this.ctx.createBuffer(1, bufLen, this.ctx.sampleRate);
    const ch = noiseBuf.getChannelData(0);
    for (let i = 0; i < bufLen; i++) {
      ch[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufLen * 0.28));
    }
    const noise = this.ctx.createBufferSource();
    noise.buffer = noiseBuf;
    const bp = this.ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = 1450;
    bp.Q.value = 0.9;
    const nGain = this.ctx.createGain();
    nGain.gain.value = gain * 0.6;
    noise.connect(bp);
    bp.connect(nGain);
    nGain.connect(this.masterGain);
    noise.start(now);

    // 4 staggered ceramic shard clinks
    const shardFreqs = [1680, 2340, 2980, 1920];
    for (let i = 0; i < shardFreqs.length; i++) {
      const t = now + i * 0.024 + Math.random() * 0.015;
      const osc = this.ctx.createOscillator();
      const env = this.ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(shardFreqs[i]! * (0.94 + Math.random() * 0.12), t);
      osc.frequency.exponentialRampToValueAtTime(shardFreqs[i]! * 0.82, t + 0.06);
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(gain * 0.14, t + 0.003);
      env.gain.exponentialRampToValueAtTime(0.0001, t + 0.065);
      osc.connect(env);
      env.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.075);
    }
  }

  /** Bright glass vial pop + sparkling tinkle + soft potion mist hiss. */
  playGlassPop(intensity = 0.8): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const gain = Math.min(1, Math.max(0.25, intensity));

    // Crisp pop transient
    const pop = this.ctx.createOscillator();
    const popEnv = this.ctx.createGain();
    pop.type = "sine";
    pop.frequency.setValueAtTime(520, now);
    pop.frequency.exponentialRampToValueAtTime(140, now + 0.045);
    popEnv.gain.setValueAtTime(gain * 0.34, now);
    popEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.05);
    pop.connect(popEnv);
    popEnv.connect(this.masterGain);
    pop.start(now);
    pop.stop(now + 0.06);

    // Sparkling crystalline shards
    const glassFreqs = [3420, 4680, 5890, 4120];
    for (let i = 0; i < glassFreqs.length; i++) {
      const t = now + i * 0.018;
      const osc = this.ctx.createOscillator();
      const env = this.ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = glassFreqs[i]! * (0.95 + Math.random() * 0.1);
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(gain * 0.1, t + 0.002);
      env.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
      osc.connect(env);
      env.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.1);
    }
  }

  /** Hollow bone/skull knock on stone flagstones. */
  playBoneClatter(intensity = 0.6): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    if (now - this.lastBoneTime < 0.075) return;
    this.lastBoneTime = now;

    const gain = Math.min(0.85, Math.max(0.1, intensity));
    for (const freq of [640, 1080]) {
      const osc = this.ctx.createOscillator();
      const env = this.ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq * (0.94 + Math.random() * 0.12), now);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.72, now + 0.055);
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(gain * 0.18, now + 0.003);
      env.gain.exponentialRampToValueAtTime(0.0001, now + 0.065);
      osc.connect(env);
      env.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.075);
    }
  }

  /** Short inharmonic transients, with optional pan and delayed secondary impacts. */
  private voices: number[] = [];
  playContact(kind: "stone" | "hollow" | "wood" | "iron" | "ceramic" | "glass" | "coin" | "scrape",
              strength: number, pan = 0, delay = 0) {
    const ctx = this.ctx;
    if (!ctx || !this.masterGain) return;
    this.voices = this.voices.filter(end => end > ctx.currentTime);
    if (this.voices.length >= 12) return;
    const [base, ratio, decay] = {
      stone: [118, 3.78, .074], hollow: [153, 1.65, .21], wood: [223, 2.71, .105],
      iron: [487, 2.43, .18], ceramic: [740, 1.73, .135], glass: [1620, 1.57, .19],
      coin: [2150, 1.46, .079], scrape: [290, 3.1, .14],
    }[kind] as [number, number, number];
    const start = ctx.currentTime + delay;
    this.voices.push(start + decay);
    const stereo = ctx.createStereoPanner();
    stereo.pan.value = Math.max(-1, Math.min(1, pan));
    stereo.connect(this.masterGain);
    const pitch = .93 + Math.random() * .14;
    for (const [i, hz] of [base, base * ratio, base * 4.17].entries()) {
      const o = ctx.createOscillator(), gain = ctx.createGain();
      o.type = i === 1 ? "triangle" : "sine";
      o.frequency.value = hz * pitch;
      const duration = decay * (1 - i * .24);
      gain.gain.setValueAtTime(.0001, start);
      gain.gain.linearRampToValueAtTime(Math.max(.0002, .22 * strength / (1 + i)), start + .002);
      gain.gain.exponentialRampToValueAtTime(.0001, start + duration);
      o.connect(gain).connect(stereo);
      o.start(start);
      o.stop(start + duration);
    }
    const noise = ctx.createBuffer(1, Math.floor(ctx.sampleRate * (kind === "scrape" ? .13 : .018)), ctx.sampleRate);
    const samples = noise.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = (Math.random() - .5) * (1 - i / samples.length);
    const source = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), env = ctx.createGain();
    source.buffer = noise;
    filter.type = "bandpass";
    filter.frequency.value = Math.min(6200, base * 5);
    env.gain.value = strength * .7;
    source.connect(filter).connect(env).connect(stereo);
    source.start(start);
  }

  /** Forged iron hanging chain clank when brushed by hand/lantern or whipped. */
  playChainClank(intensity = 0.5): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    if (now - this.lastChainClankTime < 0.11) return;
    this.lastChainClankTime = now;

    const gain = Math.min(0.75, Math.max(0.08, intensity));
    const partials = [390, 860, 1620, 2410];
    for (let i = 0; i < partials.length; i++) {
      const osc = this.ctx.createOscillator();
      const env = this.ctx.createGain();
      osc.type = i % 2 === 0 ? "triangle" : "sine";
      const jitter = 0.94 + Math.random() * 0.12;
      osc.frequency.setValueAtTime(partials[i]! * jitter, now);
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime((gain * 0.14) / (i + 1), now + 0.004);
      env.gain.exponentialRampToValueAtTime(0.0001, now + 0.11 + 0.05 / (i + 1));
      osc.connect(env);
      env.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.18);
    }
  }

  /** Subtle tactile pop when grabbing or releasing a physical prop. */
  playGrabPop(isGrab: boolean): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(isGrab ? 240 : 340, now);
    osc.frequency.exponentialRampToValueAtTime(isGrab ? 410 : 210, now + 0.045);
    env.gain.setValueAtTime(0.09, now);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.05);
    osc.connect(env);
    env.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.055);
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
