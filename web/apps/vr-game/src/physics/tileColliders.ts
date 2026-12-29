import * as THREE from "three";
import type { VisibleTileCell } from "@vision-spaces/engine";
import { gridToWorld, rotateLocalXZ, type GridTransform } from "../core/types.js";
import { WALL_THICKNESS, type Cardinal } from "../generators/core/types.js";
import { resolveTileCeilingHeight } from "../graphics/tileBuilder.js";
import type { BoxColliderSpec } from "./physicsWorld.js";

import type { TileContacts, ContactBox } from "../generators/core/contactGeometry.js";

const directions: Cardinal[] = ["N", "E", "S", "W"];

export interface TileAlcoveVolume {
  readonly nodeId: number;
  readonly center: THREE.Vector3;
  readonly halfExtents: THREE.Vector3;
  readonly rotationYaw: number;
}

/** World-space recessed alcove volumes for a tile, used by ProgressionGuard so resting a lantern in a wall niche stays valid. */
export function buildTileAlcoves(
  cell: VisibleTileCell,
  tf: GridTransform,
  contacts?: TileContacts
): TileAlcoveVolume[] {
  if (!cell.isFloor || cell.virtualNodeId === null || !contacts) return [];
  const result: TileAlcoveVolume[] = [];
  const half = tf.tileSize / 2;
  const yaw = tf.rotationYaw ?? 0;
  const center = gridToWorld(cell.tile, tf, 0);

  directions.forEach((dir, i) => {
    if (!cell.walls[dir]) return;
    const opening = contacts.faces[dir]?.opening;
    if (!opening) return;
    const angle = yaw - i * Math.PI / 2;
    const { left, right, bottom, top, depth } = opening;
    const z0 = -depth;
    const z1 = 0.04;
    if (right <= left || top <= bottom || z1 <= z0) return;
    const offset = rotateLocalXZ((left + right) / 2, (z0 + z1) / 2 - half, angle);
    result.push({
      nodeId: cell.virtualNodeId!,
      center: new THREE.Vector3(center.x + offset.x, (bottom + top) / 2, center.z + offset.z),
      halfExtents: new THREE.Vector3((right - left) / 2, (top - bottom) / 2, (z1 - z0) / 2),
      rotationYaw: angle,
    });
  });
  return result;
}

/** Convert the same wall-local intervals used by the generators into fixed bodies. */
export function buildTileColliders(cell: VisibleTileCell, tf: GridTransform, contacts?: TileContacts): BoxColliderSpec[] {
  if (!cell.isFloor || cell.virtualNodeId === null || cell.kind === null) return [];
  const result: BoxColliderSpec[] = [];
  const half = tf.tileSize / 2;
  const yaw = tf.rotationYaw ?? 0;
  const h = contacts?.height ?? resolveTileCeilingHeight(tf.ceilingHeight, cell.kind);
  const center = gridToWorld(cell.tile, tf, 0);
  for (const y of contacts?.openTop ? [-.04] : [-.04, h + .04]) {
    result.push({ center: new THREE.Vector3(center.x, y, center.z),
      halfExtents: new THREE.Vector3(half, .04, half), rotationYaw: yaw });
  }

  directions.forEach((dir, i) => {
    if (!cell.walls[dir]) return;
    const angle = yaw - i * Math.PI / 2;
    const face = contacts?.faces[dir];
    const front = face ? .012 : 0;
    function add({ x0, x1, y0, y1, z0, z1, material }: ContactBox, lanternOnly = false) {
      if (x1 <= x0 || y1 <= y0 || z1 <= z0) return;
      const offset = rotateLocalXZ((x0+x1)/2, (z0+z1)/2-half, angle);
      result.push({ center: new THREE.Vector3(center.x+offset.x, (y0+y1)/2, center.z+offset.z),
        halfExtents: new THREE.Vector3((x1-x0)/2, (y1-y0)/2, (z1-z0)/2),
        rotationYaw: angle, material, lanternOnly });
    }
    const opening = face?.opening;
    if (opening) {
      const { left, right, bottom, top, depth, sillOut } = opening;
      const slab = { z0: -depth-WALL_THICKNESS, z1: front, material: "stone" } as const;
      add({ ...slab, x0: -half, x1: left, y0: 0, y1: h });
      add({ ...slab, x0: right, x1: half, y0: 0, y1: h });
      add({ ...slab, x0: left, x1: right, y0: 0, y1: bottom, z1: Math.max(front, sillOut ?? 0) });
      add({ ...slab, x0: left, x1: right, y0: top, y1: h });
      add({ ...slab, x0: left, x1: right, y0: bottom, y1: top, z1: -depth });
    } else {
      add({ x0: -half, x1: half, y0: 0, y1: h, z0: -WALL_THICKNESS, z1: front, material: "stone" });
    }
    for (const box of face?.boxes ?? []) add(box);
    if (contacts && cell.walls[directions[(i+1)%4]!]) {
      add({ x0: half-contacts.postSize, x1: half, y0: 0, y1: h, z0: 0,
        z1: contacts.postSize, material: contacts.postMaterial });
    }
  });
  return result;
}
