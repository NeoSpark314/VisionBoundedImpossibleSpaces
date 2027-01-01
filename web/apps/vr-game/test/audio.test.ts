import { AudioMixer } from "../src/audio/mixer.js";
import { expect, it, vi } from "vitest";
import { SoundEngine } from "../src/audio/soundEngine.js";
import { MATERIAL_PROFILES, massPitchScale } from "../src/audio/materials.js";

function makeAudioContextStub() {
  const gains: GainNode[] = [];
  const pans: ReturnType<typeof makeParam>[] = [];
  const oscillators: Array<{ type: string; freq: number; start: ReturnType<typeof vi.fn>; stop: ReturnType<typeof vi.fn> }> = [];
  const buffersStarted: number[] = [];
  const resume = vi.fn(async () => {});

  function makeParam(initial = 0) {
    return {
      value: initial,
      setValueAtTime: vi.fn(),
      linearRampToValueAtTime: vi.fn(),
      exponentialRampToValueAtTime: vi.fn(),
      setTargetAtTime: vi.fn(),
    };
  }

  class Context {
    currentTime = 3;
    state = "suspended";
    resume = resume;
    sampleRate = 48000;
    destination = {};
    createBuffer(channels: number, length: number, sampleRate: number) {
      const chans = Array.from({ length: channels }, () => new Float32Array(length));
      return {
        duration: length / sampleRate,
        getChannelData: (i: number) => chans[i]!,
      };
    }
    createGain() {
      const gain = {
        connect: vi.fn(function (this: unknown, dest: unknown) { return dest; }),
        gain: makeParam(1),
      } as unknown as GainNode;
      gains.push(gain);
      return gain;
    }
    createOscillator() {
      const entry = { type: "sine", freq: 0, start: vi.fn(), stop: vi.fn() };
      oscillators.push(entry);
      const freq = makeParam(440);
      freq.setValueAtTime = vi.fn((hz: number) => { entry.freq = hz; });
      return {
        get type() { return entry.type; },
        set type(v: string) { entry.type = v; },
        frequency: freq,
        connect: vi.fn(function (this: unknown, dest: unknown) { return dest; }),
        start: entry.start,
        stop: entry.stop,
      };
    }
    createBiquadFilter() {
      return {
        type: "bandpass",
        frequency: makeParam(1000),
        Q: makeParam(1),
        connect: vi.fn(function (this: unknown, dest: unknown) { return dest; }),
      };
    }
    createBufferSource() {
      return {
        playbackRate: makeParam(1),
        buffer: null,
        loop: false,
        connect: vi.fn(function (this: unknown, dest: unknown) { return dest; }),
        start: vi.fn((when = 0) => { buffersStarted.push(when); }),
        stop: vi.fn(),
      };
    }
    createStereoPanner() {
      const pan = makeParam(0);
      pans.push(pan);
      return {
        pan,
        connect: vi.fn(function (this: unknown, dest: unknown) { return dest; }),
      };
    }
    createConvolver() {
      return {
        buffer: null,
        connect: vi.fn(function (this: unknown, dest: unknown) { return dest; }),
      };
    }
    createDynamicsCompressor() {
      return {
        threshold: makeParam(-6),
        knee: makeParam(10),
        ratio: makeParam(6),
        attack: makeParam(0.003),
        release: makeParam(0.08),
        connect: vi.fn(function (this: unknown, dest: unknown) { return dest; }),
      };
    }
  }

  return { Context, gains, pans, oscillators, buffersStarted, resume };
}

it("unlocks one mix per session, enables stone reverb with ambience, and stays silent before unlock", () => {
  const { Context, gains, resume } = makeAudioContextStub();
  vi.stubGlobal("window", { AudioContext: Context });
  try {
    const sound = new SoundEngine();
    sound.playContact("wood", 1);
    sound.playImpact("glove", "stone", 0.8);
    expect(gains).toHaveLength(0);
    sound.unlock();
    sound.unlock();
    expect(resume).toHaveBeenCalled();
    const warmCount = gains.length;
    expect(gains[0]!.gain.value).toBe(0.6);
    sound.setDungeonAmbience(0.07);
    sound.setWaterProximity({ x: 1, y: 0, z: 0 });
    sound.setVistaProximity(1, null);
    expect(gains).toHaveLength(warmCount);
    expect(gains.some(g => vi.mocked(g.gain.setTargetAtTime).mock.calls.some(([v]) => v === 0.07))).toBe(true);
    expect(gains[1]!.gain.setTargetAtTime).toHaveBeenCalledWith(0.24, 3, 0.2);
    sound.setDungeonAmbience(0);
    expect(gains[1]!.gain.setTargetAtTime).toHaveBeenCalledWith(0, 3, 0.2);
  } finally {
    vi.unstubAllGlobals();
  }
});

it("synthesizes high-frequency metallic chain modes and two-body mass-scaled impacts", () => {
  const { Context, oscillators, buffersStarted } = makeAudioContextStub();
  vi.useFakeTimers();
  const epoch = Date.now();
  const ctx = new Context();
  Object.defineProperty(ctx, "currentTime", { get: () => (Date.now() - epoch) / 1000 });
  try {
    expect(massPitchScale(0.18)).toBeGreaterThan(massPitchScale(1.35));
    expect(MATERIAL_PROFILES.glove.hardness).toBeLessThan(MATERIAL_PROFILES.iron.hardness);

    const sound = new SoundEngine();
    sound.unlock(ctx as unknown as AudioContext);
    sound.setListener({ x: 0, y: 1.6, z: 0 }, { x: 0, y: 0, z: -1 });
    sound.setDungeonAmbience(0.065);

    const beforeChain = oscillators.length;
    sound.playChainClank(0.75, 0.2, false, "brush", { x: 0.4, y: 1.5, z: -0.6 });
    // One frame creates only the first link. The rest of the rattle follows link by link.
    const atOnce = oscillators.length - beforeChain;
    expect(atOnce).toBeGreaterThan(0);
    vi.runAllTimers();
    const chainOscs = oscillators.slice(beforeChain);
    expect(chainOscs.length).toBeGreaterThan(2 * atOnce);
    // Forged chain brush produces rich high-frequency (> 1.5 kHz) metallic partials & clicks
    expect(chainOscs.length).toBeGreaterThan(15);
    expect(chainOscs.some(o => o.freq > 3000)).toBe(true);
    expect(buffersStarted.length).toBeGreaterThan(0);

    // Two-body impacts for fist hits & object collisions produce distinct spectra without throwing
    vi.advanceTimersByTime(400);
    const beforeImpact = oscillators.length;
    sound.playImpact("glove", "stone", 0.7, { pos: { x: -0.3, y: 1.2, z: -0.4 } });
    sound.playImpact("stone", "iron", 0.8, { pos: { x: 0.2, y: 1.1, z: -0.5 }, massA: 3.2 });
    sound.playLanternClank(0.65, "wood", { x: -0.2, y: 1.1, z: -0.2 });
    expect(oscillators.length).toBeGreaterThan(beforeImpact + 8);

    // Spatialized flowing water stream and ceiling drip cues synthesize cleanly
    const beforeDrip = oscillators.length;
    sound.setWaterProximity({ x: 0.3, y: -0.22, z: -0.4 });
    sound.playWaterDrip({ x: 0.3, y: -0.22, z: -0.4 }, true);
    sound.setWaterProximity(null);
    expect(oscillators.length).toBe(beforeDrip + 1);

    // 4-layer glass shatter + wet fluid splat and held bottle liquid slosh cues
    const beforeGlassOsc = oscillators.length;
    const beforeGlassBuf = buffersStarted.length;
    sound.playGlassPop(0.9);
    sound.playLiquidSlosh(0.6);
    expect(oscillators.length - beforeGlassOsc).toBeLessThan(7);
    vi.runAllTimers();
    expect(oscillators.length).toBeGreaterThan(beforeGlassOsc + 10);
    expect(buffersStarted.length).toBeGreaterThanOrEqual(beforeGlassBuf + 3);

    // Electric trace puzzle cues: continuous arc + start, snap, break, solve
    const beforeTraceOsc = oscillators.length;
    const beforeTraceBuf = buffersStarted.length;
    const arc = sound.startElectricArc();
    expect(arc).toBeDefined();
    arc!.setState(0.7, 0.5, 0.3);
    arc!.stop();
    arc!.stop(); // idempotent stop
    sound.playTraceStart();
    sound.playTraceNodeSnap(2, 5);
    sound.playTraceBreak();
    sound.playTraceSolve();
    sound.playGemPickup();
    expect(oscillators.length).toBeGreaterThan(beforeTraceOsc + 20);
    expect(buffersStarted.length).toBeGreaterThanOrEqual(beforeTraceBuf + 4);
  } finally {
    vi.useRealTimers();
  }
});

it("allows the first event at audio time zero and throttles duplicates", () => {
  const { Context, oscillators } = makeAudioContextStub();
  const ctx = new Context();
  ctx.currentTime = 0;
  Object.assign(ctx, { startRendering: vi.fn() });
  const sound = new SoundEngine();
  sound.unlock(ctx as unknown as AudioContext);
  for (const play of [
    () => sound.playWaterDrip(), () => sound.playLiquidSlosh(), () => sound.playBoneClatter(),
    () => sound.playUiHover(), () => sound.playLanternClank(0.2), () => sound.playChainClank(0.2),
  ]) {
    const before = oscillators.length;
    play();
    const after = oscillators.length;
    expect(after).toBeGreaterThan(before);
    play();
    expect(oscillators).toHaveLength(after);
  }
});

it("bounds simultaneous heavy contacts, ignores zero energy and recovers after release", () => {
  const { Context, buffersStarted } = makeAudioContextStub();
  const ctx = new Context();
  const sound = new SoundEngine();
  sound.unlock(ctx as unknown as AudioContext);
  const initial = buffersStarted.length;
  sound.playImpact("stone", "iron", 0);
  expect(buffersStarted).toHaveLength(initial);
  for (let frame = 0; frame < 8; frame++) {
    for (let i = 0; i < 40; i++) sound.playImpact("stone", "iron", 1);
    expect(buffersStarted.length - initial).toBe(Math.min(14, (frame + 1) * 3));
    ctx.currentTime += 0.012;
  }
  ctx.currentTime += 1;
  sound.playImpact("stone", "iron", 1);
  expect(buffersStarted).toHaveLength(initial + 15);
});

it("tracks head turns, attenuates rear highs and skips stale delayed details", () => {
  const { Context } = makeAudioContextStub();
  const ctx = new Context();
  const mixer = new AudioMixer(ctx as unknown as BaseAudioContext);
  const head = { x: 0, y: 1.6, z: 0 };
  const right = { ...head, x: 1 };
  mixer.setListener(head, { x: 0, y: 0, z: -1 });
  expect(mixer.spatialize(right).pan).toBe(1);
  expect(mixer.spatialize({ ...head, z: 1 }).airCutoffHz)
    .toBeLessThan(mixer.spatialize({ ...head, z: -1 }).airCutoffHz);
  mixer.setListener(head, { x: 0, y: 0, z: 1 });
  expect(mixer.spatialize(right).pan).toBe(-1);
  vi.useFakeTimers();
  try {
    const detail = vi.fn();
    mixer.later(ctx.currentTime + 0.1, detail);
    ctx.currentTime += 0.3;
    vi.runAllTimers();
    expect(detail).not.toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
  }
});

it("keeps a sustained trace at its source during a head turn and snapshots delayed detents", () => {
  const { Context, pans } = makeAudioContextStub();
  const ctx = new Context();
  const sound = new SoundEngine();
  sound.unlock(ctx as unknown as AudioContext);
  const head = { x: 0, y: 1.6, z: 0 };
  const source = { ...head, x: 0.6 };
  sound.setListener(head, { x: 0, y: 0, z: -1 });
  const arc = sound.startElectricArc(source)!;
  const pan = pans.at(-1)!;
  expect(pan.value).toBe(1);
  vi.useFakeTimers();
  try {
    sound.playContact("iron", 0.6, 0, 0.05, source);
    source.x = -1;
    sound.setListener(head, { x: 0, y: 0, z: 1 });
    arc.setState(0.5, 0.4, 0);
    expect(pan.setTargetAtTime).toHaveBeenCalledWith(-1, ctx.currentTime, 0.025);
    vi.runAllTimers();
    expect(pans.at(-1)!.value).toBe(-1);
  } finally {
    arc.stop();
    vi.useRealTimers();
  }
});

it("keeps stationary ambience quiet on the main thread and fades both loops on exit", () => {
  const { Context, gains, pans } = makeAudioContextStub();
  const sound = new SoundEngine();
  sound.unlock(new Context() as unknown as AudioContext);
  const head = { x: 0, y: 1.6, z: 0 };
  const pos = { ...head, x: 0.3 };
  sound.setListener(head, { x: 0, y: 0, z: -1 });
  for (let frame = 0; frame < 90; frame++) {
    sound.setWaterProximity(pos);
    sound.setVistaProximity(1, pos);
  }
  const loops = gains.filter(g => vi.mocked(g.gain.setTargetAtTime).mock.calls.length);
  expect(loops).toHaveLength(2);
  for (const loop of loops) expect(loop.gain.setTargetAtTime).toHaveBeenCalledTimes(1);
  const moving = pans.filter(p => p.setTargetAtTime.mock.calls.length);
  expect(moving).toHaveLength(2);
  for (const p of moving) expect(p.setTargetAtTime).toHaveBeenCalledTimes(1);
  sound.setDungeonAmbience(0);
  for (const loop of loops) expect(loop.gain.setTargetAtTime).toHaveBeenLastCalledWith(0, 3, expect.any(Number));
});
