import * as THREE from "three";
import type { FrameInput, HandSide } from "../core/types.js";
import type { MaterialLibrary } from "../graphics/materialLibrary.js";
import type { BoxColliderSpec } from "../physics/physicsWorld.js";
import { buildElevatorPedestalProp } from "../generators/props/hero/elevatorPedestal.js";

export interface BrakeFeedback {
  onGrab?(side: HandSide): void;
  onTick?(side: HandSide, progress: number): void;
  onLocked?(side: HandSide): void;
}

/** The stand and brake share a base. The handle follows a vertical slot with
 * a spring return until a full stroke engages the winch. */
export class ElevatorPedestal {
  readonly root = new THREE.Group();
  private prop?: ReturnType<typeof buildElevatorPedestalProp>;
  private get handle() { return this.prop!.sockets.handle; }
  private get shelf() { return this.prop!.sockets.shelf; }
  private get lock() { return this.prop!.sockets.lock; }
  private startY = 0;
  private travel = 0;
  private lastNotch = 0;
  driver?: HandSide;
  private armed = false;
  docked = false;
  private latched = false;

  build(mats: MaterialLibrary, wide: boolean, tile: number, yaw: number, x: number, z: number) {
    this.prop?.dispose();
    this.prop = buildElevatorPedestalProp(mats,{wide});
    this.root.clear().add(this.prop.root);
    // A compact cage has no room for posts beside the player. Park them
    // on the open neighbouring tile, beyond the closing gate.
    this.docked = !wide;
    const distance = wide ? Math.min(.54,tile*1.04) : Math.max(.49,tile*.44+.19);
    this.root.position.set(x+Math.sin(yaw)*distance,0,z-Math.cos(yaw)*distance);
    this.root.rotation.y = -yaw;
    this.driver = undefined;
    this.travel = 0;
    this.lastNotch = 0;
    this.latched = false;
  }

  rest() { return this.shelf.localToWorld(new THREE.Vector3(0,1.012,0)); }
  grip() { return this.handle.getWorldPosition(new THREE.Vector3()); }

  colliders(): BoxColliderSpec[] {
    const rotationYaw = new THREE.Euler().setFromQuaternion(this.root.getWorldQuaternion(new THREE.Quaternion()),"YXZ").y;
    return [
      {center:this.shelf.localToWorld(new THREE.Vector3(0,.45,0)),halfExtents:new THREE.Vector3(.088,.45,.088),rotationYaw},
      {center:this.root.localToWorld(new THREE.Vector3(this.handle.position.x,.62,0)),halfExtents:new THREE.Vector3(.063,.62,.055),rotationYaw},
    ];
  }

  setArmed(value:boolean) { this.armed = value; }

  update(dt:number,input:FrameInput,owner:HandSide|undefined,uiDistance:number,feedback?:BrakeFeedback) {
    this.lock.visible = !this.armed || !owner;
    if (this.latched) return false;
    const side = owner === "left" ? "right" : "left";
    const hand = side === "left" ? input.leftHand : input.rightHand;
    const desktop = hand?.source === "desktop";
    const point = this.grip();
    const ray = input.uiRaycaster.ray;
    if (this.lock.visible) {
      this.driver = undefined;
      // Give tactile feedback if a player grabs the locked handle (e.g. lantern still on stand).
      if (feedback?.onLocked) {
        for (const s of ["left", "right"] as const) {
          const h = s === "left" ? input.leftHand : input.rightHand;
          if (!h?.pos || h.source === "desktop" || !h.gripPressed) continue;
          const off = this.root.worldToLocal(h.pos.clone()).sub(this.handle.position);
          off.x -= THREE.MathUtils.clamp(off.x, -.085, .085);
          if (off.length() < .145) {
            feedback.onLocked(s);
            break;
          }
        }
      }
    } else if (!hand?.pos || (this.driver && this.driver !== side)) {
      this.driver = undefined;
    } else if (desktop) {
      if (input.uiTriggerPressed && ray.distanceToPoint(point)<.105 && ray.origin.distanceTo(point)<uiDistance)
        this.driver = side;
      if (!input.uiTriggerDown) this.driver = undefined;
      if (this.driver) this.travel += dt*.6;
    } else {
      // Measure against the entire wooden bar, including its brass ends.
      const offset = this.root.worldToLocal(hand.pos.clone()).sub(this.handle.position);
      offset.x -= THREE.MathUtils.clamp(offset.x,-.085,.085);
      if (!this.driver && hand.gripDown && offset.length()<.145) {
        this.driver = side;
        this.startY = hand.pos.y + this.travel;
        this.lastNotch = Math.floor((this.travel / .205) * 4);
        feedback?.onGrab?.(side);
      }
      // Allow a natural downward forearm arc toward the player without dropping the brake.
      const stroke = this.startY-hand.pos.y;
      if (!hand.gripDown || Math.hypot(offset.x,offset.z)>.29 || stroke < -.22 || stroke > .46)
        this.driver = undefined;
      if (this.driver) {
        this.travel = Math.max(0,stroke);
        const notch = Math.floor((Math.min(.205, this.travel) / .205) * 4);
        if (notch > this.lastNotch) {
          this.lastNotch = notch;
          feedback?.onTick?.(side, notch / 4);
        }
      }
    }
    if (!this.driver) {
      this.travel = Math.max(0,this.travel-dt*.72);
      this.lastNotch = Math.floor((this.travel / .205) * 4);
    }
    this.handle.position.y = 1.15-Math.min(.21,this.travel);
    this.latched = this.travel >= .205;
    return this.latched;
  }
}
