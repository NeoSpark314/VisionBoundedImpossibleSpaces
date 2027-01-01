import { liftLanding } from "../graphics/biomeGrammar.js";
import { ensureGeneratorsRegistered } from "../generators/index.js";
import { gateKey } from "../generators/walls/passageGate.js";
import { prepareCasters } from "../graphics/renderQuality.js";
import * as THREE from "three";
import { doorwayMark, type DoorwayMark } from "../generators/structures/doorwayArches.js";
import { tileKey, type VisibleTileCell } from "@vision-spaces/engine";
import { gridToWorld, rotateLocalXZ } from "../core/types.js";
import { finish } from "../generators/core/steps.js";
import type { Cardinal, MechanismPart, WallMountAnchor } from "../generators/core/types.js";
import { disposeOwnedGeometries } from "../generators/core/uvTools.js";
import type { DecorationOverrides } from "../graphics/biomeGrammar.js";
import type { WaterDripSite } from "../graphics/atmosphere.js";
import type { WorldVistaPortal } from "../graphics/vista/vistaSystem.js";
import type { MaterialLibrary } from "../graphics/materialLibrary.js";
import { prepareDecals } from "../graphics/surfaceDecal.js";
import { buildTileInSteps, type BuiltTileAssembly, type TileBuildInput } from "../graphics/tileBuilder.js";
import { computeTileCorners, hasInteriorBacking, tileCornersTag, WallSpanPlanner } from "../graphics/wallSpanPlanner.js";
import type { PhysicsWorld } from "../physics/physicsWorld.js";
import { buildTileAlcoves, buildTileColliders, type TileAlcoveVolume } from "../physics/tileColliders.js";
import type { DungeonDirector } from "./dungeonDirector.js";

export { doorwayMark };

interface PreparedTile {
  readonly colliders: ReturnType<typeof buildTileColliders>;
  readonly alcoves: readonly TileAlcoveVolume[];
  readonly suspension: BuiltTileAssembly["suspension"];
  readonly mechanisms: MechanismPart[];
  readonly signature: string;
  readonly virtualNodeId: number;
  readonly group: THREE.Group;
  readonly mountAnchors: readonly WallMountAnchor[];
  readonly vistaPortals: readonly WorldVistaPortal[];
  readonly waterPos?: THREE.Vector3;
  readonly dripSite?: WaterDripSite;
}

/**
 * Reconciles `@vision-spaces/engine`'s `getVisibleWorld(activeNodeId)` with the live
 * Three.js scene graph (visuals) and Rapier3D static colliders (physics) independently.
 *
 * Tiles that stay inside V_box with the same virtualNodeId, walls, and doorway transitions
 * are preserved untouched (zero visual pop, zero collider jitter).
 */
export class TileReconciler {
  readonly mechanisms: MechanismPart[] = [];
  readonly alcoves: TileAlcoveVolume[] = [];
  readonly waterPositions: THREE.Vector3[] = [];
  readonly dripSites: WaterDripSite[] = [];
  readonly vistaPortals: WorldVistaPortal[] = [];
  readonly root = new THREE.Group();
  private readonly mounted = new Map<string, PreparedTile>();
  private readonly physics: PhysicsWorld;
  private readonly mats: MaterialLibrary;
  private spanPlanner: WallSpanPlanner | null = null;
  private director?: DungeonDirector;
  private readonly spare = new Map<string, PreparedTile>();
  private static readonly capacity = 64;
  private pending: number[] = [];
  /** The tile that `stream` is working on. */
  private building?: { readonly signature: string; readonly steps: Generator<void, PreparedTile> };
  private uploads: THREE.BufferGeometry[] = [];
  private overrides?: DecorationOverrides;

  constructor(physics: PhysicsWorld, mats: MaterialLibrary) {
    ensureGeneratorsRegistered();
    this.physics = physics;
    this.mats = mats;
    this.root.name = "dungeon_tiles_root";
  }

  private mountedNode(nodeId: number) {
    for (const tile of this.mounted.values())
      if (tile.virtualNodeId === nodeId) return tile;
  }

  getSuspension(nodeId: number) {
    return this.mountedNode(nodeId)?.suspension;
  }

  /** Return live geometric mount anchors emitted by the wall kits mounted on `virtualNodeId`. */
  getTileMountAnchors(virtualNodeId: number): readonly WallMountAnchor[] {
    return this.mountedNode(virtualNodeId)?.mountAnchors ?? [];
  }

  /** Warm in graph order, including branches. Detached tiles own geometry
   * and collider descriptions only. They never enter the live physics world. */
  queueNearby(director: DungeonDirector, entry: number, overrides?: DecorationOverrides,
              limit = TileReconciler.capacity) {
    this.configure(director, overrides);
    limit = Math.min(limit, TileReconciler.capacity);
    const queue = [entry];
    const seen = new Set(queue);
    for (let i = 0; i < queue.length && queue.length < limit; i++) {
      for (const id of director.session.getNeighbors(queue[i]!)) {
        if (seen.has(id)) continue;
        seen.add(id);
        queue.push(id);
        if (queue.length >= limit) break;
      }
    }
    this.pending = queue;
  }

  /** At most one tile per frame. Resolve walls at consumption time because
   * the frontier can expand after scheduling. */
  stepWarmup(upload?: (group: THREE.Group) => void) {
    const id = this.pending.shift();
    if (id === undefined) return false;
    const cell = this.director!.session.getVisibleWorld(id).cells.find(c => c.virtualNodeId === id);
    if (cell) {
      const tile = this.prepare(cell);
      if (this.mounted.get(tileKey(cell.tile)) !== tile) {
        this.retain(tile);
        upload?.(tile.group);
      }
    }
    return true;
  }

  /** One small step per frame during play. A whole tile, or its upload, would hold up the headset's picture. */
  stream(upload: (geometry: THREE.BufferGeometry) => void) {
    const geometry = this.uploads.shift();
    if (geometry) {
      upload(geometry);
      return true;
    }
    if (!this.building) {
      const id = this.pending.shift();
      if (id === undefined) return false;
      const cell = this.director!.session.getVisibleWorld(id).cells.find(c => c.virtualNodeId === id);
      if (!cell) return true;
      const { signature, ready, build } = this.design(cell);
      if (!ready) this.building = { signature, steps: build() };
      else if (this.spare.delete(signature)) this.retain(ready);
      return true;
    }
    const step = this.building.steps.next();
    if (step.done) {
      this.building = undefined;
      this.retain(step.value);
      step.value.group.traverse(o => { if (o instanceof THREE.Mesh) this.uploads.push(o.geometry); });
    }
    return true;
  }

  private configure(director: DungeonDirector, overrides?: DecorationOverrides) {
    if (director !== this.director) {
      this.clear();
      this.director = director;
      this.spanPlanner = new WallSpanPlanner(director.worldSeed, id => director.placements.gateAt(id) !== undefined || director.placements.wallAt(id) !== undefined);
    }
    this.overrides = overrides;
  }

  private retain(tile: PreparedTile) {
    this.spare.set(tile.signature, tile);
    if (this.spare.size > TileReconciler.capacity) {
      const oldest = this.spare.values().next().value!;
      this.spare.delete(oldest.signature);
      disposeOwnedGeometries(oldest.group);
    }
  }

  private prepare(cell: VisibleTileCell): PreparedTile {
    const { signature, ready, build } = this.design(cell);
    if (ready) {
      this.spare.delete(signature);
      return ready;
    }
    if (this.building?.signature !== signature) return finish(build());
    // The player was faster than `stream`.
    const { steps } = this.building;
    this.building = undefined;
    return finish(steps);
  }

  /** What the tile looks like now, and the finished tile if there already is one. */
  private design(cell: VisibleTileCell): { signature: string; ready?: PreparedTile; build: () => Generator<void, PreparedTile> } {
    const director = this.director!;
    const overrides = this.overrides;
    const ovTag = overrides?.showcaseKits ? 1 : 0;
    const id = cell.virtualNodeId!;
    const nodes = director.session.getNodes();
    const rooms = director.session.getRooms();
    const node = nodes[id]!;
    // Identify open faces transitioning between corridor <-> room or corridor <-> spur
    const doorwayArches: Cardinal[] = [];
    const doorwayMarks: Partial<Record<Cardinal, DoorwayMark>> = {};
    for (const nbrId of director.session.getNeighbors(id)) {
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

    const fixture = director.fixture?.fixtures(node);
    const landing = director.isLanding(id);
    const depthLift = director.isDepthLift(id);
    const returnLift = director.isReturnLift(id);
    const isLiftTile = landing || depthLift;
    const room = landing ? director.liftRoom : depthLift ? director.depthLiftRoom : undefined;
    const s = director.transform.tileSize;
    const deck = !isLiftTile ? undefined : room ? {
      span: 2*s, x: (cell.tile[0]-room.origin[0]-.5)*s, z: (room.origin[1]+.5-cell.tile[1])*s,
    } : {span:s, x:0, z:0};
    const brakeSpot = depthLift ? director.getDepthLiftBrakePlacement() : null;
    const brakeDir = brakeSpot && brakeSpot.nodeId === id ? brakeSpot.cardinal : null;
    const forcedDecoration = isLiftTile
      ? (() => {
          const wallKits = { ...liftLanding.wallKits };
          if (returnLift) {
            // Dress Floor 3's Final Vault with recessed votive alcoves on non-brake interior walls!
            for (const dir of ["N", "E", "S", "W"] as const) {
              if (cell.walls[dir] && dir !== brakeDir && hasInteriorBacking(director.fit.mask, cell.tile, dir)) {
                wallKits[dir] = "concave_niche";
              }
            }
          }
          if (brakeDir) wallKits[brakeDir] = "depth_lift_brake";
          return { ...liftLanding, floorDepth: director.depth, wallKits };
        })()
      : fixture?.decoration;
    const gate = director.placements.gateAt(id), puzzleWall = director.placements.wallAt(id);
    const wallSpans = isLiftTile || ((gate || puzzleWall) && !fixture) ? undefined : fixture ? fixture.spans : overrides?.showcaseKits
      ? undefined
      : this.spanPlanner!.getTileSpans(director.session, id, cell.walls);
    const topology = isLiftTile
      ? undefined
      : this.spanPlanner!.getTileTopology(director.session, id, cell.walls, wallSpans);
    const corners = computeTileCorners(director.session, id);
    const spanTag = wallSpans
      ? (["N", "E", "S", "W"] as const)
          .map((d) => {
            const sp = wallSpans[d];
            return sp ? `${d}:${sp.kitId}@${sp.index}/${sp.length}` : "";
          })
          .filter(Boolean)
          .join(",")
      : "";
    const topoTag = topology
      ? (["N", "E", "S", "W"] as const)
          .map((d) => {
            const c = topology.clearance[d];
            const e = topology.straightEdges[d];
            const v = topology.vistaSafe[d];
            return c ? `${d}:${c[0]}${e?.[0] ? "L" : ""}${e?.[1] ? "R" : ""}${v ? "V" : ""}` : "";
          })
          .filter(Boolean)
          .join(",")
      : "";

    const archTag = doorwayArches.map(d => d + (doorwayMarks[d] ?? "")).join(",");
    const gateTag = gate ? gate.stoneNode === id ? "s" : "g" + gate.side : "";
    const puzzleTag = puzzleWall ? puzzleWall.kit + puzzleWall.side : "";
    const liftTag = `${isLiftTile ? (returnLift ? "R" : "L") : ""}${brakeDir ?? ""}`;
    const sig = `d${director.depth}:${id}:${cell.walls.N ? 1 : 0}${cell.walls.E ? 1 : 0}${cell.walls.S ? 1 : 0}${cell.walls.W ? 1 : 0}:${archTag}:${liftTag}:${gateTag}${puzzleTag}:${spanTag}:${topoTag}:${tileCornersTag(corners)}:${ovTag}`;
    const current = this.mounted.get(tileKey(cell.tile));
    const ready = current?.signature === sig ? current : this.spare.get(sig);
    return { signature: sig, ready, build: () => this.assemble(cell, sig, {
      cell, deck,
      playArea: director.fit.mask,
      liveShelves: true,
      forcedDecoration,
      puzzleWall,
      pushStone: gate?.stoneNode === id && !gate.driven,
      gate: gate?.gateNode === id ? gate : undefined,
      floorDepth: director.depth,
      resolveLoreIndex: (tag, seed) => director.allocateLoreIndex(id, tag, seed),
      virtualCoord: node.virtualCoord,
      backboneIndex: node.backboneIndex,
      doorwayArches,
      doorwayMarks,
      wallSpans,
      backingClearance: topology?.clearance,
      straightEdges: topology?.straightEdges,
      vistaSafe: topology?.vistaSafe,
      corners,
    }) };
  }

  private *assemble(cell: VisibleTileCell, sig: string, input: TileBuildInput): Generator<void, PreparedTile> {
    const director = this.director!, id = cell.virtualNodeId!;
    const mechanisms: MechanismPart[] = [];
    const built = yield* buildTileInSteps({ ...input, addMechanism: part => mechanisms.push(part) },
      director.worldSeed, director.transform, this.mats, this.overrides);
    yield;
    // The planner only closes what can be opened. Should a tile ever come out without its opener, nobody may be stuck there.
    const gate = director.placements.gateAt(id);
    if (gate?.stoneNode === id && !mechanisms.some(part => part.opens === gateKey(id)) && !director.mechanismProgress.get(gateKey(id))) {
      console.error(`Nothing opens the gate behind tile ${id}, so it stays open.`);
      director.mechanismProgress.set(gateKey(id), 1);
    }
    prepareCasters(built.group);
    prepareDecals(built.group);
    yield;
    const yaw = director.transform.rotationYaw ?? 0;
    const center = gridToWorld(cell.tile, director.transform, 0);
    const tileCenterXZ = new THREE.Vector2(center.x, center.z);
    const tileYawQuat = new THREE.Quaternion().setFromAxisAngle(THREE.Object3D.DEFAULT_UP, yaw);
    const vistaPortals: WorldVistaPortal[] = built.vistaPortals.map((p, idx) => {
      const off = rotateLocalXZ(p.localPos[0], p.localPos[2], yaw);
      const localQuat = new THREE.Quaternion().setFromEuler(
        new THREE.Euler(p.localRot[0], p.localRot[1], p.localRot[2], "YXZ")
      );
      return {
        key: `${id}:${p.kind}:${idx}`,
        kind: p.kind,
        worldPos: new THREE.Vector3(center.x + off.x, p.localPos[1], center.z + off.z),
        worldQuat: tileYawQuat.clone().multiply(localQuat),
        tileCenterXZ: tileCenterXZ.clone(),
        width: p.width,
        height: p.height,
        isOuterPerimeter: p.isOuterPerimeter,
        motifSeed: p.motifSeed,
        gateKey: p.gateKey,
      };
    });
    return {
      suspension: built.suspension, mechanisms, signature: sig, virtualNodeId: id,
      group: built.group, mountAnchors: built.mountAnchors, vistaPortals,
      waterPos: built.waterPos, dripSite: built.dripSite,
      colliders: buildTileColliders(cell, director.transform, built.contacts),
      alcoves: buildTileAlcoves(cell, director.transform, built.contacts),
    };
  }

  private detach(key: string, tile: PreparedTile) {
    this.root.remove(tile.group);
    this.physics.removeTileColliders(key);
    this.mounted.delete(key);
    this.retain(tile);
  }

  sync(director: DungeonDirector, activeNodeId: number, overrides?: DecorationOverrides): void {
    this.configure(director, overrides);
    const desired = new Set<string>();
    for (const cell of director.getVisibleWorld(activeNodeId).cells) {
      if (!cell.isFloor || cell.virtualNodeId === null || cell.kind === null) continue;
      const key = tileKey(cell.tile);
      desired.add(key);
      const tile = this.prepare(cell);
      const existing = this.mounted.get(key);
      if (existing === tile) continue;
      if (existing) this.detach(key, existing);
      this.root.add(tile.group);
      this.physics.setTileColliders(key, tile.colliders);
      this.mounted.set(key, tile);
    }
    for (const [key, tile] of this.mounted) {
      if (!desired.has(key)) this.detach(key, tile);
    }
    this.mechanisms.length = 0;
    this.alcoves.length = 0;
    this.waterPositions.length = 0;
    this.dripSites.length = 0;
    this.vistaPortals.length = 0;
    for (const tile of this.mounted.values()) {
      this.mechanisms.push(...tile.mechanisms);
      this.alcoves.push(...tile.alcoves);
      this.vistaPortals.push(...tile.vistaPortals);
      if (tile.waterPos) this.waterPositions.push(tile.waterPos);
      if (tile.dripSite) this.dripSites.push(tile.dripSite);
    }
  }

  /** Toggle visibility of mounted lift-deck oak planks (used during smooth mid-dungeon lift departure & arrival). */
  setLiftDeckVisible(visible: boolean): void {
    this.root.traverse((obj) => {
      if (obj.userData.isLiftDeck) obj.visible = visible;
    });
  }

  clear(): void {
    this.root.position.set(0, 0, 0);
    this.mechanisms.length = 0;
    this.alcoves.length = 0;
    this.waterPositions.length = 0;
    this.dripSites.length = 0;
    this.vistaPortals.length = 0;
    for (const [key, entry] of this.mounted.entries()) {
      this.root.remove(entry.group);
      disposeOwnedGeometries(entry.group);
      this.physics.removeTileColliders(key);
    }
    this.mounted.clear();
    this.spanPlanner?.clear();
    this.spanPlanner = null;
    this.pending = [];
    this.building = undefined;
    this.uploads = [];
    this.director = undefined;
    for (const tile of this.spare.values()) disposeOwnedGeometries(tile.group);
    this.spare.clear();
  }
}
