import * as THREE from "three";
import type { FrameInput, HandSide } from "../core/types.js";
import type { MaterialLibrary } from "../graphics/materialLibrary.js";
import type { BoxColliderSpec } from "../physics/physicsWorld.js";
import { disposeOwnedGeometries } from "../generators/core/uvTools.js";

/** The stand and brake share a base. The handle follows a vertical slot with
 * a spring return until a full stroke engages the winch. */
export class ElevatorPedestal {
  readonly root = new THREE.Group();
  private readonly handle = new THREE.Group();
  private readonly shelf = new THREE.Group();
  private readonly lock = new THREE.Group();
  private startY = 0;
  private travel = 0;
  driver?: HandSide;
  private armed = false;
  private latched = false;

  constructor() {
    this.root.add(this.handle,this.shelf,this.lock);
  }

  build(mats: MaterialLibrary, wide: boolean, tile: number, yaw: number, x: number, z: number) {
    disposeOwnedGeometries(this.root);
    this.root.clear();
    for (const part of [this.handle,this.shelf,this.lock]) {
      part.clear();
      this.root.add(part);
    }
    const distance = wide ? Math.min(.42,tile*.77) : Math.min(.31,tile*.32);
    this.root.position.set(x+Math.sin(yaw)*distance,0,z-Math.cos(yaw)*distance);
    this.root.rotation.y = -yaw;
    const spread = wide ? .17 : .095;
    const box = (parent: THREE.Group, mat: THREE.Material,w:number,h:number,d:number,y:number,z=0) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w,h,d),mat);
      mesh.position.set(0,y,z);
      parent.add(mesh);
    };
    this.shelf.position.set(-spread,0,0);
    box(this.shelf,mats.timberWood,.126,.84,.126,.42);
    box(this.shelf,mats.timberWood,.188,.07,.18,.865);
    for (const y of [.09,.76,.854]) box(this.shelf,mats.ironGrate,y > .8 ? .192 : .145,.035,y > .8 ? .184 : .145,y);
    const rail = new THREE.Group();
    rail.position.x = spread;
    this.root.add(rail);
    box(rail,mats.timberWood,.123,1.24,.104,.62);
    box(rail,mats.ironGrate,.07,.38,.04,1.045,.06);
    for (const y of [.07,.8,1.23]) box(rail,mats.ironGrate,.138,.07,.119,y);
    this.handle.position.set(spread,1.15,.135);
    box(this.handle,mats.ironGrate,.04,.05,.11,0,-.05);
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(.032,.032,.17,10),mats.timberWood);
    grip.rotation.z = Math.PI/2;
    this.handle.add(grip);
    for (const dx of [-.079,.079]) {
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(.039,.039,.023,10),mats.brass);
      cap.rotation.z = Math.PI/2;
      cap.position.x = dx;
      this.handle.add(cap);
    }
    this.lock.position.set(spread,1.085,.095);
    box(this.lock,mats.brass,.11,.033,.05,0);
    this.driver = undefined;
    this.travel = 0;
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

  update(dt:number,input:FrameInput,owner:HandSide|undefined,uiDistance:number) {
    this.lock.visible = !this.armed || !owner;
    if (this.latched) return false;
    const side = owner === "left" ? "right" : "left";
    const hand = side === "left" ? input.leftHand : input.rightHand;
    const desktop = hand?.source === "desktop";
    const point = this.grip();
    const ray = input.uiRaycaster.ray;
    if (this.lock.visible || !hand?.pos || (this.driver && this.driver !== side)) this.driver = undefined;
    else if (desktop) {
      if (input.uiTriggerPressed && ray.distanceToPoint(point)<.105 && ray.origin.distanceTo(point)<uiDistance)
        this.driver = side;
      if (!input.uiTriggerDown) this.driver = undefined;
      if (this.driver) this.travel += dt*.6;
    } else {
      const distance = hand.pos.distanceTo(point);
      if (hand.gripPressed && distance<.12) {
        this.driver = side;
        this.startY = hand.pos.y;
      }
      if (!hand.gripDown || distance>.2) this.driver = undefined;
      if (this.driver) this.travel = Math.max(0,this.startY-hand.pos.y);
    }
    if (!this.driver) this.travel = Math.max(0,this.travel-dt*.72);
    this.handle.position.y = 1.15-Math.min(.21,this.travel);
    this.latched = this.travel >= .205;
    return this.latched;
  }
}
