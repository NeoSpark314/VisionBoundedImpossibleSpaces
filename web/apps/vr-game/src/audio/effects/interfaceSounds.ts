import type { AudioMixer } from "../mixer.js";

export class InterfaceSounds {
  private readonly ctx: BaseAudioContext;

  constructor(private readonly mixer: AudioMixer) {
    this.ctx = mixer.ctx;
  }

  private lastHoverTime = -Infinity;
  /** Crisp tactile click for SpatialPanel UI interactions (carved stone/brass latch feel). */
  playUiClick(): void {
    const now = this.ctx.currentTime;
    const output = this.mixer.createDryBus();
    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(620, now);
    osc.frequency.exponentialRampToValueAtTime(340, now + 0.045);
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(0.16, now + 0.0015);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);
    osc.connect(env);
    env.connect(output);
    osc.start(now);
    this.mixer.stop(osc, output, now + 0.06);
  }

  /** Whisper-soft wooden/brass hover tick when entering a button or floor handle. */
  playUiHover(): void {
    const now = this.ctx.currentTime;
    if (now - this.lastHoverTime < 0.055) return;
    this.lastHoverTime = now;
    const output = this.mixer.createDryBus();
    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(880, now);
    osc.frequency.exponentialRampToValueAtTime(640, now + 0.022);
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(0.043, now + 0.001);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.026);
    osc.connect(env);
    env.connect(output);
    osc.start(now);
    this.mixer.stop(osc, output, now + 0.03);
  }

  /** Subtle warm brass-stone detent click when a handle magnetically snaps or a tile resizes. */
  playHandleSnap(): void {
    const now = this.ctx.currentTime;
    const output = this.mixer.createDryBus();
    for (const [freq, amp] of [
      [390, 0.11],
      [947, 0.055],
    ] as const) {
      const osc = this.ctx.createOscillator();
      const env = this.ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, now);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.78, now + 0.05);
      env.gain.setValueAtTime(amp, now);
      env.gain.exponentialRampToValueAtTime(0.0001, now + 0.06);
      osc.connect(env);
      env.connect(output);
      osc.start(now);
      this.mixer.stop(osc, output, now + 0.065);
    }
  }

  /** Subtle two-note brass chime confirming the hidden Dev Drawer toggle. */
  playDebugToggle(enabled: boolean): void {
    const now = this.ctx.currentTime;
    const output = this.mixer.createDryBus();
    const notes = enabled ? [440, 660] : [587, 392];
    notes.forEach((freq, idx) => {
      const t = now + idx * 0.065;
      const osc = this.ctx.createOscillator();
      const env = this.ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, t);
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(0.09, t + 0.01);
      env.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
      osc.connect(env);
      env.connect(output);
      osc.start(t);
      this.mixer.stop(osc, output, t + 0.15);
    });
  }
}
