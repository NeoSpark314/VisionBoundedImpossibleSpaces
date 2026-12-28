import { actuator, type PropHapticCallbacks } from "./interactionContracts.js";
import * as THREE from "three";
import type { SoundEngine } from "../audio/soundEngine.js";
import { getPropGenerator } from "../generators/core/registry.js";
import type { PropBuildResult } from "../generators/core/types.js";
import { hashInt } from "../generators/core/uvTools.js";
import type { MaterialLibrary } from "../graphics/materialLibrary.js";
import type { DungeonDirector } from "./dungeonDirector.js";
import type { HandState, HandSide } from "../core/types.js";
import type { ContactSpace } from "./contactSpace.js";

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
    side: HandSide;
    delay: number;
    elapsed: number;
    duration: number;
    startPos: THREE.Vector3;
    arcMid: THREE.Vector3;
  } | null;
  collected: boolean;
}

const FORCE_PULL_RANGE = 1.95;
const FORCE_PULL_COS_HALF_ANGLE = Math.cos((38 * Math.PI) / 180);
const DIRECT_COIN_RADIUS = 0.28;

export class CoinSystem {
  private readonly coins = new Map<string, LiveCoin>();
  private elapsed = 0;
  private totalCoins = 0;
  private plingStreak = 0;
  private plingIdleTimer = 0;

  constructor(private root: THREE.Group, private mats: MaterialLibrary,
              private sound: SoundEngine, private space: ContactSpace) {}

  get count() { return this.coins.size; }
  get total() { return this.totalCoins; }

  clear(reset: boolean) {
    for (const c of this.coins.values()) {
      this.root.remove(c.built.root);
      c.built.dispose();
    }
    this.coins.clear();

    this.plingStreak = 0;
    this.plingIdleTimer = 0;
    if (reset) this.totalCoins = 0;
  }

  unmount(nodeId: number) {
    for (const [id, c] of [...this.coins.entries()]) {
      if (c.ownerNodeId === nodeId) {
        this.root.remove(c.built.root);
        c.built.dispose();
        this.coins.delete(id);
      }
    }
  }

  syncPockets(director: DungeonDirector) {
    for (const coin of this.coins.values()) {
      if (coin.pocket) coin.built.root.visible = !!coin.pull || director.wallProgress.get(coin.pocket) === 1;
    }
  }

  spawn(
    id: string,
    ownerNodeId: number,
    worldPos: THREE.Vector3,
    state: { collectedIds: Record<string, boolean> },
    popVel: THREE.Vector3 | null = null, shelfNormal?: THREE.Vector3, pocket?: string
  ): void {
    if (state.collectedIds[id] || this.coins.has(id)) return;
    const built = getPropGenerator("gold_coin").build(this.mats, undefined, 0);
    built.root.position.copy(worldPos);
    built.root.rotation.y = hashInt(17, id.length + Math.round(worldPos.x * 100), 5) * Math.PI * 2;
    this.root.add(built.root);
    this.coins.set(id, {
      id,
      ownerNodeId, shelfNormal, pocket,
      built,
      basePos: worldPos.clone(),
      popVel,
      floorY: popVel ? 0.002 : worldPos.y,
      spinPhase: Math.random() * Math.PI * 2,
      pull: null,
      collected: false,
    });
  }

  private canTakeCoin(coin: LiveCoin, hand: THREE.Vector3) {
    const p = coin.built.root.position;
    return coin.built.root.visible && this.space.visible(coin.ownerNodeId, p) &&
      this.space.canReach(p, coin.shelfNormal, hand);
  }

  target(hand: HandState, haptics: PropHapticCallbacks, side: HandSide) {
    const handPos = hand.pos!;
    const aimDir = hand.pullDir ?? hand.aimDir;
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
        side,
        delay: launchBatch * 0.065,
        elapsed: 0,
        duration: Math.max(0.16, Math.min(0.32, 0.14 + dist * 0.1)),
        startPos,
        arcMid,
      };
      launchBatch++;
    }
    if (launchBatch > 0) actuator(haptics, side)(0.2, 16);
    return cluster;
  }

  update(
    dt: number,
    hands: Partial<Record<HandSide, HandState>>,
    director: DungeonDirector,
    haptics: PropHapticCallbacks, speed: number
  ): void {
    this.elapsed += dt;
    if (this.plingIdleTimer > 0) {
      this.plingIdleTimer = Math.max(0, this.plingIdleTimer - dt);
      if (this.plingIdleTimer === 0) this.plingStreak = 0;
    }


    for (const [id, coin] of [...this.coins.entries()]) {
      if (coin.collected) continue;
      const side = coin.pull?.side ?? (hands.left?.pos && hands.left.pos.distanceToSquared(coin.built.root.position) <= .015 ? "left" : "right");
      const handPos = hands[side]?.pos;

      // A tracking dropout or a newly obstructed path must never collect a
      // delayed coin from another visit. Return it to its original shelf.
      if (coin.pull && (!handPos || !this.space.canReach(coin.pull.startPos, coin.shelfNormal, handPos) ||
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
        coin.pull.elapsed += dt * speed;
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
          this.collectCoin(coin, director, haptics, side);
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

      if (handPos && coin.built.root.position.distanceToSquared(handPos) <= 0.015 && this.canTakeCoin(coin, handPos)) {
        this.collectCoin(coin, director, haptics, side);
        this.coins.delete(id);
      }
    }
  }

  private collectCoin(
    coin: LiveCoin,
    director: DungeonDirector,
    haptics: PropHapticCallbacks, side: HandSide
  ): void {
    coin.collected = true;
    director.getNodeState(coin.ownerNodeId).collectedIds[coin.id] = true;
    this.root.remove(coin.built.root);
    coin.built.dispose();

    this.totalCoins++;
    this.sound.playCoinPling(this.plingStreak);
    this.plingStreak = Math.min(7, this.plingStreak + 1);
    this.plingIdleTimer = 0.85;
    actuator(haptics, side)(0.36, 18);
  }

}
