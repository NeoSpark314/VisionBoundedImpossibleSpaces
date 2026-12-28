import * as THREE from "three";
import type { SoundEngine } from "../audio/soundEngine.js";
import type { FrameInput } from "../core/types.js";
import { poseMechanisms } from "../generators/core/mechanismPose.js";
import type { WallMechanism } from "../generators/core/types.js";
import { FOG_FAR_RATIO } from "../graphics/lighting.js";
import type { DungeonDirector } from "./dungeonDirector.js";
import type { PropHapticCallbacks } from "./worldPropManager.js";

interface Hold {
  part: WallMechanism;
  angle: number;
  z: number;
}

type Reward = (id: string, node: number, pos: THREE.Vector3, part: WallMechanism) => void;

/** Store only numbers across streaming. Object references expire with the visual tile. */
export class WallInteractions {
  private hold?: Hold;
  private impactDelay = 0;
  private readonly poses = new WeakMap<WallMechanism, number>();
  private readonly point = new THREE.Vector3();
  private readonly origin = new THREE.Vector3();

  cancel() { this.hold = undefined; }

  update(dt: number, parts: readonly WallMechanism[], director: DungeonDirector,
         active: number | undefined, input: FrameInput, fog: THREE.Vector2, enabled: boolean,
         sound: SoundEngine, haptics: PropHapticCallbacks, reward: Reward, extract: (part: WallMechanism) => void): boolean {
    const hand = input.rightHand;
    const mouse = input.rightHandPos === null;
    const progress = director.wallProgress;
    this.impactDelay = Math.max(0, this.impactDelay - dt);
    if (!enabled || !hand?.gripDown || !hand.pos || (this.hold && !parts.includes(this.hold.part))) this.cancel();
    let used = false;
    for (const part of parts) {
      if (!enabled || !hand?.pos || (!this.hold && !hand.gripPressed && part.kind !== "fracture") || part.kind === "gate" || (this.hold && this.hold.part !== part)) continue;
      const { root, key, kind } = part;
      const old = progress.get(key) ?? 0;
      if (old >= 1) continue;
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
        haptics.pulseRightHaptic(0.55 + next * 0.35, 44);
      } else {
        const angle = Math.atan2(p.y, p.x);
        if (!this.hold) {
          if (kind === "pull" && (Math.abs(p.x) > 0.115 || Math.abs(p.y) > 0.1 || p.z > 0.11)) continue;
          if (kind === "crank" && Math.abs(Math.hypot(p.x, p.y) - 0.122) > 0.069) continue;
          const leverAngle = Math.PI / 2 - 0.72 + old * 1.44;
          if (kind === "lever" && Math.hypot(p.x - 0.136*Math.cos(leverAngle), p.y - 0.136*Math.sin(leverAngle)) > 0.09) continue;
          this.hold = { part, angle, z: p.z };
          sound.playGrabPop(true);
          haptics.pulseRightHaptic(0.24, 18);
        }
        if (kind === "pull") {
          next = mouse ? old + dt * 1.8 : (p.z - this.hold.z) / 0.12;
          if (next >= 0.95) next = 1;
        } else if (Math.hypot(p.x, p.y) > 0.04) {
          const delta = angle - this.hold.angle;
          const turn = Math.atan2(Math.sin(delta), Math.cos(delta));
          next += kind === "crank" ? -turn / (2 * Math.PI) : turn / 1.44;
          this.hold.angle = angle;
        }
        next = THREE.MathUtils.clamp(next, 0, 1);
        if (next > 0.985) next = 1;
        if (Math.floor(old * 10) !== Math.floor(next * 10)) {
          sound.playChainClank(next === 1 ? 0.8 : 0.32);
          haptics.pulseRightHaptic(next === 1 ? 0.72 : 0.25, next === 1 ? 48 : 14);
        }
      }
      if (next === 1 && kind === "pull") extract(part);
      progress.set(key, next);
      used = true;
      break;
    }

    if (!used) this.cancel();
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
    return used;
  }
}
