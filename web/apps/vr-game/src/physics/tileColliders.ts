import * as THREE from "three";
import type { VisibleTileCell } from "@vision-spaces/engine";
import { gridToWorld, rotateLocalXZ, type GridTransform } from "../core/types.js";
import { WALL_THICKNESS, type Cardinal } from "../generators/core/types.js";
import type { BoxColliderSpec } from "./physicsWorld.js";

const ROOM_VAULT_EXTRA_HEIGHT = 0.3;

const COLLIDER_FACES: readonly { dir: Cardinal; nx: number; nz: number }[] = [
  { dir: "N", nx: 0, nz: -1 },
  { dir: "S", nx: 0, nz: 1 },
  { dir: "E", nx: 1, nz: 0 },
  { dir: "W", nx: -1, nz: 0 },
];

/**
 * Pure static Rapier collider generator for a single visible dungeon tile.
 * Decoupled completely from procedural visual generators so visual iteration
 * can never alter or regress physical wall/floor collisions.
 */
export function buildTileColliders(
  cell: VisibleTileCell,
  tf: GridTransform
): BoxColliderSpec[] {
  if (!cell.isFloor || cell.virtualNodeId === null || cell.kind === null) {
    return [];
  }

  const colliders: BoxColliderSpec[] = [];
  const s = tf.tileSize;
  const halfS = s * 0.5;
  const yaw = tf.rotationYaw ?? 0;
  const h = cell.kind === "room" ? tf.ceilingHeight + ROOM_VAULT_EXTRA_HEIGHT : tf.ceilingHeight;
  const center = gridToWorld(cell.tile, tf, 0);

  // Flat walkable floor collider at y = 0
  colliders.push({
    center: new THREE.Vector3(center.x, -0.04, center.z),
    halfExtents: new THREE.Vector3(halfS, 0.04, halfS),
    rotationYaw: yaw,
  });

  // Solid perimeter wall colliders recessed strictly outside walkable [-s/2, +s/2]^2 footprint
  for (const f of COLLIDER_FACES) {
    if (!cell.walls[f.dir]) continue;
    const halfX = f.nx === 0 ? halfS : WALL_THICKNESS * 0.5;
    const halfZ = f.nz === 0 ? halfS : WALL_THICKNESS * 0.5;
    const wallOffset = rotateLocalXZ(
      f.nx * (halfS + WALL_THICKNESS * 0.5),
      f.nz * (halfS + WALL_THICKNESS * 0.5),
      yaw
    );
    colliders.push({
      center: new THREE.Vector3(center.x + wallOffset.x, h * 0.5, center.z + wallOffset.z),
      halfExtents: new THREE.Vector3(halfX, h * 0.5, halfZ),
      rotationYaw: yaw,
    });
  }

  return colliders;
}
