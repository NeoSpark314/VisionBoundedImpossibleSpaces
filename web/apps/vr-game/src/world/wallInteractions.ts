import * as THREE from "three";
import type { SoundEngine } from "../audio/soundEngine.js";
import type { FrameInput, HandSide } from "../core/types.js";
import { poseMechanisms } from "../generators/core/mechanismPose.js";
import type { WallMechanism } from "../generators/core/types.js";
import { FOG_FAR_RATIO } from "../graphics/lighting.js";
import type { DungeonDirector } from "./dungeonDirector.js";
import type { Pulse } from "./interactionContracts.js";

interface Hold {
  part: WallMechanism;
  angle: number;
  z: number;
  offset: number;
  reverse: number;
}

type Reward = (id: string, node: number, pos: THREE.Vector3, part: WallMechanism) => void;

/** Store only numbers across streaming. Object references expire with the visual tile. */
export class WallInteractions {
  owner?: HandSide;
  private hold?: Hold;
  private readonly returns = new Map<string, { grace: number; speed: number }>();
  private afterClick = 0;
  private impactDelay = 0;
  private poses = new WeakMap<WallMechanism, number>();
  private readonly point = new THREE.Vector3();
  private readonly origin = new THREE.Vector3();

  gripPoint(side: HandSide) {
    if (!this.hold || this.owner !== side) return;
    const { part, angle } = this.hold;
    if (part.kind === "crank") {
      const rim = part.root.localToWorld(new THREE.Vector3(.122*Math.cos(angle),.122*Math.sin(angle),.02));
      const knob = part.root.getObjectByName("socket_grip")?.getWorldPosition(new THREE.Vector3());
      return knob && knob.distanceTo(rim) < .07 ? knob : rim;
    }
    return part.root.getObjectByName("socket_grip")?.getWorldPosition(new THREE.Vector3());
  }

  cancel() { this.owner = undefined; this.hold = undefined; }
  reset() { this.poses = new WeakMap(); this.cancel(); this.returns.clear(); this.afterClick = this.impactDelay = 0; }

  update(dt: number, parts: readonly WallMechanism[], director: DungeonDirector,
         active: number | undefined, input: FrameInput, fog: THREE.Vector2, enabled: boolean,
         sound: SoundEngine, haptics: Pulse, reward: Reward, extract: (part: WallMechanism) => void, side: HandSide, obstacles: THREE.Vector3[]): boolean {
    const hand = side === "left" ? input.leftHand : input.rightHand;
    const mouse = side === "right" && input.rightHandPos === null;
    const progress = director.wallProgress;
    if (this.afterClick > 0 && (this.afterClick -= dt) <= 0) haptics(.4, 22);
    const blocked = new Set<string>();
    for (const part of parts) {
      if ((part.kind !== "gate" && part.kind !== "bolt") || !progress.get(part.key)) continue;
      for (const point of [hand?.pos, side === "left" ? input.rightHandPos : input.leftHandPos, ...obstacles]) {
        if (!point || (part.kind === "bolt" && point === hand?.pos && this.hold?.part === part)) continue;
        const p = part.root.worldToLocal(this.point.copy(point));
        if (Math.abs(p.x) < .14 && p.z > -.14 && p.z < .06 &&
            p.y > -.14 && p.y < (part.kind === "bolt" ? .064 : .25)) blocked.add(part.key);
      }
    }
    this.impactDelay = Math.max(0, this.impactDelay - dt);
    if (!enabled || !hand?.gripDown || !hand.pos || (this.hold && !parts.includes(this.hold.part))) this.cancel();
    let used = false;
    for (const part of parts) {
      if (!enabled || !hand?.pos || (!this.hold && !hand.gripPressed && part.kind !== "fracture") || part.kind === "gate" || (this.hold && this.hold.part !== part)) continue;
      const { root, key, kind } = part;
      const old = progress.get(key) ?? 0;
      if (old >= 1 && (kind === "fracture" || kind === "pull")) continue;
      // Contacts cannot reach through a closed wall to a different virtual visit.
      if (active === undefined || (active !== part.nodeId &&
          !director.session.getNeighbors(active).includes(part.nodeId))) continue;
      const center = root.getWorldPosition(this.origin);
      if (Math.hypot(center.x - fog.x, center.z - fog.y) >= director.transform.tileSize * FOG_FAR_RATIO) continue;
      const p = root.worldToLocal(this.point.copy(hand.pos));
      if (mouse && hand.aimDir) {
        const eye = root.worldToLocal(input.headPos.clone());
        const ray = root.worldToLocal(input.headPos.clone().add(hand.aimDir)).sub(eye);
        if (ray.z >= -0.01 || eye.z < 0 || eye.z > 0.8) continue;
        p.copy(eye).addScaledVector(ray, -eye.z / ray.z);
      } else if (p.z < -0.045 || p.z > (this.hold ? 0.29 : 0.17)) continue;

      if (this.hold && Math.hypot(p.x, p.y) > 0.26) continue;
      let next = old;
      if (kind === "fracture") {
        if (Math.abs(p.x) > 0.115 || Math.abs(p.y) > 0.15 || p.z > 0.09 || this.impactDelay) continue;
        const normal = new THREE.Vector3(0, 0, 1).transformDirection(root.matrixWorld);
        if (!hand.triggerPressed && (mouse || hand.linearVel.dot(normal) > -0.65)) continue;
        this.impactDelay = 0.23;
        next = Math.min(1, old + 0.5);
        sound.playBoneClatter(next);
        haptics(0.55 + next * 0.35, 44);
      } else {
        const angle = Math.atan2(p.y, p.x);
        if (!this.hold) {
          if (kind === "pull" && (Math.abs(p.x) > 0.115 || Math.abs(p.y) > 0.1 || p.z > 0.11)) continue;
          if (kind === "crank" && Math.abs(Math.hypot(p.x, p.y) - 0.122) > 0.069) continue;
          const leverAngle = Math.PI / 2 - 0.72 + old * 1.44;
          if (kind === "lever" && Math.hypot(p.x - 0.136*Math.cos(leverAngle), p.y - 0.136*Math.sin(leverAngle)) > 0.09) continue;
          if (kind === "bolt" && (Math.abs(p.x) > .086 || Math.abs(p.y - .155 * old) > .067)) continue;
          this.hold = { part, angle, z: p.z, offset: p.y - .155 * old, reverse: 0 };
          sound.playGrabPop(true);
          haptics(0.24, 18);
        }
        if (kind === "pull") {
          next = mouse ? old + dt * 1.8 : (p.z - this.hold.z) / 0.12;
          if (next >= 0.95) next = 1;
        } else if (kind === "bolt") {
          next = (p.y - this.hold.offset) / .155;
        } else if (Math.hypot(p.x, p.y) > 0.04) {
          const delta = angle - this.hold.angle;
          const turn = Math.atan2(Math.sin(delta), Math.cos(delta));
          next += kind === "crank" ? -turn / (2 * Math.PI) : turn / 1.44;
          this.hold.angle = angle;
        }
        next = THREE.MathUtils.clamp(next, 0, 1);
        if (kind !== "pull" && old === 1) {
          this.hold.reverse = kind === "bolt" ? 1 - next : Math.max(0, this.hold.reverse + 1 - next);
          if (blocked.has(key)) this.hold.reverse = 0;
          next = this.hold.reverse < .032 ? 1 : 1 - this.hold.reverse;
          if (next < 1) this.hold.reverse = 0;
        }
        next = THREE.MathUtils.clamp(next, 0, 1);
        if (next < old && blocked.has(key)) next = old;
        if (next > .985) next = 1;
        if (next < .015 && next < old) next = 0;
        if (kind !== "pull") this.returns.set(key, { grace: .15, speed: 0 });
        if ((next === 0 && old > 0) || Math.floor(old * 10) !== Math.floor(next * 10)) {
          if (next === 1 || next === 0) {
            sound.playContact("wood", .85);
            sound.playContact("iron", .55, 0, .055);
            haptics(.7, 31);
            this.afterClick = .062;
          } else {
            sound.playContact(kind === "bolt" ? "scrape" : "iron", .27);
            haptics(.21, 12);
          }
        }
      }
      if (next === 1 && kind === "pull") extract(part);
      progress.set(key, next);
      used = true;
      break;
    }

    if (!used) this.cancel();
    // Advance a shared winch once, regardless of which slices are mounted.
    const stepped = new Set<string>();
    for (const { key, kind } of parts) {
      if (stepped.has(key) || key === this.hold?.part.key || kind === "pull" || kind === "fracture") continue;
      stepped.add(key);
      const old = progress.get(key) ?? 0;
      if (old === 1 || old === 0) { this.returns.delete(key); continue; }
      const motion = this.returns.get(key) ?? { grace: 0, speed: 0 };
      this.returns.set(key, motion);
      if ((motion.grace -= dt) > 0) continue;
      motion.speed += (1.12 - motion.speed) * Math.min(1, dt * 4);
      const open = kind === "bolt" && old >= .5;
      if (!open && blocked.has(key)) continue;
      const next = THREE.MathUtils.clamp(old + (open ? 1 : -1) * dt * motion.speed, 0, 1);
      progress.set(key, next);
      if (next === 0 || next === 1) sound.playContact("wood", .56);
      else if (Math.floor(old * 8) !== Math.floor(next * 8)) sound.playContact("iron", .13 + .22 * next);
    }
    for (const part of parts) {
      const { key, kind, root, nodeId } = part;
      let t = progress.get(key) ?? 0;
      if (kind === "pull" && this.hold?.part !== part && t < 1 && t > 0) {
        t = Math.max(0, t - dt * 3);
        progress.set(key, t);
      }
      if (this.poses.get(part) === t) continue;
      this.poses.set(part, t);
      poseMechanisms(root, t);
      if (!part.shelf || t < 1) continue;
      const state = director.getNodeState(nodeId);
      state.openedIds[key] = true;
      const [x, y, z] = part.shelf;
      for (let i = 0; i < 3; i++) {
        const local = new THREE.Vector3(x + (i - 1) * 0.048, y, z);
        reward(key + ":gold:" + i, nodeId, root.localToWorld(local), part);
      }
    }
    this.owner = this.hold ? side : undefined;
    return used;
  }
}
