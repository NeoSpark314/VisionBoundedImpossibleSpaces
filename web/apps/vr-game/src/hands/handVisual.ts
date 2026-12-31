import * as THREE from "three";
import type { HandSide, HandState } from "../core/types.js";
import type { MaterialLibrary } from "../graphics/materialLibrary.js";
import type { PhysicalPalm } from "../physics/physicalPalm.js";
import { groups, type PhysicsWorld } from "../physics/physicsWorld.js";
import { Glove } from "./glove.js";

export interface GripPose {
  center: THREE.Vector3;
  radius: number;
  kind: "handle" | "wrap" | "block";
}

/** Presentation follows solved poses. Optical providers can replace controller curl estimates. */
export class HandVisual {
  showDesktop = false;
  private glove: Glove;
  private marker = new THREE.Mesh(new THREE.TorusGeometry(.026,.0015,5,20),
    new THREE.MeshBasicMaterial({ color:0xd9ad72, transparent:true, depthWrite:false }));
  private axis = new THREE.Vector3();
  private ray = new THREE.Vector3();
  private offset = new THREE.Vector3();
  private probe;
  private nearProbe;
  private curls = [0,0,0,0,0];

  constructor(private side: HandSide, root: THREE.Group, mats: MaterialLibrary, private physics: PhysicsWorld) {
    this.glove = new Glove(side,mats);
    this.marker.visible = false;
    root.add(this.glove.mesh, this.marker);
    this.probe = new physics.rapier.Ball(.01);
    this.nearProbe = new physics.rapier.Ball(.13);
  }

  /** A detached twin of the marker, which first appears only when a hand lags behind. */
  warmup(): THREE.Object3D[] { return [new THREE.Mesh(this.marker.geometry, this.marker.material)]; }

  update(dt: number, hand: HandState | undefined, palm: PhysicalPalm, grip?: GripPose) {
    const mesh = this.glove.mesh;
    mesh.visible = !!hand?.pos && (this.showDesktop || hand.source !== "desktop");
    this.marker.visible = false;
    if (!mesh.visible || !hand?.pos) return;
    mesh.quaternion.copy(grip && hand.quat ? hand.quat : palm.rotation);
    mesh.position.copy(palm.position);
    const sign = this.side === "left" ? 1 : -1;
    if (grip) {
      // The palm rests against the outside of the object, fingers close around the far edge.
      mesh.position.copy(grip.center).add(this.offset.set(-sign*(grip.radius+.017),0,.047)
        .applyQuaternion(mesh.quaternion));
    }
    const lag = hand.pos.distanceTo(grip?.center ?? mesh.position);
    if (lag > .095 && grip?.kind !== "handle") {
      this.marker.visible = true;
      this.marker.position.copy(hand.pos);
      this.marker.quaternion.copy(hand.quat ?? palm.rotation);
      this.marker.material.opacity = Math.min(.5,(lag-.095)*3);
    }
    const closure = grip ? THREE.MathUtils.clamp(1.13-grip.radius*10,.28,1) : hand.gripDown ? .93 : .15;
    // Broad-phase proximity check skips all 4 per-finger shape casts when the hand is in open space.
    const nearSurface = !grip && !!this.physics.world.intersectionWithShape(
      mesh.position, mesh.quaternion, this.nearProbe,
      this.physics.rapier.QueryFilterFlags.EXCLUDE_DYNAMIC, groups.occupied
    );
    for (let i=0;i<5;i++) {
      let curl = hand.curls?.[i] ?? (
        grip ? closure
        : i === 1 ? (hand.triggerDown ? .85 : hand.gripDown ? 0 : .15)
        : i === 0 ? (hand.gripDown ? .45 : .15)
        : closure
      );
      if (grip && grip.kind === "block") curl *= .76;
      const pointing = i === 1 && !grip && curl <= .1;
      if (nearSurface && i && curl < .8 && !pointing) {
        const start = this.axis.set(0,(52-i*21)*.001,-.027).applyQuaternion(mesh.quaternion).add(mesh.position);
        const travel = this.ray.set(0,0,-.091).applyQuaternion(mesh.quaternion);
        const hit = this.physics.world.castShape(start,mesh.quaternion,travel,this.probe,0,1,true,
          this.physics.rapier.QueryFilterFlags.EXCLUDE_DYNAMIC,groups.occupied);
        if (hit) curl = Math.max(curl, 1-hit.time_of_impact*.75);
      }
      this.curls[i] = curl;
    }
    this.glove.pose(this.curls,dt);
  }

  hide() { this.marker.visible = this.glove.mesh.visible = false; }
  dispose() {
    this.marker.removeFromParent();
    this.marker.material.dispose();
    this.marker.geometry.dispose();
    this.glove.dispose();
  }
}
