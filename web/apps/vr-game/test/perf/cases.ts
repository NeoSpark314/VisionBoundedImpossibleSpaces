import type { SoundEngine } from "../../src/audio/soundEngine.js";
import type { SpaceSession, Tile, VirtualNode } from "@vision-spaces/engine";
import * as THREE from "three";
import type { InputClip } from "../../src/development/inputRecording.js";
import type { ReplayOptions } from "../../src/development/replayRunner.js";
import { getWallKit, listCeilingKits, listFloorKits, listWallKits } from "../../src/generators/core/registry.js";
import type { Cardinal } from "../../src/generators/core/types.js";
import { ensureGeneratorsRegistered } from "../../src/generators/index.js";
import { listItemBehaviors, type ItemBreakEffect } from "../../src/generators/props/items.js";
import type { MechanismKind } from "../../src/mechanisms/registry.js";
import type { NodeDecoration } from "../../src/graphics/biomeGrammar.js";
import type { WallSpanAssignment } from "../../src/graphics/wallSpanPlanner.js";
import type { PlannedProp } from "../../src/world/contentPlanner.js";
import type { AuthoredFixture } from "../../src/world/interactionRoom.js";
import type { Placement } from "../../src/world/placementPlanner.js";
import { HandWork } from "./handwork.js";

/** Seconds at the start of every case that do not count, until clocks and physics are steady. */
export const SETTLE = 2;
export const HZ = 90;
const TILE = 0.5;

export interface PerfCase {
  readonly id: string;
  /** The same view without the thing under test. */
  readonly plain?: string;
  readonly load: () => InputClip | Promise<InputClip>;
  readonly room?: PassageRoom;
  readonly audio?: (elapsed: number, sound: SoundEngine) => void;
  readonly act?: ReplayOptions["act"];
}

type Point = [number, number, number];
type Frame = InputClip["frames"][number];
/** Positions are relative to the center of the start tile. -x is west, -z is north. */
interface Pose {
  readonly head: Point;
  /** Degrees. Yaw 0 looks north, 90 looks west. */
  readonly yaw: number;
  readonly pitch: number;
  readonly lamp: Point;
  readonly hand: { readonly at: Point; readonly grip?: boolean; readonly trigger?: boolean; readonly aim?: Point };
}

interface RoomPlan {
  /** Three tiles from south to north, all in this column. Column 0 has its west wall on the edge of the play area. */
  readonly column?: 0 | 2;
  readonly bottom?: number;
  readonly start?: number;
  readonly gateNode?: number;
  readonly drivenGates?: boolean;
  readonly floor?: string;
  readonly ceiling?: string;
  readonly walls?: (node: number) => Partial<Record<Cardinal, string>>;
  readonly spans?: (node: number) => Partial<Record<Cardinal, WallSpanAssignment>>;
  readonly props?: (node: number, ceiling: number) => PlannedProp[];
}

/** The same small passage for every case, apart from the one thing that is measured. */
export class PassageRoom implements AuthoredFixture {
  readonly mode = "course" as const;
  readonly origin: Tile = [0, 0];
  readonly width = 5;
  readonly height = 5;
  readonly walk: readonly Tile[];

  constructor(readonly plan: RoomPlan) {
    const { column = 2, bottom = 1 } = plan;
    this.walk = [0, 1, 2].map(i => [column, bottom + i] as const);
  }

  get start(): Tile { return this.walk[0]!; }
  get gateNodes() { return this.plan.gateNode === undefined ? [] : [this.plan.gateNode]; }
  get drivenGates() { return this.plan.drivenGates; }
  load(session: SpaceSession) { session.loadFixedWalk(this.walk); }

  fixtures({ id }: VirtualNode) {
    const { floor = "flagstone", ceiling = "slab", walls, spans } = this.plan;
    const decoration: NodeDecoration = { floorKit: floor, ceilingKit: ceiling, cornerStyle: "stone_quoin", romanLabel: null, roomCornerPillar: false,
      wallKits: { N: "brick_plain", E: "brick_plain", S: "brick_plain", W: "brick_plain", ...walls?.(id) } };
    return { decoration, spans: spans?.(id) ?? {} };
  }

  props({ id }: VirtualNode, _size: number, ceiling: number) { return this.plan.props?.(id, ceiling) ?? []; }
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * Math.min(1, Math.max(0, t));
const mix = (a: Point, b: Point, t: number): Point => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const smooth = (t: number) => { const x = Math.min(1, Math.max(0, t)); return x * x * (3 - 2 * x); };

function looking(yaw: number, pitch: number) {
  return new THREE.Quaternion().setFromEuler(new THREE.Euler(THREE.MathUtils.degToRad(pitch), THREE.MathUtils.degToRad(yaw), 0, "YXZ"));
}

/** Play `pose` at a fixed rate. Its time is 0 when measuring starts. */
export function script(room: PassageRoom, seconds: number, pose: (t: number) => Pose): InputClip {
  const dt = 1 / HZ, frames: Frame[] = [];
  let before: Pose | undefined;
  for (let i = 0; i < (SETTLE + seconds) * HZ; i++) {
    const now = pose(i * dt - SETTLE);
    const { at, grip = false, trigger = false, aim = [-1, 0, 0] } = now.hand;
    const last = before?.hand, quat = looking(now.yaw, 0).toArray();
    const moved = (a: Point, b?: Point): Point => b ? [(a[0] - b[0]) / dt, (a[1] - b[1]) / dt, (a[2] - b[2]) / dt] : [0, 0, 0];
    frames.push({
      dt, head: now.head, headQuat: looking(now.yaw, now.pitch).toArray(), lamp: now.lamp,
      left: { source: "controller", pos: now.lamp, quat, aimDir: [0, -1, 0], linearVel: moved(now.lamp, before?.lamp),
        gripDown: true, gripPressed: i === 0, gripReleased: false, triggerDown: false, triggerPressed: false, triggerReleased: false },
      right: { source: "controller", pos: at, quat, aimDir: aim, linearVel: moved(at, last?.at),
        gripDown: grip, gripPressed: grip && !last?.grip, gripReleased: !grip && !!last?.grip,
        triggerDown: trigger, triggerPressed: trigger && !last?.trigger, triggerReleased: !trigger && !!last?.trigger },
      direct: [true, true], ray: [now.head, [0, -1, 0]], ui: [false, false, false], stick: [0, 0],
    });
    before = now;
  }
  const start = room.plan.start ?? 1;
  return { version: 2, createdAt: "scripted", frames, events: [], perf: [],
    fixture: { mode: "course", seed: 42, width: room.width, height: room.height, tileSize: TILE, origin: room.origin, startNodeId: start, tile: room.walk[start]! } };
}

/** Long enough for one look from top to bottom, and for about four GPU readings. */
const SECONDS = 5;
const SWEEP = Math.PI / SECONDS;

/** Close to the west wall, from the ceiling down to the floor and across. */
const wallView = (t: number): Pose => ({
  head: [0.1, 1.6, 0], yaw: 90 + 32 * Math.sin(t * 1.6), pitch: -14 + 46 * Math.cos(t * SWEEP),
  lamp: [-0.02, 1.32, 0.13], hand: { at: [0, 1.15, -0.16] },
});
/** Looking north at something in the next tile, with the lantern held out towards it. */
const aheadView = (t: number): Pose => ({
  head: [0, 1.6, 0.05], yaw: 12 * Math.sin(t * 1.6), pitch: -36 + 32 * Math.cos(t * SWEEP),
  lamp: [-0.16, 1.2, -0.2], hand: { at: [0.16, 1.1, -0.1] },
});

function still(id: string, plan: RoomPlan, view = wallView, plain = "plain/wall"): PerfCase {
  const room = new PassageRoom({ ...plan, start: view === aheadView ? 0 : 1 });
  return { id, plain, room, load: () => script(room, SECONDS, view) };
}
const ahead = (id: string, props: RoomPlan["props"], plan: RoomPlan = {}) => still(id, { ...plan, props }, aheadView, "plain/ahead");
export const inNext = (props: (ceiling: number) => PlannedProp[]) => (node: number, ceiling: number) => node === 1 ? props(ceiling) : [];

const PLAIN = { wall: "brick_plain", floor: "flagstone", ceiling: "slab" };

function wallCase(id: string, spans: readonly number[] | undefined, outer: boolean | undefined): PerfCase {
  const plan: RoomPlan = { column: outer ? 0 : 2 };
  const length = spans && !spans.includes(1) ? Math.max(...spans) : 1;
  if (length === 1) return still("wall/" + id, { ...plan, walls: node => node === 1 ? { W: id } : {} });
  const first = length === 3 ? 0 : 1;
  return still("wall/" + id, { ...plan, spans: node => node < first || node >= first + length ? {} :
    { W: { kitId: id, index: node - first, length, spanSeed: 106, isRoomWall: false } } });
}

/** Light, but in the hand they hide the lantern and with it everything else. */
const BULKY = ["small_crate"];

/** Heavier items stay on the floor, lighter ones are held up to the eyes. */
function itemCase(propId: string, massKg: number): PerfCase {
  if (massKg > 5 || BULKY.includes(propId)) return ahead("item/" + propId, inNext(() => [
    { id: "tested", role: "grabbable", propId, variantSeed: 0, localPos: [0, 0.002, 0], localYaw: 0.4 }]));
  const at: Point = [-0.12, 1.36, -0.05];
  const room = new PassageRoom({ props: node => node === 1
    ? [{ id: "tested", role: "grabbable", propId, variantSeed: 0, localPos: at, localYaw: 0.4 }] : [] });
  return { id: "item/" + propId, plain: "plain/wall", room, load: () => script(room, SECONDS, t => {
    const view = wallView(t);
    return { ...view, hand: { at: [at[0], at[1] + 0.05, at[2]], grip: t > -SETTLE + 0.015 } };
  }) };
}

/** One entry for every kind of thing the planner can put on a tile, apart from items. A missing one does not compile. */
export const OBJECTS: Record<Exclude<PlannedProp["role"], "grabbable">, (ceiling: number) => PlannedProp[]> = {
  coin: () => Array.from({ length: 14 }, (_, i) => ({ id: "coin" + i, role: "coin" as const, gem: i % 7 === 6,
    localPos: [((i % 5) - 2) * 0.06, 0.004, (Math.floor(i / 5) - 1) * 0.07] as const })),
  hook: () => [{ id: "hook", role: "hook", localPos: [-TILE / 2 + 0.14, 1.5, 0], localYaw: Math.PI / 2 }],
  chain: ceiling => [{ id: "chain", role: "chain", localPos: [0.05, ceiling, 0], localYaw: 0, linkCount: 10, hooked: true }],
  chest: () => [{ id: "chest", role: "chest", localPos: [0, 0, 0], localYaw: 0 }],
  curtain: ceiling => [{ id: "curtain", role: "curtain", localPos: [0, ceiling, 0], localYaw: 0 }],
};

export function catalogue(): PerfCase[] {
  ensureGeneratorsRegistered();
  return [
    still("plain/wall", {}),
    ahead("plain/ahead", undefined),
    ...listWallKits().filter(k => k.id !== PLAIN.wall).map(k => wallCase(k.id, k.supportedSpanLengths, k.allowOuterPerimeter)),
    ...listFloorKits().filter(k => k.id !== PLAIN.floor).map(k => still("floor/" + k.id, { floor: k.id })),
    ...listCeilingKits().filter(k => k.id !== PLAIN.ceiling).map(k => still("ceiling/" + k.id, { ceiling: k.id })),
    ...listItemBehaviors().map(b => itemCase(b.model.id, b.massKg)),
    ...Object.entries(OBJECTS).map(([role, props]) => ahead("object/" + role, inNext(props))),
  ];
}

/** Pick things up from the floor and throw them at the west wall, one after the other. */
function throwing(id: string, propId: string, count: number): PerfCase {
  const each = 1.7, places = Array.from({ length: count }, (_, i): Point => [-0.02, 0.004, (i - (count - 1) / 2) * 0.14]);
  const room = new PassageRoom({ props: node => node !== 1 ? [] : places.map((localPos, i) => (
    { id: "thrown" + i, role: "grabbable", propId, variantSeed: i, localPos, localYaw: 0 })) });
  return { id, plain: "plain/wall", room, load: () => script(room, count * each + 4, t => {
    const i = Math.min(count - 1, Math.max(0, Math.floor(t / each))), u = t - i * each;
    const low: Point = [places[i]![0], 0.075, places[i]![2]], high: Point = [0.02, 1.35, places[i]![2] * 0.5], rest = wallView(0).hand.at;
    const busy = t >= 0 && u < each;
    const at = !busy ? rest : u < 0.5 ? mix(rest, low, smooth(u / 0.4)) : mix(low, high, smooth((u - 0.55) / 0.6));
    return { ...wallView(t), yaw: 90, pitch: busy && u < 0.8 ? -45 : -8, hand: { at, grip: busy && u >= 0.45 && u < 1.3, trigger: busy && u >= 1.25 && u < 1.35, aim: [-1, 0, 0] } };
  }) };
}

/** Everything an item can do when it breaks. A new effect does not compile without its entry. */
const BREAKS: Record<ItemBreakEffect, PerfCase | null> = {
  none: null,
  potion_vapor_pop: throwing("moment/potions_on_one_wall", "potion_vial", 3),
  clay_vase_shards: throwing("moment/shattering_urns", "clay_vase", 2),
  wood_splinters: throwing("moment/breaking_crates", "small_crate", 2),
};

function curtainWalk(): PerfCase {
  const room = new PassageRoom({ start: 0, props: inNext(OBJECTS.curtain) });
  return { id: "moment/through_the_curtain", plain: "plain/ahead", room, load: () => script(room, 9, t => {
    const z = t < 0 ? 0.05 : 0.05 - 0.5 * (1 - Math.cos(t * 1.4));
    return { head: [0, 1.62, z], yaw: 0, pitch: -6, lamp: [-0.1, 1.15, z - 0.12], hand: { at: [0.15, 1.2, z - 0.2] } };
  }) };
}

/** The scripted right hand works the parts of these kinds, in this order. */
export function byHand(name: string, kinds: readonly MechanismKind[], plan: RoomPlan, view: (t: number) => Pose, plain: string, after = 2): PerfCase {
  const room = new PassageRoom(plan);
  let work: HandWork;
  return { id: "hand/" + name, plain, room, load: () => {
    work = new HandWork(kinds, SETTLE);
    return script(room, HandWork.seconds(kinds) + after, view);
  }, act: (elapsed, { dt, input, mechanisms }) => work.play(elapsed, dt, input, mechanisms) };
}

const atWall = (_t: number): Pose => ({ ...wallView(0), head: [0.12, 1.6, 0], pitch: -15 });
const atNext = (_t: number): Pose => ({ ...aheadView(0), pitch: -35 });

/** Which case works each kind of part by hand, or null when it only follows another part. A new kind does not compile without its entry. */
export const HAND_CASES: Record<MechanismKind, string | null> = {
  bolt: "hand/bolt", pull: "hand/stones", fracture: "hand/stones", crank: "hand/winch", lever: "hand/winch",
  push: "hand/push_stone", trace: "hand/trace", brake: "hand/brake", balcony_door: "hand/balcony_door",
  clamp: "hand/chest", lid: "hand/chest", gate: null, rising_gate: null,
  hoist: "hand/hoist", gear_crank: "hand/gears", scale: "hand/basket", axle: null, free_crank: null,
  // One small bronze part that turns. The lid of the same chest costs more.
  keyhole: null,
  // A bar on a short chain. Cheaper than the hoist.
  maw: null, gaze: null,
};

function handCases(): PerfCase[] {
  const wall = (id: string, east?: string): RoomPlan => ({ walls: node => node === 1 ? { W: id, ...east && { E: east } } : {} });
  return [
    byHand("bolt", ["bolt"], wall("sliding_bolt"), atWall, "plain/wall", 3),
    byHand("stones", ["pull", "fracture"], wall("loose_stone", "fractured_cache"), t => ({ ...atWall(t), head: [0, 1.6, 0.05] }), "plain/wall"),
    byHand("winch", ["crank", "lever"], { spans: node => ({ W: { kitId: "winch_gate", index: node, length: 3, spanSeed: 106, isRoomWall: false } }) }, atWall, "plain/wall"),
    byHand("push_stone", ["push"], { gateNode: 2 }, t => ({ ...atNext(t), head: [0, 1.6, 0.1], lamp: [-0.1, 1.15, 0.1] }), "plain/ahead", 7),
    byHand("trace", ["trace"], wall("trace_tablet"), atWall, "plain/wall"),
    byHand("brake", ["brake"], wall("depth_lift_brake"), atWall, "plain/wall", 3),
    byHand("balcony_door", ["balcony_door"], { column: 0, bottom: 2, start: 1, walls: node => node === 2 ? { N: "cliff_parapet", W: "cliff_parapet" } : {} },
      t => ({ ...atNext(t), pitch: -10 }), "plain/ahead", 3),
    byHand("chest", ["clamp", "clamp", "lid"], { start: 0, props: inNext(OBJECTS.chest) },
      t => ({ ...atNext(t), pitch: -50, lamp: [-0.05, 1.15, -0.22] }), "plain/ahead", 3),
    byHand("hoist", ["hoist"], machine("chain_hoist"), atWall, "plain/wall", 3),
    byHand("basket", ["scale"], machine("weigh_basket"), atWall, "plain/wall", 3),
    withGear(byHand("gears", ["gear_crank"], machine("gear_machine"), atWall, "plain/wall", 3)),
    tippingBarrel(), swingingChain(), drawing(),
  ];
}

/** A machine on the west wall that raises the gate ahead. What it needs lies behind the player, or there would be no gate. */
export const machine = (kit: string): RoomPlan => ({ gateNode: 2, drivenGates: true, walls: node => node === 1 ? { W: kit } : {},
  props: node => node ? [] : Object.entries(getWallKit(kit).opensGate ?? {}).flatMap(([propId, count]) => Array.from({ length: count }, (_, i): PlannedProp => (
    { id: `needed_${propId}_${i}`, role: "grabbable", propId, variantSeed: 0, localPos: [0.12 * i - 0.06, 0.004, 0.1], localYaw: 0 }))) });

/** The gear is on its axle from the start. */
export const withGear = (test: PerfCase): PerfCase => ({ ...test, act(elapsed, world) {
  if (!elapsed) world.director.mechanismProgress.set("gear_seat:1", 1);
  test.act!(elapsed, world);
} });

/** Fill a wall with chalk, in quick strokes up and down. */
function drawing(): PerfCase {
  const from: Point = [-0.1, 1.36, 0];
  const room = new PassageRoom({ props: node => node === 1
    ? [{ id: "tested", role: "grabbable", propId: "chalk_stub", variantSeed: 0, localPos: from, localYaw: 0.4 }] : [] });
  return { id: "hand/chalk", plain: "plain/wall", room, load: () => script(room, 7, t => {
    const u = Math.max(0, t), start: Point = [-TILE / 2 + 0.02, 1.36, 0.15], lift = Math.sin(u * 9);
    const at: Point = t < 0 ? mix(from, start, smooth((t + 1) / 0.8)) : [start[0], start[1] + 0.13 * lift, 0.15 - 0.045 * u];
    return { ...atWall(t), yaw: 90, hand: { at, grip: t > -SETTLE + 0.015 } };
  }) };
}

/** Pull the rim of the barrel over, let it rock back, and do it again. */
function tippingBarrel(): PerfCase {
  const room = new PassageRoom({ start: 0, props: inNext(() => [
    { id: "barrel", role: "grabbable", propId: "oak_barrel", variantSeed: 0, localPos: [0, 0.002, 0], localYaw: 0.4 }]) });
  return { id: "hand/barrel", plain: "plain/ahead", room, load: () => script(room, 6, t => {
    const u = t < 0 ? 0 : t % 3;
    const near: Point = [0, 0.7, -TILE + 0.19], pulled: Point = [0, 0.68, -TILE + 0.37], rest = atNext(0).hand.at;
    const at = u < 0.5 ? mix(rest, near, smooth(u / 0.45)) : u < 1.8 ? mix(near, pulled, smooth((u - 0.6) / 1.1)) : mix(pulled, rest, smooth((u - 1.8) / 0.5));
    return { ...atNext(t), pitch: -45, hand: { at, grip: u >= 0.5 && u < 1.8 } };
  }) };
}

/** Take the hanging chain, swing it around and let it fly. */
function swingingChain(): PerfCase {
  const room = new PassageRoom({ start: 0, props: inNext(OBJECTS.chain) });
  return { id: "hand/chain", plain: "plain/ahead", room, load: () => script(room, 6, t => {
    const u = t < 0 ? 0 : t % 3, still: Point = [0.05, CHAIN_GRIP, -TILE], rest = atNext(0).hand.at;
    const swung = (v: number): Point => [still[0] + 0.12 * Math.sin(v * 5), still[1] + 0.04, still[2] + 0.12 * Math.sin(v * 3.2)];
    const at = u < 0.6 ? mix(rest, still, smooth(u / 0.45)) : u < 2 ? mix(still, swung(u - 0.6), (u - 0.6) / 0.3) : mix(swung(1.4), rest, smooth((u - 2) / 0.5));
    return { ...atNext(t), pitch: -10, hand: { at, grip: u >= 0.55 && u < 2 } };
  }) };
}
const CHAIN_GRIP = 1.6;

function balconyView(): PerfCase {
  const room = new PassageRoom({ column: 0, bottom: 2, start: 2, walls: node => node === 2 ? { N: "cliff_parapet", W: "cliff_parapet" } : {} });
  return { id: "moment/balcony_view", plain: "plain/wall", room, load: () => script(room, 8, t => (
    { ...wallView(t), head: [0.05, 1.6, 0.05], yaw: 45 + 50 * Math.sin(t * 0.9), pitch: -8 + 14 * Math.cos(t * 1.3), lamp: [0.1, 1.1, 0.1] })) };
}

// Same view as plain/ahead. Repeat dense contacts against moving water and a vista.
function audioCase(): PerfCase {
  let beat = -1;
  const pool = { x: -0.5, y: 0, z: -0.5 };
  const arch = { x: 1, y: 1.5, z: -0.5 };
  return {
    ...ahead("moment/audio", undefined),
    audio(elapsed, sound) {
      if (elapsed === 0) {
        beat = -1;
        sound.setDungeonAmbience(0.065);
      }
      sound.setWaterProximity(pool);
      sound.setVistaProximity(0.5 + 0.5 * Math.sin(elapsed * 3), arch);
      const next = Math.floor((elapsed - SETTLE) * 2);
      if (next <= beat) return;
      beat = next;
      sound.playChainClank(0.9, 0, true, "strike", arch);
      if (beat % 2 === 0) sound.playGlassPop(0.9, pool);
      else sound.playCeramicShatter(0.9, pool);
      for (let i = 0; i < 8; i++) sound.playImpact("stone", "iron", 0.8);
    },
  };
}

function hallCase(): PerfCase {
  let beat = -1;
  const gate = { x: 0.65, y: 0.3, z: -1.1 };
  return {
    ...ahead("moment/hall", undefined),
    audio(elapsed, sound) {
      if (elapsed === 0) {
        beat = -1;
        sound.setDungeonAmbience(0.065);
      }
      const next = Math.floor((elapsed - SETTLE) / 2.8);
      if (next <= beat) return;
      beat = next;
      if (beat % 2) sound.playLatch(1, gate);
      else sound.playSlam(1, gate);
    },
  };
}

export const moments = (): PerfCase[] =>
  [...Object.values(BREAKS).filter(c => c !== null), curtainWalk(), balconyView(), audioCase(), hallCase(), ...handCases()];

/** Where each big object of the dungeon is measured. A new kind does not compile without its entry. */
export const PLACEMENT_CASES: Record<Placement["kind"], string> = {
  gate: "hand/push_stone", gate_stone: "wall/push_stone", balcony: "moment/balcony_view",
  barrel: "hand/barrel", chest: "hand/chest", curtain: "moment/through_the_curtain", part: "item/oak_gear",
};

export const RECORDED = "recorded/quest3_course_sample.rec.json.gz";
/** The bundled walk, or any Lab or Course recording from `recordings/`. */
function recorded(id: string): PerfCase {
  const name = id.slice("recorded/".length);
  return { id, load: async () => {
    const response = await fetch(id === RECORDED ? "/test/fixtures/recordings/" + name : "/__dev/recordings/" + encodeURIComponent(name));
    if (!response.ok) throw new Error("Recording unavailable: " + name);
    // Some servers already unpack the fixture.
    const blob = await response.blob(), magic = new Uint8Array(await blob.slice(0, 2).arrayBuffer());
    const packed = magic[0] === 0x1f && magic[1] === 0x8b;
    const clip: InputClip = await new Response(packed ? blob.stream().pipeThrough(new DecompressionStream("gzip")) : blob).json();
    if (!clip.frames?.every(f => f.headQuat && f.dt > 0) || !["course", "lab"].includes(clip.fixture.mode))
      throw new Error("Choose a Lab or Course recording with head rotations");
    return clip;
  } };
}

export const replayCases = (): PerfCase[] => [...catalogue(), ...moments(), recorded(RECORDED)];

export function findCase(id: string): PerfCase {
  const found = replayCases().find(c => c.id === id);
  if (found) return found;
  if (/^recorded\/[\w.-]+\.rec\.json$/.test(id)) return recorded(id);
  throw new Error("Unknown case " + id);
}

/**
 * Where every other model is measured, or null when nobody sees it during play. Items, walls, floors and ceilings
 * get their cases by themselves. A test fails when a model is missing here.
 */
export const MODEL_CASES: Record<string, string | null> = {
  lantern: "plain/wall", gold_coin: "object/coin", hanging_chain: "object/chain", ceiling_handle: "object/hook",
  chain_curtain: "object/curtain", oak_chest: "object/chest", barred_gate: "hand/push_stone", push_stone: "wall/push_stone",
  elevator_pedestal: "lobby/looking_around",
  portcullis_gate: "wall/winch_gate", wall_lever: "wall/winch_gate", wood_crank: "wall/winch_gate",
  // Only while adjusting the play area, and a tablet that no wall uses any more.
  move_handle: null, rotate_handle: null, lore_plate: null,
};
