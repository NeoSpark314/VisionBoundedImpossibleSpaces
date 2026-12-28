import { PhysicsInspector } from "../development/physicsInspector.js";
import { ContactFeedback } from "./contactFeedback.js";
import { CoinSystem } from "./coinSystem.js";
import { ChainSystem } from "./chainSystem.js";
import { BreakEffects } from "./breakEffects.js";
import type { PropHapticCallbacks } from "./interactionContracts.js";
import { PhysicalPalm } from "../physics/physicalPalm.js";
import { PhysicalGrab } from "../physics/physicalGrab.js";
import { ContactSpace, PickupFocus } from "./contactSpace.js";
import { prepareCasters } from "../graphics/renderQuality.js";
import type RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";
import type { SoundEngine } from "../audio/soundEngine.js";
import { gridToWorld, rotateLocalXZ, type FrameInput, type HandState } from "../core/types.js";
import { getPropGenerator } from "../generators/core/registry.js";
import { WallInteractions } from "./wallInteractions.js";
import type { PropBuildResult, WallMechanism, WallMountAnchor } from "../generators/core/types.js";
import { buildUrn } from "../generators/props/dynamic/clayVase.js";
import type { MaterialLibrary } from "../graphics/materialLibrary.js";
import type { ChainBrushDisturber } from "../physics/pendulumChain.js";
import type { PhysicsWorld } from "../physics/physicsWorld.js";
import { DungeonContentPlanner, type PlannedProp } from "./contentPlanner.js";
import type { DungeonDirector } from "./dungeonDirector.js";
import { getItemBehavior, type ItemBehaviorSpec } from "./itemBehaviors.js";

interface LiveGrabbable {
  readonly id: string;
  readonly propId: string;
  readonly behavior: ItemBehaviorSpec;
  readonly variantSeed: number;
  ownerNodeId: number;
  readonly built: PropBuildResult<Record<string, unknown>>;
  readonly body: RAPIER.RigidBody;
  readonly colliderHandle: number;
  shelfOrigin?: THREE.Vector3;
  lastImpact: number;
  held: boolean;
  armTimer: number;
  broken: boolean;
  disposed: boolean;
  shelfNormal?: THREE.Vector3;
  readonly originNode: number;
  readonly urn?: WallMountAnchor["urn"];
  readonly grabLocalOffset: THREE.Vector3;
}

interface LiveStaticDecor {
  readonly ownerNodeId: number;
  readonly built: PropBuildResult<Record<string, unknown>>;
}

const DIRECT_GRAB_RADIUS = 0.125;
// Vertical reach for floor pickups. Horizontal eligibility still uses the lantern cutoff.
const ASSIST_GRAB_RANGE = 1.65;
const ASSIST_GRAB_COS = Math.cos((20 * Math.PI) / 180);

/**
 * Pure VR-first dynamic prop & physics interaction host.
 *
 * Level placement lives strictly in `DungeonContentPlanner`, item properties live in
 * `itemBehaviors.ts`, and shelf coordinates come from `WallMountAnchor`s emitted by
 * wall kits—so art, level generation, and item behaviors iterate independently.
 */
export class WorldPropManager {
  readonly root = new THREE.Group();
  readonly pullStats = { launched: 0, caught: 0 };
  readonly feel = { haptics: 1, speed: 1 };
  private readonly wallInteractions = new WallInteractions();
  readonly planner = new DungeonContentPlanner();

  private readonly physics: PhysicsWorld;
  private readonly mats: MaterialLibrary;
  private readonly sound: SoundEngine;
  private readonly unsubscribeContact: () => void;

  private readonly mountedNodes = new Set<number>();
  private readonly coins: CoinSystem;
  private readonly grabbables = new Map<string, LiveGrabbable>();
  private readonly grabbableByCollider = new Map<number, LiveGrabbable>();
  private readonly chains: ChainSystem;
  private readonly staticDecors: LiveStaticDecor[] = [];
  private readonly effects: BreakEffects;

  private readonly space = new ContactSpace();
  private readonly focus = new PickupFocus();
  private inspector?: PhysicsInspector;
  inspect(enabled: boolean) {
    this.inspector?.dispose();
    this.inspector = enabled ? new PhysicsInspector(this.root) : undefined;
  }
  private readonly feedback: ContactFeedback;
  private readonly palm: PhysicalPalm;
  private aimed = "";
  private aimTime = 0;
  private readonly grip: PhysicalGrab;
  private flight?: { prop: LiveGrabbable; start: THREE.Vector3; lip: THREE.Vector3;
    goal: THREE.Vector3; elapsed: number; duration: number; fromShelf: boolean };
  private heldPropId: string | null = null;
  private pendingImpacts: Array<{ prop: LiveGrabbable; impulse: number }> = [];

  private elapsed = 0;
  private lastDirectorSeed: number | null = null;

  constructor(physics: PhysicsWorld, mats: MaterialLibrary, sound: SoundEngine, private architecture?: THREE.Group) {
    this.physics = physics;
    this.feedback = new ContactFeedback(mats, sound, architecture);
    this.coins = new CoinSystem(this.root, mats, sound, this.space);
    this.chains = new ChainSystem(this.root, mats, sound, this.space);
    this.effects = new BreakEffects(this.root, physics, mats);
    this.grip = new PhysicalGrab(physics);
    this.palm = new PhysicalPalm(physics);
    this.mats = mats;
    this.sound = sound;
    this.root.name = "dungeon_props_root";

    this.unsubscribeContact = this.physics.onContactForce((hA, hB, impulse) => {
      const pA = this.grabbableByCollider.get(hA);
      const pB = this.grabbableByCollider.get(hB);
      if (pA && !pA.broken && !pA.disposed && pA.armTimer <= 0) {
        this.pendingImpacts.push({ prop: pA, impulse });
      }
      if (pB && !pB.broken && !pB.disposed && pB.armTimer <= 0) {
        this.pendingImpacts.push({ prop: pB, impulse });
      }
    });
  }

  getTotalCoins(): number {
    return this.coins.total;
  }

  getHeldPropId(): string | null {
    return this.heldPropId;
  }

  getActiveCounts(): { coins: number; grabbables: number; chains: number; shards: number } {
    return {
      coins: this.coins.count,
      grabbables: this.grabbables.size,
      chains: this.chains.count,
      shards: this.effects.count,
    };
  }

  /**
   * Reconcile spawned props with the current visible tile set $V_\square$.
   * Pass `getMountAnchors` from `TileReconciler` so alcove shelf props snap flush to real wall geometry.
   */
  sync(
    director: DungeonDirector,
    activeNodeId: number,
    getMountAnchors?: (nodeId: number) => readonly WallMountAnchor[]
  ): void {
    if (this.lastDirectorSeed !== director.worldSeed) {
      this.clear();
      this.lastDirectorSeed = director.worldSeed;
    }

    this.space.sync(director, activeNodeId);
    const vis = director.getVisibleWorld(activeNodeId);
    const visibleNodeIds = new Set<number>();

    for (const cell of vis.cells) {
      if (!cell.isFloor || cell.virtualNodeId === null || cell.kind === null) continue;
      const nid = cell.virtualNodeId;
      visibleNodeIds.add(nid);
      if (this.mountedNodes.has(nid)) continue;

      const plan = this.planner.getTilePlan(director, nid, cell.kind, cell.walls);
      const anchors = getMountAnchors ? getMountAnchors(nid) : [];
      const anchorProps =
        this.planner.planAnchorProps(director.worldSeed, nid, anchors);
      this.mountPlannedProps(director, nid, cell.tile, [...plan.props, ...anchorProps]);
      this.mountedNodes.add(nid);
    }

    this.chains.syncWalls();
    for (const nid of [...this.mountedNodes]) {
      if (visibleNodeIds.has(nid)) continue;
      this.unmountNodeProps(nid);
      this.mountedNodes.delete(nid);
    }
  }

  /** Step coins, grabbing, throwing, shattering, hanging chains, and transient shards. */
  update(
    dt: number,
    input: FrameInput,
    lanternWorldPos: THREE.Vector3,
    director: DungeonDirector,
    haptics: PropHapticCallbacks,
    pauseOpen = false,
    activeNodeId?: number,
    mechanisms: readonly WallMechanism[] = [],
    headForward = input.uiRaycaster.ray.direction,
    leftGrip?: THREE.Vector3
  ): void {
    const stepDt = Math.min(0.05, Math.max(0.001, dt));
    this.elapsed += stepDt;

    if (pauseOpen) {
      this.focus.show([]);
      this.cancelFlight();
      this.wallInteractions.cancel();
      this.pendingImpacts.length = 0;
      return;
    }
    // Keep the strongest simultaneous event on each actuator, including coin clusters.
    const output = haptics;
    let left = 0, right = 0, leftMs = 0, rightMs = 0;
    haptics = {
      pulseRightHaptic: (s, ms = 24) => { if (s > right) { right = s; rightMs = ms; } },
      pulseLeftHaptic: (s, ms = 24) => { if (s > left) { left = s; leftMs = ms; } },
    };
    const rightHand = input.rightHandPos === null && this.architecture && input.rightHand?.aimDir
      ? this.desktopPalm(input.headPos, input.rightHand) : input.rightHand;
    const leftHandPos = input.leftHandPos ? leftGrip ?? input.leftHandPos : null;

    this.space.eye.copy(input.headPos);
    this.space.focus(director, activeNodeId, this.mats.lanternXZUniform.value);
    this.focus.show([]);
    this.syncBodies(stepDt);
    if (!rightHand?.pos) {
      this.palm.clear();
      const dropped = this.heldPropId && this.grabbables.get(this.heldPropId);
      if (dropped) this.releaseHeldProp(dropped, haptics, activeNodeId);
      this.chains.release();
      this.cancelFlight();
      this.aimed = "";
    }
    const usingWall = this.wallInteractions.update(
      stepDt, mechanisms, director, activeNodeId, input, this.mats.lanternXZUniform.value,
      !this.flight && !this.heldPropId && !this.chains.held, this.sound, haptics,
      (id, nodeId, pos, part) => {
        const normal = new THREE.Vector3(0, 0, 1).transformDirection(part.root.matrixWorld);
        this.coins.spawn(id, nodeId, pos, director.getNodeState(nodeId), null, normal, part.key);
      },
      part => {
        const id = part.key + ":stone";
        this.spawnGrabbable(id, "secret_brick", 0, part.nodeId,
          part.root.localToWorld(new THREE.Vector3(0, 0, 0.12)), 0, director.getNodeState(part.nodeId));
        const stone = this.grabbables.get(id);
        if (stone) this.grabProp(stone, haptics, rightHand?.quat);
      }, this.flight?.prop.built.root.position, this.heldPropId
        ? this.grabbables.get(this.heldPropId)?.built.root.position : undefined
    );
    this.coins.syncPockets(director);
    if (rightHand?.pos && !usingWall) {
      if (this.flight) this.stepFlight(stepDt, rightHand, haptics);
      else this.handleRightHandActions(rightHand, haptics, activeNodeId, stepDt);
    }
    if (rightHand?.pos) {
      const hit = this.palm.update(this.space.eye, rightHand.pos, !!(this.heldPropId || this.flight), stepDt);
      if (hit && !usingWall) {
        this.feedback.palm(this.palm.position, hit.impulse, this.physics.surfaces.get(hit.other),
          this.grabbableByCollider.get(hit.other)?.behavior, mechanisms, director, haptics);
      }
    }
    this.feedback.tick(stepDt);
    if (rightHand?.pos && !usingWall && !this.flight && !this.chains.held)
      this.feedback.gesture(rightHand, this.heldPropId ? this.grabbables.get(this.heldPropId)?.behavior : undefined,
        mechanisms, director, haptics);
    this.resolveImpacts(director, haptics);
    this.coins.update(stepDt, rightHand, director, haptics, this.feel.speed, !this.flight);
    this.stepChains(stepDt, rightHand, leftHandPos, lanternWorldPos, input.headPos, haptics, headForward);
    this.effects.update(stepDt);
    if (this.inspector) {
      const sockets = [...this.grabbables.values()].map(g => new THREE.Vector3().copy(g.body.worldCom()));
      for (const hand of [input.leftHand, input.rightHand]) if (hand?.pos) sockets.push(hand.pos);
      this.inspector.update(this.physics, sockets);
    }
    if (right && this.feel.haptics) output.pulseRightHaptic(Math.min(1, right * this.feel.haptics), rightMs);
    if (left && this.feel.haptics) output.pulseLeftHaptic(Math.min(1, left * this.feel.haptics), leftMs);
  }

  clear(resetCoins = true): void {
    this.aimed = "";
    this.palm.clear();
    this.feedback.reset();
    this.grip.release();
    this.focus.dispose();
    this.flight = undefined;
    this.wallInteractions.reset();
    this.heldPropId = null;
    this.pendingImpacts = [];

    this.coins.clear(resetCoins);

    for (const g of this.grabbables.values()) {
      g.disposed = true;
      this.root.remove(g.built.root);
      this.physics.removeDynamicBody(g.body);
      g.built.dispose();
    }
    this.grabbables.clear();
    this.grabbableByCollider.clear();

    this.chains.clear();

    for (const d of this.staticDecors) {
      this.root.remove(d.built.root);
      d.built.dispose();
    }
    this.staticDecors.length = 0;

    this.effects.clear();
    this.mountedNodes.clear();
    if (resetCoins) {
      this.pullStats.launched = this.pullStats.caught = 0;
      this.lastDirectorSeed = null;
      this.planner.clear();
    }
  }

  dispose(): void {
    this.inspect(false);
    this.unsubscribeContact();
    this.clear(true);
  }

  // ---------------------------------------------------------------------------
  // Planned Prop Mounting / Unmounting
  // ---------------------------------------------------------------------------

  private mountPlannedProps(
    director: DungeonDirector,
    nodeId: number,
    tile: readonly [number, number],
    planned: readonly PlannedProp[]
  ): void {
    const tf = director.transform;
    const yaw = tf.rotationYaw ?? 0;
    const center = gridToWorld([tile[0], tile[1]], tf, 0);
    const state = director.getNodeState(nodeId);

    const toWorld = (localPos: readonly [number, number, number]): THREE.Vector3 => {
      const r = rotateLocalXZ(localPos[0], localPos[2], yaw);
      return new THREE.Vector3(center.x + r.x, localPos[1], center.z + r.z);
    };

    for (const item of planned) {
      const wp = toWorld(item.localPos);
      if (item.role === "coin") {
        const normal = item.shelfYaw === undefined ? undefined :
          new THREE.Vector3(0, 0, 1).applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw + item.shelfYaw);
        this.coins.spawn(item.id, nodeId, wp, state, null, normal);
      } else if (item.role === "grabbable") {
        this.spawnGrabbable(item.id, item.propId, item.variantSeed, nodeId, wp, yaw + item.localYaw, state, item.onShelf, item.urn);
      } else if (item.role === "chain") {
        this.chains.spawn(item.id, nodeId, wp, item.linkCount, yaw + item.localYaw);
      } else {
        const built = getPropGenerator(item.propId).build(this.mats, undefined, item.variantSeed);
        built.root.position.copy(wp);
        built.root.rotation.y = yaw + item.localYaw;
        this.root.add(built.root);
        prepareCasters(built.root);
        this.staticDecors.push({ ownerNodeId: nodeId, built });
      }
    }
  }

  private spawnGrabbable(
    id: string,
    propId: string,
    variantSeed: number,
    ownerNodeId: number,
    worldPos: THREE.Vector3,
    rotY: number,
    state: { brokenIds: Record<string, boolean> },
    onShelf = false, urn?: WallMountAnchor["urn"]
  ): void {
    if (state.brokenIds[id] || this.grabbables.has(id)) return;
    const behavior = getItemBehavior(propId);
    if (!behavior) return;

    const built = urn ? buildUrn(this.mats, urn) : getPropGenerator(propId).build(this.mats, undefined, variantSeed);
    const quat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rotY);
    built.root.position.copy(worldPos);
    built.root.quaternion.copy(quat);
    this.root.add(built.root);

    prepareCasters(built.root);
    const hint = built.colliderHint ?? { kind: "sphere" as const, center: [0, 0.08, 0] as const, radius: 0.08 };
    const { body, collider } = this.physics.createDynamicPropBody(hint, worldPos, quat, {
      mass: behavior.massKg,
      restitution: behavior.restitution,
      friction: behavior.friction,
    });

    const com = built.sockets.centerOfMass as THREE.Object3D | undefined;
    const grabLocalOffset = com ? com.position.clone().negate() : new THREE.Vector3(0, -0.08, 0);

    const live: LiveGrabbable = {
      id,
      propId,
      behavior,
      variantSeed,
      ownerNodeId,
      built,
      body,
      colliderHandle: collider.handle,
      shelfOrigin: onShelf ? worldPos.clone() : undefined, lastImpact: -1,
      held: false,
      armTimer: 0.45,
      broken: false,
      disposed: false,
      grabLocalOffset, originNode: ownerNodeId, urn,
      shelfNormal: onShelf ? new THREE.Vector3(0, 0, 1).applyQuaternion(quat) : undefined,
    };
    this.grabbables.set(id, live);
    this.grabbableByCollider.set(collider.handle, live);
  }

  private unmountNodeProps(nodeId: number): void {
    this.coins.unmount(nodeId);
    for (const [id, g] of [...this.grabbables.entries()]) {
      if (g.ownerNodeId === nodeId && !g.held) {
        if (this.flight?.prop === g) this.cancelFlight();
        g.disposed = true;
        this.root.remove(g.built.root);
        this.physics.removeDynamicBody(g.body);
        this.grabbableByCollider.delete(g.colliderHandle);
        g.built.dispose();
        this.grabbables.delete(id);
      }
    }
    if (this.pendingImpacts.length > 0) {
      this.pendingImpacts = this.pendingImpacts.filter((e) => !e.prop.disposed && !e.prop.broken);
    }
    this.chains.unmount(nodeId);
    for (let i = this.staticDecors.length - 1; i >= 0; i--) {
      const d = this.staticDecors[i]!;
      if (d.ownerNodeId === nodeId) {
        this.root.remove(d.built.root);
        d.built.dispose();
        this.staticDecors.splice(i, 1);
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Right-Hand Grab, Throw, Chain Whip & Magnetic Coin Force-Pull
  // ---------------------------------------------------------------------------

  private handleRightHandActions(
    hand: HandState,
    haptics: PropHapticCallbacks,
    activeNodeId: number | undefined, dt: number
  ): void {
    const handPos = hand.pos!;
    const aimDir = hand.aimDir;

    if (this.heldPropId) {
      const prop = this.grabbables.get(this.heldPropId);
      if (!prop || prop.broken || prop.disposed || !this.physics.isBodyAlive(prop.body)) {
        this.heldPropId = null;
        this.grip.release();
      } else {
        const toss = hand.triggerPressed && aimDir ? aimDir : undefined;
        if (toss || hand.gripReleased || !hand.gripDown || !this.grip.follow(handPos, hand.quat))
          this.releaseHeldProp(prop, haptics, activeNodeId, toss);
        return;
      }
    }

    if (this.chains.follow(hand)) return;

    const target = this.findGrabbableForHand(handPos, aimDir);
    const direct = target && target.built.root.localToWorld(
      target.grabLocalOffset.clone().negate()).distanceTo(handPos) <= DIRECT_GRAB_RADIUS;
    if (!direct && this.chains.tryGrab(hand, haptics)) return;

    if (target && (hand.gripPressed || !hand.gripDown || this.aimed === target.id)) {
      this.showFocus([target], dt, haptics);
      if (hand.gripPressed) {
        this.focus.show([]);
        if (target.shelfNormal) this.sound.playContact("scrape", .33);
        if (direct) this.grabProp(target, haptics, hand.quat);
        else {
          const goal = this.grip.pull(target.body);
          const start = goal.clone();
          const lip = this.space.lip(start, target.shelfNormal);
          this.pullStats.launched++;
          this.flight = { prop: target, start, lip, elapsed: 0, goal,
            duration: Math.min(.42, .2 + start.distanceTo(handPos) * .23), fromShelf: !!target.shelfNormal };
          haptics.pulseRightHaptic(.16, 12);
        }
      }
      return;
    }
    const cluster = this.coins.target(hand, haptics);
    if (!hand.gripDown) this.showFocus(cluster, dt, haptics);
  }

  private showFocus(items: readonly { id: string; built: { root: THREE.Object3D } }[], dt: number, haptics: PropHapticCallbacks) {
    const id = items[0]?.id ?? "";
    if (id !== this.aimed) {
      this.aimed = id;
      this.aimTime = 0;
    }
    if (!id) return;
    this.focus.show(items.map(item => item.built.root));
    this.aimTime += dt;
    if (this.aimTime >= .075 && this.aimTime - dt < .075) haptics.pulseRightHaptic(.09, 9);
  }

  private cancelFlight() {
    const flight = this.flight;
    if (!flight) return;
    this.flight = undefined;
    this.grip.release();
  }

  private stepFlight(dt: number, hand: HandState, haptics: PropHapticCallbacks) {
    const f = this.flight!;
    const g = f.prop;
    if (!hand.gripDown || !hand.pos || !this.space.clear(f.lip, hand.pos) ||
        !this.space.visible(g.ownerNodeId, g.built.root.position)) {
      this.cancelFlight();
      return;
    }
    const t = Math.min(1, (f.elapsed += dt * this.feel.speed) / f.duration);
    const u = f.fromShelf ? Math.max(0, (t - .36) / .64) : t;
    if (f.fromShelf && t < .36) {
      f.goal.lerpVectors(f.start, f.lip, t / .36);
      f.goal.y += .012 * Math.sin(Math.PI * t / .36);
    } else {
      f.goal.lerpVectors(f.lip, hand.pos, u*u*(3-2*u));
      f.goal.y += .09 * Math.sin(Math.PI*u);
    }
    if (t === 1 && hand.pos.distanceTo(g.body.worldCom()) <= .055) {
      this.flight = undefined;
      this.pullStats.caught++;
      this.grabProp(g, haptics, hand.quat);
    } else if (f.elapsed > f.duration + .3) this.cancelFlight();
  }

  private findGrabbableForHand(
    handPos: THREE.Vector3,
    aimDir: THREE.Vector3 | null
  ): LiveGrabbable | null {
    let bestDirect: LiveGrabbable | null = null;
    let bestDirectDist = DIRECT_GRAB_RADIUS;
    let bestAssist: LiveGrabbable | null = null;
    let bestAssistScore = Infinity;

    const wp = new THREE.Vector3();
    const toObj = new THREE.Vector3();

    for (const g of this.grabbables.values()) {
      if (g.broken || g.disposed || g.held) continue;
      const com = g.built.sockets.centerOfMass as THREE.Object3D | undefined;
      if (com) com.getWorldPosition(wp);
      else g.built.root.getWorldPosition(wp);

      if (!this.space.visible(g.ownerNodeId, wp) || !this.space.canReach(wp, g.shelfNormal, handPos)) continue;
      const dist = wp.distanceTo(handPos);
      if (dist < bestDirectDist) {
        bestDirectDist = dist;
        bestDirect = g;
      } else if (aimDir && dist <= ASSIST_GRAB_RANGE) {
        toObj.subVectors(wp, handPos).divideScalar(Math.max(1e-4, dist));
        const align = toObj.dot(aimDir);
        if (align >= ASSIST_GRAB_COS) {
          const score = (1 - align + dist * .015) * (this.aimed === g.id ? .78 : 1);
          if (score < bestAssistScore) {
            bestAssistScore = score;
            bestAssist = g;
          }
        }
      }
    }
    return bestDirect ?? bestAssist;
  }

  private grabProp(prop: LiveGrabbable, haptics: PropHapticCallbacks, rotation?: THREE.Quaternion | null): void {
    this.feedback.grabbed();
    this.heldPropId = prop.id;
    prop.held = true;
    prop.shelfNormal = undefined;
    this.aimed = "";
    this.grip.hold(prop.body, rotation);
    prop.armTimer = 0;
    this.sound.playGrabPop(true);
    haptics.pulseRightHaptic(Math.min(.55, .19 + prop.behavior.massKg * .31), 23);
  }

  private releaseHeldProp(
    prop: LiveGrabbable,
    haptics: PropHapticCallbacks, activeNodeId?: number, aim?: THREE.Vector3
  ): void {
    this.grip.release(aim);
    this.heldPropId = null;
    prop.held = false;
    if (activeNodeId !== undefined) prop.ownerNodeId = activeNodeId;
    this.sound.playGrabPop(false);
    haptics.pulseRightHaptic(0.22, 18);
  }

  // ---------------------------------------------------------------------------
  // Per-Frame Simulation Steps
  // ---------------------------------------------------------------------------

  private syncBodies(dt: number) {
    for (const g of this.grabbables.values()) {
      if (g.broken || g.disposed || !this.physics.isBodyAlive(g.body)) continue;
      g.armTimer = Math.max(0, g.armTimer - dt);
      g.built.root.position.copy(g.body.translation());
      g.built.root.quaternion.copy(g.body.rotation());
      if (g.shelfOrigin && g.built.root.position.distanceTo(g.shelfOrigin) > .105)
        g.shelfNormal = undefined;
    }
  }

  private resolveImpacts(director: DungeonDirector, haptics: PropHapticCallbacks) {
    if (this.pendingImpacts.length > 0) {
      const impacts = this.pendingImpacts;
      this.pendingImpacts = [];
      for (const { prop, impulse } of impacts) {
        if (prop.broken || prop.disposed || !this.physics.isBodyAlive(prop.body)) continue;
        const lv = prop.body.linvel();
        const speed = Math.hypot(lv.x, lv.y, lv.z);
        const beh = prop.behavior;

        // Sustained grip pressure alone must never shatter an item or buzz repeatedly.
        const driven = prop.held || this.flight?.prop === prop;
        const hardHit = impulse > (driven ? .62 : .16);
        const shouldBreak = beh.breakEffect !== "none" && hardHit &&
          ((beh.breakImpulse !== null && impulse > beh.breakImpulse * (driven ? 1.25 : 1)) ||
           (beh.breakSpeed !== null && speed > beh.breakSpeed));
        const onset = this.elapsed - prop.lastImpact > .12;
        if (impulse > .15) prop.lastImpact = this.elapsed;
        if (shouldBreak) {
          this.breakItem(prop, director, haptics);
        } else if (onset && impulse > .15) {
          this.feedback.impact(beh, impulse);
          if (prop.held) haptics.pulseRightHaptic(Math.min(.8, impulse * .65), 18);
        }
      }
    }
  }

  private desktopPalm(eye: THREE.Vector3, hand: HandState): HandState {
    const aim = hand.aimDir!;
    let reach = .32;
    for (const { normal, center, half } of this.space.walls) {
      const rate = normal.dot(aim);
      if (rate >= -.01) continue;
      const distance = (normal.dot(center) - normal.dot(eye)) / rate;
      if (distance < 0 || distance > reach + .085) continue;
      const d = eye.clone().addScaledVector(aim, distance).sub(center);
      if (Math.abs(d.x * normal.z - d.z * normal.x) < half)
        reach = Math.min(reach, Math.max(.025, distance - .085));
    }
    return { ...hand, pos: eye.clone().addScaledVector(aim, reach) };
  }

  private breakItem(
    prop: LiveGrabbable,
    director: DungeonDirector,
    haptics: PropHapticCallbacks
  ): void {
    if (prop.broken || prop.disposed) return;
    if (this.flight?.prop === prop) this.cancelFlight();
    if (prop.held) {
      this.grip.release();
      this.heldPropId = null;
    }
    prop.broken = true;
    prop.disposed = true;
    const worldPos = prop.built.root.position.clone();
    const worldQuat = prop.built.root.quaternion.clone();
    const inheritVel = this.physics.isBodyAlive(prop.body)
      ? prop.body.linvel()
      : { x: 0, y: 0, z: 0 };

    director.getNodeState(prop.originNode).brokenIds[prop.id] = true;
    this.root.remove(prop.built.root);
    this.physics.removeDynamicBody(prop.body);
    this.grabbableByCollider.delete(prop.colliderHandle);
    prop.built.dispose();
    this.grabbables.delete(prop.id);

    const beh = prop.behavior;
    if (beh.breakEffect === "clay_vase_shards") {
      this.sound.playCeramicShatter(0.92);
      haptics.pulseRightHaptic(0.45, 32);
      this.effects.spawnCeramicShards(prop.variantSeed, worldPos, worldQuat, inheritVel, prop.urn);
    } else if (beh.breakEffect === "potion_vapor_pop") {
      this.sound.playGlassPop(0.88);
      haptics.pulseRightHaptic(0.36, 24);
      this.effects.spawnVaporBurst(prop.variantSeed, worldPos.clone().add(new THREE.Vector3(0, 0.06, 0)));
    } else {
      this.sound.playCeramicShatter(0.7);
      haptics.pulseRightHaptic(0.38, 26);
    }

    if (beh.breakLootCoins) {
      const [minC, maxC] = beh.breakLootCoins;
      const state = director.getNodeState(prop.ownerNodeId);
      const count = minC + (Math.abs(prop.variantSeed) % Math.max(1, maxC - minC + 1));
      for (let k = 0; k < count; k++) {
        const a = (k / count) * Math.PI * 2 + 0.4;
        const popOrigin = worldPos.clone().add(new THREE.Vector3(0, 0.12, 0));
        const popVel = new THREE.Vector3(Math.cos(a) * 0.55, 1.35 + k * 0.15, Math.sin(a) * 0.55);
        this.coins.spawn(`${prop.id}_loot_${k}`, prop.ownerNodeId, popOrigin, state, popVel);
      }
    }
  }

  private stepChains(
    dt: number,
    rightHand: HandState | undefined,
    leftHandPos: THREE.Vector3 | null,
    lanternWorldPos: THREE.Vector3,
    headPos: THREE.Vector3,
    haptics: PropHapticCallbacks, forward: THREE.Vector3
  ): void {
    const disturbers: ChainBrushDisturber[] = [
      { worldPos: lanternWorldPos, radius: 0.095, handSide: "left" },
      { worldPos: headPos, radius: 0.14 },
    ];
    if (rightHand?.pos) {
      disturbers.push({
        worldPos: this.palm.position,
        worldVel: this.palm.velocity,
        radius: .055,
        handSide: "right",
      });
    }
    if (leftHandPos) {
      disturbers.push({ worldPos: leftHandPos, radius: 0.08, handSide: "left" });
    }

    for (const g of this.grabbables.values()) {
      if (g.shelfNormal || this.flight?.prop === g || !this.physics.isBodyAlive(g.body)) continue;
      const velocity = new THREE.Vector3().copy(g.body.linvel());
      if (!velocity || velocity.lengthSq() < .04) continue;
      disturbers.push({ worldPos: g.built.root.localToWorld(g.grabLocalOffset.clone().negate()),
        worldVel: velocity, radius: .075, handSide: g.held ? "right" : undefined });
    }
    this.chains.update(dt, disturbers, headPos, forward, haptics);
  }
}
