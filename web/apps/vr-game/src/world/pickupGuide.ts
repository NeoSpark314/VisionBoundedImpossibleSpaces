import * as THREE from "three";
import type { HandState } from "../core/types.js";
import { applyHorizontalLanternFog, type MaterialLibrary } from "../graphics/materialLibrary.js";
import { groups, type PhysicsWorld } from "../physics/physicsWorld.js";

/** One depth-tested draw per free palm. The short trail shows the actual
 * pull axis, while the existing rim highlight identifies the assisted target. */
export class PickupGuide {
  readonly sparks: THREE.InstancedMesh<THREE.OctahedronGeometry,THREE.MeshBasicMaterial>;
  private readonly matrix = new THREE.Matrix4();
  private readonly p = new THREE.Vector3();
  private readonly ray;

  constructor(root:THREE.Group, mats:MaterialLibrary, private physics:PhysicsWorld) {
    this.ray = new physics.rapier.Ray(new THREE.Vector3(),new THREE.Vector3());
    const mat = applyHorizontalLanternFog(new THREE.MeshBasicMaterial({
      color:0xffcb71, transparent:true, opacity:.44, blending:THREE.AdditiveBlending, depthWrite:false,
    }),mats.lanternXZUniform);
    this.sparks = new THREE.InstancedMesh(new THREE.OctahedronGeometry(1),mat,16);
    this.sparks.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.sparks.frustumCulled = false;
    this.sparks.visible = false;
    root.add(this.sparks);
  }

  show(hand:HandState, time:number, range:number) {
    const mesh = this.sparks;
    mesh.visible = false;
    const dir = hand.pullDir ?? hand.aimDir;
    if (!hand.pos || !dir || hand.gripDown || hand.triggerDown ||
        (hand.source !== "controller" && hand.source !== "joints")) return;
    this.ray.origin = hand.pos;
    this.ray.dir = dir;
    const hit = this.physics.world.castRay(this.ray,range,true,
      this.physics.rapier.QueryFilterFlags.EXCLUDE_DYNAMIC,groups.loot);
    const distance = hit?.timeOfImpact ?? range;
    if (distance < .065) return;
    mesh.count = 0;
    for (let i=0;i<9;i++) {
      const t = (i+(time*3)%1)/9;
      const d = .045+t*.215;
      if (d >= distance) break;
      this.p.copy(hand.pos).addScaledVector(dir,d);
      this.spark(.0036*(1-.72*t));
    }
    // A real floor hit is required, even at the edge of a streamed room.
    if (hit && dir.y < 0 && Math.abs(hand.pos.y+dir.y*distance)<.005) {
      for (let i=0;i<7;i++) {
        const phase = (time*1.35+i/7)%1;
        const a = i*2.4+time*.6;
        this.p.copy(hand.pos).addScaledVector(dir,distance);
        this.p.x += .027*Math.cos(a);
        this.p.z += .027*Math.sin(a);
        this.p.y += .009+phase*.025;
        this.spark(.0045*Math.sin(phase*Math.PI));
      }
    }
    mesh.instanceMatrix.needsUpdate = true;
    mesh.visible = true;
  }

  private spark(r:number) {
    this.sparks.setMatrixAt(this.sparks.count++,this.matrix.makeScale(r,r,r).setPosition(this.p));
  }

  dispose() {
    this.sparks.removeFromParent();
    this.sparks.dispose();
    this.sparks.geometry.dispose();
    this.sparks.material.dispose();
  }
}
