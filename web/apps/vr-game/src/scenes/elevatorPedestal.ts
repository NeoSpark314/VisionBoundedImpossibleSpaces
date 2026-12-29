import * as THREE from "three";
import type { FrameInput, HandSide } from "../core/types.js";
import type { MaterialLibrary } from "../graphics/materialLibrary.js";
import { buildElevatorPedestalProp } from "../generators/props/hero/elevatorPedestal.js";

export interface BrakeFeedback {
  onGrab?(side: HandSide): void;
  onTick?(side: HandSide, progress: number): void;
  onLocked?(side: HandSide): void;
}

/** The handle follows a vertical slot with
 * a spring return until a full stroke engages the winch. */
export class ElevatorPedestal {
  readonly root = new THREE.Group();
  private prop?: ReturnType<typeof buildElevatorPedestalProp>;
  private get handle() { return this.prop!.sockets.handle; }
  private get lock() { return this.prop!.sockets.lock; }
  private startY = 0;
  private travel = 0;
  private lastNotch = 0;
  driver?: HandSide;
  private armed = false;
  get released() { return this.latched && !this.driver; }
  get awaitingRelease() { return this.latched && !!this.driver; }
  private latched = false;

  build(mats: MaterialLibrary, placement: {x:number; z:number; yaw:number}) {
    this.prop?.dispose();
    this.prop = buildElevatorPedestalProp(mats);
    this.root.clear().add(this.prop.root);
    this.root.position.set(placement.x,0,placement.z);
    this.root.rotation.y = placement.yaw;
    this.driver = undefined;
    this.travel = 0;
    this.lastNotch = 0;
    this.latched = false;
  }

  grip() { return this.handle.getWorldPosition(new THREE.Vector3()); }

  setArmed(value:boolean) { this.armed = value; }

  update(dt:number,input:FrameInput,uiDistance:number,feedback?:BrakeFeedback) {
    this.lock.visible = !this.armed;
    if (this.released) return false;
    if (this.latched) {
      const hand = this.driver === "left" ? input.leftHand : input.rightHand;
      if (!hand?.pos) {
        this.latched = false;
        this.driver = undefined;
        this.travel = 0;
        this.handle.position.y = 1.15;
      } else if (!this.armed || (hand.source === "desktop" ? !input.uiTriggerDown : !hand.gripDown))
        this.driver = undefined;
      return false;
    }
    const offsetFromBar = (pos: THREE.Vector3) => {
      const offset = this.root.worldToLocal(pos.clone()).sub(this.handle.position);
      offset.x -= THREE.MathUtils.clamp(offset.x, -.085, .085);
      return offset;
    };
    const hands = { left: input.leftHand, right: input.rightHand };
    const side = this.driver ?? (["right", "left"] as const).find(candidate => {
      const h = hands[candidate];
      return h?.pos && (h.source === "desktop" || (h.gripDown && offsetFromBar(h.pos).length() < .145));
    });
    const hand = side && hands[side];
    const point = this.grip();
    const ray = input.uiRaycaster.ray;
    if (this.lock.visible) {
      this.driver = undefined;
      // Give tactile feedback if a player grabs the locked handle.
      if (feedback?.onLocked) {
        for (const s of ["left", "right"] as const) {
          const h = s === "left" ? input.leftHand : input.rightHand;
          if (!h?.pos || h.source === "desktop" || !h.gripPressed) continue;
          if (offsetFromBar(h.pos).length() < .145) {
            feedback.onLocked(s);
            break;
          }
        }
      }
    } else if (!side || !hand?.pos) {
      this.driver = undefined;
    } else if (hand.source === "desktop") {
      if (input.uiTriggerPressed && ray.distanceToPoint(point)<.105 && ray.origin.distanceTo(point)<uiDistance)
        this.driver = side;
      if (!input.uiTriggerDown) this.driver = undefined;
      if (this.driver) this.travel += dt*.6;
    } else {
      // Measure against the entire wooden bar, including its brass ends.
      const offset = offsetFromBar(hand.pos);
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
