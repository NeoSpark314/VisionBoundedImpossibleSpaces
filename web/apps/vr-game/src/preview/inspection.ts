import * as THREE from "three";

/** Inspect actual chest-height vertices in the assembled wall, excluding floor and crown. */
export function wallProfile(root: THREE.Group, tileSize: number) {
  const v = new THREE.Vector3();
  let front = 0, back = 0;
  root.updateMatrixWorld(true);
  root.traverse(o => {
    if (!(o instanceof THREE.Mesh)) return;
    const pos = o.geometry.getAttribute("position");
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
      if (v.y < 0.4 || v.y > 1.95) continue;
      const z = v.z + tileSize / 2;
      front = Math.max(front, z);
      back = Math.max(back, -z);
    }
  });
  return { front, back };
}
