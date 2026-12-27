import type RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";
import type { SoundEngine } from "../audio/soundEngine.js";
import { gridToWorld, rotateLocalXZ, type FrameInput, type HandState } from "../core/types.js";
import { getPropGenerator } from "../generators/core/registry.js";
import type { Cardinal, PropBuildResult } from "../generators/core/types.js";
import { hashInt } from "../generators/core/uvTools.js";
import { buildClayVaseShards } from "../generators/props/dynamic/clayVase.js";
import type { HangingChainSockets } from "../generators/props/dynamic/hangingChain.js";
import { computeNodeDecoration, type DecorationOverrides } from "../graphics/biomeGrammar.js";
import type { MaterialLibrary } from "../graphics/materialLibrary.js";
import { PendulumChainController, type ChainBrushDisturber } from "../physics/pendulumChain.js";
import type { PhysicsWorld } from "../physics/physicsWorld.js";
import type { DungeonDirector } from "./dungeonDirector.js";

export interface PropHapticCallbacks {
  readonly pulseLeftHaptic: (strength: number, durationMs?: number) => void;
  readonly pulseRightHaptic: (strength: number, durationMs?: number) => void;
}

type GrabbableKind = "clay_vase" | "crypt_skull" | "potion_vial";

interface LiveCoin {
  readonly id: string;
  readonly ownerNodeId: number;
  readonly built: PropBuildResult<Record<string, unknown>>;
  readonly basePos: THREE.Vector3;
  /** Optional bounce-pop velocity when spilled from a shattered clay vase. */
  popVel: THREE.Vector3 | null;
  floorY: number;
  spinPhase: number;
  /** Force-pull flight state (`null` while resting). */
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
  readonly kind: GrabbableKind;
  readonly variantSeed: number;
  ownerNodeId: number;
  readonly built: PropBuildResult<Record<string, unknown>>;
  readonly body: RAPIER.RigidBody;
  readonly colliderHandle: number;
  held: boolean;
  /** Grace window after spawn so settling onto shelves never falsely shatters vases. */
  armTimer: number;
  broken: boolean;
  /** True once removed from the scene & Rapier world (prevents stale contact-event access). */
  disposed: boolean;
  readonly grabLocalOffset: THREE.Vector3;
}

interface LiveChain {
  readonly id: string;
  readonly ownerNodeId: number;
  readonly built: PropBuildResult<HangingChainSockets>;
  readonly controller: PendulumChainController;
  clankCooldown: number;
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

const CARDINALS: readonly Cardinal[] = ["N", "E", "S", "W"];
const MAX_ACTIVE_SHARDS = 25;
const FORCE_PULL_RANGE = 1.95;
const FORCE_PULL_COS_HALF_ANGLE = Math.cos((38 * Math.PI) / 180);
const DIRECT_COIN_RADIUS = 0.28;
const DIRECT_GRAB_RADIUS = 0.24;
const ASSIST_GRAB_RANGE = 1.05;
const ASSIST_GRAB_COS = Math.cos((20 * Math.PI) / 180);

/**
 * Unified VR-First Milestone 1 Dynamic Prop & Toybox Manager:
 * - Deterministically populates each visible `virtualNodeId` with polished procedural props
 *   (gold coins, smashable clay vases + shards, throwable skulls, popping potion vials,
 *   articulated clanking hanging chains, and chamber braziers).
 * - Syncs lifecycle cleanly with $V_\square$ while preserving any item held in your hand
 *   across tile transitions and persisting collected/broken state per `virtualNodeId`.
 * - Runs identically on real WebXR headsets and Desktop VR Test Emulator via `FrameInput.rightHand`.
 */
export class WorldPropManager {
  readonly root = new THREE.Group();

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

  private heldPropId: string | null = null;
  private heldChainId: string | null = null;
  private pendingImpacts: Array<{ prop: LiveGrabbable; impulse: number }> = [];

  private totalCoins = 0;
  private plingStreak = 0;
  private plingIdleTimer = 0;
  private elapsed = 0;
  private lastDirectorSeed: number | null = null;

  constructor(physics: PhysicsWorld, mats: MaterialLibrary, sound: SoundEngine) {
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

  /** Reconcile spawned props with the current visible tile set $V_\square$. */
  sync(director: DungeonDirector, activeNodeId: number, overrides?: DecorationOverrides): void {
    if (this.lastDirectorSeed !== director.worldSeed) {
      this.clear();
      this.lastDirectorSeed = director.worldSeed;
    }

    const vis = director.getVisibleWorld(activeNodeId);
    const nodes = director.session.getNodes();
    const visibleNodeIds = new Set<number>();

    for (const cell of vis.cells) {
      if (!cell.isFloor || cell.virtualNodeId === null || cell.kind === null) continue;
      const nid = cell.virtualNodeId;
      visibleNodeIds.add(nid);
      if (this.mountedNodes.has(nid)) continue;

      const node = nodes[nid]!;
      this.spawnPropsForNode(director, nid, cell.tile, cell.kind, node.backboneIndex, cell.walls, overrides);
      this.mountedNodes.add(nid);
    }

    // Despawn props whose owner tile left V_box (never despawn the prop currently held in hand!)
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
    activeNodeId?: number
  ): void {
    const stepDt = Math.min(0.05, Math.max(0.001, dt));
    this.elapsed += stepDt;

    if (this.plingIdleTimer > 0) {
      this.plingIdleTimer = Math.max(0, this.plingIdleTimer - stepDt);
      if (this.plingIdleTimer === 0) this.plingStreak = 0;
    }

    const rightHand = input.rightHand;
    const leftHandPos = input.leftHandPos ?? input.leftHand?.pos ?? null;

    // 1. Handle right-hand grab / release / throw / magnetic force-pull (disabled while pause menu open)
    if (!pauseOpen && rightHand?.pos) {
      this.handleRightHandActions(rightHand, haptics, activeNodeId);
    }

    // 2. Sync dynamic grabbables & process Rapier impact shatters
    this.stepGrabbables(stepDt, rightHand, director, haptics);

    // 3. Step resting, popping, and force-pulling gold coins
    this.stepCoins(stepDt, rightHand, director, haptics);

    // 4. Step articulated hanging chains against lantern, hands & head
    this.stepChains(stepDt, rightHand, leftHandPos, lanternWorldPos, input.headPos, haptics);

    // 5. Step & auto-clean transient clay shards and vial vapor bursts
    this.stepTransients(stepDt);
  }

  /** Cleanly dispose all live props, Rapier bodies, and reset coin tally for a fresh run. */
  clear(resetCoins = true): void {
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
      this.totalCoins = 0;
      this.lastDirectorSeed = null;
    }
  }

  dispose(): void {
    this.unsubscribeContact();
    this.clear(true);
  }

  // ---------------------------------------------------------------------------
  // Deterministic Per-Tile Spawning
  // ---------------------------------------------------------------------------

  private spawnPropsForNode(
    director: DungeonDirector,
    nodeId: number,
    tile: readonly [number, number],
    kind: "corridor" | "room" | "spur",
    backboneIndex: number | null,
    walls: Readonly<Record<Cardinal, boolean>>,
    overrides?: DecorationOverrides
  ): void {
    const tf = director.transform;
    const s = tf.tileSize;
    const yaw = tf.rotationYaw ?? 0;
    const center = gridToWorld([tile[0], tile[1]], tf, 0);
    const state = director.getNodeState(nodeId);
    const seed = director.worldSeed;

    const localToWorld = (lx: number, y: number, lz: number): THREE.Vector3 => {
      const r = rotateLocalXZ(lx, lz, yaw);
      return new THREE.Vector3(center.x + r.x, y, center.z + r.z);
    };

    const deco = computeNodeDecoration(seed, nodeId, kind, backboneIndex, walls, overrides);
    const r0 = hashInt(seed, nodeId, 301);
    const r1 = hashInt(seed, nodeId, 302);
    const r2 = hashInt(seed, nodeId, 303);

    // A. Start Chamber Showcase — guarantees immediate Milestone 1 fun right outside the elevator!
    if (nodeId === director.startNodeId) {
      // Arc of 5 antique gold coins ready to force-pull
      for (let i = 0; i < 5; i++) {
        const angle = -0.7 + i * 0.35;
        const rad = s * 0.34;
        this.spawnCoin(
          `n${nodeId}_start_coin_${i}`,
          nodeId,
          localToWorld(Math.sin(angle) * rad, 0.002, -Math.cos(angle) * rad),
          state
        );
      }
      // Smashable terracotta amphora + skull + emerald potion vial in clear corners
      this.spawnGrabbable(
        `n${nodeId}_start_vase`,
        "clay_vase",
        0,
        nodeId,
        localToWorld(-s * 0.28, 0.004, -s * 0.26),
        yaw + 0.4,
        state
      );
      this.spawnGrabbable(
        `n${nodeId}_start_skull`,
        "crypt_skull",
        0,
        nodeId,
        localToWorld(s * 0.26, 0.004, -s * 0.26),
        yaw - 0.5,
        state
      );
      this.spawnGrabbable(
        `n${nodeId}_start_vial`,
        "potion_vial",
        0,
        nodeId,
        localToWorld(s * 0.14, 0.004, -s * 0.3),
        yaw,
        state
      );
      // Hanging forged iron chain right overhead near edge of start tile
      this.spawnChain(
        `n${nodeId}_start_chain`,
        nodeId,
        localToWorld(s * 0.24, Math.min(tf.ceilingHeight, 2.28), s * 0.18),
        6,
        yaw
      );
      return;
    }

    // B. Stock recessed arched wall alcoves (`concave_niche` shelf at y = 0.965 m)
    for (let i = 0; i < CARDINALS.length; i++) {
      const dir = CARDINALS[i]!;
      if (!walls[dir] || deco.wallKits[dir] !== "concave_niche") continue;
      const shelfDist = s * 0.5 + 0.04;
      const lx = dir === "E" ? shelfDist : dir === "W" ? -shelfDist : 0;
      const lz = dir === "N" ? -shelfDist : dir === "S" ? shelfDist : 0;
      const shelfPos = localToWorld(lx, 0.966, lz);
      const roll = hashInt(seed, nodeId * 5 + i, 311);
      const faceYaw =
        yaw + (dir === "N" ? 0 : dir === "S" ? Math.PI : dir === "E" ? -Math.PI * 0.5 : Math.PI * 0.5);

      if (roll < 0.34) {
        this.spawnGrabbable(`n${nodeId}_niche_${dir}_vase`, "clay_vase", nodeId + i, nodeId, shelfPos, faceYaw, state);
      } else if (roll < 0.62) {
        this.spawnGrabbable(`n${nodeId}_niche_${dir}_vial`, "potion_vial", nodeId + i, nodeId, shelfPos, faceYaw, state);
      } else if (roll < 0.84) {
        this.spawnGrabbable(`n${nodeId}_niche_${dir}_skull`, "crypt_skull", nodeId + i, nodeId, shelfPos, faceYaw, state);
      } else {
        for (let k = 0; k < 3; k++) {
          const off = (k - 1) * 0.048;
          const cx = dir === "N" || dir === "S" ? off : lx;
          const cz = dir === "E" || dir === "W" ? off : lz;
          this.spawnCoin(`n${nodeId}_niche_${dir}_c${k}`, nodeId, localToWorld(cx, 0.966, cz), state);
        }
      }
    }

    // C. Dead-end Spurs — cozy treasure pockets (smashable vase + gleaming coin pile!)
    if (kind === "spur") {
      this.spawnGrabbable(
        `n${nodeId}_spur_vase`,
        "clay_vase",
        nodeId,
        nodeId,
        localToWorld(-s * 0.2, 0.004, -s * 0.16),
        yaw + r0 * Math.PI * 2,
        state
      );
      const count = 3 + Math.floor(r1 * 3);
      for (let i = 0; i < count; i++) {
        const a = (i / count) * Math.PI * 2 + r2;
        const rad = 0.05 + (i % 2) * 0.045;
        this.spawnCoin(
          `n${nodeId}_spur_coin_${i}`,
          nodeId,
          localToWorld(s * 0.14 + Math.cos(a) * rad, 0.002, s * 0.1 + Math.sin(a) * rad),
          state
        );
      }
      if (r2 < 0.5) {
        this.spawnGrabbable(
          `n${nodeId}_spur_vial`,
          "potion_vial",
          nodeId + 2,
          nodeId,
          localToWorld(s * 0.18, 0.004, -s * 0.18),
          yaw,
          state
        );
      }
      return;
    }

    // D. Vaulted Chambers (`kind === "room"`) — vases, coins, occasional skull/brazier & hanging chain
    if (kind === "room") {
      const closedCount = CARDINALS.filter((d) => walls[d]).length;
      if (closedCount >= 2 && r0 < 0.55) {
        // Tuck a smashable clay vase cleanly in the closed room corner
        const cx = (walls.E ? 1 : walls.W ? -1 : 0) * s * 0.26;
        const cz = (walls.S ? 1 : walls.N ? -1 : 0) * s * 0.26;
        this.spawnGrabbable(`n${nodeId}_room_vase`, "clay_vase", nodeId, nodeId, localToWorld(cx, 0.004, cz), yaw + r1 * 4, state);
      } else if (closedCount >= 2 && r0 < 0.8) {
        const cx = (walls.E ? 1 : walls.W ? -1 : 0) * s * 0.24;
        const cz = (walls.S ? 1 : walls.N ? -1 : 0) * s * 0.24;
        const brazier = getPropGenerator("chamber_brazier").build(this.mats, undefined, nodeId);
        brazier.root.position.copy(localToWorld(cx, 0, cz));
        brazier.root.rotation.y = yaw;
        this.root.add(brazier.root);
        this.staticDecors.push({ ownerNodeId: nodeId, built: brazier });
      }
      if (r1 < 0.45) {
        for (let i = 0; i < 4; i++) {
          const a = (i / 4) * Math.PI * 2 + r0;
          this.spawnCoin(
            `n${nodeId}_room_coin_${i}`,
            nodeId,
            localToWorld(Math.cos(a) * 0.08, 0.002, Math.sin(a) * 0.08),
            state
          );
        }
      }
      if (r2 < 0.35) {
        this.spawnChain(
          `n${nodeId}_room_chain`,
          nodeId,
          localToWorld((r0 - 0.5) * s * 0.35, tf.ceilingHeight + 0.28, (r1 - 0.5) * s * 0.35),
          8,
          yaw
        );
      }
      return;
    }

    // E. Corridors — tactile hanging iron chains + occasional loose coins or corner clay urn
    if (r0 < 0.24) {
      // Mount chain along one closed wall edge so it hangs naturally at reach/shoulder height
      const sideX = walls.E ? s * 0.28 : walls.W ? -s * 0.28 : (r1 - 0.5) * s * 0.3;
      const sideZ = walls.S ? s * 0.28 : walls.N ? -s * 0.28 : (r2 - 0.5) * s * 0.3;
      const linkCount = 6 + (nodeId % 3);
      this.spawnChain(
        `n${nodeId}_corr_chain`,
        nodeId,
        localToWorld(sideX, tf.ceilingHeight - 0.02, sideZ),
        linkCount,
        yaw
      );
    } else if (r0 < 0.38) {
      // Small gleaming trail of 2-3 gold coins on flagstones
      for (let i = 0; i < 3; i++) {
        this.spawnCoin(
          `n${nodeId}_corr_coin_${i}`,
          nodeId,
          localToWorld((i - 1) * 0.065, 0.002, (r1 - 0.5) * 0.14),
          state
        );
      }
    } else if (r0 < 0.48) {
      const sideX = walls.E ? s * 0.26 : walls.W ? -s * 0.26 : s * 0.22;
      const sideZ = walls.S ? s * 0.26 : walls.N ? -s * 0.26 : -s * 0.22;
      this.spawnGrabbable(
        `n${nodeId}_corr_vase`,
        "clay_vase",
        nodeId,
        nodeId,
        localToWorld(sideX, 0.004, sideZ),
        yaw + r2 * Math.PI,
        state
      );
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
    kind: GrabbableKind,
    variantSeed: number,
    ownerNodeId: number,
    worldPos: THREE.Vector3,
    rotY: number,
    state: { brokenIds: Record<string, boolean> }
  ): void {
    if (state.brokenIds[id] || this.grabbables.has(id)) return;
    const built = getPropGenerator(kind).build(this.mats, undefined, variantSeed);
    const quat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rotY);
    built.root.position.copy(worldPos);
    built.root.quaternion.copy(quat);
    this.root.add(built.root);

    const hint = built.colliderHint ?? { kind: "sphere" as const, center: [0, 0.08, 0] as const, radius: 0.08 };
    const { body, collider } = this.physics.createDynamicPropBody(hint, worldPos, quat, {
      mass: kind === "potion_vial" ? 0.3 : kind === "crypt_skull" ? 0.55 : 0.65,
      restitution: kind === "crypt_skull" ? 0.34 : 0.16,
      friction: 0.68,
    });

    const com = built.sockets.centerOfMass as THREE.Object3D | undefined;
    const grabLocalOffset = com ? com.position.clone().negate() : new THREE.Vector3(0, -0.08, 0);

    const live: LiveGrabbable = {
      id,
      kind,
      variantSeed,
      ownerNodeId,
      built,
      body,
      colliderHandle: collider.handle,
      held: false,
      armTimer: 0.45,
      broken: false,
      disposed: false,
      grabLocalOffset,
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
    const controller = new PendulumChainController(built.root, built.sockets.links);
    this.chains.set(id, { id, ownerNodeId, built, controller, clankCooldown: 0 });
  }

  private unmountNodeProps(nodeId: number): void {
    for (const [id, c] of [...this.coins.entries()]) {
      if (c.ownerNodeId === nodeId && !c.pull) {
        this.root.remove(c.built.root);
        c.built.dispose();
        this.coins.delete(id);
      }
    }
    for (const [id, g] of [...this.grabbables.entries()]) {
      if (g.ownerNodeId === nodeId && !g.held) {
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
      if (ch.ownerNodeId === nodeId && this.heldChainId !== id) {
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
  // Right-Hand Grab, Throw, Chain Whip & Dungeons-of-Eternity Coin Force-Pull
  // ---------------------------------------------------------------------------

  private handleRightHandActions(
    hand: HandState,
    haptics: PropHapticCallbacks,
    activeNodeId?: number
  ): void {
    const handPos = hand.pos!;
    const aimDir = hand.aimDir;

    // A. Currently holding a grabbable prop (vase / skull / potion vial)
    if (this.heldPropId) {
      const prop = this.grabbables.get(this.heldPropId);
      if (!prop || prop.broken || prop.disposed || !this.physics.isBodyAlive(prop.body)) {
        this.heldPropId = null;
      } else if (hand.triggerPressed && aimDir) {
        // Quick forward toss (great for Desktop Emulator & rapid VR throws!)
        const q = hand.quat ?? new THREE.Quaternion();
        const releasePos = prop.grabLocalOffset.clone().applyQuaternion(q).add(handPos);
        const tossVel = aimDir.clone().multiplyScalar(5.0).add(new THREE.Vector3(0, 1.15, 0));
        this.releaseHeldProp(prop, releasePos, q, tossVel, haptics, activeNodeId);
        return;
      } else if (hand.gripReleased || !hand.gripDown) {
        // Natural VR hand-velocity release with gentle 1.18x feel boost
        const q = hand.quat ?? new THREE.Quaternion();
        const releasePos = prop.grabLocalOffset.clone().applyQuaternion(q).add(handPos);
        const throwVel = hand.linearVel.clone().multiplyScalar(1.18);
        this.releaseHeldProp(prop, releasePos, q, throwVel, haptics, activeNodeId);
        return;
      } else {
        return;
      }
    }

    // B. Currently grabbing a hanging chain link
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

    // C. On fresh grip press: try direct grab (prop -> chain -> aim-assist prop)
    if (hand.gripPressed) {
      const directProp = this.findGrabbableForHand(handPos, aimDir);
      if (directProp) {
        this.grabProp(directProp, haptics);
        return;
      }

      for (const ch of this.chains.values()) {
        const idx = ch.controller.findClosestLink(handPos, 0.16);
        if (idx !== null) {
          this.heldChainId = ch.id;
          ch.controller.setGrab(idx, handPos);
          this.sound.playChainClank(0.42);
          haptics.pulseRightHaptic(0.28, 22);
          return;
        }
      }
    }

    // D. While holding grip with an empty hand -> Magnetic Coin Force-Pull ("pling-pling-pling!")
    if (hand.gripDown) {
      let launchBatch = 0;
      const toCoin = new THREE.Vector3();
      for (const coin of this.coins.values()) {
        if (coin.collected || coin.pull) continue;
        toCoin.subVectors(coin.built.root.position, handPos);
        const dist = toCoin.length();
        if (dist > FORCE_PULL_RANGE) continue;

        const inDirectPalm = dist <= DIRECT_COIN_RADIUS;
        const inAimCone =
          aimDir !== null && dist > 1e-4 && toCoin.dot(aimDir) / dist >= FORCE_PULL_COS_HALF_ANGLE;
        if (!inDirectPalm && !inAimCone) continue;

        const startPos = coin.built.root.position.clone();
        const arcMid = startPos.clone().lerp(handPos, 0.5);
        arcMid.y += 0.12 + Math.min(0.18, dist * 0.12);
        coin.popVel = null;
        coin.pull = {
          delay: launchBatch * 0.065, // staggered burst -> crisp pling-pling-pling cadence!
          elapsed: 0,
          duration: Math.max(0.16, Math.min(0.32, 0.14 + dist * 0.1)),
          startPos,
          arcMid,
        };
        launchBatch++;
      }
      if (launchBatch > 0) {
        haptics.pulseRightHaptic(0.2, 16);
      }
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
      if (g.broken || g.held) continue;
      const com = g.built.sockets.centerOfMass as THREE.Object3D | undefined;
      if (com) com.getWorldPosition(wp);
      else g.built.root.getWorldPosition(wp);

      const dist = wp.distanceTo(handPos);
      if (dist < bestDirectDist) {
        bestDirectDist = dist;
        bestDirect = g;
      } else if (aimDir && dist <= ASSIST_GRAB_RANGE) {
        toObj.subVectors(wp, handPos).divideScalar(Math.max(1e-4, dist));
        const align = toObj.dot(aimDir);
        if (align >= ASSIST_GRAB_COS) {
          const score = dist * (1.2 - align);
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
    this.heldPropId = prop.id;
    prop.held = true;
    prop.body.setBodyType(this.physics.rapier.RigidBodyType.KinematicPositionBased, true);
    this.sound.playGrabPop(true);
    haptics.pulseRightHaptic(0.32, 22);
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
    if (activeNodeId !== undefined) {
      prop.ownerNodeId = activeNodeId;
    }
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

    // Drain contact-force events queued by Rapier step (strictly guarding disposed/unmounted bodies!)
    if (this.pendingImpacts.length > 0) {
      const impacts = this.pendingImpacts;
      this.pendingImpacts = [];
      for (const { prop, impulse } of impacts) {
        if (prop.broken || prop.disposed || prop.held || !this.physics.isBodyAlive(prop.body)) continue;
        const lv = prop.body.linvel();
        const speed = Math.hypot(lv.x, lv.y, lv.z);

        if (prop.kind === "clay_vase" && (impulse > 0.85 || speed > 2.0)) {
          this.shatterClayVase(prop, director, haptics);
        } else if (prop.kind === "potion_vial" && (impulse > 0.42 || speed > 1.75)) {
          this.popPotionVial(prop, director, haptics);
        } else if (prop.kind === "crypt_skull" && impulse > 0.25) {
          this.sound.playBoneClatter(Math.min(1, impulse * 0.45));
        }
      }
    }
  }

  /** Shatter a clay vase into the art team's 5 sculpted shards + spill surprise gold coins! */
  shatterClayVase(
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

    director.getNodeState(prop.ownerNodeId).brokenIds[prop.id] = true;
    this.root.remove(prop.built.root);
    this.physics.removeDynamicBody(prop.body);
    this.grabbableByCollider.delete(prop.colliderHandle);
    prop.built.dispose();
    this.grabbables.delete(prop.id);

    this.sound.playCeramicShatter(0.92);
    haptics.pulseRightHaptic(0.45, 32);

    // Spawn the 5 interlocking ceramic shards from `buildClayVaseShards`
    const shardProps = buildClayVaseShards(this.mats, prop.variantSeed);
    for (let i = 0; i < shardProps.length; i++) {
      // Keep active shard count bounded for Quest 72/90Hz smoothness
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
        {
          x: (Math.random() - 0.5) * 9,
          y: (Math.random() - 0.5) * 9,
          z: (Math.random() - 0.5) * 9,
        },
        true
      );
      this.shards.push({ built: sh, body, age: 0, maxAge: 8.5 });
    }

    // Pop 2–3 gleaming surprise gold coins out of the broken vase ready for Force-Pull!
    const state = director.getNodeState(prop.ownerNodeId);
    const bonusCoins = 2 + (Math.abs(prop.variantSeed) % 2);
    for (let k = 0; k < bonusCoins; k++) {
      const a = (k / bonusCoins) * Math.PI * 2 + 0.4;
      const popOrigin = worldPos.clone().add(new THREE.Vector3(0, 0.12, 0));
      const popVel = new THREE.Vector3(Math.cos(a) * 0.55, 1.35 + k * 0.15, Math.sin(a) * 0.55);
      this.spawnCoin(`${prop.id}_loot_${k}`, prop.ownerNodeId, popOrigin, state, popVel);
    }
  }

  /** Pop a faceted glass potion vial with crisp glass audio + fog-bounded mist puff. */
  popPotionVial(
    prop: LiveGrabbable,
    director: DungeonDirector,
    haptics: PropHapticCallbacks
  ): void {
    if (prop.broken || prop.disposed) return;
    prop.broken = true;
    prop.disposed = true;
    const worldPos = prop.built.root.position.clone().add(new THREE.Vector3(0, 0.06, 0));

    director.getNodeState(prop.ownerNodeId).brokenIds[prop.id] = true;
    this.root.remove(prop.built.root);
    this.physics.removeDynamicBody(prop.body);
    this.grabbableByCollider.delete(prop.colliderHandle);
    prop.built.dispose();
    this.grabbables.delete(prop.id);

    this.sound.playGlassPop(0.88);
    haptics.pulseRightHaptic(0.36, 24);

    // Expanding fog-bounded translucent mist sphere (uses mats.vialGlass so it respects r = 1 fog!)
    const geo = new THREE.IcosahedronGeometry(0.06, 1);
    const colors = new Float32Array(geo.attributes.position!.count * 3);
    const tint =
      Math.abs(prop.variantSeed) % 3 === 1
        ? [0.95, 0.65, 0.2]
        : Math.abs(prop.variantSeed) % 3 === 2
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

      if (coin.pull && handPos) {
        if (coin.pull.delay > 0) {
          coin.pull.delay = Math.max(0, coin.pull.delay - dt);
          // Subtle pre-launch anticipation hover wiggle
          coin.built.root.rotation.y += dt * 12;
          continue;
        }
        coin.pull.elapsed += dt;
        const t = Math.min(1, coin.pull.elapsed / coin.pull.duration);
        const ease = t * t * (3 - 2 * t);
        // Quadratic Bezier swoop directly into live right hand position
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

      // Ballistic hop for bonus coins popped out of a shattered clay vase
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
        // Gentle idle gleam rotation so coins catch passing lantern specular highlights
        coin.built.root.rotation.y = coin.spinPhase + this.elapsed * 0.6;
      }

      // Direct hand touch pickup even without pressing grip
      if (handPos && coin.built.root.position.distanceToSquared(handPos) <= 0.015) {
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
    haptics: PropHapticCallbacks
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

    for (const ch of this.chains.values()) {
      if (ch.clankCooldown > 0) ch.clankCooldown = Math.max(0, ch.clankCooldown - dt);
      const res = ch.controller.update(dt, disturbers);
      if (res.maxContactSpeed > 0.35 && ch.clankCooldown <= 0) {
        const intensity = Math.min(0.85, res.maxContactSpeed * 0.35);
        this.sound.playChainClank(intensity);
        ch.clankCooldown = 0.2;
        if (res.touchedHand === "right") haptics.pulseRightHaptic(intensity * 0.45, 20);
        else if (res.touchedHand === "left") haptics.pulseLeftHaptic(intensity * 0.4, 20);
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
        const sc = 1 + u * 3.8;
        b.mesh.scale.setScalar(sc);
        b.mesh.position.y += dt * 0.35;
      }
    }
  }
}
