import { bindPose } from "../../core/mechanismPose.js";
import { hewnOak } from "../../core/hewnOak.js";
import * as THREE from "three";
import { GeometryBatcher } from "../../core/geometryBatcher.js";
import type { PropGeneratorSpec } from "../../core/registry.js";
import { disposeOwnedGeometries } from "../../core/uvTools.js";

type CrankSockets = { wheel: THREE.Group; grip: THREE.Object3D };

/** Axle points out of the wall along +Z. One rotating assembly per streamed slice. */
export const woodCrankSpec: PropGeneratorSpec<CrankSockets> = {
  id: "wood_crank", label: "Oak windlass", category: "interactive",
  artStatus: "polished", requiredSockets: ["wheel", "grip"],
  build(m) {
    const root = new THREE.Group(), wheel = new THREE.Group(), grip = new THREE.Object3D();
    wheel.name = "socket_wheel";
    bindPose(wheel, t => { wheel.rotation.z = -2 * Math.PI * t; });
    grip.name = "socket_grip";
    root.add(wheel);
    wheel.add(grip);
    const batch = new GeometryBatcher();
    const radius = 0.122;
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4;
      const x = Math.cos(a), y = Math.sin(a);
      hewnOak(batch, m.timberWood, {
        cx: x * radius, cy: y * radius, cz: 0, rotZ: a,
        sx: 0.049, sy: 2 * radius * Math.tan(Math.PI / 8), sz: 0.044,
      }, Math.tan(Math.PI / 8));
      if (i % 2 === 0) {
        hewnOak(batch, m.timberWood, {
          cx: x * 0.064, cy: y * 0.064, cz: 0, rotZ: a,
          sx: 0.09, sy: 0.044, sz: 0.038,
        });
        batch.addBox(m.ironGrate, {
          cx: x * radius, cy: y * radius, cz: 0, rotZ: a,
          sx: 0.052, sy: 0.036, sz: 0.05,
        });
        const bolt = new THREE.CylinderGeometry(0.008, 0.012, 0.009, 6).rotateX(Math.PI / 2);
        batch.addBufferGeometry(m.ironGrate, bolt.translate(x * radius, y * radius, 0.029));
      }
    }
    const hub = new THREE.CylinderGeometry(0.045, 0.054, 0.069, 10).rotateX(Math.PI / 2);
    batch.addBufferGeometry(m.ironGrate, hub.translate(0, 0, -0.003));
    const nut = new THREE.CylinderGeometry(0.019, 0.022, 0.013, 6).rotateX(Math.PI / 2);
    batch.addBufferGeometry(m.ironGrate, nut.translate(0, 0, 0.038));
    for (let i = 0; i < 6; i++) {
      const a = i * Math.PI / 3;
      const stud = new THREE.CylinderGeometry(0.0045, 0.007, 0.007, 6).rotateX(Math.PI / 2);
      batch.addBufferGeometry(m.ironGrate, stud.translate(Math.cos(a) * 0.034, Math.sin(a) * 0.034, 0.034));
    }
    const offset = radius / Math.SQRT2;
    grip.position.set(offset, -offset, 0.057);
    const profile = [[0, 17], [25, 17], [26, 29], [20, 38], [21, 65], [28, 79], [26, 88], [18, 93], [0, 93]];
    const knob = new THREE.LatheGeometry(profile.map(([r,z]) => new THREE.Vector2(r! / 1000, z! / 1000)), 10);
    batch.addBufferGeometry(m.timberWood, knob.rotateX(Math.PI / 2).translate(offset, -offset, 0));
    const stats = batch.flushToGroup(wheel);
    return { root, sockets: { wheel, grip }, stats, bounds: new THREE.Box3().setFromObject(root),
      colliderHint: { kind: "box", center: [0, 0, 0.028], halfExtents: [0.156, 0.156, 0.066] },
      dispose: () => disposeOwnedGeometries(root) };
  },
};
