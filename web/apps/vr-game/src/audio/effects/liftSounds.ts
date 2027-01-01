import type { AudioMixer } from "../mixer.js";

export class LiftSounds {
  private readonly ctx: BaseAudioContext;

  constructor(private readonly mixer: AudioMixer) {
    this.ctx = mixer.ctx;
  }

  /** Satisfying heavy mechanical brass button press detent (used on Lift Pedestal & future switches). */
  playPedestalPress(): void {
    const now = this.ctx.currentTime;
    const output = this.mixer.roomOutput();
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
      env.connect(output);
      osc.start(now);
      this.mixer.stop(osc, output, now + dur + 0.03);
    }
  }

  /** Twelve metres of oak give way far out in the cistern: one dull jerk, a long falling groan and water behind it. */
  playGreatWheel(): void {
    const { ctx, mixer } = this, now = ctx.currentTime + 0.35, output = mixer.roomOutput();
    const swell = (gain: AudioParam, at: number, rise: number, level: number, hold: number, fall: number) => {
      gain.setValueAtTime(0, at);
      gain.linearRampToValueAtTime(level, at + rise);
      gain.setValueAtTime(level, at + rise + hold);
      gain.linearRampToValueAtTime(0, at + rise + hold + fall);
    };
    // Each groan is a stick-slip: a rough low tone that slides down while the axle turns.
    for (const [at, from, to, level, length] of [[0, 92, 50, 0.3, 0.5], [0.7, 74, 47, 0.24, 2.4], [2.9, 61, 52, 0.15, 2.6]] as const) {
      for (const detune of [1, 1.507]) {
        const osc = ctx.createOscillator(), low = ctx.createBiquadFilter(), env = ctx.createGain(), start = now + at;
        osc.type = "sawtooth";
        osc.frequency.setValueAtTime(from * detune, start);
        osc.frequency.exponentialRampToValueAtTime(to * detune, start + length);
        low.type = "lowpass";
        low.frequency.value = 240;
        swell(env.gain, start, length * 0.15, level / detune, length * 0.3, length * 0.55);
        osc.connect(low).connect(env).connect(output);
        osc.start(start);
        mixer.stop(osc, output, start + length + 0.05);
      }
    }
    const water = ctx.createBufferSource(), band = ctx.createBiquadFilter(), env = ctx.createGain();
    water.buffer = mixer.noiseBuffer;
    water.loop = true;
    band.type = "bandpass";
    band.frequency.value = 420;
    band.Q.value = 0.7;
    swell(env.gain, now + 1.2, 2.2, 0.07, 1.2, 3);
    water.connect(band).connect(env).connect(output);
    water.start(now + 1.2);
    mixer.stop(water, output, now + 7.7);
  }

  /**
   * Deep mechanical winch choreography matching the slow-breakaway 7.6 s descent:
   * - Brake latch clack -> slow accelerating gear ratchet ticks -> steady deep winch rumble
   *   -> heavy iron brake -> warm arrival brass bell chime.
   */
  playElevatorDescent(durationSec = 7.6): void {
    const now = this.ctx.currentTime;
    const output = this.mixer.roomOutput();

    // 1. Brake latch clack at t = 0.11 * dur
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
    lEnv.connect(output);
    lOsc.start(tLatch);
    this.mixer.stop(lOsc, output, tLatch + 0.17);

    // 2. Rhythmic mechanical winch ratchet ticks accelerating during slow breakaway (t = 0.14..0.52)
    const tickTimes = [0.14, 0.21, 0.27, 0.32, 0.365, 0.405, 0.44, 0.47, 0.5, 0.53, 0.56];
    for (const frac of tickTimes) {
      this.mixer.later(now + durationSec * frac, tt => {
        this.mixer.playNoiseBurst(output, tt, 0.034, 1270 + frac * 920, 1.4, 0.19);
        const tOsc = this.ctx.createOscillator();
        const tEnv = this.ctx.createGain();
        tOsc.type = "triangle";
        tOsc.frequency.setValueAtTime(165, tt);
        tOsc.frequency.exponentialRampToValueAtTime(72, tt + 0.045);
        tEnv.gain.setValueAtTime(0.0001, tt);
        tEnv.gain.linearRampToValueAtTime(0.11, tt + 0.004);
        tEnv.gain.exponentialRampToValueAtTime(0.0001, tt + 0.05);
        tOsc.connect(tEnv);
        tEnv.connect(output);
        tOsc.start(tt);
        this.mixer.stop(tOsc, output, tt + 0.06);
      });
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
    env.gain.linearRampToValueAtTime(0.19, now + durationSec * 0.55);
    env.gain.setValueAtTime(0.17, now + durationSec * 0.72);
    env.gain.exponentialRampToValueAtTime(0.001, tEnd);

    osc.connect(lowpass);
    lowpass.connect(env);
    env.connect(output);
    osc.start(tStart);
    lfo.start(tStart);
    this.mixer.stop(osc, output, tEnd + 0.06);
    this.mixer.stop(lfo, output, tEnd + 0.06);

  }

  // Trigger from the visual landing, even when GPU preparation delayed the ride.
  playLiftArrival(): void {
    this.playPedestalPress();
    const tBell = this.ctx.currentTime + .075;
    const output = this.mixer.roomOutput();
    for (const freq of [330, 663, 995, 1574]) {
      const bOsc = this.ctx.createOscillator();
      const bEnv = this.ctx.createGain();
      bOsc.type = "sine";
      bOsc.frequency.value = freq;
      bEnv.gain.setValueAtTime(0.0001, tBell);
      bEnv.gain.linearRampToValueAtTime(0.068 * Math.sqrt(330 / freq), tBell + 0.006);
      bEnv.gain.exponentialRampToValueAtTime(0.0001, tBell + 1.25);
      bOsc.connect(bEnv);
      bEnv.connect(output);
      bOsc.start(tBell);
      this.mixer.stop(bOsc, output, tBell + 1.3);
    }
  }
}
