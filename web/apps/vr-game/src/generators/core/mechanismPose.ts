import * as THREE from "three";

/** Absolute poses make scrubbing reversible without recreating meshes or mutating game state. */
export function poseMechanisms(root: THREE.Object3D, t: number) {
  root.traverse(o => {
    switch (o.name) {
      case "socket_bolt": o.position.y = .155 * t; break;
      case "socket_wheel": o.rotation.z = -2 * Math.PI * t; break;
      case "socket_handlePivot": o.rotation.z = -0.72 + 1.44 * t; break;
      case "preview_loot": o.visible = t === 1; break;
      case "socket_gateLeaf": o.position.y = 0.245 * t; break;
      case "socket_plungerGroup":
        o.position.z = t * 0.12;
        o.visible = t < 1;
        break;
      default:
        if (o.name.startsWith("cache_shard_")) o.visible = t < (Number(o.name.slice(-1)) + 1) / 5;
    }
  });
}

