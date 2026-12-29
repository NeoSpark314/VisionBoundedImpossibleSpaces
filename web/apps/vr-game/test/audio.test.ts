import { expect, it, vi } from "vitest";
import { SoundEngine } from "../src/audio/soundEngine.js";

it("unlocks one mix per session and fades the drone independently of effects", () => {
  const gains: GainNode[] = [];
  const resume = vi.fn();
  class Context {
    currentTime = 3;
    state = "suspended";
    resume = resume;
    sampleRate = 48000;
    createBuffer() { return {getChannelData: () => new Float32Array(this.sampleRate)}; }
    createGain() {
      const gain = { connect: vi.fn(), gain: { setTargetAtTime: vi.fn() } } as unknown as GainNode;
      gains.push(gain);
      return gain;
    }
    createOscillator() { return { frequency: {}, connect: vi.fn(), start: vi.fn() }; }
    createBiquadFilter() { return { frequency: {}, connect: vi.fn() }; }
  }
  vi.stubGlobal("window", { AudioContext: Context });
  try {
    const sound = new SoundEngine();
    sound.playContact("wood", 1);
    expect(gains).toHaveLength(0);
    sound.unlock();
    sound.unlock();
    expect(resume).toHaveBeenCalled();
    expect(gains).toHaveLength(2);
    sound.setDungeonAmbience(.07);
    expect(gains[1]!.gain.setTargetAtTime).toHaveBeenCalledWith(.07, 3, .35);
    expect(gains[0]!.gain.value).toBe(.6);
  } finally { vi.unstubAllGlobals(); }
});
