import * as THREE from "three";
import type { SoundEngine } from "../audio/soundEngine.js";
import type { FrameInput, HandSide } from "../core/types.js";
import { poseMechanisms } from "../generators/core/mechanismPose.js";
import type { WallMechanism } from "../generators/core/types.js";
import { FOG_FAR_RATIO } from "../graphics/lighting.js";
import type { DungeonDirector } from "./dungeonDirector.js";
import type { Pulse } from "./interactionContracts.js";

import type { Contact, Gesture, Motion } from "../mechanisms/mechanism.js";
import { mechanisms } from "../mechanisms/registry.js";

interface Hold {
  part: WallMechanism;
  gesture: Gesture;
}

type Reward = (id: string, node: number, pos: THREE.Vector3, part: WallMechanism) => void;

/** Store only numbers across streaming. Object references expire with the visual tile. */
export class WallInteractions {
  owner?: HandSide;
  private hold?: Hold;
  private readonly returns = new Map<string, Motion>();
  private afterClick = 0;
  private impactDelay = 0;
  private poses = new WeakMap<WallMechanism, number>();
  private readonly point = new THREE.Vector3();
  private readonly normal = new THREE.Vector3();
  private readonly origin = new THREE.Vector3();

  gripPoint(side: HandSide) {
    if (!this.hold || this.owner !== side) return;
    const { part, gesture } = this.hold;
    const knob = part.grip?.getWorldPosition(new THREE.Vector3());
    const local = gesture.gripPoint?.();
    if (!local) return knob;
    const rim = part.root.localToWorld(local);
    return knob && knob.distanceTo(rim) < .07 ? knob : rim;
  }

  cancel() {
    this.hold?.gesture.end?.();
    this.owner = undefined;
    this.hold = undefined;
  }
  reset() { this.poses = new WeakMap(); this.cancel(); this.returns.clear(); this.afterClick = this.impactDelay = 0; }

  update(dt: number, parts: readonly WallMechanism[], director: DungeonDirector,
         active: number | undefined, input: FrameInput, fog: THREE.Vector2, enabled: boolean,
         sound: SoundEngine, haptics: Pulse, reward: Reward, extract: (part: WallMechanism, item: string, distance: number) => void, side: HandSide, obstacles: THREE.Vector3[]): boolean {
    const hand = side === "left" ? input.leftHand : input.rightHand;
    const mouse = side === "right" && input.rightHandPos === null;
    const progress = director.wallProgress;
    if (this.afterClick > 0 && (this.afterClick -= dt) <= 0) haptics(.4, 22);
    const blocked = new Set<string>();
    for (const part of parts) {
      const blocks = part.clearance;
      if (!blocks || !progress.get(part.key)) continue;
      for (const point of [hand?.pos, side === "left" ? input.rightHandPos : input.leftHandPos, ...obstacles]) {
        if (!point) continue;
        const p = part.root.worldToLocal(this.point.copy(point));
        if (part.allowDrivingHand && point === hand?.pos && this.hold?.part === part) continue;
        if (blocks.containsPoint(p)) blocked.add(part.key);
      }
    }
    this.impactDelay = Math.max(0, this.impactDelay - dt);
    if (!enabled || !hand?.pos || (this.hold && !parts.includes(this.hold.part))) this.cancel();
    let used = false;
    for (const part of parts) {
      const behavior = mechanisms[part.kind];
      if (!enabled || !hand?.pos || !behavior.begin || (this.hold && this.hold.part !== part)) continue;
      if (behavior.requiresGrip && !(this.hold ? hand.gripDown : hand.gripPressed)) continue;
      if (behavior.cooldown && this.impactDelay) continue;
      const { root, key } = part;
      const old = progress.get(key) ?? 0;
      // Contacts cannot reach through a closed wall to a different virtual visit.
      if (active === undefined || (active !== part.nodeId &&
          !director.session.getNeighbors(active).includes(part.nodeId))) continue;
      const center = root.getWorldPosition(this.origin);
      if (Math.hypot(center.x - fog.x, center.z - fog.y) >= director.transform.tileSize * FOG_FAR_RATIO) continue;
      const p = root.worldToLocal(this.point.copy(behavior.fingertip && hand.indexTip ? hand.indexTip : hand.pos));
      if (mouse && hand.aimDir) {
        const eye = root.worldToLocal(input.headPos.clone());
        const ray = root.worldToLocal(input.headPos.clone().add(hand.aimDir)).sub(eye);
        if (ray.z >= -0.01 || eye.z < 0 || eye.z > 0.8) continue;
        p.copy(eye).addScaledVector(ray, -eye.z / ray.z);
      } else if (p.z < -0.045 || p.z > (this.hold ? 0.29 : 0.17)) continue;

      if (this.hold && Math.hypot(p.x, p.y) > 0.26) continue;
      const normal = this.normal.set(0, 0, 1).transformDirection(root.matrixWorld);
      const contact: Contact = {
        point: p, progress: old, dt, desktop: mouse, blocked: blocked.has(key),
        triggerDown: hand.triggerDown, triggerPressed: hand.triggerPressed,
        gripDown: hand.gripDown, gripPressed: hand.gripPressed,
        normalSpeed: hand.linearVel.dot(normal), sound, pulse: haptics,
        afterClick: () => { this.afterClick = .062; }, extract: (item, distance) => extract(part, item, distance),
      };
      const action = this.hold?.gesture ?? behavior.begin(contact);
      if (action === undefined) continue;
      const next = typeof action === "number" ? action : action.step(contact);
      if (next === undefined) {
        if (!this.hold && typeof action !== "number") action.end?.();
        continue;
      }
      if (typeof action !== "number") {
        this.hold ??= { part, gesture: action };
        if (behavior.idle) this.returns.set(key, { grace: .15, speed: 0 });
      }
      this.impactDelay = behavior.cooldown ?? 0;
      progress.set(key, next);
      used = true;
      break;
    }

    if (!used) this.cancel();
    // Advance a shared winch once, regardless of which slices are mounted.
    const stepped = new Set<string>();
    for (const { key, kind } of parts) {
      const idle = mechanisms[kind].idle;
      if (!idle || stepped.has(key) || key === this.hold?.part.key) continue;
      stepped.add(key);
      const old = progress.get(key) ?? 0;
      if (old === 1 || old === 0) { this.returns.delete(key); continue; }
      const motion = this.returns.get(key) ?? { grace: 0, speed: 0 };
      this.returns.set(key, motion);
      progress.set(key, idle(old, dt, blocked.has(key), motion, sound));
    }
    for (const part of parts) {
      const { key, root, nodeId } = part;
      const t = progress.get(key) ?? 0;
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
