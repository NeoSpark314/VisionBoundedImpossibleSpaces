import * as THREE from "three";
import type { PhysicsWorld } from "../physics/physicsWorld.js";

/** Only active in the lab. Amber crosses mark targets and grip sockets.
 * Red bars show peak per-step impulse at the affected body, capped at 2 N s. */
export class PhysicsInspector {
  private lines = new THREE.LineSegments(new THREE.BufferGeometry(),
    new THREE.LineBasicMaterial({ vertexColors: true, fog: false, depthTest: false, depthWrite: false }));
  private peaks = new Map<number, number>();
  private unsubscribe: () => void;

  constructor(root: THREE.Group, private physics: PhysicsWorld) {
    this.lines.frustumCulled = false;
    this.lines.renderOrder = 900;
    root.add(this.lines);
    this.unsubscribe = physics.onContactForce((a,b,impulse) => {
      for (const handle of [a,b]) if (!physics.surfaces.has(handle))
        this.peaks.set(handle, Math.max(impulse,this.peaks.get(handle) ?? 0));
    });
  }

  update(sockets: THREE.Vector3[]) {
    const { vertices, colors } = this.physics.world.debugRender();
    const count = vertices.length/3 + 6*sockets.length + 2*this.peaks.size;
    const geo = this.lines.geometry;
    if ((geo.getAttribute("position")?.count ?? 0) < count || !geo.hasAttribute("position")) {
      geo.dispose();
      const capacity = THREE.MathUtils.ceilPowerOfTwo(Math.max(128,count));
      geo.setAttribute("position",new THREE.BufferAttribute(new Float32Array(3*capacity),3).setUsage(THREE.DynamicDrawUsage));
      geo.setAttribute("color",new THREE.BufferAttribute(new Float32Array(4*capacity),4).setUsage(THREE.DynamicDrawUsage));
    }
    const pos = geo.getAttribute("position"), color = geo.getAttribute("color");
    pos.array.set(vertices);
    color.array.set(colors);
    let i = vertices.length/3;
    for (const p of sockets) for (let axis=0;axis<3;axis++) {
      for (const d of [-.025,.025]) {
        pos.setXYZ(i,p.x+(axis===0?d:0),p.y+(axis===1?d:0),p.z+(axis===2?d:0));
        color.setXYZW(i++,1,.6,0,1);
      }
    }
    for (const [handle, impulse] of this.peaks) {
      const p = this.physics.world.getCollider(handle)?.translation();
      if (!p) continue;
      pos.setXYZ(i,p.x,p.y,p.z);
      color.setXYZW(i++,1,.04,.02,1);
      pos.setXYZ(i,p.x,p.y+Math.min(.2,impulse*.1),p.z);
      color.setXYZW(i++,1,.04,.02,1);
    }
    this.peaks.clear();
    geo.setDrawRange(0,i);
    pos.needsUpdate = color.needsUpdate = true;
  }

  dispose() {
    this.unsubscribe();
    this.lines.removeFromParent();
    this.lines.geometry.dispose();
    this.lines.material.dispose();
  }
}
