import * as THREE from "three";
import { tileKey } from "@vision-spaces/engine";
import type { AssetRegistry } from "../graphics/assetRegistry.js";
import type { MaterialLibrary } from "../graphics/materialLibrary.js";
import { buildTileAssembly } from "../graphics/tileBuilder.js";
import type { PhysicsWorld } from "../physics/physicsWorld.js";
import type { DungeonDirector } from "./dungeonDirector.js";
import type { Cardinal, DecorationOverrides } from "./nodeMetadata.js";

interface MountedTile {
  readonly signature: string;
  readonly group: THREE.Group;
}

/**
 * Reconciles `@vision-spaces/engine`'s `getVisibleWorld(activeNodeId)` with the live
 * Three.js scene graph and Rapier3D static colliders.
 *
 * Tiles that stay inside V_box with the same virtualNodeId, walls, and doorway transitions
 * are preserved untouched (zero visual pop, zero collider jitter).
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

  sync(director: DungeonDirector, activeNodeId: number, overrides?: DecorationOverrides): void {
    const vis = director.getVisibleWorld(activeNodeId);
    const nodes = director.session.getNodes();
    const desiredKeys = new Set<string>();
    const ovTag = `${overrides?.biomeOverride ?? "auto"}:${overrides?.showcaseKits ? 1 : 0}`;

    for (const cell of vis.cells) {
      if (!cell.isFloor || cell.virtualNodeId === null || cell.kind === null) continue;
      const key = tileKey(cell.tile);
      desiredKeys.add(key);

      const node = nodes[cell.virtualNodeId]!;
      // Identify open faces transitioning between corridor <-> room or corridor <-> spur
      const doorwayArches: Cardinal[] = [];
      for (const nbrId of director.session.getNeighbors(cell.virtualNodeId)) {
        const nbr = nodes[nbrId]!;
        if (nbr.kind !== node.kind) {
          const dx = nbr.tile[0] - node.tile[0];
          const dy = nbr.tile[1] - node.tile[1];
          if (dy === 1) doorwayArches.push("N");
          else if (dy === -1) doorwayArches.push("S");
          else if (dx === 1) doorwayArches.push("E");
          else if (dx === -1) doorwayArches.push("W");
        }
      }
      doorwayArches.sort();

      const sig = `${cell.virtualNodeId}:${cell.walls.N ? 1 : 0}${cell.walls.E ? 1 : 0}${cell.walls.S ? 1 : 0}${cell.walls.W ? 1 : 0}:${doorwayArches.join("")}:${ovTag}`;
      const existing = this.mounted.get(key);
      if (existing && existing.signature === sig) continue;

      if (existing) {
        this.root.remove(existing.group);
        disposeGroupGeometries(existing.group);
        this.physics.removeTileColliders(key);
      }

      const built = buildTileAssembly(
        {
          cell,
          virtualCoord: node.virtualCoord,
          backboneIndex: node.backboneIndex,
          doorwayArches,
        },
        director.worldSeed,
        director.transform,
        this.mats,
        this.assets,
        overrides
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
    if (obj instanceof THREE.Mesh && obj.geometry && !obj.userData?.sharedGeometry) {
      obj.geometry.dispose();
    }
  });
}
