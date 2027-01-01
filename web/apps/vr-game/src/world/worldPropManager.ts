import { CURTAIN_CHAINS, CURTAIN_DROP } from "../generators/props/interactive/chainCurtain.js";
import { GripTouch } from "./gripTouch.js";
import { ItemHomes } from "./itemHomes.js";
import { LiveItems } from "./liveItems.js";
import { LooseParts } from "./looseParts.js";
import { instance, PropTemplates } from "./propTemplates.js";
import { PropHand, type LiveGrabbable } from "./propHand.js";
import { PhysicsInspector } from "../development/physicsInspector.js";
import { CoinSystem } from "./coinSystem.js";
import { ChainSystem } from "./chainSystem.js";
import { BreakEffects } from "./breakEffects.js";
import { PotionSlosh } from "./potionSlosh.js";
import { actuator, type PropHapticCallbacks } from "./interactionContracts.js";
import { ContactSpace, PickupFocus } from "./contactSpace.js";
import { foleyToAcoustic } from "./contactFeedback.js";
import type { AcousticMaterial } from "../audio/soundEngine.js";
import { prepareCasters } from "../graphics/renderQuality.js";
import * as THREE from "three";
import type { SoundEngine } from "../audio/soundEngine.js";
import { gridToWorld, rotateLocalXZ, type FrameInput, type HandSide, type HandState } from "../core/types.js";
import { oakChestParts } from "../generators/props/interactive/oakChest.js";
import { Chalk } from "./chalk.js";
import { MechanismSystem } from "./mechanismSystem.js";
import { Wardens } from "./wardens.js";
import type { PropBuildResult, MechanismPart, WallMountAnchor } from "../generators/core/types.js";
import type { MaterialLibrary } from "../graphics/materialLibrary.js";
import type { ChainBrushDisturber } from "../physics/pendulumChain.js";
import type { PhysicsWorld } from "../physics/physicsWorld.js";
import type { TileAlcoveVolume } from "../physics/tileColliders.js";
import { DungeonContentPlanner, type PlannedProp } from "./contentPlanner.js";
import type { DungeonDirector } from "./dungeonDirector.js";
import { getItemBehavior } from "../generators/props/items.js";

interface LiveFixture {
  readonly ownerNodeId: number;
  readonly built: PropBuildResult<Record<string, unknown>>;
}

const DIRECT_GRAB_RADIUS = 0.15;
// Vertical reach for floor pickups. Horizontal eligibility still uses the lantern cutoff.
const ASSIST_GRAB_RANGE = 1.65;
const ASSIST_GRAB_COS = Math.cos((20 * Math.PI) / 180);

/**
 * Pure VR-first dynamic prop & physics interaction host.
 *
 * Level placement lives strictly in `DungeonContentPlanner`, item properties live in
 * `generators/props/items.ts`, and shelf coordinates come from `WallMountAnchor`s emitted by
 * wall kits—so art, level generation, and item behaviors iterate independently.
 */
export class WorldPropManager {
  readonly root = new THREE.Group();
  readonly pullStats = { launched: 0, caught: 0 };
  readonly feel = { haptics: 1, speed: 1 };
  private readonly controls: MechanismSystem;
  private readonly templates: PropTemplates;
  private readonly shaderProbes: ReturnType<MaterialLibrary["createShaderWarmupProbes"]>;

  *warmup(): Generator<THREE.Object3D[]> {
    yield [...this.shaderProbes.probes];
    yield [...this.coins.warmupObjects];
    yield* this.templates.warmup();
    yield* this.focus.warmup(this.templates.pickupRoots());
    yield* this.chains.warmup();
    // Re-draw the unmapped DoubleSide probe right after instanced chains so Three.js's
    // MeshDistanceMaterial toggles instancing (true -> false) under steady lights and
    // compiles the unmapped DoubleSide distanceRGBA variant during warmup.
    yield [this.shaderProbes.probes[2]!];
    yield* this.effects.warmup();
    yield* this.chalk.warmup();
    yield this.handList.flatMap(hand => hand.visual.warmup());
  }


  private readonly physics: PhysicsWorld;
  private readonly mats: MaterialLibrary;
  private readonly sound: SoundEngine;
  private readonly unsubscribeContact: () => void;

  private readonly mountedNodes = new Set<number>();
  private readonly coins: CoinSystem;
  private readonly items: LiveItems;
  private readonly homes: ItemHomes;
  private readonly parts: LooseParts;
  private readonly wardens: Wardens;
  private readonly chalk: Chalk;
  private readonly touch: GripTouch;
  private readonly chains: ChainSystem;
  private readonly mountedFixtures: LiveFixture[] = [];
  /** Moving parts that stand in a tile instead of belonging to its walls. */
  private fixtureParts: readonly MechanismPart[] = [];
  private readonly effects: BreakEffects;
  private readonly slosh: PotionSlosh;

  private readonly space = new ContactSpace();
  private readonly highlights = new Set<THREE.Object3D>();
  private readonly focusedCoinIds = new Set<string>();
  private readonly focus = new PickupFocus();
  private dualPropId: string | null = null;
  private dualDriver: HandSide = "left";
  private inspector?: PhysicsInspector;
  inspect(enabled: boolean) {
    this.inspector?.dispose();
    this.inspector = enabled ? new PhysicsInspector(this.root, this.physics) : undefined;
  }
  private labSerial = 0;
  gripStrength = 1;

  setDesktopGloves(show: boolean) {
    for (const hand of this.handList) hand.visual.showDesktop = show;
  }

  tuneGrip(scale: number) {
    this.gripStrength = scale;
    for (const hand of this.handList) hand.grip.tune(scale);
  }

  resetMechanisms() { this.controls.reset(); }

  spawnLabItem(item: string, director: DungeonDirector, nodeId: number) {
    if (!director.fixture || !getItemBehavior(item)) return false;
    const tf = director.transform;
    const center = gridToWorld(director.session.getNodes()[nodeId]!.tile, tf);
    const { rapier, world } = this.physics;
    world.updateSceneQueries();
    const bounds = this.templates.placementBounds(item, this.labSerial + 1);
    const half = bounds.getSize(new THREE.Vector3()).multiplyScalar(.5);
    const volume = new rapier.Cuboid(half.x + .005, half.y + .005, half.z + .005);
    const offset = bounds.getCenter(new THREE.Vector3());
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,1,0), tf.rotationYaw ?? 0);
    for (const z of [0,.12,-.12]) for (const x of [0,-.12,.12]) {
      const p = new THREE.Vector3(x,half.y + .016,z).applyQuaternion(q).add(center);
      if (world.intersectionWithShape(p,q,volume)) continue;
      const id = "lab_spawn_" + ++this.labSerial;
      this.items.spawn(id,item,this.labSerial,nodeId,p.sub(offset.applyQuaternion(q)),tf.rotationYaw ?? 0,director.getNodeState(nodeId));
      return true;
    }
    return false;
  }

  private readonly hands: Record<HandSide, PropHand>;
  private readonly handList: PropHand[];
  private pendingImpacts: Array<{ prop: LiveGrabbable; otherHandle: number; impulse: number }> = [];

  private elapsed = 0;
  private lanternAt?: THREE.Vector3;
  private lastDirectorSeed: number | null = null;

  constructor(physics: PhysicsWorld, mats: MaterialLibrary, sound: SoundEngine, private architecture?: THREE.Group,
    private readonly planner = new DungeonContentPlanner()) {
    this.physics = physics;
    this.controls = new MechanismSystem(physics);
    this.hands = {
      left: new PropHand("left", this.root, physics, mats, sound),
      right: new PropHand("right", this.root, physics, mats, sound),
    };
    this.handList = [this.hands.right, this.hands.left];
    this.coins = new CoinSystem(this.root, mats, sound, this.space, physics);
    this.chains = new ChainSystem(this.root, mats, sound, this.space, physics);
    this.templates = new PropTemplates(mats);
    this.shaderProbes = mats.createShaderWarmupProbes();
    this.items = new LiveItems(this.root, physics, this.templates);
    this.homes = new ItemHomes(this.items, this.space);
    this.parts = new LooseParts(this.items, physics, this.root, mats);
    this.wardens = new Wardens(sound);
    this.chalk = new Chalk(this.root, physics, sound, mats, architecture);
    this.touch = new GripTouch(physics, mats, sound);
    this.effects = new BreakEffects(this.root, physics, mats, this.templates, architecture);
    this.slosh = new PotionSlosh(mats);
    this.mats = mats;
    this.sound = sound;
    this.root.name = "dungeon_props_root";

    this.unsubscribeContact = this.physics.onContactForce((hA, hB, impulse) => {
      const pA = this.items.byCollider.get(hA);
      const pB = this.items.byCollider.get(hB);
      if (pA && !pA.broken && !pA.disposed && pA.armTimer <= 0) {
        this.pendingImpacts.push({ prop: pA, otherHandle: hB, impulse });
      }
      if (pB && !pB.broken && !pB.disposed && pB.armTimer <= 0) {
        this.pendingImpacts.push({ prop: pB, otherHandle: hA, impulse });
      }
    });
  }

  getTotalCoins(): number {
    return this.coins.total;
  }

  getCoinPositions(): THREE.Vector3[] {
    return this.coins.getPositions();
  }

  /** Moving parts of free-standing things such as the chest. */
  get standingParts() { return this.fixtureParts; }

  busy(side: HandSide) {
    const hand = this.hands[side];
    return !!(hand.heldPropId || hand.flight || this.chains.heldBy(side) || this.controls.holding(side));
  }

  private *loosePlaces(lantern: THREE.Vector3) {
    yield lantern;
    for (const item of this.items.byId.values()) if (!item.broken) yield item.built.root.position;
  }

  /** Whether the closed hand has something in it. */
  private gripping(side: HandSide) {
    const hand = this.hands[side];
    return !!(hand.heldPropId || hand.flight || this.chains.heldBy(side) || this.controls.gripping(side));
  }

  getHeldPropId(side: HandSide = "right"): string | null {
    return this.hands[side].heldPropId;
  }

  isMechanismHeld(key: string): boolean {
    return this.controls.isHeld(key);
  }

  *hooks() {
    yield* this.chains.hooks();
    for (const d of this.mountedFixtures) {
      const saddle = d.built.sockets.saddle;
      if (saddle instanceof THREE.Object3D) yield saddle;
    }
  }

  getActiveCounts(): { coins: number; grabbables: number; chains: number; shards: number; splats: number } {
    return {
      coins: this.coins.count,
      grabbables: this.items.byId.size,
      chains: this.chains.count,
      shards: this.effects.count,
      splats: this.effects.splash.markCount,
    };
  }

  getPotionSlosh(id: string): readonly [number, number, number, number] | undefined {
    return this.slosh.getState(id);
  }

  /**
   * Reconcile spawned props with the current visible tile set $V_\square$.
   * Pass `getMountAnchors` from `TileReconciler` so alcove shelf props snap flush to real wall geometry, and its
   * `alcoves` so that hands can reach what lies in an open recess.
   */
  sync(
    director: DungeonDirector,
    activeNodeId: number,
    getMountAnchors?: (nodeId: number) => readonly WallMountAnchor[],
    getSuspension?: (nodeId:number) => ((x:number,z:number) => [number,number,number]) | undefined,
    alcoves: readonly TileAlcoveVolume[] = []
  ): void {
    if (this.lastDirectorSeed !== director.worldSeed) {
      this.clear();
      this.lastDirectorSeed = director.worldSeed;
    }

    const vis = director.getVisibleWorld(activeNodeId);
    // Settle items while the departing visits still say which floor they lie on.
    this.homes.track(director);
    this.space.sync(director, activeNodeId, alcoves);
    this.homes.sync(director, activeNodeId);
    // Return departing chain buffers before acquiring any for new cells.
    const visibleNodeIds = new Set(vis.cells.map(c => c.virtualNodeId));
    for (const nid of [...this.mountedNodes]) {
      if (visibleNodeIds.has(nid)) continue;
      this.unmountNodeProps(nid, director);
      this.mountedNodes.delete(nid);
    }

    const arriving = this.mountedNodes.size === 0;
    for (const cell of vis.cells) {
      if (!cell.isFloor || cell.virtualNodeId === null || cell.kind === null) continue;
      const nid = cell.virtualNodeId;
      if (this.mountedNodes.has(nid)) continue;

      const plan = this.planner.getTilePlan(director, nid, cell.kind, cell.walls);
      const anchors = getMountAnchors ? getMountAnchors(nid) : [];
      const anchorProps =
        this.planner.planAnchorProps(director.worldSeed, nid, anchors);
      this.mountPlannedProps(director, nid, cell.tile, [...plan.props, ...anchorProps], getSuspension?.(nid));
      this.homes.restore(nid, director);
      this.effects.splash.mountNode(nid, director.getNodeState(nid).splats);
      this.chalk.mount(nid, director.getNodeState(nid).chalk);
      this.mountedNodes.add(nid);
    }

    if (arriving) this.chains.hangWaiting(true);
    this.chains.syncWalls();
    this.coins.flush();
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
    wallParts: readonly MechanismPart[] = [],
    headForward = input.uiRaycaster.ray.direction,
    lanternOwner?: HandSide,
    lanternGrip?: THREE.Vector3
  ): void {
    const stepDt = Math.min(0.05, Math.max(0.001, dt));
    this.elapsed += stepDt;
    this.lanternAt = lanternWorldPos;

    for (const slot of this.handList) slot.guide.sparks.visible = false;
    if (pauseOpen) {
      this.focus.show([]);
      for (const slot of this.handList) this.cancelFlight(slot);
      this.controls.cancel();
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
    const available: Partial<Record<HandSide, HandState>> = {};
    if (lanternOwner !== "right" && rightHand?.pos) available.right = rightHand;
    if (lanternOwner !== "left" && input.leftHand?.pos) available.left = input.leftHand;
    for (const slot of this.handList) {
      const tracked = slot.side === "left" ? input.leftHand : rightHand;
      slot.syncTracking(tracked);
      if (!tracked?.gripDown) slot.gripCommitted = false;
      else if (lanternOwner === slot.side || this.gripping(slot.side)) slot.gripCommitted = true;
    }
    this.space.eye.copy(input.headPos);
    this.space.focus(director, activeNodeId, this.mats.lanternXZUniform.value);
    this.focus.show([]);
    this.highlights.clear();
    this.focusedCoinIds.clear();
    this.syncBodies(stepDt);
    this.homes.track(director);
    const dualActive = this.stepDualHold(available, haptics);
    const obstacles: THREE.Vector3[] = [];
    for (const slot of this.handList) {
      const dropped = slot.heldPropId && this.items.byId.get(slot.heldPropId);
      if (!available[slot.side]) {
        const tracked = slot.side === "left" ? input.leftHand : input.rightHand;
        if (lanternOwner === slot.side && !lanternGrip && tracked?.pos)
          slot.palm.update(this.space.eye, tracked.pos, true, stepDt, tracked.quat);
        else slot.palm.clear();
        if (dropped && this.dualPropId !== dropped.id) this.releaseHeldProp(slot, dropped, haptics);
        if (this.chains.heldBy(slot.side)) this.chains.release();
        this.cancelFlight(slot);
        slot.aimed = "";
      }
      if (dropped) obstacles.push(dropped.built.root.position);
      if (slot.flight) obstacles.push(slot.flight.prop.built.root.position);
    }
    const mechanisms = this.fixtureParts.length ? [...wallParts, ...this.fixtureParts] : wallParts;
    for (const slot of this.handList) {
      const item = slot.heldPropId ? this.items.byId.get(slot.heldPropId) : undefined;
      const part = item && this.parts.seat(item, mechanisms, director);
      if (part) this.takeSeated(item, part, director, haptics);
    }
    // Mechanism rollback and shared gates advance exactly once per frame.
    const free: Partial<Record<HandSide, HandState>> = {};
    for (const slot of this.handList)
      if (!slot.flight && !slot.heldPropId && !this.chains.heldBy(slot.side)) free[slot.side] = available[slot.side];
    const working = this.controls.update(
      stepDt, mechanisms, director, activeNodeId, input, free, this.mats.lanternXZUniform.value, obstacles, {
        sound: this.sound,
        pulse: side => actuator(haptics, side),
        loose: () => this.loosePlaces(lanternWorldPos),
        touching: side => this.touching(this.hands[side], available[side]!),
        dust: (pos, normal) => this.effects.emitDust(pos, normal, 4, 1.3),
        load: part => this.parts.load(part, lanternOwner ? undefined : lanternWorldPos),
        reward: (id, nodeId, pos, part, gem) => {
          // Loot leaves a wall pocket at the front and a free-standing box at the top.
          const normal = part.reach ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(0, 0, 1).transformDirection(part.root.matrixWorld);
          this.coins.spawn(id, nodeId, pos, director.getNodeState(nodeId), null, normal, part.key, part.openThreshold, gem);
        },
        extract: (part, item, distance, side) => {
          const id = part.key + ":extracted";
          // A gear can go on and off the same axle many times.
          if (part.seats) delete director.getNodeState(part.nodeId).takenIds[id];
          this.items.spawn(id, item, 0, part.nodeId,
            part.root.localToWorld(new THREE.Vector3(0, 0, distance)), 0, director.getNodeState(part.nodeId));
          const stone = this.items.byId.get(id);
          if (stone && part.seats) this.parts.unseat(stone, part);
          if (stone) this.grabProp(this.hands[side], stone, haptics, available[side]?.quat);
        },
        detach: (part, frag, hands) => {
          const normal = new THREE.Vector3(0, 0, 1).transformDirection(part.root.matrixWorld);
          this.effects.detachMesh(frag.node, frag.material ?? "stone", frag.massKg ?? 0.55, normal, this.sound,
            strength => { for (const side of hands) actuator(haptics, side)(strength); });
        },
      });
    for (const slot of this.handList) if (this.controls.gripping(slot.side)) slot.gripCommitted = true;
    this.coins.syncBodiesAndPockets(director);
    for (const slot of this.handList) {
      const hand = available[slot.side];
      if (!hand?.pos) continue;
      const wall = working.has(slot.side);
      const inDual = dualActive && this.dualPropId !== null && slot.heldPropId === this.dualPropId;
      if (!wall && !inDual) {
        if (slot.flight) this.stepFlight(slot, stepDt, hand, haptics);
        else this.handleHandActions(slot, hand, available, haptics, stepDt);
        // A fist that closes on something solid always feels and hears it, whether or not it can be used.
        if (hand.gripPressed && !slot.gripCommitted && !this.gripping(slot.side))
          this.touch.answer(hand.pos, mechanisms, this.mountedFixtures, actuator(haptics, slot.side));
      }
      const hit = slot.palm.update(this.space.eye, hand.pos, !!(slot.heldPropId || slot.flight), stepDt, hand.quat);
      const pulse = actuator(haptics, slot.side);
      if (hit && !wall) {
        const surface = this.physics.surfaces.get(hit.other);
        const actorMat = this.physics.actorMaterials.get(hit.other);
        slot.feedback.palm(slot.palm.position, hit.impulse, surface,
          this.items.byCollider.get(hit.other)?.behavior, mechanisms, director, pulse, actorMat);
        if (surface && hit.impulse > 0.22) {
          this.effects.emitDust(slot.palm.position, undefined, hit.impulse > 0.45 ? 5 : 3, Math.min(1.2, 0.55 + hit.impulse));
        }
      }
      slot.feedback.tick(stepDt);
      if (!wall && !slot.flight && !this.chains.heldBy(slot.side))
        slot.feedback.gesture(hand, slot.heldPropId ? this.items.byId.get(slot.heldPropId)?.behavior : undefined,
          mechanisms, director, pulse);
    }
    this.parts.update(lanternWorldPos, lanternOwner,
      item => this.handList.some(h => h.heldPropId === item.id || h.flight?.prop === item), director.transform.rotationYaw ?? 0);
    for (const slot of this.handList)
      this.chalk.draw(slot.side, slot.heldPropId ? this.items.byId.get(slot.heldPropId) : undefined, stepDt, director, actuator(haptics, slot.side));
    this.wardens.update(stepDt, mechanisms, lanternWorldPos, this.handList.flatMap(h => available[h.side]?.pos ?? []), this.items.byId.values(), director, activeNodeId, part => this.controls.calls(part));
    this.focus.show([...this.highlights]);
    this.coins.setFocused(this.focusedCoinIds);
    // Before new impacts, so that a splash finds its walls one frame after the bottle broke.
    this.effects.update(stepDt);
    this.resolveImpacts(director, haptics);
    this.slosh.update(
      stepDt,
      this.items.byId,
      (id) => this.handList.find((h) => h.heldPropId === id)?.side,
      this.sound,
      haptics
    );
    this.coins.update(stepDt, {
      left: this.busy("left") || this.hands.left.gripCommitted ? undefined : available.left,
      right: this.busy("right") || this.hands.right.gripCommitted ? undefined : available.right,
    }, director, haptics, this.feel.speed);
    this.stepChains(stepDt, available, lanternOwner, lanternGrip, lanternWorldPos, input.headPos, haptics, headForward, mechanisms);
    for (const slot of this.handList) {
      const tracked = slot.side === "left" ? input.leftHand : input.rightHand;
      const item = slot.heldPropId ? this.items.byId.get(slot.heldPropId) : undefined;
      const lantern = lanternOwner === slot.side ? lanternGrip : undefined;
      const link = lantern ? undefined : this.chains.gripPoint(slot.side);
      const handle = lantern ?? link ?? this.controls.gripPoint(slot.side);
      const style = lantern ? "lantern" : link ? "chain" : this.controls.gripStyle(slot.side);
      slot.present(stepDt, tracked, item, handle, style);
    }
    if (this.inspector) {
      const sockets = [...this.items.byId.values()].map(g => new THREE.Vector3().copy(g.body.worldCom()));
      for (const hand of [input.leftHand, input.rightHand]) if (hand?.pos) sockets.push(hand.pos);
      if (lanternGrip) sockets.push(lanternGrip);
      this.inspector.update(sockets);
    }
    if (right && this.feel.haptics) output.pulseRightHaptic(Math.min(1, right * this.feel.haptics), rightMs);
    if (left && this.feel.haptics) output.pulseLeftHaptic(Math.min(1, left * this.feel.haptics), leftMs);
  }

  presentLiftHands(dt: number,input: FrameInput,owner: HandSide | undefined,bail: THREE.Vector3,
                   driver?: HandSide, brake?: THREE.Vector3) {
    this.root.visible = true;
    for (const slot of this.handList) {
      slot.guide.sparks.visible = false;
      const hand = slot.side === "left" ? input.leftHand : input.rightHand;
      slot.syncTracking(hand);
      const handle = owner === slot.side ? bail : driver === slot.side ? brake : undefined;
      if (hand?.pos && hand.source !== "desktop" && !handle)
        slot.palm.update(input.headPos,hand.pos,false,dt,hand.quat);
      else slot.palm.clear();
      slot.present(dt,hand,undefined,handle, owner === slot.side ? "lantern" : undefined);
    }
  }

  clear(resetCoins = true): void {
    for (const slot of this.handList) slot.clear();
    this.dualPropId = null;
    this.highlights.clear();
    this.focusedCoinIds.clear();
    this.coins.setFocused(this.focusedCoinIds);
    // A seed change clears selections, but the warmed template materials survive.
    this.focus.show([]);
    this.controls.reset();
    this.pendingImpacts = [];

    this.coins.clear(resetCoins);

    this.parts.clear();
    this.wardens.clear();
    this.chalk.clear();
    this.items.clear();

    this.chains.clear();

    for (const d of this.mountedFixtures) {
      this.root.remove(d.built.root);
      d.built.dispose();
    }
    this.mountedFixtures.length = 0;
    this.fixtureParts = [];

    this.effects.clear();
    this.slosh.clear();
    this.mountedNodes.clear();
    if (resetCoins) {
      this.pullStats.launched = this.pullStats.caught = 0;
      this.lastDirectorSeed = null;
      this.planner.clear();
    }
  }

  dispose(): void {
    this.inspect(false);
    for (const hand of this.handList) {
      hand.guide.dispose();
      hand.visual.dispose();
    }
    this.unsubscribeContact();
    this.clear(true);
    this.coins.dispose();
    this.chains.dispose();
    this.parts.dispose();
    this.chalk.dispose();
    this.effects.dispose();
    this.focus.dispose();
    this.templates.dispose();
    this.shaderProbes.dispose();
  }

  // ---------------------------------------------------------------------------
  // Planned Prop Mounting / Unmounting
  // ---------------------------------------------------------------------------

  private mountPlannedProps(
    director: DungeonDirector,
    nodeId: number,
    tile: readonly [number, number],
    planned: readonly PlannedProp[],
    suspension?: (x:number,z:number) => [number,number,number]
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
      const wp = toWorld(item.role === "chain" && suspension
        ? suspension(item.localPos[0],item.localPos[2]) : item.localPos);
      if (item.role === "coin") {
        const normal = item.shelfYaw === undefined ? undefined :
          new THREE.Vector3(0, 0, 1).applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw + item.shelfYaw);
        let worldQuat: THREE.Quaternion | undefined;
        if (item.localRot) {
          const [rx, ry, rz] = item.localRot;
          worldQuat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw)
            .multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, "YXZ")));
        }
        this.coins.spawn(item.id, nodeId, wp, state, null, normal, undefined, undefined, item.gem, worldQuat);
      } else if (item.role === "grabbable") {
        this.items.spawn(item.id, item.propId, item.variantSeed, nodeId, wp, yaw + item.localYaw, state, item.onShelf, item.urn);
      } else if (item.role === "chain") {
        this.chains.hang(item.id, nodeId, wp, item.linkCount, yaw + item.localYaw, item.hooked);
      } else if (item.role === "chest") {
        const built = instance(this.templates.chest(item.locked));
        built.root.position.copy(wp);
        built.root.rotation.y = yaw + item.localYaw;
        this.root.add(built.root);
        built.root.updateMatrixWorld(true);
        prepareCasters(built.root);
        this.fixtureParts = [...this.fixtureParts, ...oakChestParts(built.root, built.sockets, nodeId)];
        this.mountedFixtures.push({ ownerNodeId: nodeId, built });
      } else if (item.role === "curtain") {
        const angle = yaw + item.localYaw;
        // Just below whatever holds the ceiling up here.
        wp.y = Math.min(wp.y - .06, suspension?.(0, 0)[1] ?? Infinity);
        const built = instance(this.templates.curtainBeam(tf.tileSize));
        built.root.position.copy(wp);
        built.root.rotation.y = angle;
        this.root.add(built.root);
        prepareCasters(built.root);
        this.mountedFixtures.push({ ownerNodeId: nodeId, built });
        for (const [i, [x, z, links]] of CURTAIN_CHAINS.entries()) {
          const r = rotateLocalXZ(x, z, angle);
          this.chains.hang(item.id + "_" + i, nodeId, new THREE.Vector3(wp.x + r.x, wp.y + CURTAIN_DROP, wp.z + r.z), links, angle);
        }
      } else {
        const built = instance(this.templates.wallHook());
        built.root.position.copy(wp);
        built.root.rotation.y = yaw + item.localYaw;
        this.root.add(built.root);
        prepareCasters(built.root);
        this.mountedFixtures.push({ ownerNodeId: nodeId, built });
      }
    }
  }

  private unmountNodeProps(nodeId: number, director: DungeonDirector): void {
    this.coins.unmount(nodeId);
    this.effects.splash.unmountNode(nodeId);
    this.chalk.unmount(nodeId);
    for (const g of this.items.byId.values()) {
      if (g.ownerNodeId === nodeId && !g.held && !this.parts.isHung(g)) {
        for (const slot of this.handList) if (slot.flight?.prop === g) this.cancelFlight(slot);
        this.homes.save(g, director);
        this.items.remove(g);
      }
    }
    if (this.pendingImpacts.length > 0) {
      this.pendingImpacts = this.pendingImpacts.filter((e) => !e.prop.disposed && !e.prop.broken);
    }
    this.chains.unmount(nodeId);
    this.fixtureParts = this.fixtureParts.filter(part => part.nodeId !== nodeId);
    for (let i = this.mountedFixtures.length - 1; i >= 0; i--) {
      const d = this.mountedFixtures[i]!;
      if (d.ownerNodeId === nodeId) {
        this.root.remove(d.built.root);
        d.built.dispose();
        this.mountedFixtures.splice(i, 1);
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Per-hand Grab, Throw, Chain Whip & Magnetic Coin Force-Pull
  // ---------------------------------------------------------------------------

  private handleHandActions(slot: PropHand,
    hand: HandState,
    available: Partial<Record<HandSide, HandState>>,
    haptics: PropHapticCallbacks,
    dt: number
  ): void {
    const handPos = hand.pos!;
    const aimDir = hand.aimDir;

    if (slot.heldPropId) {
      const prop = this.items.byId.get(slot.heldPropId);
      if (!prop || prop.broken || prop.disposed || !this.physics.isBodyAlive(prop.body)) {
        slot.heldPropId = null;
        slot.hasHoldPoint = false;
        slot.grip.release();
        return;
      } else {
        const toss = hand.triggerPressed && aimDir ? aimDir : undefined;
        if (toss || hand.gripReleased || !hand.gripDown || !slot.grip.follow(handPos, hand.quat))
          this.releaseHeldProp(slot, prop, haptics, toss);
        if (!slot.heldPropId && !toss && this.lanternAt && this.parts.tryHang(prop, this.lanternAt)) {
          this.sound.playImpact("iron", foleyToAcoustic(prop.behavior.foley), 0.5, { pos: prop.built.root.position });
          actuator(haptics, slot.side)(0.5, 24);
        }
        return;
      }
    }

    if (this.chains.heldBy(slot.side) && this.chains.follow(hand)) return;

    // A grip squeeze that already engaged a prop, mechanism, chain, or lantern stays committed
    // until the player releases grip—preventing accidental coin force-collect on slip, break, or throw.
    if (slot.gripCommitted) return;

    // Reaching a held prop with the free hand either joins a unified two-hand grip (with automatic
    // zero-drop hand-over when the first hand releases) or performs an instant palm-to-palm swap
    // when grabbing the exact same spot on a small light item.
    if (hand.gripPressed) {
      const other = this.hands[slot.side === "left" ? "right" : "left"];
      const offered = other.heldPropId && this.items.byId.get(other.heldPropId);
      const otherHand = available[other.side];
      if (offered && otherHand?.pos && this.physics.isBodyAlive(offered.body)) {
        const center = new THREE.Vector3().copy(offered.body.worldCom());
        const { dist } = this.closestLocalPointOnProp(offered, handPos);
        if (dist < 0.095 && this.space.clear(handPos, center)) {
          const handGap = otherHand.pos.distanceTo(handPos);
          if (handGap < 0.055 && offered.behavior.massKg < 2.0) {
            this.releaseHeldProp(other, offered, haptics);
            this.grabProp(slot, offered, haptics, hand.quat, handPos);
            return;
          }
          this.beginDualHold(other, otherHand.pos, otherHand.quat, slot, handPos, hand.quat, offered, haptics);
          return;
        }
      }
    }

    const {target,direct,score,away} = this.findGrabbableForHand(slot, hand, hand.pullDir ?? aimDir);
    if (this.chains.tryGrab(hand, haptics, slot.side, direct ? away : Infinity)) {
      if (this.chains.heldBy(slot.side)) slot.gripCommitted = true;
      return;
    }

    if (!direct) slot.guide.show(hand,this.elapsed,ASSIST_GRAB_RANGE);
    const eligible = target && (hand.gripPressed || !hand.gripDown || slot.aimed === target.id);
    const cluster = direct && eligible ? [] :
      this.coins.target(hand,haptics,slot.side,eligible ? score : Infinity);
    if (target && eligible && !cluster.length) {
      this.showFocus(slot, [target], dt, haptics);
      if (hand.gripPressed) {
        this.highlights.delete(target.built.root);
        const recessed = !!target.shelfNormal || !!this.space.mouth(target.built.root.position);
        if (recessed) this.sound.playContact("scrape", .33, 0, 0, target.built.root.position);
        if (direct) this.grabProp(slot, target, haptics, hand.quat, handPos);
        else {
          const goal = slot.grip.pull(target.body);
          const start = goal.clone();
          const lip = this.space.lip(start, target.shelfNormal);
          this.pullStats.launched++;
          slot.gripCommitted = true;
          slot.flight = { prop: target, start, lip, elapsed: 0, goal,
            duration: Math.min(.42, .2 + start.distanceTo(handPos) * .23), fromShelf: recessed };
          actuator(haptics, slot.side)(.16, 12);
        }
      }
      return;
    }
    if (!hand.gripDown) this.showCoinFocus(slot, cluster, dt, haptics);
  }

  private closestLocalPointOnProp(
    prop: LiveGrabbable,
    handPos: THREE.Vector3
  ): { dist: number; localPoint: THREE.Vector3 } {
    const com = new THREE.Vector3().copy(prop.body.worldCom());
    const invRot = new THREE.Quaternion().copy(prop.body.rotation()).normalize().invert();
    const rel = handPos.clone().sub(com).applyQuaternion(invRot);
    const hint = prop.built.colliderHint;
    const clamped = rel.clone();
    if (hint?.kind === "box") {
      clamped.set(
        THREE.MathUtils.clamp(rel.x, -hint.halfExtents[0], hint.halfExtents[0]),
        THREE.MathUtils.clamp(rel.y, -hint.halfExtents[1], hint.halfExtents[1]),
        THREE.MathUtils.clamp(rel.z, -hint.halfExtents[2], hint.halfExtents[2])
      );
    } else if (hint?.kind === "cylinder") {
      const r = Math.hypot(rel.x, rel.z);
      const scale = r > hint.radius && r > 1e-6 ? hint.radius / r : 1;
      clamped.set(rel.x * scale, THREE.MathUtils.clamp(rel.y, -hint.halfHeight, hint.halfHeight), rel.z * scale);
    } else if (hint?.kind === "sphere") {
      clamped.clampLength(0, hint.radius);
    } else {
      clamped.set(0, 0, 0);
    }
    return { dist: rel.distanceTo(clamped), localPoint: clamped };
  }

  private beginDualHold(
    primary: PropHand,
    posA: THREE.Vector3,
    rotA: THREE.Quaternion | null | undefined,
    secondary: PropHand,
    posB: THREE.Vector3,
    rotB: THREE.Quaternion | null | undefined,
    prop: LiveGrabbable,
    haptics: PropHapticCallbacks
  ): void {
    secondary.feedback.grabbed();
    secondary.grip.release();
    secondary.heldPropId = prop.id;
    secondary.gripCommitted = true;
    secondary.aimed = "";
    prop.held = true;
    prop.shelfNormal = undefined;
    prop.armTimer = 0;

    primary.holdLocalPoint.copy(this.closestLocalPointOnProp(prop, posA).localPoint);
    primary.hasHoldPoint = true;
    secondary.holdLocalPoint.copy(this.closestLocalPointOnProp(prop, posB).localPoint);
    secondary.hasHoldPoint = true;

    primary.grip.holdDual(prop.body, posA, rotA, posB, rotB);
    this.dualPropId = prop.id;
    this.dualDriver = primary.side;

    this.sound.playGrabPop(true);
    const pulse = Math.min(0.55, 0.20 + prop.behavior.massKg * 0.08);
    actuator(haptics, secondary.side)(pulse, 22);
    actuator(haptics, primary.side)(pulse * 0.5, 14);
  }

  private stepDualHold(
    available: Partial<Record<HandSide, HandState>>,
    haptics: PropHapticCallbacks
  ): boolean {
    if (!this.dualPropId) return false;
    const prop = this.items.byId.get(this.dualPropId);
    const primary = this.hands[this.dualDriver];
    const secondary = this.hands[this.dualDriver === "left" ? "right" : "left"];

    if (!prop || prop.broken || prop.disposed || !this.physics.isBodyAlive(prop.body)) {
      primary.grip.release();
      secondary.grip.release();
      primary.heldPropId = secondary.heldPropId = null;
      primary.hasHoldPoint = secondary.hasHoldPoint = false;
      this.dualPropId = null;
      return true;
    }

    const hA = available[primary.side];
    const hB = available[secondary.side];
    const keepA = !!(hA?.pos && hA.gripDown && !hA.gripReleased);
    const keepB = !!(hB?.pos && hB.gripDown && !hB.gripReleased);
    const toss = (hA?.triggerPressed && hA.aimDir) ? hA.aimDir : (hB?.triggerPressed && hB.aimDir) ? hB.aimDir : undefined;

    const releaseBoth = (aim?: THREE.Vector3) => {
      primary.grip.release(aim);
      secondary.grip.release();
      primary.heldPropId = secondary.heldPropId = null;
      primary.hasHoldPoint = secondary.hasHoldPoint = false;
      prop.held = false;
      this.dualPropId = null;
      this.sound.playGrabPop(false);
      actuator(haptics, primary.side)(0.22, 18);
      actuator(haptics, secondary.side)(0.22, 18);
    };

    const handOffTo = (remaining: PropHand, remHand: HandState, released: PropHand) => {
      primary.grip.release();
      secondary.grip.release();
      released.heldPropId = null;
      released.hasHoldPoint = false;
      this.dualPropId = null;
      this.holdWith(remaining, prop, remHand.quat, remHand.pos!);
      prop.held = true;
      actuator(haptics, released.side)(0.14, 14);
    };

    if (toss || (!keepA && !keepB)) {
      releaseBoth(toss);
      return true;
    }
    if (!keepA) {
      handOffTo(secondary, hB!, primary);
      return true;
    }
    if (!keepB) {
      handOffTo(primary, hA!, secondary);
      return true;
    }

    const status = primary.grip.followDual(hA!.pos!, hA!.quat, hB!.pos!, hB!.quat);
    if (status === "stretch") {
      handOffTo(primary, hA!, secondary);
      return true;
    }
    if (status === "strain") {
      releaseBoth();
      return true;
    }
    return true;
  }

  private showCoinFocus(slot: PropHand, items: readonly { id: string }[], dt: number, haptics: PropHapticCallbacks) {
    const id = items[0]?.id ?? "";
    if (id !== slot.aimed) {
      slot.aimed = id;
      slot.aimTime = 0;
    }
    if (!id) return;
    for (const item of items) this.focusedCoinIds.add(item.id);
    slot.aimTime += dt;
    if (slot.aimTime >= .075 && slot.aimTime - dt < .075) actuator(haptics, slot.side)(.09, 9);
  }

  private showFocus(slot: PropHand, items: readonly { id: string; built: { root: THREE.Object3D } }[], dt: number, haptics: PropHapticCallbacks) {
    const id = items[0]?.id ?? "";
    if (id !== slot.aimed) {
      slot.aimed = id;
      slot.aimTime = 0;
    }
    if (!id) return;
    for (const item of items) this.highlights.add(item.built.root);
    slot.aimTime += dt;
    if (slot.aimTime >= .075 && slot.aimTime - dt < .075) actuator(haptics, slot.side)(.09, 9);
  }

  private cancelFlight(slot: PropHand) {
    const flight = slot.flight;
    if (!flight) return;
    slot.flight = undefined;
    slot.grip.release();
  }

  private stepFlight(slot: PropHand, dt: number, hand: HandState, haptics: PropHapticCallbacks) {
    const f = slot.flight!;
    const g = f.prop;
    if (!hand.gripDown || !hand.pos || !this.space.clear(f.lip, hand.pos) ||
        !this.space.connected(g.ownerNodeId)) {
      this.cancelFlight(slot);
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
      slot.flight = undefined;
      this.pullStats.caught++;
      this.grabProp(slot, g, haptics, hand.quat);
    } else if (f.elapsed > f.duration + .3) this.cancelFlight(slot);
  }

  /** How far a closing hand is from the nearest loose thing it can take, also out of the other hand. */
  private touching(slot: PropHand, hand: HandState) {
    const other = this.hands[slot.side === "left" ? "right" : "left"];
    const offered = other.heldPropId && this.items.byId.get(other.heldPropId);
    const { direct, away } = this.findGrabbableForHand(slot, hand, null);
    return Math.min(direct ? away : Infinity, offered ? this.closestLocalPointOnProp(offered, hand.pos!).dist : Infinity);
  }

  private findGrabbableForHand(slot: PropHand,
    hand: HandState,
    aimDir: THREE.Vector3 | null
  ) {
    const handPos = hand.pos!;
    let bestDirect: LiveGrabbable | null = null;
    let bestDirectDist = DIRECT_GRAB_RADIUS;
    let bestAssist: LiveGrabbable | null = null;
    let bestAssistScore = Infinity;

    const wp = new THREE.Vector3();
    const toObj = new THREE.Vector3();

    for (const g of this.items.byId.values()) {
      if (g.broken || g.disposed || g.held || this.handList.some(h => h.flight?.prop === g)) continue;
      const com = g.built.sockets.centerOfMass as THREE.Object3D | undefined;
      if (com) com.getWorldPosition(wp);
      else g.built.root.getWorldPosition(wp);

      const surfaceDist = this.closestLocalPointOnProp(g, handPos).dist;
      // A hand finds in the dark what it touches. Only what comes flying has to be seen first.
      const touched = surfaceDist < DIRECT_GRAB_RADIUS && hand.source !== "desktop";
      if (!(touched ? this.space.connected(g.ownerNodeId) : this.space.visible(g.ownerNodeId, wp)) ||
          !this.space.canReach(wp, g.shelfNormal, handPos)) continue;
      const dist = wp.distanceTo(handPos);
      if (surfaceDist < DIRECT_GRAB_RADIUS) {
        if (surfaceDist < bestDirectDist) {
          bestDirectDist = surfaceDist;
          bestDirect = g;
        }
      } else if (aimDir && dist <= ASSIST_GRAB_RANGE && g.behavior.massKg * 9.81 <= slot.grip.singleHandForce) {
        toObj.subVectors(wp, handPos).divideScalar(Math.max(1e-4, dist));
        const align = toObj.dot(aimDir);
        if (align >= ASSIST_GRAB_COS) {
          const score = (1 - align + dist * .015) * (slot.aimed === g.id ? .78 : 1);
          if (score < bestAssistScore) {
            bestAssistScore = score;
            bestAssist = g;
          }
        }
      }
    }
    return {target:bestDirect ?? bestAssist, direct:!!bestDirect, score:bestAssistScore, away:bestDirectDist};
  }

  private grabProp(
    slot: PropHand,
    prop: LiveGrabbable,
    haptics: PropHapticCallbacks,
    rotation?: THREE.Quaternion | null,
    handPos?: THREE.Vector3
  ): void {
    slot.feedback.grabbed();
    slot.heldPropId = prop.id;
    slot.gripCommitted = true;
    prop.held = true;
    prop.shelfNormal = undefined;
    slot.aimed = "";
    this.holdWith(slot, prop, rotation, handPos);
    prop.armTimer = 0;
    this.sound.playGrabPop(true);
    actuator(haptics, slot.side)(Math.min(.55, .19 + prop.behavior.massKg * .31), 23);
  }

  /** Small things settle into the palm. Heavy ones are held where they were touched. */
  private holdWith(slot: PropHand, prop: LiveGrabbable, rotation?: THREE.Quaternion | null, handPos?: THREE.Vector3) {
    slot.hasHoldPoint = prop.behavior.massKg >= 2 && !!handPos;
    const { tool } = prop.behavior;
    if (tool && rotation) {
      const at = new THREE.Vector3(...tool.at).sub(new THREE.Vector3().copy(prop.body.localCom()));
      slot.hasHoldPoint = true;
      slot.holdLocalPoint.copy(at);
      // A hand looks along its -z axis.
      return slot.grip.holdTool(prop.body, rotation, new THREE.Vector3(0, 0, -1).applyQuaternion(rotation), at, new THREE.Vector3(...tool.axis));
    }
    if (!slot.hasHoldPoint) return slot.grip.hold(prop.body, rotation);
    slot.holdLocalPoint.copy(this.closestLocalPointOnProp(prop, handPos!).localPoint);
    const hint = prop.built.colliderHint;
    if (hint?.kind === "cylinder" && hint.halfHeight > .25) slot.grip.holdPoint(prop.body, slot.holdLocalPoint);
    else slot.grip.hold(prop.body, rotation, handPos);
  }

  /** The gear belongs to the machine now. */
  private takeSeated(item: LiveGrabbable, part: MechanismPart, director: DungeonDirector, haptics: PropHapticCallbacks) {
    for (const slot of this.handList) if (slot.heldPropId === item.id) {
      this.releaseHeldProp(slot, item, haptics);
      this.controls.passTo(slot.side, part);
    }
    if (this.dualPropId === item.id) this.dualPropId = null;
    for (const slot of this.handList) if (slot.gripCommitted) actuator(haptics, slot.side)(0.85, 40);
    director.getNodeState(item.originNode).takenIds[item.id] = true;
    this.items.remove(item);
  }

  private releaseHeldProp(slot: PropHand,
    prop: LiveGrabbable,
    haptics: PropHapticCallbacks, aim?: THREE.Vector3
  ): void {
    slot.grip.release(aim);
    slot.heldPropId = null;
    slot.hasHoldPoint = false;
    prop.held = false;
    this.sound.playGrabPop(false);
    actuator(haptics, slot.side)(0.22, 18);
  }

  // ---------------------------------------------------------------------------
  // Per-Frame Simulation Steps
  // ---------------------------------------------------------------------------

  private syncBodies(dt: number) {
    for (const g of this.items.byId.values()) {
      if (g.broken || g.disposed || !this.physics.isBodyAlive(g.body)) continue;
      g.armTimer = Math.max(0, g.armTimer - dt);
      // Contacts resolve before this runs, so keep the faster of the last two frames.
      const before = g.velocity.lengthSq();
      g.travel.copy(g.velocity);
      g.velocity.copy(g.body.linvel());
      if (g.velocity.lengthSq() > before) g.travel.copy(g.velocity);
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
      for (const { prop, otherHandle, impulse } of impacts) {
        if (prop.broken || prop.disposed || !this.physics.isBodyAlive(prop.body)) continue;
        const lv = prop.body.linvel();
        const speed = Math.hypot(lv.x, lv.y, lv.z);
        const beh = prop.behavior;

        // Sustained grip pressure alone must never shatter an item or buzz repeatedly.
        const owner = this.handList.find(h => h.heldPropId === prop.id || h.flight?.prop === prop);
        const driven = !!owner;
        const hardHit = impulse > (driven ? .62 : .16);
        const shouldBreak = beh.breakEffect !== "none" && hardHit &&
          ((beh.breakImpulse !== null && impulse > beh.breakImpulse * (driven ? 1.25 : 1)) ||
           (beh.breakSpeed !== null && speed > beh.breakSpeed));
        const onset = this.elapsed - prop.lastImpact > .12;
        if (impulse > .15) prop.lastImpact = this.elapsed;
        if (shouldBreak) {
          this.breakItem(prop, director, haptics);
        } else if (onset && impulse > .15) {
          const otherItem = this.items.byCollider.get(otherHandle);
          const otherSurface = this.physics.surfaces.get(otherHandle);
          const otherActor = this.physics.actorMaterials.get(otherHandle);
          const otherMat: AcousticMaterial = otherItem
            ? foleyToAcoustic(otherItem.behavior.foley)
            : otherActor ?? otherSurface ?? "stone";
          (owner ?? this.hands.right).feedback.impact(
            beh,
            impulse,
            otherMat,
            prop.built.root.position,
            otherItem?.behavior.massKg
          );
          if (prop.held && owner) actuator(haptics, owner.side)(Math.min(.8, impulse * .65), 18);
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
    const owner = this.handList.find(h => h.heldPropId === prop.id || h.flight?.prop === prop);
    const pulse = actuator(haptics, owner?.side ?? "right");
    if (owner) {
      owner.flight = undefined;
      owner.grip.release();
      owner.heldPropId = null;
      owner.hasHoldPoint = false;
    }
    if (this.dualPropId === prop.id) {
      for (const h of this.handList) {
        if (h.heldPropId === prop.id) {
          h.grip.release();
          h.heldPropId = null;
          h.hasHoldPoint = false;
        }
      }
      this.dualPropId = null;
    }
    prop.broken = true;
    const worldPos = prop.built.root.position.clone();
    const worldQuat = prop.built.root.quaternion.clone();
    // The mesh pivot is at the base. A tipped vessel's pivot may already be
    // against a wall while its actual contents still have full clearance.
    const popOrigin = new THREE.Vector3().copy(prop.body.worldCom());
    const inheritVel = this.physics.isBodyAlive(prop.body)
      ? prop.body.linvel()
      : { x: 0, y: 0, z: 0 };

    // Resolve the actual visible visit where the item shattered so thrown potion splats
    // persist on the tile they landed in, not only where the bottle originated.
    this.homes.trackItem(prop, director);

    director.getNodeState(prop.originNode).brokenIds[prop.id] = true;
    this.items.remove(prop);

    const beh = prop.behavior;
    this.effects.play(
      beh.breakEffect,
      this.sound,
      pulse,
      prop.variantSeed,
      worldPos,
      worldQuat,
      inheritVel,
      popOrigin,
      prop.travel,
      prop.urn,
      prop.ownerNodeId,
      director
    );

    if (beh.breakLootCoins) {
      const [minC, maxC] = beh.breakLootCoins;
      const state = director.getNodeState(prop.ownerNodeId);
      const count = minC + (Math.abs(prop.variantSeed) % Math.max(1, maxC - minC + 1));
      for (let k = 0; k < count; k++) {
        const a = (k / count) * Math.PI * 2 + 0.4;
        const popVel = new THREE.Vector3(Math.cos(a) * 0.55, 1.35 + k * 0.15, Math.sin(a) * 0.55);
        this.coins.spawn(`${prop.id}_loot_${k}`, prop.ownerNodeId, popOrigin, state, popVel, prop.shelfNormal);
      }
    }
  }

  /** The chains of machines bend around whatever touches them, and go with the fists that hold them. */
  private stepMachineChains(dt: number, bodies: readonly ChainBrushDisturber[], parts: readonly MechanismPart[], haptics: PropHapticCallbacks) {
    this.rattle -= dt;
    for (const part of parts) {
      if (!part.chains) continue;
      const fists = this.handList.filter(h => this.controls.grips(h.side, part));
      const held = part.kind === "hoist" ? fists.map(h => part.root.worldToLocal(this.controls.gripPoint(h.side)!)) : [];
      let hardest = 0, side: HandSide | undefined;
      const presses = bodies.filter(b => !b.handSide || !fists.some(h => h.side === b.handSide)).map(b => {
        const { x, y, z } = part.root.worldToLocal(b.worldPos.clone()), speed = b.worldVel?.length() ?? 0;
        return { x, y, z, radius: b.radius, speed, side: b.handSide };
      });
      for (const chain of part.chains) {
        const near = held.filter(p => part.chains!.length < 2 || Math.sign(p.x) === Math.sign(chain.x));
        const touch = chain.update(dt, presses, near);
        if (touch > hardest) {
          hardest = touch;
          side = chain.touchedBy?.side as HandSide | undefined;
        }
      }
      if (hardest > .35 && !this.brushed.has(part) && this.rattle <= 0) {
        const strength = Math.min(.9, hardest * .34);
        this.sound.playChainClank(strength, 0, false, "brush", part.root.getWorldPosition(new THREE.Vector3()));
        if (side) actuator(haptics, side)(strength * .45, 20);
        this.rattle = .09;
      }
      if (hardest > .1) this.brushed.add(part);
      else this.brushed.delete(part);
    }
  }

  private rattle = 0;
  private readonly brushed = new WeakSet<MechanismPart>();

  private stepChains(
    dt: number,
    available: Partial<Record<HandSide, HandState>>, owner: HandSide | undefined, grip: THREE.Vector3 | undefined,
    lanternWorldPos: THREE.Vector3,
    headPos: THREE.Vector3,
    haptics: PropHapticCallbacks, forward: THREE.Vector3, parts: readonly MechanismPart[]
  ): void {
    const disturbers: ChainBrushDisturber[] = [
      { worldPos: lanternWorldPos, radius: 0.095, handSide: owner },
      { worldPos: headPos, radius: 0.14 },
      // Untracked shoulders and chest, so walking through a chain parts it below the head too.
      { worldPos: new THREE.Vector3(headPos.x, headPos.y - .3, headPos.z), radius: .13 },
      { worldPos: new THREE.Vector3(headPos.x, headPos.y - .55, headPos.z), radius: .13 },
    ];
    for (const {side, palm} of this.handList) if (available[side])
      disturbers.push({ worldPos: palm.position, worldVel: palm.velocity, radius: .055, handSide: side });
    if (owner && grip) disturbers.push({ worldPos: grip, radius: .05, handSide: owner });

    for (const g of this.items.byId.values()) {
      if (g.shelfNormal || this.handList.some(h => h.flight?.prop === g) || !this.physics.isBodyAlive(g.body)) continue;
      // A thing that lies still is in the way of a chain as much as one that flies.
      const worldVel = new THREE.Vector3().copy(g.body.linvel()), middle = new THREE.Vector3().copy(g.body.worldCom());
      const handSide = this.handList.find(h => h.heldPropId === g.id)?.side, shape = g.built.colliderHint;
      const radius = !shape ? .075 : shape.kind === "box" ? (shape.halfExtents[0] + shape.halfExtents[1] + shape.halfExtents[2]) / 3 : shape.radius;
      const long = shape?.kind === "cylinder" ? Math.max(0, shape.halfHeight - radius) : 0;
      const along = new THREE.Vector3(0, long, 0).applyQuaternion(g.built.root.quaternion);
      for (const k of long ? [-1, 0, 1] : [0]) disturbers.push({ worldPos: middle.clone().addScaledVector(along, k), worldVel, radius, handSide });
    }
    this.stepMachineChains(dt, disturbers, parts, haptics);
    this.chains.update(dt, disturbers, headPos, forward, haptics);
  }
}
