import { mechanismCues } from "./audioMechanisms.js";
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
      cancelScheduledValues: vi.fn(),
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

it("plays a precomputed link cluster and synthesizes two-body mass-scaled impacts", () => {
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
    const beforeBrush = buffersStarted.length;
    const bake = vi.spyOn(ctx, "createBuffer");
    sound.playChainClank(0.75, 0.2, false, "brush", { x: 0.4, y: 1.5, z: -0.6 });
    vi.runAllTimers();
    expect(oscillators).toHaveLength(beforeChain);
    expect(buffersStarted.length - beforeBrush).toBe(1);
    // Chatter is rate limited but a taut pull must still arrive immediately.
    sound.playChainClank(0.3, 0, false, "rattle");
    sound.playChainClank(0.7, 0, false, "tug");
    expect(buffersStarted.length - beforeBrush).toBe(2);
    expect(bake).not.toHaveBeenCalled();
    bake.mockRestore();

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
    // The shard cluster is one precomputed reader. Only the thump and droplets need oscillators.
    expect(oscillators.length - beforeGlassOsc).toBeLessThan(7);
    expect(buffersStarted.length).toBeGreaterThanOrEqual(beforeGlassBuf + 4);
    const beforeClay = buffersStarted.length;
    sound.playCeramicShatter();
    expect(buffersStarted.length - beforeClay).toBe(1);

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
  const { Context, oscillators, buffersStarted } = makeAudioContextStub();
  const sources = () => oscillators.length + buffersStarted.length;
  const ctx = new Context();
  ctx.currentTime = 0;
  Object.assign(ctx, { startRendering: vi.fn() });
  const sound = new SoundEngine();
  sound.unlock(ctx as unknown as AudioContext);
  for (const play of [
    () => sound.playWaterDrip(), () => sound.playLiquidSlosh(), () => sound.playStoneBreak(),
    () => sound.playUiHover(), () => sound.playLanternClank(0.2), () => sound.playChainClank(0.2),
  ]) {
    const before = sources();
    play();
    const after = sources();
    expect(after).toBeGreaterThan(before);
    play();
    expect(sources()).toBe(after);
  }
});

it("resolves gold once and bounds simultaneous pickups without muting the next handful", () => {
  const { Context, oscillators, buffersStarted } = makeAudioContextStub();
  const ctx = new Context(), sound = new SoundEngine();
  sound.unlock(ctx as unknown as AudioContext);
  const initial = oscillators.length, readers = buffersStarted.length;
  for (let i = 0; i < 16; i++) {
    sound.playCoinPling(Math.min(i, 7));
    ctx.currentTime += 0.1;
  }
  expect(oscillators.length - initial).toBe(12);
  for (let i = 0; i < 12; i++) sound.playCoinPling(7);
  expect(buffersStarted.length - readers).toBe(17);
  ctx.currentTime += 1;
  sound.playCoinPling(0);
  expect(oscillators.length - initial).toBe(14);
});

it("shares buffers and bounds source creation across full mechanism gestures", () => {
  // Includes delayed details. A frame-by-frame retrigger of the slide or detents would exceed these budgets.
  const budgets = { basket: 55, crack_cache: 20, chest_drop: 18, oak_shutter: 34, loose_brick: 15, stone_drawer: 23 };
  for (const id of Object.keys(budgets) as (keyof typeof budgets)[]) {
    const { Context, oscillators, buffersStarted } = makeAudioContextStub();
    const ctx = new Context();
    Object.assign(ctx, { startRendering: vi.fn() });
    const sound = new SoundEngine();
    sound.unlock(ctx as unknown as AudioContext);
    const allocate = vi.spyOn(ctx, "createBuffer");
    const initial = oscillators.length + buffersStarted.length;
    const steps: (() => void)[] = [];
    mechanismCues[id].run(sound, 1, 0, (time, play) => steps.push(() => {
      ctx.currentTime = 3 + time;
      play();
    }));
    for (const step of steps) step();
    expect(allocate, id).not.toHaveBeenCalled();
    const count = oscillators.length + buffersStarted.length - initial;
    expect(count, id).toBeGreaterThan(0);
    expect(count, id).toBeLessThanOrEqual(budgets[id]);
  }
});

it("reuses the compression pulse and schedules a longer release for heavier loads", () => {
  const { Context } = makeAudioContextStub();
  const ctx = new Context();
  const sound = new SoundEngine();
  sound.unlock(ctx as unknown as AudioContext);
  const allocate = vi.spyOn(ctx, "createBuffer");
  const sources = vi.spyOn(ctx, "createBufferSource");
  sound.playImpact("stone", "stone", 0.8, { massA: 0.25 });
  sound.playImpact("stone", "stone", 0.8, { massA: 8 });
  expect(allocate).not.toHaveBeenCalled();
  const bodies = sources.mock.results.map(result => result.value).filter(s => s.playbackRate.value !== 1);
  expect(bodies).toHaveLength(2);
  const [light, heavy] = bodies;
  expect(light.buffer).toBeTruthy();
  expect(heavy.buffer).toBe(light.buffer);
  expect(heavy.playbackRate.value).toBeLessThan(light.playbackRate.value);
  for (const body of bodies) {
    expect(body.stop).toHaveBeenCalledOnce();
    expect(body.stop.mock.calls[0][0]).toBeCloseTo(ctx.currentTime + body.buffer.duration / body.playbackRate.value, 6);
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
    // Each admitted impact starts the surface noise and one shared body sample.
    expect(buffersStarted.length - initial).toBe(2 * Math.min(14, (frame + 1) * 3));
    ctx.currentTime += 0.012;
  }
  ctx.currentTime += 1;
  sound.playImpact("stone", "iron", 1);
  expect(buffersStarted).toHaveLength(initial + 2 * 15);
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

it("clanks with gate displacement, rings out through a hold and seats only once", () => {
  const { Context, buffersStarted } = makeAudioContextStub();
  const ctx = new Context(), sound = new SoundEngine();
  sound.unlock(ctx as unknown as AudioContext);
  const bake = vi.spyOn(ctx, "createBuffer");
  const pos = { x: 0, y: 0, z: -1 };
  const gate = sound.startTravel(pos, "gate")!;
  const idle = buffersStarted.length;
  gate.update(0.2, 0.01);
  ctx.currentTime += 0.4;
  gate.update(0.1, 0.03);
  gate.update(0, 0.03);
  expect(buffersStarted.length - idle).toBe(1);
  gate.update(0.2, 0.12);
  ctx.currentTime += 0.4;
  gate.update(-0.2, 0.02);
  expect(buffersStarted.length - idle).toBe(3);
  ctx.currentTime += 0.5;
  gate.stop(true);
  gate.stop(true);
  expect(buffersStarted.length - idle).toBe(4);
  const grille = sound.startTravel(pos, "grille")!;
  ctx.currentTime += 1;
  grille.update(0.2, 0.3);
  grille.stop(true);
  expect(buffersStarted.length - idle).toBe(5); // friction only
  expect(bake).not.toHaveBeenCalled();
});

it("keeps one off-axis hall return, tracks turns and respects a dry room", () => {
  const { Context, pans, buffersStarted } = makeAudioContextStub();
  const ctx = new Context(), mixer = new AudioMixer(ctx as unknown as AudioContext);
  const head = { x: 0, y: 1.6, z: 0 };
  mixer.setListener(head, { x: 0, y: 0, z: -1 });
  mixer.answerHeavyHit(0.7, 1);
  expect(buffersStarted).toHaveLength(0);
  mixer.setReverbLevel(0.24);
  expect(mixer.answerHeavyHit(0.7, 1)).toBe(true);
  expect(mixer.answerHeavyHit(-0.2, 1)).toBe(false);
  expect(buffersStarted).toHaveLength(2); // one short chain and one distant passage
  const pan = pans.at(-1)!;
  expect(pan.value).toBeLessThan(0);
  mixer.setListener(head, { x: 0, y: 0, z: 1 });
  expect(pan.setTargetAtTime).toHaveBeenCalledWith(-pan.value, ctx.currentTime, 0.025);
  ctx.currentTime += 3;
  expect(mixer.answerHeavyHit(-0.2, 1, true)).toBe(false);
  expect(buffersStarted).toHaveLength(3);
  ctx.currentTime += 3;
  expect(mixer.answerHeavyHit(0.3, 0.25, false, 0.5)).toBe(false);
  expect(buffersStarted).toHaveLength(4);
});

it("leaves quiet intervals between distant falls and cancels them outside the dungeon", () => {
  const { Context, buffersStarted } = makeAudioContextStub();
  const ctx = new Context(), sound = new SoundEngine();
  sound.unlock(ctx as unknown as AudioContext);
  const listen = () => sound.setListener({ x: 0, y: 1.6, z: 0 }, { x: 0, y: 0, z: -1 });
  const idle = buffersStarted.length;
  sound.setDungeonAmbience(0.065);
  ctx.currentTime += 6;
  listen();
  ctx.currentTime += 7;
  listen();
  expect(buffersStarted).toHaveLength(idle + 3);
  sound.setDungeonAmbience(0);
  ctx.currentTime += 30;
  listen();
  expect(buffersStarted).toHaveLength(idle + 3);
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

it("takes every finished cue out of the audio graph and lets late details back in", () => {
  // Browsers keep computing finished voices that are still connected. That made the sound of a headset break up for good.
  const inputs = new Map<object, Set<object>>();
  const sources = new Set<{ onended?: (() => void) | null }>();
  const { Context } = makeAudioContextStub();
  const ctx = new Context();
  for (const name of Object.getOwnPropertyNames(Context.prototype) as (keyof typeof ctx)[]) {
    if (!name.startsWith("create") || name === "createBuffer") continue;
    const create = ctx[name] as unknown as () => Record<string, unknown>;
    Object.assign(ctx, { [name]: () => {
      const node = create.call(ctx);
      node.connect = (to: object) => {
        inputs.set(to, (inputs.get(to) ?? new Set()).add(node));
        return to;
      };
      node.disconnect = () => { for (const from of inputs.values()) from.delete(node); };
      if (node.start) sources.add(node);
      return node;
    } });
  }
  const sound = new SoundEngine();
  sound.unlock(ctx as unknown as AudioContext);
  const lasting = [...inputs.keys()], wired = () => lasting.map(node => inputs.get(node)!.size);
  const idle = wired();
  const end = () => {
    for (const source of sources) source.onended?.();
    sources.clear();
  };
  sources.clear();

  const pos = { x: 0.3, y: 1.4, z: -0.5 };
  const cues: Record<string, () => void> = {
    impact: () => sound.playImpact("iron", "stone", 0.8, { pos }),
    brush: () => sound.playChainClank(0.8, 0, false, "brush", pos),
    strike: () => sound.playChainClank(0.8, 0, true, "strike", pos),
    travel: () => {
      const travel = sound.startTravel(pos)!;
      travel.update(0.3);
      travel.update(-1.2);
      travel.stop();
      travel.stop();
    },
    slam: () => sound.playSlam(1, pos),
    latch: () => sound.playLatch(1, pos),
    lantern: () => sound.playLanternClank(0.8, "stone", pos),
    drip: () => sound.playWaterDrip(pos, true),
    coin: () => sound.playCoinPling(1, pos),
    gem: () => sound.playGemPickup(),
    ceramic: () => sound.playCeramicShatter(0.8, pos),
    glass: () => sound.playGlassPop(0.8, pos),
    slosh: () => sound.playLiquidSlosh(0.8, pos),
    fracture: () => sound.playStoneBreak(0.8, pos),
    grab: () => sound.playGrabPop(true),
    press: () => sound.playPedestalPress(),
    descent: () => sound.playElevatorDescent(),
    arrival: () => sound.playLiftArrival(),
    click: () => sound.playUiClick(),
    hover: () => sound.playUiHover(),
    snap: () => sound.playHandleSnap(),
    toggle: () => sound.playDebugToggle(true),
    traceStart: () => sound.playTraceStart(pos),
    traceNode: () => sound.playTraceNodeSnap(1, 4, pos),
    traceBreak: () => sound.playTraceBreak(pos),
    traceSolve: () => sound.playTraceSolve(pos),
    arc: () => sound.startElectricArc(pos)!.stop(),
    scrape: () => sound.startScrape()!.stop(),
  };
  vi.useFakeTimers();
  const epoch = Date.now();
  Object.defineProperty(ctx, "currentTime", { get: () => 3 + (Date.now() - epoch) / 1000 });
  try {
    for (const [name, play] of Object.entries(cues)) {
      play();
      expect(wired(), name + " is heard").not.toEqual(idle);
      end();
      expect(wired(), name + " has ended").toEqual(idle);
      vi.advanceTimersToNextTimer();
      if (name === "glass") expect(wired(), "glass droplets are heard").not.toEqual(idle);
      vi.runAllTimers();
      end();
      expect(wired(), name + " has ended late").toEqual(idle);
      vi.advanceTimersByTime(1000);
    }
  } finally {
    vi.useRealTimers();
  }
});
