export function encodeWavStereo16(left: Float32Array, right: Float32Array, sampleRate: number) {
  if (left.length !== right.length) throw new Error("Unequal stereo channel lengths");
  const numFrames = left.length;
  const dataBytes = numFrames * 4;
  const buf = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buf);
  const writeStr = (off: number, s: string) => { for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i)); };
  writeStr(0, "RIFF");
  view.setUint32(4, 36 + dataBytes, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 2, true); // stereo
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 4, true);
  view.setUint16(32, 4, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, dataBytes, true);
  let off = 44;
  for (let i = 0; i < numFrames; i++) {
    const l = Math.max(-1, Math.min(1, left[i]!));
    const r = Math.max(-1, Math.min(1, right[i]!));
    view.setInt16(off, l < 0 ? l * 0x8000 : l * 0x7fff, true);
    view.setInt16(off + 2, r < 0 ? r * 0x8000 : r * 0x7fff, true);
    off += 4;
  }
  return new Uint8Array(buf);
}

export interface CueRange {
  id: string;
  frames: number;
}

/** Check the actual interleaved PCM. A healthy cue must not hide a silent neighbour. */
export function auditWav(bytes: Uint8Array, cues: CueRange[], gapFrames: number): number {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const frames = cues.reduce((total, cue) => total + cue.frames + gapFrames, 0);
  if (!cues.length || bytes.length !== 44 + 4 * frames || view.getUint32(40, true) !== frames * 4) {
    throw new Error("Missing or incomplete stereo WAV");
  }
  let offset = 44, maxPeak = 0;
  for (const cue of cues) {
    let peak = 0;
    for (let i = 0; i < cue.frames * 2; i++, offset += 2) {
      peak = Math.max(peak, Math.abs(view.getInt16(offset, true)));
    }
    if (!peak) throw new Error(cue.id + " is silent in the WAV");
    if (peak >= 32767) throw new Error(cue.id + " clips in the WAV");
    maxPeak = Math.max(maxPeak, peak);
    offset += gapFrames * 4;
  }
  return maxPeak / 32768;
}
