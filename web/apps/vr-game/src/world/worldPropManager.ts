import { ContactSpace, PickupFocus } from "./contactSpace.js";
import { FOG_FAR_RATIO } from "../graphics/lighting.js";
import { prepareCasters } from "../graphics/renderQuality.js";
import type RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";
import type { SoundEngine } from "../audio/soundEngine.js";
import { gridToWorld, rotateLocalXZ, type FrameInput, type HandState } from "../core/types.js";
import { getPropGenerator } from "../generators/core/registry.js";
import { WallInteractions } from "./wallInteractions.js";
import type { PropBuildResult, WallMechanism, WallMountAnchor } from "../generators/core/types.js";
import { hashInt } from "../generators/core/uvTools.js";
import { buildClayVaseShards, buildUrn } from "../generators/props/dynamic/clayVase.js";
import type { HangingChainSockets } from "../generators/props/dynamic/hangingChain.js";
import type { MaterialLibrary } from "../graphics/materialLibrary.js";
import { PendulumChainController, type ChainBrushDisturber } from "../physics/pendulumChain.js";
import type { PhysicsWorld } from "../physics/physicsWorld.js";
import { DungeonContentPlanner, type PlannedProp } from "./contentPlanner.js";
import type { DungeonDirector } from "./dungeonDirector.js";
import { getItemBehavior, type ItemBehaviorSpec } from "./itemBehaviors.js";

export interface PropHapticCallbacks {
  readonly pulseLeftHaptic: (strength: number, durationMs?: number) => void;
  readonly pulseRightHaptic: (strength: number, durationMs?: number) => void;
}

interface LiveCoin {
  shelfNormal?: THREE.Vector3;
  pocket?: string;
  readonly id: string;
  readonly ownerNodeId: number;
  readonly built: PropBuildResult<Record<string, unknown>>;
  readonly basePos: THREE.Vector3;
  popVel: THREE.Vector3 | null;
  floorY: number;
  spinPhase: number;
  pull: {
    delay: number;
    elapsed: number;
    duration: number;
    startPos: THREE.Vector3;
    arcMid: THREE.Vector3;
  } | null;
  collected: boolean;
}

interface LiveGrabbable {
  readonly id: string;
  readonly propId: string;
  readonly behavior: ItemBehaviorSpec;
  readonly variantSeed: number;
  ownerNodeId: number;
  readonly built: PropBuildResult<Record<string, unknown>>;
  readonly body: RAPIER.RigidBody;
  readonly colliderHandle: number;
  held: boolean;
  armTimer: number;
  broken: boolean;
  disposed: boolean;
  shelfNormal?: THREE.Vector3;
  readonly originNode: number;
  readonly urn?: WallMountAnchor["urn"];
  readonly grabLocalOffset: THREE.Vector3;
}

interface LiveChain {
  readonly id: string;
  readonly ownerNodeId: number;
  readonly built: PropBuildResult<HangingChainSockets>;
  readonly controller: PendulumChainController;
  clankCooldown: number;
  taut: boolean;
  brushing: boolean;
}

interface LiveStaticDecor {
  readonly ownerNodeId: number;
  readonly built: PropBuildResult<Record<string, unknown>>;
}

interface TransientShard {
  readonly built: PropBuildResult<Record<string, unknown>>;
  readonly body: RAPIER.RigidBody;
  age: number;
  maxAge: number;
}

interface TransientVaporBurst {
  readonly mesh: THREE.Mesh;
  age: number;
  maxAge: number;
}

const MAX_ACTIVE_SHARDS = 25;
const FORCE_PULL_RANGE = 1.95;
const FORCE_PULL_COS_HALF_ANGLE = Math.cos((38 * Math.PI) / 180);
const DIRECT_COIN_RADIUS = 0.28;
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
  private readonly coins = new Map<string, LiveCoin>();
  private readonly grabbables = new Map<string, LiveGrabbable>();
  private readonly grabbableByCollider = new Map<number, LiveGrabbable>();
  private readonly chains = new Map<string, LiveChain>();
  private readonly staticDecors: LiveStaticDecor[] = [];
  private readonly shards: TransientShard[] = [];
  private readonly bursts: TransientVaporBurst[] = [];

  private readonly space = new ContactSpace();
  private readonly eye = new THREE.Vector3();
  private readonly focus = new PickupFocus();
  private tapDelay = 0;
  private shakeDelay = 0;
  private readonly lastVelocity = new THREE.Vector3();
  private touching = false;
  private readonly knockRay = new THREE.Raycaster();
  private aimed = "";
  private aimTime = 0;
  private flight?: { prop: LiveGrabbable; start: THREE.Vector3; lip: THREE.Vector3;
    rotation: THREE.Quaternion; elapsed: number; duration: number; fromShelf: boolean };
  private heldPropId: string | null = null;
  private heldChainId: string | null = null;
  private pendingImpacts: Array<{ prop: LiveGrabbable; impulse: number }> = [];

  private totalCoins = 0;
  private plingStreak = 0;
  private plingIdleTimer = 0;
  private elapsed = 0;
  private lastDirectorSeed: number | null = null;

  constructor(physics: PhysicsWorld, mats: MaterialLibrary, sound: SoundEngine, private architecture?: THREE.Group) {
    this.physics = physics;
    this.mats = mats;
    this.sound = sound;
    this.root.name = "dungeon_props_root";

    this.unsubscribeContact = this.physics.onContactForce((hA, hB, impulse) => {
      const pA = this.grabbableByCollider.get(hA);
      const pB = this.grabbableByCollider.get(hB);
      if (pA && !pA.held && !pA.broken && !pA.disposed && pA.armTimer <= 0) {
        this.pendingImpacts.push({ prop: pA, impulse });
      }
      if (pB && !pB.held && !pB.broken && !pB.disposed && pB.armTimer <= 0) {
        this.pendingImpacts.push({ prop: pB, impulse });
      }
    });
  }

  getTotalCoins(): number {
    return this.totalCoins;
  }

  getHeldPropId(): string | null {
    return this.heldPropId;
  }

  getActiveCounts(): { coins: number; grabbables: number; chains: number; shards: number } {
    return {
      coins: this.coins.size,
      grabbables: this.grabbables.size,
      chains: this.chains.size,
      shards: this.shards.length,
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

    for (const ch of this.chains.values()) ch.controller.setRoom(this.space.walls);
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
    headForward = input.uiRaycaster.ray.direction
  ): void {
    const stepDt = Math.min(0.05, Math.max(0.001, dt));
    this.elapsed += stepDt;

    if (this.plingIdleTimer > 0) {
      this.plingIdleTimer = Math.max(0, this.plingIdleTimer - stepDt);
      if (this.plingIdleTimer === 0) this.plingStreak = 0;
    }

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
    const leftHandPos = input.leftHandPos ?? input.leftHand?.pos ?? null;

    this.eye.copy(input.headPos);
    this.space.focus(director, activeNodeId, this.mats.lanternXZUniform.value);
    this.focus.show([]);
    if (!rightHand?.pos) {
      if (this.heldChainId) this.chains.get(this.heldChainId)?.controller.setGrab(null);
      this.heldChainId = null;
      this.cancelFlight();
      this.aimed = "";
    }
    const usingWall = this.wallInteractions.update(
      stepDt, mechanisms, director, activeNodeId, input, this.mats.lanternXZUniform.value,
      !this.flight && !this.heldPropId && !this.heldChainId, this.sound, haptics,
      (id, nodeId, pos, part) => {
        this.spawnCoin(id, nodeId, pos, director.getNodeState(nodeId));
        const coin = this.coins.get(id);
        if (coin) {
          coin.pocket = part.key;
          coin.shelfNormal = new THREE.Vector3(0, 0, 1).transformDirection(part.root.matrixWorld);
        }
      },
      part => {
        const id = part.key + ":stone";
        this.spawnGrabbable(id, "secret_brick", 0, part.nodeId,
          part.root.localToWorld(new THREE.Vector3(0, 0, 0.12)), 0, director.getNodeState(part.nodeId));
        const stone = this.grabbables.get(id);
        if (stone) this.grabProp(stone, haptics);
      }, this.flight?.prop.built.root.position, this.heldPropId
        ? this.grabbables.get(this.heldPropId)?.built.root.position : undefined
    );
    for (const coin of this.coins.values()) {
      if (coin.pocket) coin.built.root.visible = !!coin.pull || director.wallProgress.get(coin.pocket) === 1;
    }
    if (rightHand?.pos && !usingWall) {
      if (this.flight) this.stepFlight(stepDt, rightHand, haptics);
      else this.handleRightHandActions(rightHand, haptics, activeNodeId, stepDt);
    }
    this.tapDelay -= stepDt;
    this.shakeDelay -= stepDt;
    if (rightHand?.pos && !usingWall && !this.flight && !this.heldChainId)
      this.touchRoom(rightHand, mechanisms, director, haptics);
    this.stepGrabbables(stepDt, rightHand, director, haptics);
    this.stepCoins(stepDt, rightHand, director, haptics);
    this.stepChains(stepDt, rightHand, leftHandPos, lanternWorldPos, input.headPos, haptics, headForward);
    this.stepTransients(stepDt);
    if (right && this.feel.haptics) output.pulseRightHaptic(Math.min(1, right * this.feel.haptics), rightMs);
    if (left && this.feel.haptics) output.pulseLeftHaptic(Math.min(1, left * this.feel.haptics), leftMs);
  }

  clear(resetCoins = true): void {
    this.aimed = "";
    this.touching = false;
    this.tapDelay = this.shakeDelay = 0;
    this.focus.dispose();
    this.flight = undefined;
    this.wallInteractions.reset();
    this.heldPropId = null;
    this.heldChainId = null;
    this.pendingImpacts = [];

    for (const c of this.coins.values()) {
      this.root.remove(c.built.root);
      c.built.dispose();
    }
    this.coins.clear();

    for (const g of this.grabbables.values()) {
      g.disposed = true;
      this.root.remove(g.built.root);
      this.physics.removeDynamicBody(g.body);
      g.built.dispose();
    }
    this.grabbables.clear();
    this.grabbableByCollider.clear();

    for (const ch of this.chains.values()) {
      this.root.remove(ch.built.root);
      ch.built.dispose();
    }
    this.chains.clear();

    for (const d of this.staticDecors) {
      this.root.remove(d.built.root);
      d.built.dispose();
    }
    this.staticDecors.length = 0;

    for (const s of this.shards) {
      this.root.remove(s.built.root);
      this.physics.removeDynamicBody(s.body);
      s.built.dispose();
    }
    this.shards.length = 0;

    for (const b of this.bursts) {
      this.root.remove(b.mesh);
      b.mesh.geometry.dispose();
    }
    this.bursts.length = 0;

    this.mountedNodes.clear();
    this.plingStreak = 0;
    this.plingIdleTimer = 0;
    if (resetCoins) {
      this.pullStats.launched = this.pullStats.caught = 0;
      this.totalCoins = 0;
      this.lastDirectorSeed = null;
      this.planner.clear();
    }
  }

  dispose(): void {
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
        this.spawnCoin(item.id, nodeId, wp, state);
        const coin = this.coins.get(item.id);
        if (coin && item.shelfYaw !== undefined)
          coin.shelfNormal = new THREE.Vector3(0, 0, 1).applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw + item.shelfYaw);
      } else if (item.role === "grabbable") {
        this.spawnGrabbable(item.id, item.propId, item.variantSeed, nodeId, wp, yaw + item.localYaw, state, item.onShelf, item.urn);
      } else if (item.role === "chain") {
        this.spawnChain(item.id, nodeId, wp, item.linkCount, yaw + item.localYaw);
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

  private spawnCoin(
    id: string,
    ownerNodeId: number,
    worldPos: THREE.Vector3,
    state: { collectedIds: Record<string, boolean> },
    popVel: THREE.Vector3 | null = null
  ): void {
    if (state.collectedIds[id] || this.coins.has(id)) return;
    const built = getPropGenerator("gold_coin").build(this.mats, undefined, 0);
    built.root.position.copy(worldPos);
    built.root.rotation.y = hashInt(17, id.length + Math.round(worldPos.x * 100), 5) * Math.PI * 2;
    this.root.add(built.root);
    this.coins.set(id, {
      id,
      ownerNodeId,
      built,
      basePos: worldPos.clone(),
      popVel,
      floorY: popVel ? 0.002 : worldPos.y,
      spinPhase: Math.random() * Math.PI * 2,
      pull: null,
      collected: false,
    });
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

    // The full wall collider intentionally seals the recess. Hold the item
    // on its visual shelf until grabbed, then use normal grab/release physics.
    if (onShelf) body.setBodyType(this.physics.rapier.RigidBodyType.KinematicPositionBased, true);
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

  private spawnChain(
    id: string,
    ownerNodeId: number,
    anchorWorldPos: THREE.Vector3,
    linkCount: number,
    rotY: number
  ): void {
    if (this.chains.has(id)) return;
    const built = getPropGenerator<HangingChainSockets, { linkCount?: number }>("hanging_chain").build(
      this.mats,
      { linkCount }
    );
    built.root.position.copy(anchorWorldPos);
    built.root.rotation.y = rotY;
    this.root.add(built.root);
    prepareCasters(built.root);
    const controller = new PendulumChainController(
      built.root,
      built.sockets.links,
      built.sockets.anchorTop
    );
    this.chains.set(id, { id, ownerNodeId, built, controller, clankCooldown: 0, taut: false, brushing: false });
  }

  private unmountNodeProps(nodeId: number): void {
    for (const [id, c] of [...this.coins.entries()]) {
      if (c.ownerNodeId === nodeId) {
        this.root.remove(c.built.root);
        c.built.dispose();
        this.coins.delete(id);
      }
    }
    for (const [id, g] of [...this.grabbables.entries()]) {
      if (g.ownerNodeId === nodeId && !g.held) {
        if (this.flight?.prop === g) this.flight = undefined;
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
    for (const [id, ch] of [...this.chains.entries()]) {
      if (ch.ownerNodeId === nodeId) {
        if (this.heldChainId === id) this.heldChainId = null;
        this.root.remove(ch.built.root);
        ch.built.dispose();
        this.chains.delete(id);
      }
    }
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
      } else if (hand.triggerPressed && aimDir) {
        const q = hand.quat ?? new THREE.Quaternion();
        const releasePos = prop.grabLocalOffset.clone().applyQuaternion(q).add(handPos);
        const tossVel = aimDir.clone().multiplyScalar(5.0).add(new THREE.Vector3(0, 1.15, 0));
        this.releaseHeldProp(prop, releasePos, q, tossVel, haptics, activeNodeId);
        return;
      } else if (hand.gripReleased || !hand.gripDown) {
        const q = hand.quat ?? new THREE.Quaternion();
        const releasePos = prop.grabLocalOffset.clone().applyQuaternion(q).add(handPos);
        const throwVel = hand.linearVel.clone().multiplyScalar(1.18);
        this.releaseHeldProp(prop, releasePos, q, throwVel, haptics, activeNodeId);
        return;
      } else {
        return;
      }
    }

    if (this.heldChainId) {
      const ch = this.chains.get(this.heldChainId);
      if (!ch || hand.gripReleased || !hand.gripDown) {
        if (ch) ch.controller.setGrab(null, undefined, hand.linearVel);
        this.heldChainId = null;
        this.sound.playChainClank(0.45);
      } else {
        ch.controller.setGrab(ch.controller.getGrabbedIndex(), handPos);
        return;
      }
    }

    const target = this.findGrabbableForHand(handPos, aimDir);
    const direct = target && target.built.root.localToWorld(
      target.grabLocalOffset.clone().negate()).distanceTo(handPos) <= DIRECT_GRAB_RADIUS;
    if (!direct) {
      for (const ch of this.chains.values()) {
        const idx = ch.controller.findClosestLink(handPos, 0.16);
        if (idx === null) continue;
        const linkPos = ch.built.sockets.links[idx]!.getWorldPosition(new THREE.Vector3());
        if (this.space.visible(ch.ownerNodeId, linkPos) && this.space.clear(handPos, linkPos)) {
          if (!hand.gripPressed) return;
          this.heldChainId = ch.id;
          ch.controller.setGrab(idx, handPos);
          this.sound.playChainClank(0.42);
          haptics.pulseRightHaptic(0.28, 22);
          return;
        }
      }
    }

    if (target && (hand.gripPressed || !hand.gripDown || this.aimed === target.id)) {
      this.showFocus([target], dt, haptics);
      if (hand.gripPressed) {
        this.focus.show([]);
        if (target.shelfNormal) this.sound.playContact("scrape", .33);
        if (direct) this.grabProp(target, haptics);
        else {
          const start = target.built.root.position.clone();
          const lip = this.lip(start, target.shelfNormal);
          this.pullStats.launched++;
          this.flight = { prop: target, start, lip, elapsed: 0, rotation: target.built.root.quaternion.clone(),
            duration: Math.min(.42, .2 + start.distanceTo(handPos) * .23), fromShelf: !!target.shelfNormal };
          target.body.setBodyType(this.physics.rapier.RigidBodyType.KinematicPositionBased, true);
          haptics.pulseRightHaptic(.16, 12);
        }
      }
      return;
    }
    {
      const cluster: LiveCoin[] = [];
      let launchBatch = 0;
      const toCoin = new THREE.Vector3();
      for (const coin of this.coins.values()) {
        if (coin.collected || coin.pull || !this.canTakeCoin(coin, handPos)) continue;
        toCoin.subVectors(coin.built.root.position, handPos);
        const dist = toCoin.length();
        if (dist > FORCE_PULL_RANGE) continue;

        const inDirectPalm = dist <= DIRECT_COIN_RADIUS;
        const inAimCone =
          aimDir !== null && dist > 1e-4 && toCoin.dot(aimDir) / dist >= FORCE_PULL_COS_HALF_ANGLE;
        if (!inDirectPalm && !inAimCone) continue;

        cluster.push(coin);
        if (!hand.gripDown) continue;
        const startPos = coin.built.root.position.clone();
        const arcMid = startPos.clone().lerp(handPos, 0.5);
        if (coin.shelfNormal) arcMid.addScaledVector(coin.shelfNormal, .11);
        arcMid.y += 0.12 + Math.min(0.18, dist * 0.12);
        coin.popVel = null;
        coin.pull = {
          delay: launchBatch * 0.065,
          elapsed: 0,
          duration: Math.max(0.16, Math.min(0.32, 0.14 + dist * 0.1)),
          startPos,
          arcMid,
        };
        launchBatch++;
      }
      if (!hand.gripDown) this.showFocus(cluster, dt, haptics);
      if (launchBatch > 0) haptics.pulseRightHaptic(0.2, 16);
    }
  }

  private lip(point: THREE.Vector3, normal?: THREE.Vector3) {
    return normal ? point.clone().addScaledVector(normal, .16) : point;
  }

  private canReach(p: THREE.Vector3, normal: THREE.Vector3 | undefined, hand: THREE.Vector3) {
    if (normal && (normal.dot(this.eye) < normal.dot(p) - .025 ||
        normal.dot(hand) < normal.dot(p) - .025)) return false;
    const lip = this.lip(p, normal);
    if (!this.space.clear(this.eye, lip)) return false;
    // Fingers can already be inside the mouth. The shelf seal is intentional.
    if (normal && p.distanceToSquared(hand) < .125 ** 2 &&
        normal.dot(hand) >= normal.dot(p) - .025) return true;
    return this.space.clear(lip, hand);
  }

  private canTakeCoin(coin: LiveCoin, hand: THREE.Vector3) {
    const p = coin.built.root.position;
    return coin.built.root.visible && this.space.visible(coin.ownerNodeId, p) &&
      this.canReach(p, coin.shelfNormal, hand);
  }

  private showFocus(items: (LiveCoin | LiveGrabbable)[], dt: number, haptics: PropHapticCallbacks) {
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
    const { prop, start, rotation } = flight;
    if (!this.physics.isBodyAlive(prop.body)) return;
    if (prop.shelfNormal) {
      prop.body.setTranslation(start, true);
      prop.body.setRotation(rotation, true);
      prop.body.setNextKinematicTranslation(start);
      prop.body.setNextKinematicRotation(rotation);
      prop.built.root.position.copy(start);
      prop.built.root.quaternion.copy(rotation);
    } else {
      prop.body.setBodyType(this.physics.rapier.RigidBodyType.Dynamic, true);
      prop.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      prop.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    }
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
    const q = hand.quat ?? new THREE.Quaternion();
    const root = g.built.root;
    if (f.fromShelf && t < .36) {
      root.position.lerpVectors(f.start, f.lip, t / .36);
      root.position.y += .012 * Math.sin(Math.PI * t / .36);
    } else {
      g.shelfNormal = undefined;
      const end = g.grabLocalOffset.clone().applyQuaternion(q).add(hand.pos);
      root.position.lerpVectors(f.lip, end, u * u * (3 - 2 * u));
      root.position.y += .09 * Math.sin(Math.PI * u);
      root.quaternion.slerpQuaternions(f.rotation, q, u);
    }
    g.body.setNextKinematicTranslation(root.position);
    g.body.setNextKinematicRotation(root.quaternion);
    if (t === 1) {
      this.flight = undefined;
      this.pullStats.caught++;
      this.grabProp(g, haptics);
    }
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

      if (!this.space.visible(g.ownerNodeId, wp) || !this.canReach(wp, g.shelfNormal, handPos)) continue;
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

  private grabProp(prop: LiveGrabbable, haptics: PropHapticCallbacks): void {
    this.shakeDelay = .21;
    this.heldPropId = prop.id;
    prop.held = true;
    prop.shelfNormal = undefined;
    this.aimed = "";
    prop.body.setBodyType(this.physics.rapier.RigidBodyType.KinematicPositionBased, true);
    this.sound.playGrabPop(true);
    haptics.pulseRightHaptic(Math.min(.55, .19 + prop.behavior.massKg * .31), 23);
  }

  private releaseHeldProp(
    prop: LiveGrabbable,
    releasePos: THREE.Vector3,
    releaseQuat: THREE.Quaternion,
    linearVel: THREE.Vector3,
    haptics: PropHapticCallbacks,
    activeNodeId?: number
  ): void {
    this.heldPropId = null;
    prop.held = false;
    prop.armTimer = 0.03;
    if (activeNodeId !== undefined) prop.ownerNodeId = activeNodeId;
    if (prop.disposed || !this.physics.isBodyAlive(prop.body)) return;

    prop.body.setBodyType(this.physics.rapier.RigidBodyType.Dynamic, true);
    prop.body.setTranslation({ x: releasePos.x, y: releasePos.y, z: releasePos.z }, true);
    prop.body.setRotation({ x: releaseQuat.x, y: releaseQuat.y, z: releaseQuat.z, w: releaseQuat.w }, true);
    prop.body.setLinvel({ x: linearVel.x, y: linearVel.y, z: linearVel.z }, true);
    prop.body.setAngvel(
      {
        x: (Math.random() - 0.5) * 4.5,
        y: (Math.random() - 0.5) * 4.5,
        z: (Math.random() - 0.5) * 4.5,
      },
      true
    );
    prop.built.root.position.copy(releasePos);
    prop.built.root.quaternion.copy(releaseQuat);
    this.sound.playGrabPop(false);
    haptics.pulseRightHaptic(0.22, 18);
  }

  // ---------------------------------------------------------------------------
  // Per-Frame Simulation Steps
  // ---------------------------------------------------------------------------

  private stepGrabbables(
    dt: number,
    rightHand: HandState | undefined,
    director: DungeonDirector,
    haptics: PropHapticCallbacks
  ): void {
    const targetPos = new THREE.Vector3();
    for (const g of this.grabbables.values()) {
      if (g.broken || g.disposed || !this.physics.isBodyAlive(g.body)) continue;
      if (g.armTimer > 0) g.armTimer = Math.max(0, g.armTimer - dt);

      if (this.flight?.prop === g) continue;
      if (g.held && rightHand?.pos) {
        const q = rightHand.quat ?? new THREE.Quaternion();
        targetPos.copy(g.grabLocalOffset).applyQuaternion(q).add(rightHand.pos);
        g.body.setNextKinematicTranslation({ x: targetPos.x, y: targetPos.y, z: targetPos.z });
        g.body.setNextKinematicRotation({ x: q.x, y: q.y, z: q.z, w: q.w });
        g.built.root.position.copy(targetPos);
        g.built.root.quaternion.copy(q);
      } else {
        const t = g.body.translation();
        const r = g.body.rotation();
        g.built.root.position.set(t.x, t.y, t.z);
        g.built.root.quaternion.set(r.x, r.y, r.z, r.w);
      }
    }

    this.knockShelves();
    if (this.pendingImpacts.length > 0) {
      const impacts = this.pendingImpacts;
      this.pendingImpacts = [];
      for (const { prop, impulse } of impacts) {
        if (prop.broken || prop.disposed || prop.held || prop.shelfNormal || this.flight?.prop === prop || !this.physics.isBodyAlive(prop.body)) continue;
        const lv = prop.body.linvel();
        const speed = Math.hypot(lv.x, lv.y, lv.z);
        const beh = prop.behavior;

        const shouldBreak =
          beh.breakEffect !== "none" &&
          ((beh.breakImpulse !== null && impulse > beh.breakImpulse) ||
            (beh.breakSpeed !== null && speed > beh.breakSpeed));

        if (shouldBreak) {
          this.breakItem(prop, director, haptics);
        } else if (impulse > 0.25) {
          this.playImpactFoley(beh, impulse);
        }
      }
    }
  }

  // Recesses deliberately have an unbroken Rapier wall. A thrown body can
  // dislodge a vessel at the lip without ever entering the cavity.
  private knockShelves() {
    for (const g of this.grabbables.values()) {
      if (g.held || g.shelfNormal || this.flight?.prop === g || g.body.isSleeping()) continue;
      const v = g.body.linvel();
      for (const jar of this.grabbables.values()) {
        const n = jar.shelfNormal;
        if (!n || this.flight?.prop === jar || n.dot(v) > -.85) continue;
        const lip = jar.built.root.localToWorld(jar.grabLocalOffset.clone().negate()).addScaledVector(n, .115);
        const point = g.built.root.localToWorld(g.grabLocalOffset.clone().negate());
        if (point.distanceToSquared(lip) > .105 ** 2 || !this.space.clear(point, lip)) continue;
        const p = this.lip(jar.built.root.position, n);
        jar.shelfNormal = undefined;
        jar.armTimer = .15;
        jar.body.setBodyType(this.physics.rapier.RigidBodyType.Dynamic, true);
        jar.body.setTranslation(p, true);
        jar.body.setLinvel(n.clone().multiplyScalar(.48).setY(.34), true);
        jar.body.setAngvel({ x: n.z * 3, y: 1, z: -n.x * 3 }, true);
        this.playImpactFoley(jar.behavior, .9);
        break;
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

  private touchRoom(hand: HandState, parts: readonly WallMechanism[], director: DungeonDirector,
                    haptics: PropHapticCallbacks) {
    const held = this.heldPropId ? this.grabbables.get(this.heldPropId) : undefined;
    const pos = hand.pos!;
    if (held?.behavior.breakLootCoins && this.shakeDelay <= 0 &&
        hand.linearVel.lengthSq() > .36 && this.lastVelocity.distanceTo(hand.linearVel) > .48) {
      this.sound.playContact("coin", .31);
      this.sound.playContact("coin", .19, 0, .04);
      haptics.pulseRightHaptic(.13, 12);
      this.shakeDelay = .19;
    }
    this.lastVelocity.copy(hand.linearVel);
    const reach = held ? .115 : .063;
    const wall = this.space.walls.find(({ normal: n, center: c, half }) => {
      const d = n.dot(pos) - n.dot(c);
      return d >= -.04 && d <= reach && Math.abs((pos.x-c.x)*n.z - (pos.z-c.z)*n.x) <= half;
    });
    const wasTouching = this.touching;
    this.touching = !!wall;
    if ((!wall || wasTouching || hand.linearVel.dot(wall.normal) > -.14) &&
        !(hand.triggerPressed && hand.aimDir && !held)) return;
    if (this.tapDelay > 0 || !this.architecture) return;
    const ray = this.knockRay;
    const dir = wall ? wall.normal.clone().negate() : hand.aimDir!;
    ray.set(pos.clone().addScaledVector(dir, -.14), dir);
    ray.far = .14 + (wall ? reach + .08 : .32);
    const hit = ray.intersectObject(this.architecture, true).find(h => h.object instanceof THREE.Mesh && h.object.visible);
    if (!hit) return;
    const fog = this.mats.lanternXZUniform.value;
    if (Math.hypot(hit.point.x - fog.x, hit.point.z - fog.y) >= director.transform.tileSize * FOG_FAR_RATIO) return;
    const mat = (hit.object as THREE.Mesh).material;
    const hollow = parts.some(p => {
      if ((p.kind !== "pull" && p.kind !== "fracture") || director.wallProgress.get(p.key) === 1) return false;
      const local = p.root.worldToLocal(hit.point.clone());
      return Math.abs(local.x) < .116 && Math.abs(local.y) < .15 && Math.abs(local.z) < .09;
    });
    const kind = hollow ? "hollow" : mat === this.mats.timberWood ? "wood" :
      mat === this.mats.ironGrate || mat === this.mats.brass ? "iron" : "stone";
    const energy = Math.min(.85, .21 + hand.linearVel.length() * .28 + (held?.behavior.massKg ?? 0) * .15);
    this.sound.playContact(kind, energy);
    if (held) this.playImpactFoley(held.behavior, energy);
    haptics.pulseRightHaptic(energy * (kind === "wood" ? .55 : .8), kind === "wood" ? 33 : hollow ? 25 : 16);
    this.tapDelay = .16;
  }

  private playImpactFoley(beh: ItemBehaviorSpec, impulse: number): void {
    const intensity = Math.min(1, impulse * 0.45);
    const kind = beh.foley === "metal" ? "iron" : beh.foley === "bone" ? "hollow" : beh.foley;
    this.sound.playContact(kind, intensity);
  }

  private breakItem(
    prop: LiveGrabbable,
    director: DungeonDirector,
    haptics: PropHapticCallbacks
  ): void {
    if (prop.broken || prop.disposed) return;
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
      this.spawnCeramicShards(prop.variantSeed, worldPos, worldQuat, inheritVel, prop.urn);
    } else if (beh.breakEffect === "potion_vapor_pop") {
      this.sound.playGlassPop(0.88);
      haptics.pulseRightHaptic(0.36, 24);
      this.spawnVaporBurst(prop.variantSeed, worldPos.clone().add(new THREE.Vector3(0, 0.06, 0)));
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
        this.spawnCoin(`${prop.id}_loot_${k}`, prop.ownerNodeId, popOrigin, state, popVel);
      }
    }
  }

  private spawnCeramicShards(
    variantSeed: number,
    worldPos: THREE.Vector3,
    worldQuat: THREE.Quaternion,
    inheritVel: { readonly x: number; readonly y: number; readonly z: number },
    urn?: WallMountAnchor["urn"]
  ): void {
    const shardProps = buildClayVaseShards(this.mats, variantSeed, urn);
    for (let i = 0; i < shardProps.length; i++) {
      while (this.shards.length >= MAX_ACTIVE_SHARDS) {
        const oldest = this.shards.shift()!;
        this.root.remove(oldest.built.root);
        this.physics.removeDynamicBody(oldest.body);
        oldest.built.dispose();
      }
      const sh = shardProps[i]!;
      sh.root.position.copy(worldPos);
      sh.root.quaternion.copy(worldQuat);
      this.root.add(sh.root);

      const hint = sh.colliderHint ?? {
        kind: "box" as const,
        center: [0, 0.08, 0] as const,
        halfExtents: [0.04, 0.05, 0.04] as const,
      };
      const { body } = this.physics.createDynamicPropBody(hint, worldPos, worldQuat, {
        mass: 0.12,
        restitution: 0.22,
        friction: 0.72,
        ccd: false,
      });
      const angle = (i / shardProps.length) * Math.PI * 2;
      const radial = 0.85 + Math.random() * 0.65;
      body.setLinvel(
        {
          x: inheritVel.x * 0.35 + Math.cos(angle) * radial,
          y: Math.max(0.4, inheritVel.y * 0.25 + 0.9 + Math.random() * 0.5),
          z: inheritVel.z * 0.35 + Math.sin(angle) * radial,
        },
        true
      );
      body.setAngvel(
        { x: (Math.random() - 0.5) * 9, y: (Math.random() - 0.5) * 9, z: (Math.random() - 0.5) * 9 },
        true
      );
      this.shards.push({ built: sh, body, age: 0, maxAge: 8.5 });
    }
  }

  private spawnVaporBurst(variantSeed: number, worldPos: THREE.Vector3): void {
    const geo = new THREE.IcosahedronGeometry(0.06, 1);
    const colors = new Float32Array(geo.attributes.position!.count * 3);
    const tint =
      Math.abs(variantSeed) % 3 === 1
        ? [0.95, 0.65, 0.2]
        : Math.abs(variantSeed) % 3 === 2
          ? [0.28, 0.58, 0.96]
          : [0.22, 0.85, 0.52];
    for (let i = 0; i < colors.length; i += 3) {
      colors[i] = tint[0]!;
      colors[i + 1] = tint[1]!;
      colors[i + 2] = tint[2]!;
    }
    geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    const mesh = new THREE.Mesh(geo, this.mats.vialGlass);
    mesh.position.copy(worldPos);
    this.root.add(mesh);
    this.bursts.push({ mesh, age: 0, maxAge: 0.6 });
  }

  private stepCoins(
    dt: number,
    rightHand: HandState | undefined,
    director: DungeonDirector,
    haptics: PropHapticCallbacks
  ): void {
    const handPos = rightHand?.pos ?? null;
    for (const [id, coin] of [...this.coins.entries()]) {
      if (coin.collected) continue;

      // A tracking dropout or a newly obstructed path must never collect a
      // delayed coin from another visit. Return it to its original shelf.
      if (coin.pull && (!handPos || !this.canReach(coin.pull.startPos, coin.shelfNormal, handPos) ||
          !this.space.visible(coin.ownerNodeId, coin.built.root.position) ||
          (coin.pocket && director.wallProgress.get(coin.pocket) !== 1))) {
        coin.built.root.position.copy(coin.pull.startPos);
        coin.pull = null;
        coin.built.root.rotation.x = 0;
        continue;
      }

      if (coin.pull && handPos) {
        if (coin.pull.delay > 0) {
          coin.pull.delay = Math.max(0, coin.pull.delay - dt);
          coin.built.root.rotation.y += dt * 12;
          continue;
        }
        coin.pull.elapsed += dt * this.feel.speed;
        const t = Math.min(1, coin.pull.elapsed / coin.pull.duration);
        const ease = t * t * (3 - 2 * t);
        const inv = 1 - ease;
        coin.built.root.position.set(
          inv * inv * coin.pull.startPos.x + 2 * inv * ease * coin.pull.arcMid.x + ease * ease * handPos.x,
          inv * inv * coin.pull.startPos.y + 2 * inv * ease * coin.pull.arcMid.y + ease * ease * handPos.y,
          inv * inv * coin.pull.startPos.z + 2 * inv * ease * coin.pull.arcMid.z + ease * ease * handPos.z
        );
        coin.built.root.rotation.y += dt * 18;
        coin.built.root.rotation.x += dt * 9;

        if (t >= 1) {
          this.collectCoin(coin, director, haptics);
          this.coins.delete(id);
        }
        continue;
      }

      if (coin.popVel) {
        coin.popVel.y -= 9.81 * dt;
        coin.built.root.position.addScaledVector(coin.popVel, dt);
        coin.built.root.rotation.y += dt * 8;
        if (coin.built.root.position.y <= coin.floorY) {
          coin.built.root.position.y = coin.floorY;
          if (Math.abs(coin.popVel.y) > 0.45) {
            coin.popVel.y = -coin.popVel.y * 0.35;
            coin.popVel.x *= 0.65;
            coin.popVel.z *= 0.65;
          } else {
            coin.popVel = null;
            coin.basePos.copy(coin.built.root.position);
          }
        }
      } else {
        coin.built.root.rotation.y = coin.spinPhase + this.elapsed * 0.6;
      }

      if (!this.flight && handPos && coin.built.root.position.distanceToSquared(handPos) <= 0.015 && this.canTakeCoin(coin, handPos)) {
        this.collectCoin(coin, director, haptics);
        this.coins.delete(id);
      }
    }
  }

  private collectCoin(
    coin: LiveCoin,
    director: DungeonDirector,
    haptics: PropHapticCallbacks
  ): void {
    coin.collected = true;
    director.getNodeState(coin.ownerNodeId).collectedIds[coin.id] = true;
    this.root.remove(coin.built.root);
    coin.built.dispose();

    this.totalCoins++;
    this.sound.playCoinPling(this.plingStreak);
    this.plingStreak = Math.min(7, this.plingStreak + 1);
    this.plingIdleTimer = 0.85;
    haptics.pulseRightHaptic(0.36, 18);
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
        worldPos: rightHand.pos,
        worldVel: rightHand.linearVel,
        radius: 0.085,
        handSide: "right",
      });
    }
    if (leftHandPos) {
      disturbers.push({ worldPos: leftHandPos, radius: 0.08, handSide: "left" });
    }

    for (const g of this.grabbables.values()) {
      if (g.shelfNormal || this.flight?.prop === g || !this.physics.isBodyAlive(g.body)) continue;
      const velocity = g.held ? rightHand?.linearVel : new THREE.Vector3().copy(g.body.linvel());
      if (!velocity || velocity.lengthSq() < .04) continue;
      disturbers.push({ worldPos: g.built.root.localToWorld(g.grabLocalOffset.clone().negate()),
        worldVel: velocity, radius: .075, handSide: g.held ? "right" : undefined });
    }
    for (const ch of this.chains.values()) {
      if (ch.clankCooldown > 0) ch.clankCooldown = Math.max(0, ch.clankCooldown - dt);
      const res = ch.controller.update(dt, disturbers);
      const held = ch.id === this.heldChainId;
      const tug = held && res.tension > .045 && !ch.taut;
      ch.taut = held && res.tension > (ch.taut ? .015 : .045);
      const brush = res.maxContactSpeed > .35 && !ch.brushing;
      ch.brushing = res.maxContactSpeed > .1;
      const strike = res.impact > .18;
      if (tug || ((brush || strike || res.rattle > .32) && ch.clankCooldown <= 0)) {
        const intensity = Math.min(.95, Math.max(tug ? .61 : 0, strike ? .3 + res.impact : 0,
          brush ? res.maxContactSpeed * .3 : 0, res.rattle * .23));
        const source = ch.built.root.position;
        const pan = ((source.z - headPos.z) * forward.x - (source.x - headPos.x) * forward.z) * 1.6;
        this.sound.playChainClank(intensity, pan, strike);
        ch.clankCooldown = strike ? .15 : .095;
        if (held && (strike || tug)) haptics.pulseRightHaptic(intensity * .69, 29);
        else if (brush && res.touchedHand === "right") haptics.pulseRightHaptic(intensity * .45, 20);
        else if (brush && res.touchedHand === "left") haptics.pulseLeftHaptic(intensity * .4, 20);
      }
    }
  }

  private stepTransients(dt: number): void {
    for (let i = this.shards.length - 1; i >= 0; i--) {
      const sh = this.shards[i]!;
      sh.age += dt;
      if (sh.age >= sh.maxAge || !this.physics.isBodyAlive(sh.body)) {
        this.root.remove(sh.built.root);
        this.physics.removeDynamicBody(sh.body);
        sh.built.dispose();
        this.shards.splice(i, 1);
      } else {
        const t = sh.body.translation();
        const r = sh.body.rotation();
        sh.built.root.position.set(t.x, t.y, t.z);
        sh.built.root.quaternion.set(r.x, r.y, r.z, r.w);
      }
    }

    for (let i = this.bursts.length - 1; i >= 0; i--) {
      const b = this.bursts[i]!;
      b.age += dt;
      if (b.age >= b.maxAge) {
        this.root.remove(b.mesh);
        b.mesh.geometry.dispose();
        this.bursts.splice(i, 1);
      } else {
        const u = b.age / b.maxAge;
        b.mesh.scale.setScalar(1 + u * 3.8);
        b.mesh.position.y += dt * 0.35;
      }
    }
  }
}
