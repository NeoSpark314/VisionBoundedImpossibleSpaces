import { prepareCasters } from "../graphics/renderQuality.js";
import * as THREE from "three";
import type { DoorwayMark } from "../generators/structures/doorwayArches.js";
import { tileKey, type PlacedRoom, type VirtualNode } from "@vision-spaces/engine";
import type { Cardinal, WallMechanism, WallMountAnchor, WallSlot } from "../generators/core/types.js";
import { disposeOwnedGeometries } from "../generators/core/uvTools.js";
import type { DecorationOverrides } from "../graphics/biomeGrammar.js";
import type { MaterialLibrary } from "../graphics/materialLibrary.js";
import { buildTileAssembly } from "../graphics/tileBuilder.js";
import { WallSpanPlanner } from "../graphics/wallSpanPlanner.js";
import type { PhysicsWorld } from "../physics/physicsWorld.js";
import { buildTileColliders } from "../physics/tileColliders.js";
import type { DungeonDirector } from "./dungeonDirector.js";

/** Room interiors have no reliable backbone index. The engine records room
 * doors in traversal order, with only an exit at the start and an entry at the end. */
export function doorwayMark(
  from: VirtualNode, to: VirtualNode, rooms: readonly PlacedRoom[]
): DoorwayMark | undefined {
  if (from.kind === "corridor" && to.kind === "spur") return "spur";
  if (from.kind === "spur" || to.kind === "spur" || from.kind === to.kind) return;
  const entering = to.kind === "room";
  const door = entering ? to : from;
  const room = door.roomId === null ? undefined : rooms[door.roomId];
  if (!room || (entering ? room.role === "start" : room.role === "final")) return;
  const doors = room.doorNodeIds;
  if (doors[entering ? 0 : doors.length - 1] === door.id) return "forward";
}

interface MountedTile {
  readonly mechanisms: WallMechanism[];
  readonly signature: string;
  readonly virtualNodeId: number;
  readonly group: THREE.Group;
  readonly mountAnchors: readonly WallMountAnchor[];
}

/**
 * Reconciles `@vision-spaces/engine`'s `getVisibleWorld(activeNodeId)` with the live
 * Three.js scene graph (visuals) and Rapier3D static colliders (physics) independently.
 *
 * Tiles that stay inside V_box with the same virtualNodeId, walls, and doorway transitions
 * are preserved untouched (zero visual pop, zero collider jitter).
 */
export class TileReconciler {
  readonly mechanisms: WallMechanism[] = [];
  readonly root = new THREE.Group();
  private readonly mounted = new Map<string, MountedTile>();
  private readonly anchorsByNodeId = new Map<number, readonly WallMountAnchor[]>();
  private readonly physics: PhysicsWorld;
  private readonly mats: MaterialLibrary;
  private spanPlanner: WallSpanPlanner | null = null;
  private spanPlannerSeed: number | null = null;

  constructor(physics: PhysicsWorld, mats: MaterialLibrary) {
    this.physics = physics;
    this.mats = mats;
    this.root.name = "dungeon_tiles_root";
  }

  /** Return live geometric mount anchors emitted by the wall kits mounted on `virtualNodeId`. */
  getTileMountAnchors(virtualNodeId: number): readonly WallMountAnchor[] {
    return this.anchorsByNodeId.get(virtualNodeId) ?? [];
  }

  sync(
    director: DungeonDirector,
    activeNodeId: number,
    overrides?: DecorationOverrides,
    getWallSlots?: (nodeId: number) => Partial<Record<Cardinal, WallSlot>> | undefined
  ): void {
    if (this.spanPlanner === null || this.spanPlannerSeed !== director.worldSeed) {
      this.spanPlanner = new WallSpanPlanner(director.worldSeed);
      this.spanPlannerSeed = director.worldSeed;
    }
    const vis = director.getVisibleWorld(activeNodeId);
    const nodes = director.session.getNodes();
    const rooms = director.session.getRooms();
    const desiredKeys = new Set<string>();
    const ovTag = `${this.mats.deepStone}:${this.mats.batchStone}:${overrides?.tierOverride ?? "auto"}:${overrides?.showcaseKits ? 1 : 0}`;

    for (const cell of vis.cells) {
      if (!cell.isFloor || cell.virtualNodeId === null || cell.kind === null) continue;
      const key = tileKey(cell.tile);
      desiredKeys.add(key);

      const node = nodes[cell.virtualNodeId]!;
      // Identify open faces transitioning between corridor <-> room or corridor <-> spur
      const doorwayArches: Cardinal[] = [];
      const doorwayMarks: Partial<Record<Cardinal, DoorwayMark>> = {};
      for (const nbrId of director.session.getNeighbors(cell.virtualNodeId)) {
        const nbr = nodes[nbrId]!;
        if (nbr.kind !== node.kind) {
          const dx = nbr.tile[0] - node.tile[0];
          const dy = nbr.tile[1] - node.tile[1];
          const dir = dy === 1 ? "N" : dy === -1 ? "S" : dx === 1 ? "E" : "W";
          doorwayArches.push(dir);
          doorwayMarks[dir] = doorwayMark(node, nbr, rooms);
        }
      }
      doorwayArches.sort();

      const fixture = director.lab?.fixtures(node.virtualCoord);
      const wallSpans = fixture ? fixture.spans : overrides?.showcaseKits
        ? undefined
        : this.spanPlanner.getTileSpans(director.session, cell.virtualNodeId, cell.walls);
      const spanTag = wallSpans
        ? (["N", "E", "S", "W"] as const)
            .map((d) => {
              const sp = wallSpans[d];
              return sp ? `${d}:${sp.kitId}@${sp.index}/${sp.length}` : "";
            })
            .filter(Boolean)
            .join(",")
        : "";

      const wallSlots = getWallSlots?.(cell.virtualNodeId);
      const slotTag = wallSlots
        ? (["N", "E", "S", "W"] as const)
            .map((d) => (wallSlots[d] ? `${d}:${wallSlots[d]!.kind}` : ""))
            .filter(Boolean)
            .join(",")
        : "";

      const archTag = doorwayArches.map(d => d + (doorwayMarks[d] ?? "")).join(",");
      const sig = `${cell.virtualNodeId}:${cell.walls.N ? 1 : 0}${cell.walls.E ? 1 : 0}${cell.walls.S ? 1 : 0}${cell.walls.W ? 1 : 0}:${archTag}:${spanTag}:${slotTag}:${ovTag}`;
      const existing = this.mounted.get(key);
      if (existing && existing.signature === sig) continue;

      if (existing) {
        this.root.remove(existing.group);
        disposeOwnedGeometries(existing.group);
        this.physics.removeTileColliders(key);
        this.anchorsByNodeId.delete(existing.virtualNodeId);
      }

      const mechanisms: WallMechanism[] = [];
      const built = buildTileAssembly(
        {
          cell,
          playArea: director.fit.mask,
          liveShelves: true,
          forcedDecoration: fixture?.decoration,
          addMechanism: part => mechanisms.push(part),
          virtualCoord: node.virtualCoord,
          backboneIndex: node.backboneIndex,
          doorwayArches,
          doorwayMarks,
          wallSlots,
          wallSpans,
        },
        director.worldSeed,
        director.transform,
        this.mats,
        overrides
      );
      prepareCasters(built.group);
      this.root.add(built.group);
      this.physics.setTileColliders(key, buildTileColliders(cell, director.transform, built.contacts));
      this.mounted.set(key, {
        mechanisms, signature: sig,
        virtualNodeId: cell.virtualNodeId,
        group: built.group,
        mountAnchors: built.mountAnchors,
      });
      this.anchorsByNodeId.set(cell.virtualNodeId, built.mountAnchors);
    }

    // Remove tiles that left V_box
    for (const [key, entry] of [...this.mounted.entries()]) {
      if (!desiredKeys.has(key)) {
        this.root.remove(entry.group);
        disposeOwnedGeometries(entry.group);
        this.physics.removeTileColliders(key);
        this.anchorsByNodeId.delete(entry.virtualNodeId);
        this.mounted.delete(key);
      }
    }
    this.mechanisms.length = 0;
    for (const tile of this.mounted.values()) this.mechanisms.push(...tile.mechanisms);
  }

  clear(): void {
    this.mechanisms.length = 0;
    for (const [key, entry] of this.mounted.entries()) {
      this.root.remove(entry.group);
      disposeOwnedGeometries(entry.group);
      this.physics.removeTileColliders(key);
    }
    this.mounted.clear();
    this.anchorsByNodeId.clear();
    this.spanPlanner?.clear();
    this.spanPlanner = null;
    this.spanPlannerSeed = null;
  }
}
