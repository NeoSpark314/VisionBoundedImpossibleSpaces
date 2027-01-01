import type { AudioMixer, SoundVec3 } from "../mixer.js";

/** A link meets the sprocket, its neighbour snaps taut, and the bars answer below. */
function forgeLink(mixer: AudioMixer, variant: number): AudioBuffer {
  const sr = 24000;
  const buffer = mixer.ctx.createBuffer(1, Math.round(sr * (variant === 0 ? 1.85 : 1.22)), sr);
  const out = buffer.getChannelData(0), noise = mixer.noiseBuffer.getChannelData(0);
  const offset = variant * 983;
  // Damped resonators seeded by a single impulse. Inharmonic modes decay independently.
  function ring(at: number, hz: number, strength: number, life: number) {
    const start = Math.round(at * sr), angle = 2 * Math.PI * hz / sr;
    const decay = Math.exp(-1 / (life * sr)), a = 2 * decay * Math.cos(angle), b = decay * decay;
    let older = 0, last = strength * Math.sin(angle);
    const end = Math.min(out.length, start + 7 * life * sr);
    for (let i = start; i < end; i++) {
      out[i] = out[i]! + last;
      const next = a * last - b * older;
      older = last;
      last = next;
    }
  }
  const gap = [0.092, 0.035, 0.072, 0.127][variant]!;
  for (const [at, pitch, force] of [[0, 1, 1], [gap, 1.27, 0.76], [gap + 0.043, 0.89, 0.37]] as const) {
    const start = Math.round(at * sr);
    let grit = 0, env = force;
    for (let i = 0; i < 2400; i++) {
      const white = noise[(offset + start + i) % noise.length]!;
      grit += 0.55 * (white - grit);
      out[start + i] = out[start + i]! + env * (0.13 * white + 1.05 * grit);
      env *= 0.997;
    }
    // A dense cluster of unrelated modes gives forged links a ragged edge.
    for (let i = 0; i < 23; i++) {
      const hz = (410 + 83 * i + 6 * i * i + 75 * noise[offset + i]!) * pitch;
      ring(at + 0.004 * (1 + noise[start + i]!), hz, force * 0.052, 0.096 - i * 0.003);
    }
  }
  // The frame keeps its tuning across different links. The largest jolt wakes the longest bars.
  const sustain = variant === 0 ? 1.6 : 0.83;
  ring(0.009, 104, 0.32, 0.055);
  for (const [i, hz] of [137, 143, 199, 222, 351, 376, 489, 527, 772, 953, 1221].entries()) {
    ring(0.008 + i * 0.003, hz, (variant ? 0.076 : 0.106) - i * 0.004, (0.245 - 0.013 * i) * sustain);
  }
  // Two close pairs in the suspended chain shimmer after the blunt frame knock.
  for (const hz of [682, 689, 1183, 1195]) {
    ring(gap + 0.018, hz, variant === 0 ? 0.054 : 0.036, 0.22 * sustain);
  }
  for (let i = out.length - 600; i < out.length; i++) out[i] = out[i]! * (out.length - i) / 600;
  return buffer;
}

/** Shared across all passage gates. One source per articulated clank, including its whole decay. */
export class GateChain {
  private readonly links: AudioBuffer[];
  private readonly ends = new Float64Array(7);
  private last = -Infinity;

  constructor(private readonly mixer: AudioMixer) {
    this.links = [0, 1, 2, 3].map(i => forgeLink(mixer, i));
  }

  track(root: SoundVec3) {
    // The gate root sits on the floor. The chain runs through the head of the frame.
    const pos = { x: root.x, y: root.y + 2.1, z: root.z };
    let tooth = -1;
    return (speed: number, position: number, seated = false) => {
      const next = Math.min(13, Math.floor(position * 14 + 0.19 * Math.sin(position * 51)));
      if (!seated && (next === tooth || !speed || position >= 1)) return;
      const takeUp = tooth < 0 && speed > 0;
      tooth = next;
      const accent = takeUp || seated;
      const load = Math.min(1, Math.sqrt(Math.abs(speed)));
      const level = seated ? 0.91 : takeUp ? 0.73
        : (speed < 0 ? 0.18 : 0.29) + 0.22 * load + 0.11 * Math.sin(tooth * 2.28);
      this.strike(pos, accent ? 0 : 1 + (tooth + Math.floor(tooth / 3)) % 3, level);
    };
  }

  private strike(pos: SoundVec3, index: number, level: number) {
    const { mixer } = this, { ctx } = mixer, now = ctx.currentTime;
    // Keep a slot for take-up or the top stop even during a fast run back.
    if (now - this.last < (index === 0 ? 0.065 : 0.145)) return;
    const slot = this.ends.findIndex(end => end <= now);
    if (slot < 0 || (index !== 0 && slot === this.ends.length - 1)) return;
    this.last = now;
    const bus = mixer.atPosition(pos, 0.98), source = ctx.createBufferSource();
    bus.gain.value *= level;
    source.buffer = this.links[index]!;
    source.playbackRate.value = 0.925 + 0.075 * mixer.random();
    source.connect(bus);
    source.start(now);
    this.ends[slot] = now + source.buffer.duration / source.playbackRate.value;
    mixer.stop(source, bus, this.ends[slot]!);
  }
}
