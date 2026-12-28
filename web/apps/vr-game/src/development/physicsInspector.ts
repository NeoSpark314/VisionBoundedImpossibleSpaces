import * as THREE from "three";
import type { PhysicsWorld } from "../physics/physicsWorld.js";

/** Only allocated in the lab. Rapier supplies collider, contact and joint segments. */
export class PhysicsInspector {
  private lines = new THREE.LineSegments(new THREE.BufferGeometry(),
    new THREE.LineBasicMaterial({ vertexColors: true, fog: false, depthTest: false, depthWrite: false }));
  constructor(root: THREE.Group) {
    this.lines.frustumCulled = false;
    this.lines.renderOrder = 900;
    root.add(this.lines);
  }

  update(physics: PhysicsWorld, sockets: THREE.Vector3[]) {
    const { vertices, colors } = physics.world.debugRender();
    const points = Array.from(vertices);
    const tint = Array.from(colors);
    for (const p of sockets) for (const axis of ["x","y","z"] as const) {
      const a = p.clone(), b = p.clone();
      a[axis] -= .025;
      b[axis] += .025;
      points.push(...a.toArray(),...b.toArray());
      tint.push(1,.6,0,1,1,.6,0,1);
    }
    const geo = this.lines.geometry;
    geo.dispose();
    geo.setAttribute("position",new THREE.Float32BufferAttribute(points,3));
    geo.setAttribute("color",new THREE.Float32BufferAttribute(tint,4));
  }

  dispose() {
    this.lines.removeFromParent();
    this.lines.geometry.dispose();
    this.lines.material.dispose();
  }
}
