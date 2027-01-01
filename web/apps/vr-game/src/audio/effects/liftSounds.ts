import type { AudioMixer } from "../mixer.js";

export class LiftSounds {
  private readonly ctx: BaseAudioContext;

  constructor(private readonly mixer: AudioMixer, private readonly links: readonly AudioBuffer[]) {
    this.ctx = mixer.ctx;
  }

  playPedestalPress(): void {
    const now = this.ctx.currentTime;
    this.hit(this.mixer.impactBody, now, 1.65, 0.41);
    this.hit(this.links[2]!, now + 0.016, 1.72, 0.16);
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

  // The cage surrounds the rider. Reuse the gate's forged links at a lower pitch,
  // with independent timing so the hoist never consumes a gate's contact budget.
  private hit(buffer: AudioBuffer, at: number, rate: number, gain: number, pan = 0): void {
    const source = this.ctx.createBufferSource(), bus = this.mixer.createVoiceBus(pan, 0.86);
    source.buffer = buffer;
    source.playbackRate.value = rate;
    bus.gain.value = gain;
    source.connect(bus);
    source.start(at);
    this.mixer.stop(source, bus, at + buffer.duration / rate);
  }

  playElevatorDescent(durationSec = 7.6): void {
    const { ctx, mixer } = this, now = ctx.currentTime;
    const time = (fraction: number) => now + durationSec * fraction;
    this.hit(mixer.impactBody, time(0.11), 0.74, 0.79);
    this.hit(this.links[0]!, time(0.11) + 0.028, 0.81, 0.63, -0.23);

    // Take up the slack, gather speed, then coast into the brake.
    const teeth = [0.147, 0.232, 0.305, 0.363, 0.418, 0.46, 0.496, 0.533, 0.566, 0.603, 0.646, 0.702, 0.765];
    teeth.forEach((fraction, i) => {
      mixer.later(time(fraction), at => {
        const accent = i % 4 === 0;
        this.hit(this.links[1 + i % 3]!, at, 0.69 + 0.18 * Math.sin(i * 4.1),
          accent ? 0.37 : 0.19 + 0.07 * Math.cos(i * 2.5), 0.35 * Math.cos(i * 1.7));
        if (accent) this.hit(mixer.impactBody, at + 0.053, 0.85, 0.34);
      });
    });

    // A guide binds as the deck takes the load and again under braking.
    for (const fraction of [0.125, 0.723]) {
      const start = time(fraction), end = time(fraction + 0.13);
      const rub = ctx.createBufferSource(), rail = ctx.createBiquadFilter(), env = ctx.createGain();
      rub.buffer = mixer.noiseBuffer;
      rub.loop = true;
      rail.type = "bandpass";
      rail.Q.value = 24;
      rail.frequency.setValueAtTime(252, start);
      rail.frequency.linearRampToValueAtTime(168, start + (end - start) * 0.4);
      rail.frequency.linearRampToValueAtTime(127, end);
      env.gain.setValueAtTime(0, start);
      env.gain.linearRampToValueAtTime(2.2, start + 0.09);
      env.gain.linearRampToValueAtTime(0, end);
      const bus = mixer.roomOutput();
      rub.connect(rail).connect(env).connect(bus);
      rub.start(start, fraction);
      mixer.stop(rub, bus, end);
    }

    // Broadband shaft air and rough timber under load, both driven by the travel curve.
    for (const [from, peak, q, level, offset] of [
      [75, 118, 3.2, 1.65, 0], [175, 330, 12, 0.44, 0.52], [320, 920, 0.8, 0.21, 0.83],
    ] as const) {
      const wind = ctx.createBufferSource(), band = ctx.createBiquadFilter(), env = ctx.createGain();
      wind.buffer = mixer.noiseBuffer;
      wind.loop = true;
      wind.playbackRate.value = 0.74 + offset;
      band.type = "bandpass";
      band.Q.value = q;
      band.frequency.setValueAtTime(from, time(0.12));
      band.frequency.linearRampToValueAtTime(peak, time(0.54));
      band.frequency.linearRampToValueAtTime(from, time(0.85));
      env.gain.setValueAtTime(0, time(0.12));
      env.gain.linearRampToValueAtTime(level * 0.53, time(0.23));
      env.gain.linearRampToValueAtTime(level, time(0.55));
      env.gain.linearRampToValueAtTime(0, time(0.87));
      const bus = mixer.roomOutput();
      wind.connect(band).connect(env).connect(bus);
      wind.start(time(0.12), offset);
      mixer.stop(wind, bus, time(0.87));
    }
  }

  // Trigger from the visual landing, even when GPU preparation delayed the ride.
  playLiftArrival(): void {
    const now = this.ctx.currentTime;
    this.hit(this.mixer.impactBody, now, 0.66, 1.05);
    this.hit(this.links[0]!, now + 0.018, 0.72, 0.8);
    this.hit(this.links[2]!, now + 0.19, 0.91, 0.29, 0.32);
    this.hit(this.links[3]!, now + 0.39, 0.78, 0.13, -0.26);
    const tBell = now + 0.31;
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
