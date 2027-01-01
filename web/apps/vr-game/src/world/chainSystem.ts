import { groups, type PhysicsWorld } from "../physics/physicsWorld.js";
import { buildHook } from "../generators/props/dynamic/lanternHook.js";
import { actuator, type PropHapticCallbacks } from "./interactionContracts.js";
import { prepareCasters } from "../graphics/renderQuality.js";
import * as THREE from "three";
import type { SoundEngine } from "../audio/soundEngine.js";
import { instance } from "./propTemplates.js";
import type { PropBuildResult } from "../generators/core/types.js";
import { buildHangingChainProp, createChainStock, type HangingChainSockets } from "../generators/props/dynamic/hangingChain.js";
import type { MaterialLibrary } from "../graphics/materialLibrary.js";
import { PendulumChainController, type ChainBrushDisturber } from "../physics/pendulumChain.js";

import type { ContactSpace } from "./contactSpace.js";
import type { HandState, HandSide } from "../core/types.js";

/** Half the width of a chain link. */
const LINK_RADIUS = 0.02;

/** Follow the simulated tip with a hollow J, leaving the mouth open for the bail. */
function physicalHook(physics:PhysicsWorld, hook:ReturnType<typeof buildHook>) {
  const {world,rapier} = physics;
  const p = new THREE.Vector3(), q = new THREE.Quaternion();
  const pose = () => {
    hook.root.getWorldPosition(p);
    hook.root.getWorldQuaternion(q);
  };
  pose();
  const body = world.createRigidBody(rapier.RigidBodyDesc.kinematicPositionBased()
    .setTranslation(p.x,p.y,p.z).setRotation(q));
  const up = new THREE.Vector3(0,1,0);
  const handles: number[] = [];
  for (let i=1;i<hook.spine.length;i++) {
    const a = hook.spine[i-1]!, b = hook.spine[i]!;
    const mid = a.clone().lerp(b,.5);
    const col = world.createCollider(rapier.ColliderDesc.capsule(a.distanceTo(b)/2,.012)
      .setTranslation(mid.x,mid.y,mid.z)
      .setRotation(new THREE.Quaternion().setFromUnitVectors(up,b.clone().sub(a).normalize()))
      .setCollisionGroups(groups.hook),body);
    physics.actorMaterials.set(col.handle, "iron");
    handles.push(col.handle);
  }
  return {
    update() {
      pose();
      body.setNextKinematicTranslation(p);
      body.setNextKinematicRotation(q);
    },
    dispose() {
      for (const h of handles) physics.actorMaterials.delete(h);
      physics.removeDynamicBody(body);
    }
  };
}

interface LiveChain {
  readonly hook?: ReturnType<typeof physicalHook>;
  readonly id: string;
  readonly ownerNodeId: number;
  readonly built: PropBuildResult<HangingChainSockets>;
  readonly controller: PendulumChainController;
  readonly saddle?: THREE.Object3D;
  clankCooldown: number;
  strikeCooldown: number;
  taut: boolean;
  brushing: boolean;
}

export class ChainSystem {
  private readonly chains = new Map<string, LiveChain>();
  private readonly waiting: Parameters<ChainSystem["spawn"]>[] = [];
  private stock?: ReturnType<typeof createChainStock>;
  private hookTemplate?: ReturnType<typeof buildHook>;

  *warmup() {
    const stock = (this.stock ??= createChainStock(this.mats)).warmup();
    // Match spawn() so the instanced point-shadow shader is ready at first mount.
    for (const root of stock) prepareCasters(root);
    yield stock;
    yield [(this.hookTemplate ??= buildHook(this.mats)).root];
  }

  dispose() {
    this.clear();
    this.stock?.dispose();
    this.hookTemplate?.dispose();
  }

  private heldChainId: string | null = null;
  constructor(private root: THREE.Group, private mats: MaterialLibrary,
              private sound: SoundEngine, private space: ContactSpace, private physics:PhysicsWorld) {}

  private owner: HandSide = 'right';
  private grabbedHook = false;
  private readonly hookLinkOffset = new THREE.Vector3();
  private readonly linkPosScratch = new THREE.Vector3();
  private readonly hookPosScratch = new THREE.Vector3();
  private readonly targetScratch = new THREE.Vector3();
  private readonly linkQuatScratch = new THREE.Quaternion();
  heldBy(side: HandSide) { return this.heldChainId !== null && this.owner === side; }
  gripPoint(side: HandSide) {
    if (!this.heldBy(side)) return;
    const ch = this.chains.get(this.heldChainId!)!;
    if (this.grabbedHook && ch.saddle) return ch.saddle.getWorldPosition(this.linkPosScratch);
    const index = ch.controller.getGrabbedIndex();
    return index === null ? undefined : ch.built.sockets.links[index]?.getWorldPosition(this.linkPosScratch);
  }

  *hooks() {
    for (const ch of this.chains.values()) if (ch.saddle) yield ch.saddle;
  }

  get count() { return this.chains.size; }

  syncWalls() {
    for (const ch of this.chains.values()) ch.controller.setRoom(this.space.walls);
  }

  clear() {
    this.heldChainId = null;
    this.grabbedHook = false;
    for (const ch of this.chains.values()) {
      ch.hook?.dispose();
      this.root.remove(ch.built.root);
      ch.built.dispose();
    }
    this.chains.clear();
    this.waiting.length = 0;
  }

  unmount(nodeId: number) {
    for (let i = this.waiting.length - 1; i >= 0; i--) if (this.waiting[i]![1] === nodeId) this.waiting.splice(i, 1);
    for (const [id, ch] of [...this.chains.entries()]) {
      if (ch.ownerNodeId === nodeId) {
        if (this.heldChainId === id) {
          this.heldChainId = null;
          this.grabbedHook = false;
        }
        ch.hook?.dispose();
        this.root.remove(ch.built.root);
        ch.built.dispose();
        this.chains.delete(id);
      }
    }
  }

  /** Hangs up a chain in one of the next frames. Several at once would hold up the picture. */
  hang(...chain: Parameters<ChainSystem["spawn"]>) { this.waiting.push(chain); }

  /** Hangs up the next waiting chain, or all of them while nobody is looking. */
  hangWaiting(all = false) {
    do {
      const chain = this.waiting.shift();
      if (!chain) return;
      this.spawn(...chain);
      this.chains.get(chain[0])!.controller.setRoom(this.space.walls);
    } while (all);
  }

  spawn(
    id: string,
    ownerNodeId: number,
    anchorWorldPos: THREE.Vector3,
    linkCount: number,
    rotY: number, hooked = false
  ): void {
    if (this.chains.has(id)) return;
    const built = buildHangingChainProp(this.mats,{linkCount},this.stock ??= createChainStock(this.mats));
    built.root.position.copy(anchorWorldPos);
    built.root.rotation.y = rotY;
    this.root.add(built.root);
    const hook = hooked ? instance(this.hookTemplate ??= buildHook(this.mats)) : undefined;
    if (hook) built.sockets.tipSocket.add(hook.root);
    prepareCasters(built.root);
    const controller = new PendulumChainController(
      built.root,
      built.sockets.links,
      built.sockets.anchorTop,
      hook?.spine.map(p => p.clone().add(built.sockets.tipSocket.position))
    );
    this.chains.set(id, { id, ownerNodeId, built, controller, hook:hook && physicalHook(this.physics,hook), saddle:hook?.sockets.saddle,
      clankCooldown: 0, strikeCooldown: 0, taut: false, brushing: false });
  }

  release(velocity?: THREE.Vector3) {
    if (this.heldChainId) this.chains.get(this.heldChainId)?.controller.setGrab(null, undefined, velocity);
    this.heldChainId = null;
    this.grabbedHook = false;
  }

  follow(hand: HandState) {
    if (!this.heldChainId) return false;
    if (hand.gripReleased || !hand.gripDown || !hand.pos) {
      const point = this.gripPoint(this.owner);
      this.release(hand.linearVel);
      this.sound.playChainClank(.28, 0, false, "rattle", point);
      return false;
    }
    const ch = this.chains.get(this.heldChainId)!;
    const idx = ch.controller.getGrabbedIndex();
    let target = hand.pos;
    if (this.grabbedHook && idx !== null) {
      const link = ch.built.sockets.links[idx];
      if (link) {
        link.getWorldQuaternion(this.linkQuatScratch);
        target = this.targetScratch.copy(this.hookLinkOffset).applyQuaternion(this.linkQuatScratch).add(hand.pos);
      }
    }
    ch.controller.setGrab(idx, target, undefined, hand.source === "desktop" ? null : hand.quat);
    return true;
  }

  /** `closer` is how far something else is that the hand could take instead. */
  tryGrab(hand: HandState, haptics: PropHapticCallbacks, side: HandSide, closer = Infinity) {
    if (this.heldChainId) return false;
    const handPos = hand.pos!;
    for (const ch of this.chains.values()) {
      let idx = ch.controller.findClosestLink(handPos, 0.16);
      let viaHook = false;
      let grabWorldPos: THREE.Vector3 | null = null;
      let bestDist = Infinity;

      if (idx !== null) {
        grabWorldPos = ch.built.sockets.links[idx]!.getWorldPosition(this.linkPosScratch);
        bestDist = handPos.distanceTo(grabWorldPos);
      }
      if (ch.saddle) {
        ch.built.root.updateMatrixWorld(true);
        const saddlePos = ch.saddle.getWorldPosition(this.hookPosScratch);
        const hookDist = handPos.distanceTo(saddlePos);
        if (hookDist <= 0.15 && hookDist < bestDist) {
          idx = ch.built.sockets.links.length - 1;
          viaHook = true;
          grabWorldPos = saddlePos;
        }
      }
      if (idx === null || !grabWorldPos) continue;
      const near = hand.source === "desktop" ? this.space.visible(ch.ownerNodeId, grabWorldPos) : this.space.connected(ch.ownerNodeId);
      if (near && handPos.distanceTo(grabWorldPos) - LINK_RADIUS < closer && this.space.clear(handPos, grabWorldPos)) {
        if (!hand.gripPressed) return true;
        this.owner = side;
        this.heldChainId = ch.id;
        this.grabbedHook = viaHook;
        let target = handPos;
        if (viaHook) {
          const link = ch.built.sockets.links[idx]!;
          link.getWorldPosition(this.linkPosScratch);
          link.getWorldQuaternion(this.linkQuatScratch);
          this.hookLinkOffset
            .copy(this.linkPosScratch)
            .sub(grabWorldPos)
            .applyQuaternion(this.linkQuatScratch.clone().invert());
          target = this.targetScratch.copy(this.hookLinkOffset).applyQuaternion(this.linkQuatScratch).add(handPos);
        }
        ch.controller.setGrab(idx, target, undefined, hand.source === "desktop" ? null : hand.quat);
        this.sound.playChainClank(0.48, 0, false, "grab", grabWorldPos);
        actuator(haptics, side)(0.28, 22);
        return true;
      }
    }
    return false;
  }

  update(dt: number, disturbers: ChainBrushDisturber[], headPos: THREE.Vector3,
         forward: THREE.Vector3, haptics: PropHapticCallbacks) {
    this.hangWaiting();
    for (const ch of this.chains.values()) {
      if (ch.clankCooldown > 0) ch.clankCooldown = Math.max(0, ch.clankCooldown - dt);
      if (ch.strikeCooldown > 0) ch.strikeCooldown = Math.max(0, ch.strikeCooldown - dt);
      const res = ch.controller.update(dt, disturbers);
      ch.hook?.update();
      const held = ch.id === this.heldChainId;
      const tug = held && res.tension > .045 && !ch.taut;
      ch.taut = held && res.tension > (ch.taut ? .015 : .045);
      const brush = res.maxContactSpeed > .35 && !ch.brushing;
      ch.brushing = res.maxContactSpeed > .1;
      const strike = res.impact > .18 && ch.strikeCooldown <= 0;
      if (strike || tug || brush || (res.rattle > .46 && ch.clankCooldown <= 0)) {
        const intensity = Math.min(.95, strike ? .35 + res.impact : tug ? .6 + res.tension :
          brush ? .19 + res.maxContactSpeed * .32 : Math.min(.52, res.rattle * .32));
        const link = strike ? res.impactLink : tug ? ch.controller.getGrabbedIndex()! :
          brush ? res.brushLink : res.rattleLink;
        const source = ch.built.sockets.links[link]!.getWorldPosition(this.linkPosScratch);
        const pan = ((source.z - headPos.z) * forward.x - (source.x - headPos.x) * forward.z) * 1.6;
        const mode = strike ? "strike" : tug ? "tug" : brush ? "brush" : "rattle";
        this.sound.playChainClank(intensity, pan, strike, mode, source);
        if (strike) ch.strikeCooldown = .14;
        ch.clankCooldown = strike ? .32 : .18;
        if (held && (strike || tug)) actuator(haptics, this.owner)(intensity * .69, 29);
        else if (brush && res.touchedHand === "right") haptics.pulseRightHaptic(intensity * .45, 20);
        else if (brush && res.touchedHand === "left") haptics.pulseLeftHaptic(intensity * .4, 20);
      }
    }
  }
}
