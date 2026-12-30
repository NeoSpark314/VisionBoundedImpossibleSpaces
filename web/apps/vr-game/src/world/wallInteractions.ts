import * as THREE from "three";
import type { SoundEngine } from "../audio/soundEngine.js";
import type { FrameInput, HandSide } from "../core/types.js";
import { poseMechanisms } from "../generators/core/mechanismPose.js";
import type { MechanismClosure, MechanismFragment, WallMechanism } from "../generators/core/types.js";
import { FOG_FAR_RATIO } from "../graphics/lighting.js";
import type { KinematicBoxHandle, PhysicsWorld } from "../physics/physicsWorld.js";
import type { DungeonDirector } from "./dungeonDirector.js";
import type { Pulse } from "./interactionContracts.js";

import type { Contact, Gesture, Motion } from "../mechanisms/mechanism.js";
import { mechanisms } from "../mechanisms/registry.js";

interface Hold {
  part: WallMechanism;
  gesture: Gesture;
}

interface LiveClosure {
  readonly closure: MechanismClosure;
  readonly localCenter: THREE.Vector3;
  readonly handle: KinematicBoxHandle;
}

type Reward = (id: string, node: number, pos: THREE.Vector3, part: WallMechanism, gem?: boolean) => void;
type Detach = (part: WallMechanism, fragment: MechanismFragment) => void;

function computeLocalBounds(node: THREE.Object3D): THREE.Box3 {
  node.updateMatrixWorld(true);
  const inv = node.matrixWorld.clone().invert();
  const box = new THREE.Box3();
  const rel = new THREE.Matrix4();
  const tmp = new THREE.Box3();
  node.traverse(obj => {
    if (!(obj instanceof THREE.Mesh)) return;
    obj.geometry.computeBoundingBox();
    if (!obj.geometry.boundingBox) return;
    rel.multiplyMatrices(inv, obj.matrixWorld);
    tmp.copy(obj.geometry.boundingBox).applyMatrix4(rel);
    box.union(tmp);
  });
  return box;
}

/** Store only numbers across streaming. Object references expire with the visual tile. */
export class WallInteractions {
  owner?: HandSide;
  private hold?: Hold;
  private readonly returns = new Map<string, Motion>();
  private readonly closures = new Map<WallMechanism, LiveClosure[]>();
  private readonly mountedParts = new Set<WallMechanism>();
  private afterClick = 0;
  private impactDelay = 0;
  private poses = new WeakMap<WallMechanism, number>();
  private readonly point = new THREE.Vector3();
  private readonly normal = new THREE.Vector3();
  private readonly origin = new THREE.Vector3();
  private readonly worldCenter = new THREE.Vector3();
  private readonly worldQuat = new THREE.Quaternion();

  constructor(private readonly physics: PhysicsWorld) {}

  get heldKey(): string | null {
    return this.hold?.part.key ?? null;
  }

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
    if (this.hold) {
      this.hold.gesture.end?.();
      this.hold.part.onTrace?.(null);
    }
    this.owner = undefined;
    this.hold = undefined;
  }

  reset() {
    this.poses = new WeakMap();
    this.mountedParts.clear();
    for (const list of this.closures.values()) {
      for (const entry of list) this.physics.removeKinematicBox(entry.handle);
    }
    this.closures.clear();
    this.cancel();
    this.returns.clear();
    this.afterClick = this.impactDelay = 0;
  }

  private syncPartClosures(part: WallMechanism, t: number): void {
    if (!part.closures?.length) return;
    let list = this.closures.get(part);
    if (!list) {
      list = [];
      part.root.updateMatrixWorld(true);
      for (const closure of part.closures) {
        const bounds = closure.box ?? computeLocalBounds(closure.node);
        if (bounds.isEmpty()) continue;
        const localCenter = bounds.getCenter(new THREE.Vector3());
        const halfExtents = bounds.getSize(new THREE.Vector3()).multiplyScalar(0.5);
        this.worldCenter.copy(localCenter).applyMatrix4(closure.node.matrixWorld);
        closure.node.getWorldQuaternion(this.worldQuat);
        const handle = this.physics.createKinematicBox(
          halfExtents,
          this.worldCenter,
          this.worldQuat,
          closure.material ?? "stone"
        );
        list.push({ closure, localCenter, handle });
      }
      this.closures.set(part, list);
    }
    part.root.updateMatrixWorld(true);
    for (const entry of list) {
      const { closure, localCenter, handle } = entry;
      this.worldCenter.copy(localCenter).applyMatrix4(closure.node.matrixWorld);
      closure.node.getWorldQuaternion(this.worldQuat);
      const enabled = closure.node.visible && (closure.openAt === undefined || t < closure.openAt);
      this.physics.syncKinematicBox(handle, this.worldCenter, this.worldQuat, enabled);
    }
  }

  update(dt: number, parts: readonly WallMechanism[], director: DungeonDirector,
         active: number | undefined, input: FrameInput, fog: THREE.Vector2, enabled: boolean,
         sound: SoundEngine, haptics: Pulse, reward: Reward,
         extract: (part: WallMechanism, item: string, distance: number) => void,
         detach: Detach, side: HandSide, obstacles: THREE.Vector3[]): boolean {
    // Prune kinematic closures and mount state for unmounted tiles so cached remounts restore cleanly.
    if (this.mountedParts.size > 0 || this.closures.size > 0) {
      const mounted = new Set(parts);
      for (const part of [...this.mountedParts]) {
        if (mounted.has(part)) continue;
        this.mountedParts.delete(part);
        this.poses.delete(part);
      }
      for (const [part, list] of this.closures) {
        if (mounted.has(part)) continue;
        for (const entry of list) this.physics.removeKinematicBox(entry.handle);
        this.closures.delete(part);
      }
    }

    const hand = side === "left" ? input.leftHand : input.rightHand;
    const mouse = side === "right" && input.rightHandPos === null;
    const progress = director.wallProgress;
    if (this.afterClick > 0 && (this.afterClick -= dt) <= 0) haptics(.4, 22);
    const blocked = new Set<string>();
    for (const part of parts) {
      const blocks = part.clearance;
      if (!blocks || !progress.get(part.key)) continue;
      const points =
        mechanisms[part.kind].twoSided && this.hold?.part !== part
          ? [input.headPos, hand?.pos, side === "left" ? input.rightHandPos : input.leftHandPos, ...obstacles]
          : [hand?.pos, side === "left" ? input.rightHandPos : input.leftHandPos, ...obstacles];
      for (const point of points) {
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
        if (behavior.twoSided) {
          if (Math.abs(eye.z) > 0.85 || eye.z * ray.z >= -0.01 * Math.max(0.05, Math.abs(eye.z))) continue;
        } else {
          if (ray.z >= -0.01 || eye.z < 0 || eye.z > 0.8) continue;
        }
        p.copy(eye).addScaledVector(ray, -eye.z / ray.z);
      } else if (behavior.twoSided) {
        if (Math.abs(p.z) > (this.hold ? 0.29 : 0.19)) continue;
      } else if (p.z < -0.045 || p.z > (this.hold ? 0.29 : 0.17)) continue;

      if (this.hold && Math.hypot(p.x, p.y) > (behavior.maxHoldRadius ?? 0.34)) continue;
      const normal = this.normal.set(0, 0, 1).transformDirection(root.matrixWorld);
      const contact: Contact = {
        point: p, progress: old, dt, desktop: mouse, blocked: blocked.has(key),
        triggerDown: hand.triggerDown, triggerPressed: hand.triggerPressed,
        gripDown: hand.gripDown, gripPressed: hand.gripPressed,
        normalSpeed: hand.linearVel.dot(normal), sound, pulse: haptics,
        tracePuzzle: part.tracePuzzle,
        hasRewardShelf: Boolean(part.shelf),
        setTraceVisual: part.onTrace,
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
      // Manual player interaction always overrides an in-progress counterweight auto-close!
      director.autoClosingDoors.delete(key);
      this.impactDelay = behavior.cooldown ?? 0;
      progress.set(key, next);
      used = true;
      break;
    }

    if (!used) this.cancel();
    // Advance a shared winch or auto-closing balcony shutter once, regardless of which slices are mounted.
    const stepped = new Set<string>();
    for (const { key, kind } of parts) {
      const idle = mechanisms[kind].idle;
      if ((!idle && !director.autoClosingDoors.has(key)) || stepped.has(key) || key === this.hold?.part.key) continue;
      stepped.add(key);
      const old = progress.get(key) ?? 0;
      if (director.autoClosingDoors.has(key)) {
        if (old <= 0) {
          director.autoClosingDoors.delete(key);
          this.returns.delete(key);
          continue;
        }
        if (blocked.has(key)) continue;
        const motion = this.returns.get(key) ?? { grace: 0, speed: 1.65 };
        this.returns.set(key, motion);
        // Snappy gravity-accelerated counterweight descent (~0.28 s full close) with wood/iron cues
        motion.speed = Math.min(5.2, motion.speed + dt * 11.5);
        const next = Math.max(0, old - dt * motion.speed);
        if (next === 0) {
          sound.playImpact("wood", "stone", 0.72);
          sound.playImpact("iron", "stone", 0.46);
          director.autoClosingDoors.delete(key);
          this.returns.delete(key);
        } else if (Math.floor(old * 8) !== Math.floor(next * 8)) {
          sound.playContact("wood", 0.20 + 0.14 * (1 - next));
          sound.playContact("iron", 0.16, 0, 0.02);
        }
        progress.set(key, next);
        continue;
      }
      if (!idle || old === 1 || old === 0) { this.returns.delete(key); continue; }
      const motion = this.returns.get(key) ?? { grace: 0, speed: 0 };
      this.returns.set(key, motion);
      progress.set(key, idle(old, dt, blocked.has(key), motion, sound));
    }
    for (const part of parts) {
      const { key, root, nodeId } = part;
      const t = progress.get(key) ?? 0;
      const prev = this.poses.get(part);
      // Spawn tiered hidden pocket loot as soon as the mechanism mounts so it glints inside when opened.
      if (!this.mountedParts.has(part)) {
        this.mountedParts.add(part);
        if (part.shelf) {
          root.updateMatrixWorld(true);
          const [x, y, z] = part.shelf;
          const seed = Math.abs(director.worldSeed * 19 + part.nodeId * 31 + part.key.length * 17);
          const roll = ((Math.imul(seed, 2654435761) >>> 0) % 1000) / 1000;
          const depth = director.depth;
          const tier = director.fixture && part.lootTier !== "puzzle" ? "common" : (part.lootTier ?? "common");
          const deep = Boolean(part.deepPocket);

          if (tier === "puzzle") {
            // Eulerian trace vault: guaranteed gleaming cut gem center (+ second gem on Floor 3) + flanking coins
            const entries: readonly (readonly [number, number, number, boolean])[] = depth >= 3
              ? [
                  [-0.036, 0.006, -0.006, true],
                  [0.036, 0.006, -0.004, true],
                  [-0.004, 0, 0.012, false],
                  [0.001, 0.006, 0.011, false],
                  [0.044, 0, 0.016, false],
                ]
              : [
                  [0, 0.006, -0.006, true],
                  [-0.042, 0, 0.006, false],
                  [-0.040, 0.006, 0.005, false],
                  [0.042, 0, 0.004, false],
                ];
            for (let i = 0; i < entries.length; i++) {
              const [dx, dy, dz, gem] = entries[i]!;
              const local = new THREE.Vector3(x + dx, y + dy, z + dz);
              reward(key + (gem ? ":gem:" : ":gold:") + i, nodeId, root.localToWorld(local), part, gem);
            }
          } else if (tier === "rich") {
            // Fractured walls & windlass grates: high gem rate + rich stacked coins (deeper spread on exclusive walls)
            const hasGem = depth >= 2 || deep || roll < 0.72;
            const zBack = deep ? -0.022 : -0.006;
            const entries: readonly (readonly [number, number, number, boolean])[] = hasGem
              ? [
                  [0.010, 0.006, zBack, true],
                  [-0.038, 0, 0.004, false],
                  [-0.036, 0.006, 0.003, false],
                  [-0.039, 0.012, 0.005, false],
                  [0.044, 0, 0.008, false],
                ]
              : [
                  [-0.034, 0, -0.004, false],
                  [-0.032, 0.006, -0.002, false],
                  [-0.035, 0.012, -0.003, false],
                  [0.030, 0, 0.006, false],
                  [0.032, 0.006, 0.007, false],
                ];
            for (let i = 0; i < entries.length; i++) {
              const [dx, dy, dz, gem] = entries[i]!;
              const local = new THREE.Vector3(x + dx, y + dy, z + dz);
              reward(key + (gem ? ":gem:" : ":gold:") + i, nodeId, root.localToWorld(local), part, gem);
            }
          } else {
            // Common pockets (loose stone / sliding bolt): natural stack or scatter + depth/exclusive gem surprise!
            const gemChance = (deep ? 0.42 : 0.22) + (depth - 1) * 0.14;
            const hasGem = !director.fixture && roll < gemChance;
            const stacked = (seed & 1) === 0;
            const entries: readonly (readonly [number, number, number, boolean])[] = hasGem
              ? [
                  [0.028, 0.006, deep ? -0.018 : -0.004, true],
                  [-0.028, 0, 0.002, false],
                  [-0.026, 0.006, 0.004, false],
                  [0.004, 0, 0.012, false],
                ]
              : stacked
                ? [
                    [-0.024, 0, -0.004, false],
                    [-0.022, 0.006, -0.002, false],
                    [0.026, 0, 0.006, false],
                  ]
                : [
                    [-0.041, 0, -0.006, false],
                    [0.003, 0, 0.007, false],
                    [0.043, 0, -0.003, false],
                  ];
            for (let i = 0; i < entries.length; i++) {
              const [dx, dy, dz, gem] = entries[i]!;
              const local = new THREE.Vector3(x + dx, y + dy, z + dz);
              reward(key + (gem ? ":gem:" : ":gold:") + i, nodeId, root.localToWorld(local), part, gem);
            }
          }
        }
      }
      if (prev === t) continue;
      // Detach physical falling pieces only on live forward transitions (not remounts).
      if (prev !== undefined && t > prev && part.fragments) {
        root.updateMatrixWorld(true);
        for (const frag of part.fragments) {
          if (prev < frag.threshold && t >= frag.threshold) {
            detach(part, frag);
          }
        }
      }
      this.poses.set(part, t);
      poseMechanisms(root, t);
      this.syncPartClosures(part, t);
      if (part.shelf && t >= 1) {
        director.getNodeState(nodeId).openedIds[key] = true;
      }
    }
    this.owner = this.hold ? side : undefined;
    return used;
  }
}
