import type { AudioMixer } from "../mixer.js";
import { resonator } from "./resonator.js";

/** Bare links have a shorter, less regular voice than the chain coupled to a gate frame. */
export function forgeHangingChain(mixer: AudioMixer) {
  const sr = 24000, noise = mixer.noiseBuffer.getChannelData(0);
  type Hit = readonly [seconds: number, strength: number, pitch: number];
  function bake(seconds: number, gain: number, send: number, sustain: number, hits: Hit[], rub = 0) {
    const buffer = mixer.ctx.createBuffer(1, Math.round(sr * seconds), sr);
    const out = buffer.getChannelData(0), ring = resonator(out, sr);
    let low = 0;
    // A palm sliding across a rough link excites a short, uneven band of friction.
    for (let i = 0; i < sr * rub; i++) {
      low += 0.21 * (noise[i]! - low);
      out[i] = low * 0.18 * Math.sin(Math.PI * i / (sr * rub)) * (1 + 0.7 * noise[i >> 6]!);
    }
    for (const [at, force, pitch] of hits) {
      const start = Math.round(at * sr);
      let grit = 0, env = force * (rub ? 0.44 : 0.78);
      for (let i = 0; i < 1800; i++) {
        const k = start + i;
        const white = noise[k % noise.length]!;
        grit += 0.42 * (white - grit);
        out[k] = out[k]! + env * (1.25 * grit + 0.13 * white);
        env *= 0.996;
      }
      // The thick stock takes the blow first. The neighbouring links resonate at different pitches.
      ring(at, 156 * pitch, 0.32 * force, 0.038);
      for (const [i, hz] of [247, 301, 417, 429, 658, 873, 1097, 1521, 1964, 2429, 3263].entries()) {
        const life = sustain * (0.138 - i * 0.01);
        const amp = force * (0.103 - i * 0.005);
        ring(at + 0.001 * i, hz * pitch, amp, life);
        ring(at + 0.002 * i, (hz + 12 + noise[start + i]! * 36) * pitch, amp * 0.72, life * 0.75);
      }
    }
    for (let i = out.length - 480; i < out.length; i++) out[i] = out[i]! * (out.length - i) / 480;
    return { buffer, gain, send };
  }
  const rattle = bake(0.35, 0.39, 0.49, 0.38, [[0, 0.82, 1.07], [0.061, 0.39, 0.83]]);
  return {
    brush: bake(0.54, 0.72, 0.52, 0.64, [[0.012, 0.73, 1.26], [0.128, 0.46, 0.91]], 0.16),
    grab: bake(0.26, 0.62, 0.24, 0.24, [[0, 1, 0.82], [0.028, 0.55, 1.05]], 0.065),
    // Slack disappears rapidly as the pull reaches the staple, then the iron sings under load.
    tug: bake(0.86, 0.8, 0.75, 0.82, [[0, 0.64, 0.87], [0.057, 0.74, 1.08], [0.081, 1, 0.96]]),
    // Contacts adds the stone impact. These are the links folding against it and bouncing back.
    strike: bake(1.04, 0.83, 0.92, 0.97, [[0.008, 1, 0.74], [0.029, 0.67, 1.19],
      [0.103, 0.54, 0.93], [0.224, 0.49, 0.81], [0.261, 0.3, 1.11], [0.43, 0.21, 0.86]]),
    rattle,
    hook: rattle,
  };
}
