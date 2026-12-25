import * as THREE from "three";
import { tileKey } from "@vision-spaces/engine";
import type { AssetRegistry } from "../graphics/assetRegistry.js";
import type { MaterialLibrary } from "../graphics/materialLibrary.js";
import { buildTileAssembly } from "../graphics/tileBuilder.js";
import type { PhysicsWorld } from "../physics/physicsWorld.js";
import type { DungeonDirector } from "./dungeonDirector.js";

interface MountedTile {
  readonly signature: string;
  readonly group: THREE.Group;
}

/**
 * Reconciles `@vision-spaces/engine`'s `getVisibleWorld(activeNodeId)` with the live
 * Three.js scene graph and Rapier3D static colliders.
 *
 * Tiles that stay inside V_box with the same virtualNodeId and walls are preserved untouched
 * (zero visual pop, zero collider jitter); only tiles entering/leaving V_box are updated.
 */
export class TileReconciler {
  readonly root = new THREE.Group();
  private readonly mounted = new Map<string, MountedTile>();
  private readonly physics: PhysicsWorld;
  private readonly mats: MaterialLibrary;
  private readonly assets: AssetRegistry;

  constructor(physics: PhysicsWorld, mats: MaterialLibrary, assets: AssetRegistry) {
    this.physics = physics;
    this.mats = mats;
    this.assets = assets;
    this.root.name = "dungeon_tiles_root";
  }

  sync(director: DungeonDirector, activeNodeId: number): void {
    const vis = director.getVisibleWorld(activeNodeId);
    const nodes = director.session.getNodes();
    const desiredKeys = new Set<string>();

    for (const cell of vis.cells) {
      if (!cell.isFloor || cell.virtualNodeId === null) continue;
      const key = tileKey(cell.tile);
      desiredKeys.add(key);

      const sig = `${cell.virtualNodeId}:${cell.walls.N ? 1 : 0}${cell.walls.E ? 1 : 0}${cell.walls.S ? 1 : 0}${cell.walls.W ? 1 : 0}`;
      const existing = this.mounted.get(key);
      if (existing && existing.signature === sig) continue;

      if (existing) {
        this.root.remove(existing.group);
        disposeGroupGeometries(existing.group);
        this.physics.removeTileColliders(key);
      }

      const node = nodes[cell.virtualNodeId];
      const built = buildTileAssembly(
        cell,
        node ? node.backboneIndex : null,
        director.worldSeed,
        director.transform,
        this.mats,
        this.assets
      );
      this.root.add(built.group);
      this.physics.setTileColliders(key, built.colliders);
      this.mounted.set(key, { signature: sig, group: built.group });
    }

    // Remove tiles that left V_box
    for (const [key, entry] of [...this.mounted.entries()]) {
      if (!desiredKeys.has(key)) {
        this.root.remove(entry.group);
        disposeGroupGeometries(entry.group);
        this.physics.removeTileColliders(key);
        this.mounted.delete(key);
      }
    }
  }

  clear(): void {
    for (const [key, entry] of this.mounted.entries()) {
      this.root.remove(entry.group);
      disposeGroupGeometries(entry.group);
      this.physics.removeTileColliders(key);
    }
    this.mounted.clear();
  }
}

function disposeGroupGeometries(group: THREE.Object3D): void {
  group.traverse((obj) => {
    if (obj instanceof THREE.Mesh && obj.geometry) {
      obj.geometry.dispose();
    }
  });
}
