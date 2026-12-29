import { groups, type PhysicsWorld, type DynamicPropBodyHandle } from "../physics/physicsWorld.js";
import { actuator, type PropHapticCallbacks } from "./interactionContracts.js";
import * as THREE from "three";
import type { SoundEngine } from "../audio/soundEngine.js";
import { buildCutGem, buildGoldCoinProp } from "../generators/props/collectibles/goldCoin.js";
import { hashInt } from "../generators/core/uvTools.js";
import type { MaterialLibrary } from "../graphics/materialLibrary.js";
import type { DungeonDirector } from "./dungeonDirector.js";
import type { HandState, HandSide } from "../core/types.js";
import type { ContactSpace } from "./contactSpace.js";

interface LiveCoin {
  shelfNormal?: THREE.Vector3;
  pocket?: string;
  openThreshold?: number;
  locked: boolean;
  readonly id: string;
  readonly ownerNodeId: number;
  readonly gem: boolean;
  readonly built: {root: THREE.Group};
  readonly body?: DynamicPropBodyHandle["body"];
  readonly spinPhase: number;
  readonly spillOrigin?: THREE.Vector3;
  pull: {
    side: HandSide;
    delay: number;
    elapsed: number;
    duration: number;
    startPos: THREE.Vector3;
    exit: THREE.Vector3;
    arcMid: THREE.Vector3;
  } | null;
  collected: boolean;
}

const FORCE_PULL_RANGE = 1.95;
const FORCE_PULL_COS_HALF_ANGLE = Math.cos((38 * Math.PI) / 180);
const DIRECT_COIN_RADIUS = 0.28;

export class CoinSystem {
  private readonly coins = new Map<string, LiveCoin>();
  private readonly sweep;
  private readonly template;
  readonly gemRoot: THREE.Group;
  private readonly rotation = new THREE.Quaternion();
  private readonly travel = new THREE.Vector3();
  private readonly next = new THREE.Vector3();
  private elapsed = 0;
  private totalCoins = 0;
  private plingStreak = 0;
  private plingIdleTimer = 0;

  constructor(private root: THREE.Group, mats: MaterialLibrary,
              private sound: SoundEngine, private space: ContactSpace, private physics: PhysicsWorld) {
    // Build once at startup. Clones have independent transforms and highlights.
    this.template = buildGoldCoinProp(mats);
    this.gemRoot = buildCutGem(mats);
    // Shallow disc clears the support surface when a resting coin starts a pull.
    this.sweep = new physics.rapier.Cylinder(.002,.019);
  }

  get warmupRoot() { return this.template.root; }

  dispose() {
    this.clear(true);
    this.template.dispose();
    this.gemRoot.traverse(obj => { if (obj instanceof THREE.Mesh) obj.geometry.dispose(); });
  }

  private remove(coin: LiveCoin) {
    if (coin.body) this.physics.removeDynamicBody(coin.body);
    this.root.remove(coin.built.root);
  }

  private cancel(coin: LiveCoin) {
    coin.built.root.position.copy(coin.pull!.startPos);
    coin.built.root.rotation.x = 0;
    coin.pull = null;
    if (coin.body) {
      coin.body.setEnabled(true);
      coin.body.wakeUp();
      coin.built.root.quaternion.copy(coin.body.rotation());
    }
  }

  get count() { return this.coins.size; }
  get total() { return this.totalCoins; }

  clear(reset: boolean) {
    for (const c of this.coins.values()) {
      this.remove(c);
    }
    this.coins.clear();

    this.plingStreak = 0;
    this.plingIdleTimer = 0;
    if (reset) this.totalCoins = 0;
  }

  unmount(nodeId: number) {
    for (const [id, c] of [...this.coins.entries()]) {
      if (c.ownerNodeId === nodeId) {
        this.remove(c);
        this.coins.delete(id);
      }
    }
  }

  syncBodiesAndPockets(director: DungeonDirector) {
    for (const coin of this.coins.values()) {
      if (coin.body && !coin.pull) {
        const mesh = coin.built.root;
        mesh.position.copy(coin.body.translation());
        mesh.quaternion.copy(coin.body.rotation());
        if (coin.shelfNormal && coin.spillOrigin &&
            coin.shelfNormal.dot(mesh.position)-coin.shelfNormal.dot(coin.spillOrigin) > .12)
          coin.shelfNormal = undefined;
      }
      if (coin.pocket) {
        const progress = director.wallProgress.get(coin.pocket) ?? 0;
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
    popVel: THREE.Vector3 | null = null, shelfNormal?: THREE.Vector3, pocket?: string, openThreshold?: number, gem = false
  ): void {
    if (state.collectedIds[id] || this.coins.has(id)) return;
    const built = {root:(gem ? this.gemRoot : this.template.root).clone()};
    built.root.position.copy(worldPos);
    built.root.rotation.y = hashInt(17, id.length + Math.round(worldPos.x * 100), 5) * Math.PI * 2;
    this.root.add(built.root);
    let body;
    if (popVel && this.template.colliderHint) {
      body = this.physics.createDynamicPropBody(this.template.colliderHint,worldPos,built.root.quaternion,{
        mass:.027, ccd:true, collisionGroups:groups.loot, restitution:.31, friction:.62,
        angularDamping:2.2, linearDamping:.55,
      }).body;
      body.setLinvel(popVel,true);
      body.setAngvel({x:popVel.z*16,y:8,z:-popVel.x*16},true);
    }
    this.coins.set(id, {
      id,
      ownerNodeId, gem, shelfNormal, pocket, openThreshold,
      locked: !!pocket,
      built,
      body, spillOrigin:body ? worldPos.clone() : undefined,
      spinPhase: hashInt(ownerNodeId, this.coins.size, 709) * Math.PI * 2,
      pull: null,
      collected: false,
    });
  }

  private canTakeCoin(coin: LiveCoin, hand: THREE.Vector3) {
    const p = coin.built.root.position;
    return !coin.locked && coin.built.root.visible && this.space.visible(coin.ownerNodeId, p) &&
      this.space.canReach(p, coin.shelfNormal, hand);
  }

  target(hand: HandState, haptics: PropHapticCallbacks, side: HandSide, competingScore = Infinity) {
    const handPos = hand.pos!;
    const aimDir = hand.pullDir ?? hand.aimDir;
    const cluster: LiveCoin[] = [];
    let bestScore = Infinity;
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
      const align = aimDir && dist > 1e-4 ? toCoin.dot(aimDir)/dist : 0;
      bestScore = Math.min(bestScore, dist < .125 ? 0 : 1-align+dist*.015);
    }
    // A neighbouring urn must not steal a pull aimed at its coins.
    if (bestScore >= competingScore) return [];
    if (!hand.gripDown) return cluster;
    for (const coin of cluster) {
      const dist = handPos.distanceTo(coin.built.root.position);
      const startPos = coin.built.root.position.clone();
      // Extract straight through the opening before steering sideways or down.
      const exit = this.space.lip(startPos, coin.shelfNormal);
      if (coin.shelfNormal) exit.y += .018;
      const arcMid = exit.clone().lerp(handPos, 0.5);
      arcMid.y += 0.12 + Math.min(0.18, dist * 0.12);
      coin.body?.setEnabled(false);
      coin.pull = {
        side,
        delay: launchBatch * 0.065,
        elapsed: 0,
        duration: Math.max(0.16, Math.min(0.32, 0.14 + dist * 0.1)),
        startPos, exit,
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
          coin.locked)) {
        this.cancel(coin);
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
        const split = coin.shelfNormal ? .35 : 0;
        const u = Math.max(0,(t-split)/(1-split));
        const ease = u * u * (3 - 2 * u);
        const inv = 1 - ease;
        const next = t < split ? this.next.lerpVectors(coin.pull.startPos,coin.pull.exit,t/split) : this.next.set(
          inv * inv * coin.pull.exit.x + 2 * inv * ease * coin.pull.arcMid.x + ease * ease * handPos.x,
          inv * inv * coin.pull.exit.y + 2 * inv * ease * coin.pull.arcMid.y + ease * ease * handPos.y,
          inv * inv * coin.pull.exit.z + 2 * inv * ease * coin.pull.arcMid.z + ease * ease * handPos.z
        );
        // A clear line to the hand does not imply a clear curved flight.
        // EXCLUDE_DYNAMIC checks both fixed masonry and kinematic closures (gates, bolts, plugs).
        const { world,rapier } = this.physics;
        const from = coin.built.root.position;
        const hit = world.castShape({x:from.x,y:from.y+.004,z:from.z},this.rotation,
          this.travel.subVectors(next,from),this.sweep,0,1,false,
          rapier.QueryFilterFlags.EXCLUDE_DYNAMIC,groups.loot);
        if (hit) {
          this.cancel(coin);
          continue;
        }
        from.copy(next);
        coin.built.root.rotation.y += dt * 18;
        coin.built.root.rotation.x += dt * 9;

        if (t >= 1) {
          this.collectCoin(coin, director, haptics, side);
          this.coins.delete(id);
        }
        continue;
      }

      if (!coin.body) {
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
    this.remove(coin);

    if (!coin.gem) this.totalCoins++;
    director.onTreasure?.(coin.gem ? "gems" : "gold");
    this.sound.playCoinPling(this.plingStreak);
    this.plingStreak = Math.min(7, this.plingStreak + 1);
    this.plingIdleTimer = 0.85;
    actuator(haptics, side)(0.36, 18);
  }

}
