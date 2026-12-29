export class Contacts {
  constructor(private ctx: AudioContext, private masterGain: GainNode) {  }

  private lastClankTime = 0;
  private lastChainClankTime = 0;
  /** Metallic brass lantern vs. stone wall clank scaled by normalized impact speed (0..1). */
  playLanternClank(intensity: number): void {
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

  /** Short inharmonic transients, with optional pan and delayed secondary impacts. */
  private voices: number[] = [];
  playContact(kind: "stone" | "hollow" | "wood" | "iron" | "ceramic" | "glass" | "coin" | "scrape",
              strength: number, pan = 0, delay = 0) {
    const ctx = this.ctx;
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
  playChainClank(intensity = .5, pan = 0, wall = false): void {
    const now = this.ctx.currentTime;
    if (now - this.lastChainClankTime < (wall ? .035 : .075)) return;
    this.lastChainClankTime = now;
    if (wall) this.playContact("stone", intensity, pan);
    let delay = 0;
    for (let i = 0; i < (intensity > .4 ? 4 : 2); i++) {
      this.playContact(i === 1 ? "coin" : "iron", intensity * Math.pow(.63, i), pan, delay);
      delay += .012 + Math.random() * .028;
    }
  }
}
