import * as THREE from "three";
import type { HandSide } from "../core/types.js";
import type { MechanismPart } from "../generators/core/types.js";
import { buildHook } from "../generators/props/dynamic/lanternHook.js";
import type { MaterialLibrary } from "../graphics/materialLibrary.js";
import { PhysicalGrab } from "../physics/physicalGrab.js";
import type { PhysicsWorld } from "../physics/physicsWorld.js";
import type { DungeonDirector } from "./dungeonDirector.js";
import type { LiveItems } from "./liveItems.js";
import type { LiveGrabbable } from "./propHand.js";

const LANTERN_KG = 1.4;
/** From the middle of the lantern down to the hook under its foot. */
const HOOK_DROP = 0.112, HOOK_LENGTH = 0.05, HOOK_REACH = 0.15;
const UP = new THREE.Vector3(0, 1, 0), TIPPED = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2);

/** How loose things and machines meet: gears on axles, weights in baskets and one part on the hook under the lantern. */
export class LooseParts {
  private hung?: LiveGrabbable;
  private readonly carry: PhysicalGrab;
  private readonly hook: ReturnType<typeof buildHook>;
  /** Just taken off an axle. It has to leave before it fits on again. */
  private leaving?: string;
  private readonly point = new THREE.Vector3();
  private readonly axis = new THREE.Vector3();
  private readonly turn = new THREE.Quaternion();

  constructor(private readonly items: LiveItems, physics: PhysicsWorld, root: THREE.Group, mats: MaterialLibrary) {
    this.carry = new PhysicalGrab(physics);
    this.hook = buildHook(mats);
    this.hook.root.scale.setScalar(0.45);
    this.hook.root.visible = false;
    root.add(this.hook.root);
  }

  isHung(item: LiveGrabbable) { return item === this.hung; }

  /** Seat a carried part whose middle has come close to the axle it fits. Returns where it went. */
  seat(held: LiveGrabbable, parts: readonly MechanismPart[], director: DungeonDirector): MechanismPart | undefined {
    let near = false;
    for (const part of parts) {
      if (part.seats !== held.propId || director.mechanismProgress.get(part.key)) continue;
      const p = part.root.worldToLocal(this.point.copy(held.body.worldCom())), away = Math.hypot(p.x, p.y);
      near ||= away < 0.15 && Math.abs(p.z) < 0.15;
      this.axis.copy(UP).applyQuaternion(this.turn.copy(held.body.rotation()));
      const straight = Math.abs(this.axis.dot(new THREE.Vector3(0, 0, 1).transformDirection(part.root.matrixWorld)));
      if (this.leaving === held.id || away > 0.07 || p.z < -0.05 || p.z > 0.1 || straight < 0.64) continue;
      director.mechanismProgress.set(part.key, 0.02);
      return part;
    }
    if (!near && this.leaving === held.id) this.leaving = undefined;
  }

  /** Turn a part that was just taken off so that it still faces the way it sat. */
  unseat(item: LiveGrabbable, part: MechanismPart) {
    this.leaving = item.id;
    const q = part.root.getWorldQuaternion(this.turn).multiply(TIPPED);
    const com = this.point.copy(item.body.worldCom());
    item.body.setRotation(q, true);
    com.sub(item.body.worldCom()).add(item.body.translation());
    item.body.setTranslation(com, true);
  }

  /** Kilograms in the basket of `part`. Things in there can be reached through the opening of the wall. */
  load(part: MechanismPart, lantern: THREE.Vector3 | undefined) {
    const { node, inside } = part.pan!;
    let kg = lantern && inside.containsPoint(node.worldToLocal(this.point.copy(lantern))) ? LANTERN_KG : 0;
    for (const item of this.items.byId.values()) {
      if (item.broken || item.held || item === this.hung || !inside.containsPoint(node.worldToLocal(this.point.copy(item.body.worldCom())))) continue;
      kg += item.behavior.massKg;
      item.shelfNormal ??= new THREE.Vector3(0, 0, 1).transformDirection(node.matrixWorld);
      // The floor sinks away below a sleeping body.
      item.body.wakeUp();
    }
    return kg;
  }

  /** Forget the wall opening of everything that no basket holds any more. */
  leaveBaskets(parts: readonly MechanismPart[]) {
    for (const item of this.items.byId.values()) {
      if (!item.shelfNormal || item.shelfOrigin) continue;
      const inPan = parts.some(({ pan }) => pan?.inside.containsPoint(pan.node.worldToLocal(this.point.copy(item.body.worldCom()))));
      if (!inPan) item.shelfNormal = undefined;
    }
  }

  /** Catch a part that was let go at the hook. */
  tryHang(item: LiveGrabbable, lantern: THREE.Vector3) {
    if (this.hung || !item.behavior.hangs) return false;
    const p = this.point.copy(item.body.worldCom()).sub(lantern), radius = this.radius(item);
    if (Math.hypot(p.x, p.z) > HOOK_REACH || p.y > 0.02 || p.y < -HOOK_DROP - HOOK_LENGTH - radius - HOOK_REACH) return false;
    this.hung = item;
    this.carry.hold(item.body, this.turn.copy(item.body.rotation()));
    return true;
  }

  private radius(item: LiveGrabbable) {
    const hint = item.built.colliderHint!;
    return hint.kind === "box" ? hint.halfExtents[1] + 0.045 : hint.radius;
  }

  update(lantern: THREE.Vector3, owner: HandSide | undefined, inHand: (item: LiveGrabbable) => boolean, yaw: number) {
    const item = this.hung;
    if (item && (item.disposed || item.broken || inHand(item))) this.drop();
    if (this.hung) {
      const upright = this.turn.setFromAxisAngle(UP, yaw);
      if (this.hung.built.colliderHint?.kind === "cylinder") upright.multiply(TIPPED);
      const goal = this.point.copy(lantern);
      goal.y -= HOOK_DROP + HOOK_LENGTH + this.radius(this.hung);
      if (!this.carry.follow(goal, upright)) this.drop();
    }
    const { root } = this.hook;
    root.visible = [...this.items.byId.values()].some(g => g.behavior.hangs) && (owner !== undefined || lantern.y > 0.3);
    root.position.copy(lantern);
    root.position.y -= HOOK_DROP;
    root.rotation.y = yaw;
  }

  drop() {
    this.carry.release();
    this.hung = undefined;
  }

  clear() {
    this.drop();
    this.leaving = undefined;
    this.hook.root.visible = false;
  }

  dispose() {
    this.clear();
    this.hook.root.removeFromParent();
    this.hook.dispose();
  }
}
