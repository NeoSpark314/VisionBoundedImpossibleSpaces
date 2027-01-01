import { groups, type PhysicsWorld, type DynamicPropBodyHandle } from "../physics/physicsWorld.js";
import { actuator, type PropHapticCallbacks } from "./interactionContracts.js";
import * as THREE from "three";
import type { SoundEngine } from "../audio/soundEngine.js";
import { buildCutGem, buildGoldCoinProp } from "../generators/props/collectibles/goldCoin.js";
import { hashInt } from "../generators/core/uvTools.js";
import type { MaterialLibrary } from "../graphics/materialLibrary.js";
import type { DungeonDirector } from "./dungeonDirector.js";
import type { HandState, HandSide } from "../core/types.js";
import { createFocusMaterial, type ContactSpace } from "./contactSpace.js";

export interface LiveCoinTarget {
  readonly id: string;
}

interface LiveCoin extends LiveCoinTarget {
  shelfNormal?: THREE.Vector3;
  pocket?: string;
  openThreshold?: number;
  locked: boolean;
  readonly ownerNodeId: number;
  readonly gem: boolean;
  readonly pos: THREE.Vector3;
  readonly quat: THREE.Quaternion;
  readonly body?: DynamicPropBodyHandle["body"];
  readonly spillOrigin?: THREE.Vector3;
  pull: {
    side: HandSide;
    delay: number;
    elapsed: number;
    duration: number;
    startPos: THREE.Vector3;
    startQuat: THREE.Quaternion;
    exit: THREE.Vector3;
    recessed: boolean;
    arcMid: THREE.Vector3;
  } | null;
  collected: boolean;
}

const FORCE_PULL_RANGE = 1.95;
const FORCE_PULL_COS_HALF_ANGLE = Math.cos((38 * Math.PI) / 180);
const DIRECT_COIN_RADIUS = 0.28;
const MAX_COIN_INSTANCES = 192;
const MAX_GEM_INSTANCES = 48;
const MAX_FOCUS_COIN_INSTANCES = 48;
const MAX_FOCUS_GEM_INSTANCES = 16;
const UNIT_SCALE = new THREE.Vector3(1, 1, 1);
const AXIS_Y = new THREE.Vector3(0, 1, 0);
const AXIS_X = new THREE.Vector3(1, 0, 0);

function extractFirstGeometry(root: THREE.Object3D): THREE.BufferGeometry {
  let found: THREE.BufferGeometry | null = null;
  root.traverse((obj) => {
    if (!found && obj instanceof THREE.Mesh) found = obj.geometry;
  });
  if (!found) throw new Error("CoinSystem template missing mesh geometry");
  return found;
}

function makeBatch(
  name: string,
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  capacity: number
): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geo, mat, capacity);
  mesh.name = name;
  mesh.count = 0;
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  return mesh;
}

export class CoinSystem {
  private readonly coins = new Map<string, LiveCoin>();
  private readonly sweep;
  private readonly template;
  private readonly gemRoot: THREE.Group;
  private readonly focusMat: THREE.Material;
  private readonly coinBatch: THREE.InstancedMesh;
  private readonly gemBatch: THREE.InstancedMesh;
  private readonly coinFocusBatch: THREE.InstancedMesh;
  private readonly gemFocusBatch: THREE.InstancedMesh;
  private readonly warmupMeshes: readonly THREE.InstancedMesh[];

  private readonly rotation = new THREE.Quaternion();
  private readonly spinStep = new THREE.Quaternion();
  private readonly pitchStep = new THREE.Quaternion();
  private readonly mat4 = new THREE.Matrix4();
  private readonly travel = new THREE.Vector3();
  private readonly next = new THREE.Vector3();
  private focusedIds = new Set<string>();
  private dirty = false;
  private totalCoins = 0;
  private plingStreak = 0;
  private plingIdleTimer = 0;

  constructor(
    private root: THREE.Group,
    mats: MaterialLibrary,
    private sound: SoundEngine,
    private space: ContactSpace,
    private physics: PhysicsWorld
  ) {
    // Build coin and gem templates once; render every live collectible via 1 InstancedMesh per type.
    this.template = buildGoldCoinProp(mats);
    this.gemRoot = buildCutGem(mats);
    const coinGeo = extractFirstGeometry(this.template.root);
    const gemGeo = extractFirstGeometry(this.gemRoot);
    this.focusMat = createFocusMaterial(mats.collectibleMetal);

    this.coinBatch = makeBatch("instanced_gold_coins", coinGeo, mats.collectibleMetal, MAX_COIN_INSTANCES);
    this.gemBatch = makeBatch("instanced_cut_gems", gemGeo, mats.collectibleMetal, MAX_GEM_INSTANCES);
    this.coinFocusBatch = makeBatch("instanced_gold_coins_focus", coinGeo, this.focusMat, MAX_FOCUS_COIN_INSTANCES);
    this.gemFocusBatch = makeBatch("instanced_cut_gems_focus", gemGeo, this.focusMat, MAX_FOCUS_GEM_INSTANCES);
    this.root.add(this.coinBatch, this.gemBatch, this.coinFocusBatch, this.gemFocusBatch);

    // Detached 1-instance warmup probes pre-compile USE_INSTANCING + focus shaders during elevator descent.
    const probe = (geo: THREE.BufferGeometry, mat: THREE.Material) => {
      const m = new THREE.InstancedMesh(geo, mat, 1);
      m.setMatrixAt(0, this.mat4.identity());
      m.count = 1;
      return m;
    };
    this.warmupMeshes = [
      probe(coinGeo, mats.collectibleMetal),
      probe(coinGeo, this.focusMat),
      probe(gemGeo, mats.collectibleMetal),
      probe(gemGeo, this.focusMat),
    ];

    // Shallow disc clears the support surface when a resting coin starts a pull.
    this.sweep = new physics.rapier.Cylinder(0.002, 0.019);
  }

  get warmupObjects(): readonly THREE.Object3D[] {
    return this.warmupMeshes;
  }

  dispose() {
    this.clear(true);
    this.root.remove(this.coinBatch, this.gemBatch, this.coinFocusBatch, this.gemFocusBatch);
    this.coinBatch.dispose();
    this.gemBatch.dispose();
    this.coinFocusBatch.dispose();
    this.gemFocusBatch.dispose();
    for (const m of this.warmupMeshes) m.dispose();
    this.focusMat.dispose();
    this.template.dispose();
    this.gemRoot.traverse((obj) => {
      if (obj instanceof THREE.Mesh) obj.geometry.dispose();
    });
  }

  private remove(coin: LiveCoin) {
    if (coin.body) this.physics.removeDynamicBody(coin.body);
    this.dirty = true;
  }

  private cancel(coin: LiveCoin) {
    coin.pos.copy(coin.pull!.startPos);
    coin.quat.copy(coin.pull!.startQuat);
    coin.pull = null;
    if (coin.body) {
      coin.body.setEnabled(true);
      coin.body.wakeUp();
      coin.quat.copy(coin.body.rotation());
    }
    this.dirty = true;
  }

  get count() { return this.coins.size; }
  get total() { return this.totalCoins; }

  getPositions(): THREE.Vector3[] {
    const out: THREE.Vector3[] = [];
    for (const coin of this.coins.values()) {
      if (!coin.collected) out.push(coin.pos.clone());
    }
    return out;
  }

  flush(): void {
    if (this.dirty) this.flushInstances();
  }

  setFocused(ids: ReadonlySet<string>): void {
    if (ids.size === this.focusedIds.size) {
      let same = true;
      for (const id of ids) {
        if (!this.focusedIds.has(id)) {
          same = false;
          break;
        }
      }
      if (same) return;
    }
    this.focusedIds = new Set(ids);
    this.dirty = true;
  }

  clear(reset: boolean) {
    for (const c of this.coins.values()) {
      this.remove(c);
    }
    this.coins.clear();
    this.focusedIds.clear();
    this.plingStreak = 0;
    this.plingIdleTimer = 0;
    if (reset) this.totalCoins = 0;
    this.dirty = true;
    this.flushInstances();
  }

  unmount(nodeId: number) {
    for (const [id, c] of [...this.coins.entries()]) {
      if (c.ownerNodeId === nodeId) {
        this.remove(c);
        this.coins.delete(id);
      }
    }
    this.flushInstances();
  }

  syncBodiesAndPockets(director: DungeonDirector) {
    for (const coin of this.coins.values()) {
      if (coin.body && !coin.pull) {
        const t = coin.body.translation();
        const r = coin.body.rotation();
        if (
          Math.abs(coin.pos.x - t.x) > 1e-5 ||
          Math.abs(coin.pos.y - t.y) > 1e-5 ||
          Math.abs(coin.pos.z - t.z) > 1e-5 ||
          Math.abs(coin.quat.x - r.x) > 1e-5 ||
          Math.abs(coin.quat.y - r.y) > 1e-5 ||
          Math.abs(coin.quat.z - r.z) > 1e-5 ||
          Math.abs(coin.quat.w - r.w) > 1e-5
        ) {
          coin.pos.set(t.x, t.y, t.z);
          coin.quat.set(r.x, r.y, r.z, r.w);
          this.dirty = true;
        }
        if (
          coin.shelfNormal &&
          coin.spillOrigin &&
          coin.shelfNormal.dot(coin.pos) - coin.shelfNormal.dot(coin.spillOrigin) > 0.12
        ) {
          coin.shelfNormal = undefined;
        }
      }
      if (coin.pocket) {
        const progress = director.mechanismProgress.get(coin.pocket) ?? 0;
        coin.locked = progress < (coin.openThreshold ?? 0.35);
      } else {
        coin.locked = false;
      }
    }
  }

  spawn(
    id: string,
    ownerNodeId: number,
    worldPos: THREE.Vector3,
    state: { collectedIds: Record<string, boolean> },
    popVel: THREE.Vector3 | null = null,
    shelfNormal?: THREE.Vector3,
    pocket?: string,
    openThreshold?: number,
    gem = false,
    worldQuat?: THREE.Quaternion
  ): void {
    if (state.collectedIds[id] || this.coins.has(id)) return;
    const pos = worldPos.clone();
    const quat = worldQuat
      ? worldQuat.clone()
      : new THREE.Quaternion().setFromAxisAngle(
          AXIS_Y,
          hashInt(17, id.length + Math.round(worldPos.x * 100) + Math.round(worldPos.z * 137), 5) * Math.PI * 2
        );
    let body;
    if (popVel && this.template.colliderHint) {
      body = this.physics.createDynamicPropBody(this.template.colliderHint, pos, quat, {
        mass: 0.027,
        ccd: true,
        collisionGroups: groups.loot,
        restitution: 0.31,
        friction: 0.62,
        angularDamping: 2.2,
        linearDamping: 0.55,
      }).body;
      body.setLinvel(popVel, true);
      body.setAngvel({ x: popVel.z * 16, y: 8, z: -popVel.x * 16 }, true);
    }
    this.coins.set(id, {
      id,
      ownerNodeId,
      gem,
      shelfNormal,
      pocket,
      openThreshold,
      locked: !!pocket,
      pos,
      quat,
      body,
      spillOrigin: body ? pos.clone() : undefined,
      pull: null,
      collected: false,
    });
    this.dirty = true;
  }

  /** The lantern has to show a coin that is not within reach of the hand itself. */
  private canTakeCoin(coin: LiveCoin, hand: THREE.Vector3, desktop: boolean) {
    const touched = !desktop && coin.pos.distanceTo(hand) <= DIRECT_COIN_RADIUS;
    return (
      !coin.locked &&
      (touched ? this.space.connected(coin.ownerNodeId) : this.space.visible(coin.ownerNodeId, coin.pos)) &&
      this.space.canReach(coin.pos, coin.shelfNormal, hand)
    );
  }

  target(hand: HandState, haptics: PropHapticCallbacks, side: HandSide, competingScore = Infinity): LiveCoinTarget[] {
    const handPos = hand.pos!;
    const aimDir = hand.pullDir ?? hand.aimDir;
    const cluster: LiveCoin[] = [];
    let bestScore = Infinity;
    const toCoin = new THREE.Vector3();
    for (const coin of this.coins.values()) {
      if (coin.collected || coin.pull || !this.canTakeCoin(coin, handPos, hand.source === "desktop")) continue;
      toCoin.subVectors(coin.pos, handPos);
      const dist = toCoin.length();
      if (dist > FORCE_PULL_RANGE) continue;

      const inDirectPalm = dist <= DIRECT_COIN_RADIUS;
      const inAimCone =
        aimDir !== null && dist > 1e-4 && toCoin.dot(aimDir) / dist >= FORCE_PULL_COS_HALF_ANGLE;
      if (!inDirectPalm && !inAimCone) continue;

      cluster.push(coin);
      const align = aimDir && dist > 1e-4 ? toCoin.dot(aimDir) / dist : 0;
      bestScore = Math.min(bestScore, dist < 0.125 ? 0 : 1 - align + dist * 0.015);
    }
    // A neighbouring urn must not steal a pull aimed at its coins.
    if (bestScore >= competingScore) return [];
    if (!hand.gripDown) return cluster;

    // Peel stacked coins cleanly from top to bottom, breaking ties by proximity to the hand.
    cluster.sort((a, b) => {
      const dy = b.pos.y - a.pos.y;
      if (Math.abs(dy) > 0.002) return dy;
      return a.pos.distanceToSquared(handPos) - b.pos.distanceToSquared(handPos);
    });

    let launchBatch = 0;
    for (const coin of cluster) {
      const dist = handPos.distanceTo(coin.pos);
      const startPos = coin.pos.clone();
      const startQuat = coin.quat.clone();
      // Extract straight through the opening before steering sideways or down.
      const exit = this.space.lip(startPos, coin.shelfNormal).clone();
      const recessed = !exit.equals(startPos);
      if (recessed) exit.y += 0.018;
      const arcMid = exit.clone().lerp(handPos, 0.5);
      arcMid.y += 0.12 + Math.min(0.18, dist * 0.12);
      coin.body?.setEnabled(false);
      coin.pull = {
        side,
        delay: launchBatch * 0.065,
        elapsed: 0,
        duration: Math.max(0.16, Math.min(0.32, 0.14 + dist * 0.1)),
        startPos,
        startQuat,
        exit,
        recessed,
        arcMid,
      };
      launchBatch++;
    }
    if (launchBatch > 0) {
      this.dirty = true;
      actuator(haptics, side)(0.2, 16);
    }
    return cluster;
  }

  update(
    dt: number,
    hands: Partial<Record<HandSide, HandState>>,
    director: DungeonDirector,
    haptics: PropHapticCallbacks,
    speed: number
  ): void {
    if (this.plingIdleTimer > 0) {
      this.plingIdleTimer = Math.max(0, this.plingIdleTimer - dt);
      if (this.plingIdleTimer === 0) this.plingStreak = 0;
    }

    for (const [id, coin] of [...this.coins.entries()]) {
      if (coin.collected) continue;
      const side =
        coin.pull?.side ??
        (hands.left?.pos && hands.left.pos.distanceToSquared(coin.pos) <= 0.015 ? "left" : "right");
      const handPos = hands[side]?.pos;

      // A tracking dropout or a newly obstructed path must never collect a
      // delayed coin from another visit. Return it to its original shelf.
      if (
        coin.pull &&
        (!handPos ||
          !this.space.canReach(coin.pull.startPos, coin.shelfNormal, handPos) ||
          !this.space.connected(coin.ownerNodeId) ||
          coin.locked)
      ) {
        this.cancel(coin);
        continue;
      }

      if (coin.pull && handPos) {
        if (coin.pull.delay > 0) {
          coin.pull.delay = Math.max(0, coin.pull.delay - dt);
          this.spinStep.setFromAxisAngle(AXIS_Y, dt * 12);
          coin.quat.premultiply(this.spinStep);
          this.dirty = true;
          continue;
        }
        coin.pull.elapsed += dt * speed;
        const t = Math.min(1, coin.pull.elapsed / coin.pull.duration);
        const split = coin.pull.recessed ? 0.35 : 0;
        const u = Math.max(0, (t - split) / (1 - split));
        const ease = u * u * (3 - 2 * u);
        const inv = 1 - ease;
        const next =
          t < split
            ? this.next.lerpVectors(coin.pull.startPos, coin.pull.exit, t / split)
            : this.next.set(
                inv * inv * coin.pull.exit.x + 2 * inv * ease * coin.pull.arcMid.x + ease * ease * handPos.x,
                inv * inv * coin.pull.exit.y + 2 * inv * ease * coin.pull.arcMid.y + ease * ease * handPos.y,
                inv * inv * coin.pull.exit.z + 2 * inv * ease * coin.pull.arcMid.z + ease * ease * handPos.z
              );
        // A clear line to the hand does not imply a clear curved flight.
        // EXCLUDE_DYNAMIC checks both fixed masonry and kinematic closures (gates, bolts, plugs).
        const { world, rapier } = this.physics;
        const from = coin.pos;
        const hit = world.castShape(
          { x: from.x, y: from.y + 0.004, z: from.z },
          this.rotation,
          this.travel.subVectors(next, from),
          this.sweep,
          0,
          1,
          false,
          rapier.QueryFilterFlags.EXCLUDE_DYNAMIC,
          groups.loot
        );
        if (hit) {
          this.cancel(coin);
          continue;
        }
        from.copy(next);
        this.spinStep.setFromAxisAngle(AXIS_Y, dt * 18);
        this.pitchStep.setFromAxisAngle(AXIS_X, dt * 9);
        coin.quat.premultiply(this.spinStep).multiply(this.pitchStep);
        this.dirty = true;

        if (t >= 1) {
          this.collectCoin(coin, director, haptics, side);
          this.coins.delete(id);
        }
        continue;
      }

      // Resting coins stay physically still (zero flat arcade spin and zero per-frame matrix churn).
      if (handPos && coin.pos.distanceToSquared(handPos) <= 0.015 && this.canTakeCoin(coin, handPos, hands[side]!.source === "desktop")) {
        this.collectCoin(coin, director, haptics, side);
        this.coins.delete(id);
      }
    }

    if (this.dirty) this.flushInstances();
  }

  private flushInstances(): void {
    this.dirty = false;
    let coinCount = 0;
    let gemCount = 0;
    let coinFocusCount = 0;
    let gemFocusCount = 0;

    for (const coin of this.coins.values()) {
      if (coin.collected) continue;
      this.mat4.compose(coin.pos, coin.quat, UNIT_SCALE);
      const focused = !coin.pull && this.focusedIds.has(coin.id);
      if (coin.gem) {
        if (focused && gemFocusCount < MAX_FOCUS_GEM_INSTANCES) {
          this.gemFocusBatch.setMatrixAt(gemFocusCount++, this.mat4);
        } else if (gemCount < MAX_GEM_INSTANCES) {
          this.gemBatch.setMatrixAt(gemCount++, this.mat4);
        }
      } else {
        if (focused && coinFocusCount < MAX_FOCUS_COIN_INSTANCES) {
          this.coinFocusBatch.setMatrixAt(coinFocusCount++, this.mat4);
        } else if (coinCount < MAX_COIN_INSTANCES) {
          this.coinBatch.setMatrixAt(coinCount++, this.mat4);
        }
      }
    }

    this.coinBatch.count = coinCount;
    this.gemBatch.count = gemCount;
    this.coinFocusBatch.count = coinFocusCount;
    this.gemFocusBatch.count = gemFocusCount;
    this.coinBatch.instanceMatrix.needsUpdate = true;
    this.gemBatch.instanceMatrix.needsUpdate = true;
    this.coinFocusBatch.instanceMatrix.needsUpdate = true;
    this.gemFocusBatch.instanceMatrix.needsUpdate = true;
  }

  private collectCoin(
    coin: LiveCoin,
    director: DungeonDirector,
    haptics: PropHapticCallbacks,
    side: HandSide
  ): void {
    coin.collected = true;
    director.getNodeState(coin.ownerNodeId).collectedIds[coin.id] = true;
    this.remove(coin);

    if (coin.gem) {
      director.onTreasure?.("gems");
      this.sound.playGemPickup?.();
      actuator(haptics, side)(0.58, 34);
    } else {
      this.totalCoins++;
      director.onTreasure?.("gold");
      this.sound.playCoinPling(this.plingStreak, coin.pos);
      this.plingStreak = Math.min(7, this.plingStreak + 1);
      this.plingIdleTimer = 0.85;
      actuator(haptics, side)(0.36, 18);
    }
  }
}
