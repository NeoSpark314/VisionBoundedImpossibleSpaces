/** Add decaying metal modes to a mono texture at unlock. */
export function resonator(out: Float32Array, sr: number) {
  // Damped resonators seeded by a single impulse. Inharmonic modes decay independently.
  return function ring(at: number, hz: number, strength: number, life: number) {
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
  };
}
