import * as THREE from "three";
import type { GameApp } from "../../src/core/gameApp.js";
import { DESKTOP_ROOM_PRESETS } from "../../src/core/playArea.js";
import { gridToWorld, type FrameInput, type HandState } from "../../src/core/types.js";
import { gateKey, machineKey } from "../../src/generators/walls/passageGate.js";
import { NullXrAnchorService } from "../../src/input/xrAnchorProvider.js";
import { buildSimulatedRoomPolygon, type IXrRuntime } from "../../src/input/xrRuntime.js";
import type { DungeonDirector } from "../../src/world/dungeonDirector.js";

/** A short one that passes every kind of big object. A test checks that this stays true. */
export const EXPEDITION_SEED = 770;
export const EXPEDITION_ROOM = DESKTOP_ROOM_PRESETS[2]!;

/** More floors would only repeat the same work and overheat the headset. */
export const FLOORS_WALKED = 2;
/** On purpose, new shaders appear only behind the scenery of the lifts. */
export const loadsShaders = (id: string) => id.startsWith("lift/");
export const EXPEDITION_CASES: readonly string[] = [
  "lobby/looking_around", "lift/from_lobby", "lift/in_the_dark", "lift/into_dungeon",
  ...Array.from({ length: FLOORS_WALKED }, (_, i) => i + 1).flatMap(n => [`arrival/floor_${n}`, `walk/floor_${n}`, `lift/cableway_${n}`]),
  `arrival/floor_${FLOORS_WALKED + 1}`,
];

/** Follows the part before it without a break, so its first frames count too. */
export const continues = (id: string) => id === "lift/in_the_dark" || id === "lift/into_dungeon";

/** The real game builds the tiles ahead of the player, so new buffers are normal there. */
export const buildsTiles = (id: string) => EXPEDITION_CASES.includes(id);

const WALK = 0.65, HEAD = 1.6;
const LOOK_AROUND = 9, ARRIVE = 7;
/** No part takes this many seconds unless something in the game changed. */
const LONGEST = 150;

/** Shortest way on the graph, from tile to tile. */
export function route(director: DungeonDirector, from: number, to: number): number[] {
  const back = new Map<number, number>([[from, from]]), queue = [from];
  for (const id of queue) {
    if (id === to) break;
    for (const next of director.session.getNeighbors(id)) if (!back.has(next)) { back.set(next, id); queue.push(next); }
  }
  if (!back.has(to)) return [from];
  const path = [to];
  while (path[0] !== from) path.unshift(back.get(path[0]!)!);
  return path;
}

/** The lift at the end of the floor, or the end of the path while the lift is not built yet. */
export const goalOf = (director: DungeonDirector) =>
  director.getDepthLiftBrakePlacement()?.nodeId ?? director.session.getTimeline().at(-1)!;

/** What a push on the hidden stone or a finished machine does. */
export function openGate(director: DungeonDirector, stoneNode: number) {
  director.mechanismProgress.set(director.placements.gateAt(stoneNode)?.driven ? machineKey(stoneNode) : `push_stone:${stoneNode}`, 1);
  if (!director.mechanismProgress.get(gateKey(stoneNode))) director.mechanismProgress.set(gateKey(stoneNode), 1e-3);
}

/**
 * Plays an expedition through the real game: lobby, brake, two floors, both cableways and the arrival on the third floor.
 * It replaces the headset's input, so every run walks the same path at the same speed.
 */
export class ExpeditionPlayer implements IXrRuntime {
  readonly isEmulator = false;
  readonly anchorService = new NullXrAnchorService();
  readonly headPos = new THREE.Vector3(0, HEAD, 0);
  readonly headQuat = new THREE.Quaternion();
  segment = EXPEDITION_CASES[0]!;
  done = false;

  private app!: GameApp;
  private time = 0;
  private entered = 0;
  private yaw = 0;
  private readonly left = new THREE.Vector3(-0.2, 1, 0);
  private readonly right = new THREE.Vector3(0.2, 1, 0);
  private readonly grips = { left: false, right: false };
  private readonly before = { left: { pos: new THREE.Vector3(), grip: false }, right: { pos: new THREE.Vector3(), grip: false } };
  private pull = -1;
  private waited = 0;
  /** The tile the player stands on or walks to. */
  private standing = 0;

  constructor(private readonly passthrough: boolean) {}

  attach(app: GameApp) {
    this.app = app;
    const { services } = app;
    services.setWorldSeed(EXPEDITION_SEED);
    services.enterLobby();
    this.headPos.copy(this.besideLift()).setY(HEAD);
  }

  isPassthrough() { return this.passthrough; }
  supportsEmulatorTesting() { return false; }
  readBoundaryPolygon() { return buildSimulatedRoomPolygon(EXPEDITION_ROOM); }
  setTileSize() {}
  pulseLeftHaptic() {}
  pulseRightHaptic() {}
  tickAnchor() { return null; }
  getHeadPose() {
    return { pos: this.headPos.clone(), forwardXZ: new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw)) };
  }

  update(dt: number): FrameInput {
    this.time += dt;
    if (this.app) this.play(dt);
    if (this.age > LONGEST) throw new Error(`The expedition is stuck in ${this.segment}: ${this.whereabouts()}`);
    const hand = (side: "left" | "right"): HandState => {
      const pos = this[side].clone(), last = this.before[side], gripDown = this.grips[side];
      const state: HandState = { source: "controller", pos, quat: new THREE.Quaternion().setFromAxisAngle(THREE.Object3D.DEFAULT_UP, this.yaw),
        aimDir: new THREE.Vector3(0, -1, 0), linearVel: pos.clone().sub(last.pos).divideScalar(dt), gripDown,
        gripPressed: gripDown && !last.grip, gripReleased: !gripDown && last.grip, triggerDown: false, triggerPressed: false, triggerReleased: false };
      last.pos.copy(pos);
      last.grip = gripDown;
      return state;
    };
    const leftHand = hand("left"), rightHand = hand("right");
    return { headPos: this.headPos.clone(), headQuat: this.headQuat.clone(), lanternTargetPos: leftHand.pos!.clone(),
      leftHand, rightHand, leftHandPos: leftHand.pos, rightHandPos: rightHand.pos,
      uiRaycaster: new THREE.Raycaster(rightHand.pos!.clone(), new THREE.Vector3(0, -1, 0)),
      uiTriggerDown: false, uiTriggerPressed: false, uiTriggerReleased: false, stickX: 0, stickY: 0 };
  }

  private enter(segment: string) {
    if (segment === this.segment) return;
    this.segment = segment;
    this.entered = this.time;
    this.waited = 0;
  }

  private get age() { return this.time - this.entered; }
  private get director() { return this.app.services.getDirector(); }

  private whereabouts() {
    const { director } = this, { guard } = this.app.services, at = guard.getActiveNodeId();
    const head = this.headPos.toArray().map(n => n.toFixed(2)).join(" "), next = route(director, at, goalOf(director))[1];
    return `tile ${at}, next ${next}${next !== undefined && director.isEdgeBlocked(at, next) ? " (blocked)" : ""}, goal ${goalOf(director)}, head at ${head}`;
  }

  private center(node: number) {
    return gridToWorld(this.director.session.getNodes()[node]!.tile, this.director.transform, HEAD);
  }

  /** A step away from the lift, towards the middle of the room. */
  private besideLift() {
    const lift = this.center(this.director.startNodeId), inward = lift.clone().setY(0).negate();
    if (inward.length() < 0.1) inward.set(0, 0, 1);
    return lift.addScaledVector(inward.normalize(), 0.9);
  }

  private look(dt: number, yaw: number, pitch: number) {
    const turn = Math.atan2(Math.sin(yaw - this.yaw), Math.cos(yaw - this.yaw));
    this.yaw += Math.max(-2.4 * dt, Math.min(2.4 * dt, turn));
    this.headQuat.setFromEuler(new THREE.Euler(pitch, this.yaw, 0, "YXZ"));
  }

  private toward(from: THREE.Vector3, to: THREE.Vector3, step: number) {
    const gap = to.clone().sub(from), length = gap.length();
    from.add(length > step ? gap.multiplyScalar(step / length) : gap);
    return length <= step;
  }

  private rest(side: "left" | "right", ahead: number, y: number) {
    const s = side === "left" ? -1 : 1, forward = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    return this.headPos.clone().setY(y).addScaledVector(forward, ahead).add(new THREE.Vector3(-forward.z, 0, forward.x).multiplyScalar(s * 0.12));
  }

  private play(dt: number) {
    const phase = this.app.currentPhase, floor = this.director.depth;
    if (phase === "lobby") {
      this.lobby(dt);
    } else if (phase === "descending") {
      const { segment } = this;
      if (segment.startsWith("walk/")) this.enter(`lift/cableway_${floor}`);
      // The game loads while everything is black. Slow frames there must not hide the visible ones.
      else if (this.app.services.elevator.dark) this.enter("lift/in_the_dark");
      else if (segment === "lift/in_the_dark") this.enter("lift/into_dungeon");
      else if (segment.startsWith("lobby/")) this.enter("lift/from_lobby");
      this.look(dt, this.yaw + 0.6 * dt * Math.cos(this.age * 0.5), -0.12);
      if (!this.segment.startsWith("lift/cableway")) this.toward(this.left, this.rest("left", 0.15, 1), 1.5 * dt);
      this.toward(this.right, this.rest("right", 0.1, 1), 1.5 * dt);
    } else {
      if (this.segment.startsWith("lift/")) this.enter(`arrival/floor_${floor}`);
      if (this.segment.startsWith("arrival/")) this.arrive(dt, floor);
      else this.walk(dt);
      this.toward(this.right, this.rest("right", 0.05, 1), 2 * dt);
    }
  }

  private lobby(dt: number) {
    const lift = this.center(this.director.startNodeId), brake = this.app.services.lobby.pedestal;
    if (this.age < LOOK_AROUND) {
      const facing = Math.atan2(this.headPos.x - lift.x, this.headPos.z - lift.z);
      this.look(dt, facing + 1.1 * Math.sin(this.age * 0.9), -0.3 + 0.2 * Math.cos(this.age * 1.3));
      this.toward(this.right, this.rest("right", 0.1, 1), 1.5 * dt);
      return;
    }
    const there = this.toward(this.headPos, lift, WALK * dt), grip = brake.grip();
    this.look(dt, Math.atan2(this.headPos.x - grip.x, this.headPos.z - grip.z), -0.35);
    if (!there) return;
    // Take the wooden handle, pull it all the way down and let go.
    if (this.pull < 0) {
      this.grips.right = false;
      if (this.toward(this.right, grip, 1.5 * dt)) this.pull = 0;
      return;
    }
    this.pull += dt;
    this.grips.right = this.pull < 1.1;
    if (this.pull > 0.15 && this.pull < 0.95) this.right.y -= 0.32 * dt;
    if (this.pull > 2.5) this.pull = -1;
  }

  private arrive(dt: number, floor: number) {
    const { lantern, carry } = this.app.services;
    this.look(dt, this.yaw + 0.9 * dt, -0.15);
    if (carry.owner !== "left") {
      const grip = lantern.getGripPosition();
      const reached = this.toward(this.left, grip, 1.5 * dt);
      // Let go for a moment after a failed try, because only a new squeeze takes hold.
      this.grips.left = reached && !this.grips.left;
      return;
    }
    this.grips.left = true;
    this.toward(this.left, this.headPos.clone().setY(1.12).add(new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw)).multiplyScalar(0.12)), 1 * dt);
    if (this.age > ARRIVE) {
      if (floor > FLOORS_WALKED) { this.done = true; return; }
      this.standing = this.app.services.guard.getActiveNodeId();
      this.enter(`walk/floor_${floor}`);
    }
  }

  private walk(dt: number) {
    const { director, standing } = this, center = this.center(standing);
    this.aim(dt, center);
    if (!this.toward(this.headPos, center, WALK * dt)) return;
    const next = route(director, standing, goalOf(director))[1];
    if (next === undefined) {
      this.waited += dt;
      if (this.waited > 1) director.mechanismProgress.set(`depth_lift:${standing}`, 1);
    } else if (director.isEdgeBlocked(standing, next)) {
      this.aim(dt, this.center(next));
      const gate = director.placements.gateAt(standing);
      if (gate) openGate(director, gate.stoneNode);
    } else this.standing = next;
  }

  private aim(dt: number, target: THREE.Vector3) {
    const gap = target.clone().sub(this.headPos).setY(0);
    const facing = gap.length() > 0.04 ? Math.atan2(-gap.x, -gap.z) : this.yaw;
    this.look(dt, facing + 0.25 * Math.sin(this.age * 1.7) * (gap.length() > 0.04 ? 1 : 0), -0.2 + 0.18 * Math.sin(this.age * 1.1));
    const lead = gap.length() > 0.04 ? gap.normalize().multiplyScalar(0.15) : new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw)).multiplyScalar(0.12);
    this.toward(this.left, this.headPos.clone().setY(1.12).add(lead), 1.6 * dt);
  }
}
