/** Render the scattered secondary contacts together. One reader per distance, never one per chip. */
export function gateDebris(ctx: BaseAudioContext, noise: Float32Array, variant: number) {
  const sr = 16000;
  const links = ctx.createBuffer(1, sr * 0.62, sr);
  const passage = ctx.createBuffer(1, sr * 2.4, sr);
  let cursor = variant * 731;
  const grain = () => noise[cursor++ % noise.length]!;

  // Two detuned modes, noisy attack and a heavily damped body. Cut the highs on distant blows.
  function strike(buffer: AudioBuffer, at: number, hz: number, amp: number, life: number, cutoff: number) {
    const out = buffer.getChannelData(0), start = Math.round(at * sr);
    const step = 2 * Math.PI * hz / sr, ratio = 1.53 + 0.28 * grain();
    const decay = Math.exp(-1 / (life * sr)), fade = Math.exp(-4 / (life * sr));
    let low = 0, ring = amp, crack = amp;
    for (let i = 0; i < 6 * life * sr && start + i < out.length; i++) {
      low += cutoff * (grain() - low);
      const modes = Math.sin(i * step) + 0.56 * Math.sin(i * step * ratio);
      const sample = ring * (0.52 * modes + low) + crack * 3 * low;
      out[start + i] = out[start + i]! + sample * Math.min(1, i / 18, (out.length - start - i) / 400);
      ring *= decay;
      crack *= fade;
    }
  }

  strike(links, 0, 495, 0.24, 0.045, 0.54);
  strike(links, 0.032, 752, 0.15, 0.037, 0.7);
  for (let i = 0; i < 6; i++) {
    strike(links, 0.12 + i * 0.031 + grain() * 0.018, 1250 + 730 * grain(), 0.135 * 0.82 ** i, 0.038, 0.63);
  }
  // Passage playback starts about 0.4 s after contact. Let the stones settle between blows.
  strike(passage, 0, 182, 0.48, 0.077, 0.24);
  strike(passage, 0.057, 335, 0.22, 0.045, 0.42);
  strike(passage, variant ? 0.49 : 0.36, 118, 0.62, 0.143, 0.084);
  strike(passage, variant ? 0.57 : 0.43, 211, 0.23, 0.086, 0.12);
  for (let i = 0; i < (variant ? 3 : 6); i++) {
    strike(passage, 0.86 + i * 0.068 + grain() * 0.04, 1100 + grain() * 480, 0.14 * 0.78 ** i, 0.017, 0.53);
  }
  if (!variant) strike(passage, 1.5, 328, 0.135, 0.19, 0.12);
  return { links, passage };
}
