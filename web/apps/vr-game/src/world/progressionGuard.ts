import * as THREE from "three";
import { tileEq, tileKey, type Tile, type VisibleTileCell } from "@vision-spaces/engine";
import { gridToWorld, gridBasisXZ, worldToContinuousGrid, worldToLocalXZ, worldToTile, type GridTransform } from "../core/types.js";
import type { TileAlcoveVolume } from "../physics/tileColliders.js";
import { THEME } from "../ui/theme.js";
import type { DungeonDirector } from "./dungeonDirector.js";

function insideAlcove(pos: THREE.Vector3, alcoves: readonly TileAlcoveVolume[], validNodes: ReadonlySet<number>, pad = 0.035): boolean {
  for (const a of alcoves) {
    if (!validNodes.has(a.nodeId)) continue;
    if (Math.abs(pos.y - a.center.y) > a.halfExtents.y + pad) continue;
    const { lx, lz } = worldToLocalXZ(pos.x, pos.z, a.center.x, a.center.z, a.rotationYaw);
    if (Math.abs(lx) <= a.halfExtents.x + pad && Math.abs(lz) <= a.halfExtents.z + pad) return true;
  }
  return false;
}

export interface GuardUpdateResult {
  readonly activeNodeChanged: boolean;
  readonly activeNodeId: number;
  readonly lanternOffPath: boolean;
  readonly headOutOfBounds: boolean;
  readonly returnMarkerActive: boolean;
  readonly blackoutAlpha: number;
}

/**
 * Distance-locked proximity head blackout thresholds (meters from nearest closed wall face):
 * - Starts soft darkening at HEAD_FADE_START (11 cm from wall)
 * - Hits 100% solid opaque black at HEAD_FADE_FULL (6 cm from wall) — strictly BEFORE the
 *   0.05 m camera near-plane can clip into stone or expose outside void / passthrough!
 */
export const HEAD_FADE_START = 0.11;
export const HEAD_FADE_FULL = 0.06;
// Switch activeNodeId cleanly just past the tile seam (0.53 * s from old center, 0.47 * s from new)
// so every mounting/unmounting tile outside V_box lies at >= 0.97 * s (> fogFar = 0.90 * s).
export const SEAM_HYSTERESIS = 0.47;
/**
 * How far (meters) outside the valid walkable floor boundary the player must move before the
 * Return-to-Play-Area beacon appears — preventing noisy triggers when casually leaning near a wall.
 */
export const RETURN_MARKER_OUTSIDE_THRESHOLD = 0.14;
/** Grace margin (meters) past a tile seam before an off-path lantern triggers the return marker. */
export const LANTERN_OFFPATH_GRACE_METERS = 0.08;

/**
 * Compute exact Euclidean distance (meters) from `worldPos` (XZ) to the nearest valid floor
 * tile footprint in `floorMap`. Returns `0` when strictly inside any valid floor tile.
 */
export function distanceOutsideValidFloor(
  worldPos: THREE.Vector3,
  tf: GridTransform,
  floorMap: ReadonlyMap<string, VisibleTileCell>
): number {
  const { fx, fy } = worldToContinuousGrid(worldPos, tf);
  let minSq = Infinity;
  for (const cell of floorMap.values()) {
    const [gx, gy] = cell.tile;
    const clampedX = Math.max(gx - 0.5, Math.min(gx + 0.5, fx));
    const clampedY = Math.max(gy - 0.5, Math.min(gy + 0.5, fy));
    const dx = fx - clampedX;
    const dy = fy - clampedY;
    const sq = dx * dx + dy * dy;
    if (sq < minSq) {
      minSq = sq;
      if (sq === 0) return 0;
    }
  }
  return Number.isFinite(minSq) ? Math.sqrt(minSq) * tf.tileSize : Infinity;
}

/**
 * Compute exact Euclidean distance (meters) from `worldPos` (XZ) to the nearest closed
 * mounted wall segment across all floor cells in `floorMap`.
 */
function distanceToMountedWalls(
  worldPos: THREE.Vector3,
  tf: GridTransform,
  floorMap: ReadonlyMap<string, VisibleTileCell>
): number {
  const { fx, fy } = worldToContinuousGrid(worldPos, tf);
  let minSq = Infinity;
  for (const cell of floorMap.values()) {
    const [gx, gy] = cell.tile;
    if (cell.walls.N) {
      const cx = Math.max(gx - 0.5, Math.min(gx + 0.5, fx));
      const dx = fx - cx;
      const dy = fy - (gy + 0.5);
      minSq = Math.min(minSq, dx * dx + dy * dy);
    }
    if (cell.walls.S) {
      const cx = Math.max(gx - 0.5, Math.min(gx + 0.5, fx));
      const dx = fx - cx;
      const dy = fy - (gy - 0.5);
      minSq = Math.min(minSq, dx * dx + dy * dy);
    }
    if (cell.walls.E) {
      const cy = Math.max(gy - 0.5, Math.min(gy + 0.5, fy));
      const dx = fx - (gx + 0.5);
      const dy = fy - cy;
      minSq = Math.min(minSq, dx * dx + dy * dy);
    }
    if (cell.walls.W) {
      const cy = Math.max(gy - 0.5, Math.min(gy + 0.5, fy));
      const dx = fx - (gx - 0.5);
      const dy = fy - cy;
      minSq = Math.min(minSq, dx * dx + dy * dy);
    }
  }
  return Number.isFinite(minSq) ? Math.sqrt(minSq) * tf.tileSize : Infinity;
}

/**
 * Returns `true` when the horizontal line of sight from `fromWorld` to `toWorld` crosses
 * any closed mounted wall face in `floorMap` (used to decide whether a thrown/placed lantern
 * is out of sight behind masonry, and to keep wall-walk anti-peek blackout airtight).
 */
export function isOccludedByMountedWall(
  fromWorld: THREE.Vector3,
  toWorld: THREE.Vector3,
  tf: GridTransform,
  floorMap: ReadonlyMap<string, VisibleTileCell>,
  segmentPad = 0
): boolean {
  const from = worldToContinuousGrid(fromWorld, tf);
  const to = worldToContinuousGrid(toWorld, tf);
  return isGridSegmentOccluded(from.fx, from.fy, to.fx, to.fy, floorMap, segmentPad);
}

function isGridSegmentOccluded(
  hx: number,
  hy: number,
  lx: number,
  ly: number,
  floorMap: ReadonlyMap<string, VisibleTileCell>,
  segmentPad = 0
): boolean {
  const half = 0.5 + segmentPad;
  for (const cell of floorMap.values()) {
    const [gx, gy] = cell.tile;
    if (cell.walls.E) {
      const wx = gx + 0.5;
      const a = hx - wx;
      const b = lx - wx;
      if (a * b < 0) {
        const iy = hy + (a / (a - b)) * (ly - hy);
        if (iy >= gy - half && iy <= gy + half) return true;
      }
    }
    if (cell.walls.W) {
      const wx = gx - 0.5;
      const a = hx - wx;
      const b = lx - wx;
      if (a * b < 0) {
        const iy = hy + (a / (a - b)) * (ly - hy);
        if (iy >= gy - half && iy <= gy + half) return true;
      }
    }
    if (cell.walls.N) {
      const wy = gy + 0.5;
      const a = hy - wy;
      const b = ly - wy;
      if (a * b < 0) {
        const ix = hx + (a / (a - b)) * (lx - hx);
        if (ix >= gx - half && ix <= gx + half) return true;
      }
    }
    if (cell.walls.S) {
      const wy = gy - 0.5;
      const a = hy - wy;
      const b = ly - wy;
      if (a * b < 0) {
        const ix = hx + (a / (a - b)) * (lx - hx);
        if (ix >= gx - half && ix <= gx + half) return true;
      }
    }
  }
  return false;
}

/**
 * Enforces the core VR spatial invariants:
 * 1. Lantern-driven progression: `activeNodeId` follows the physical lantern across any unblocked
 *    neighbor (or 2-step open corner/room diagonal inside `V_box`), whether carried or thrown,
 *    so world generation, colliders, lighting, and horizontal fog stay unified on the lantern.
 * 2. Distance-locked head-near-wall comfort blackout (11 cm -> 6 cm = 100% black BEFORE clipping),
 *    with full out-of-bounds blackout when carrying through a closed wall, while allowing clear
 *    darkness viewing down an open corridor toward a thrown or extended lantern.
 * 3. Diegetic Return Marker: appears only when the lantern is off-path, when carrying the lantern
 *    outside valid play space, or when a thrown/placed lantern is out of sight behind a closed wall.
 */
export class ProgressionGuard {
  readonly beaconGroup = new THREE.Group();
  readonly blackoutSphere: THREE.Mesh;

  private readonly beaconRing: THREE.Mesh;
  private readonly lanternBeaconHalo: THREE.Mesh;
  private readonly beaconBeam: THREE.Mesh;
  private readonly tetherLine: THREE.Line;
  private readonly blackoutMat: THREE.MeshBasicMaterial;
  private activeNodeId = 0;
  private blackoutAlpha = 0;
  private pulseTime = 0;

  /** Most recent valid tile (and lantern height) while cleanly inside the play area. */
  private lastValidReturnTile: Tile | null = null;
  private lastValidLanternY = 1.05;
  /** Latched rock-solid tile-center return point frozen the moment the player leaves valid space. */
  private fixedReturnAnchor: THREE.Vector3 | null = null;

  constructor() {
    // Diegetic fixed return-point floor seal (fog:false + depthTest:false so it shines through blackout)
    const ringGeo = new THREE.RingGeometry(0.15, 0.20, 28);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: THEME.hex.amberWarm,
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
      fog: false,
      depthTest: false,
      depthWrite: false,
    });
    this.beaconRing = new THREE.Mesh(ringGeo, ringMat);
    this.beaconRing.position.y = 0.025;
    this.beaconRing.renderOrder = 1002;
    this.beaconGroup.add(this.beaconRing);

    // Lantern-height glowing return halo sitting at the exact latched exit point
    const haloGeo = new THREE.TorusGeometry(0.105, 0.011, 10, 24);
    haloGeo.rotateX(Math.PI / 2);
    const haloMat = new THREE.MeshBasicMaterial({
      color: THEME.hex.amberGlow,
      transparent: true,
      opacity: 0.95,
      fog: false,
      depthTest: false,
      depthWrite: false,
    });
    this.lanternBeaconHalo = new THREE.Mesh(haloGeo, haloMat);
    this.lanternBeaconHalo.position.y = 1.05;
    this.lanternBeaconHalo.renderOrder = 1003;
    this.beaconGroup.add(this.lanternBeaconHalo);

    // Subtle translucent golden vertical shaft marking the latched return point
    const beamGeo = new THREE.CylinderGeometry(0.11, 0.16, 1.65, 16, 1, true);
    const beamMat = new THREE.MeshBasicMaterial({
      color: THEME.hex.amberWarm,
      transparent: true,
      opacity: 0.20,
      side: THREE.DoubleSide,
      fog: false,
      depthWrite: false,
      depthTest: false,
    });
    this.beaconBeam = new THREE.Mesh(beamGeo, beamMat);
    this.beaconBeam.position.y = 0.825;
    this.beaconBeam.renderOrder = 1001;
    this.beaconGroup.add(this.beaconBeam);

    // Golden tether from the player's physical lantern/hand straight back to the fixed return point
    const lineGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(),
      new THREE.Vector3(0, 1.05, 0),
    ]);
    const lineMat = new THREE.LineBasicMaterial({
      color: THEME.hex.brassBright,
      transparent: true,
      opacity: 0.92,
      fog: false,
      depthTest: false,
      depthWrite: false,
    });
    this.tetherLine = new THREE.Line(lineGeo, lineMat);
    this.tetherLine.renderOrder = 1003;
    this.beaconGroup.add(this.tetherLine);
    this.beaconGroup.visible = false;

    // Camera-attached full-FOV blackout sphere (fog:false, works identically in WebXR stereo & Emulator)
    const sphereGeo = new THREE.SphereGeometry(0.28, 16, 12);
    this.blackoutMat = new THREE.MeshBasicMaterial({
      color: 0x000000,
      side: THREE.BackSide,
      transparent: true,
      opacity: 0.0,
      fog: false,
      depthTest: false,
      depthWrite: false,
    });
    this.blackoutSphere = new THREE.Mesh(sphereGeo, this.blackoutMat);
    this.blackoutSphere.renderOrder = 1000;
    this.blackoutSphere.visible = false;
  }

  reset(startNodeId: number, tileSize: number): void {
    this.activeNodeId = startNodeId;
    this.blackoutAlpha = 0;
    this.blackoutMat.opacity = 0;
    this.blackoutSphere.visible = false;
    this.beaconGroup.visible = false;
    this.fixedReturnAnchor = null;
    this.lastValidReturnTile = null;
    this.lastValidLanternY = 1.05;

    const scale = tileSize / 0.5;
    this.beaconRing.scale.set(scale, 1, scale);
    this.beaconBeam.scale.set(scale, 1, scale);
  }

  getActiveNodeId(): number {
    return this.activeNodeId;
  }

  /** Returns the currently latched fixed return point (or null when inside valid play space). */
  getFixedReturnAnchor(): THREE.Vector3 | null {
    return this.fixedReturnAnchor ? this.fixedReturnAnchor.clone() : null;
  }

  update(
    director: DungeonDirector,
    headWorldPos: THREE.Vector3,
    lanternWorldPos: THREE.Vector3,
    dt: number,
    lanternHandWorldPos?: THREE.Vector3 | null,
    carried = true,
    alcoves: readonly TileAlcoveVolume[] = [],
    allowAdvance = true
  ): GuardUpdateResult {
    const tf = director.transform;
    const nodes = director.session.getNodes();
    const curNode = nodes[this.activeNodeId]!;
    let activeNodeChanged = false;
    let lanternOffPath = false;

    // --- 1. Lantern-Driven Progression (carried or thrown, including 2-step open corners/room diagonals) ---
    const curVis = director.getVisibleWorld(this.activeNodeId);

    const lanternSample = worldToTile(lanternWorldPos, tf);
    if (!lanternSample) {
      lanternOffPath = true;
    } else if (!tileEq(lanternSample.tile, curNode.tile)) {
      const nbrs = director.session.getNeighbors(this.activeNodeId);
      let matchingNbr = nbrs.find(
        (nid) =>
          tileEq(nodes[nid]!.tile, lanternSample.tile) &&
          !director.isEdgeBlocked(this.activeNodeId, nid)
      );
      let skippedMidNbr: number | undefined;

      // Also accept a 2-step unblocked path inside curVis (diagonal move in a rigid room or a
      // fast thrown lantern cutting a tight 90-degree corridor corner in a single frame).
      if (matchingNbr === undefined) {
        const targetKey = tileKey(lanternSample.tile);
        const targetCell = curVis.cells.find(
          (c) => c.isFloor && c.virtualNodeId !== null && tileKey(c.tile) === targetKey
        );
        if (targetCell && targetCell.virtualNodeId !== null) {
          const targetId = targetCell.virtualNodeId;
          const midNbr = nbrs.find(
            (midId) =>
              !director.isEdgeBlocked(this.activeNodeId, midId) &&
              director.session.getNeighbors(midId).includes(targetId) &&
              !director.isEdgeBlocked(midId, targetId)
          );
          if (midNbr !== undefined) {
            matchingNbr = targetId;
            skippedMidNbr = midNbr;
          }
        }
      }

      if (matchingNbr !== undefined) {
        if (
          Math.abs(lanternSample.localOffsetX) < SEAM_HYSTERESIS &&
          Math.abs(lanternSample.localOffsetY) < SEAM_HYSTERESIS
        ) {
          if (allowAdvance) {
            if (skippedMidNbr !== undefined) director.markVisited(skippedMidNbr);
            this.activeNodeId = matchingNbr;
            director.markVisited(this.activeNodeId);
            director.ensureFrontierAhead(this.activeNodeId);
            activeNodeChanged = true;
          }
        }
      } else {
        // Only flag lanternOffPath once clearly past a small seam grace margin (not a 1 cm graze)
        const graceNorm = Math.min(0.32, LANTERN_OFFPATH_GRACE_METERS / tf.tileSize);
        const pastGrace =
          Math.abs(lanternSample.localOffsetX) < 0.5 - graceNorm ||
          Math.abs(lanternSample.localOffsetY) < 0.5 - graceNorm;
        if (pastGrace) {
          lanternOffPath = true;
        }
      }
    }

    // --- 2. Build Mounted & Reachable Floor Maps + Wall-Occlusion Sight Check ---
    const vis = activeNodeChanged ? director.getVisibleWorld(this.activeNodeId) : curVis;
    const floorMap = new Map<string, VisibleTileCell>();
    for (const c of vis.cells) {
      if (c.isFloor) floorMap.set(tileKey(c.tile), c);
    }

    // Build reachable floor map inside V_box via BFS from activeNodeId over unblocked edges
    // so walking straight through a closed wall into a disconnected parallel corridor inside V_box
    // is still accurately measured as leaving the valid play area.
    const reachableFloorMap = new Map<string, VisibleTileCell>();
    const nodeToCell = new Map<number, VisibleTileCell>();
    for (const c of floorMap.values()) {
      if (c.virtualNodeId !== null) nodeToCell.set(c.virtualNodeId, c);
    }
    const startCell = nodeToCell.get(this.activeNodeId);
    if (startCell) {
      const queue: number[] = [this.activeNodeId];
      const visitedIds = new Set<number>([this.activeNodeId]);
      reachableFloorMap.set(tileKey(startCell.tile), startCell);
      while (queue.length > 0) {
        const uid = queue.shift()!;
        for (const nid of director.session.getNeighbors(uid)) {
          if (visitedIds.has(nid) || director.isEdgeBlocked(uid, nid)) continue;
          const nCell = nodeToCell.get(nid);
          if (!nCell) continue;
          visitedIds.add(nid);
          reachableFloorMap.set(tileKey(nCell.tile), nCell);
          queue.push(nid);
        }
      }
    }
    const validFloor = reachableFloorMap.size > 0 ? reachableFloorMap : floorMap;
    const validNodeIds = new Set<number>();
    for (const c of validFloor.values()) {
      if (c.virtualNodeId !== null) validNodeIds.add(c.virtualNodeId);
    }

    const headOutsideDist = distanceOutsideValidFloor(headWorldPos, tf, validFloor);
    const lanternInAlcove = alcoves.length > 0 && insideAlcove(lanternWorldPos, alcoves, validNodeIds);
    if (lanternInAlcove) lanternOffPath = false;
    const lanternOutsideDist = lanternInAlcove ? 0 : distanceOutsideValidFloor(lanternWorldPos, tf, validFloor);
    const handPos = lanternHandWorldPos ?? lanternWorldPos;
    const handInAlcove = alcoves.length > 0 && insideAlcove(handPos, alcoves, validNodeIds, 0.08);
    const handOutsideDist = handInAlcove ? 0 : distanceOutsideValidFloor(handPos, tf, validFloor);

    // Check whether a closed mounted wall blocks horizontal line of sight between head and lantern.
    // When the lantern rests inside a wall alcove, clamp its sight test point just inside its host
    // tile so looking into the alcove from the corridor stays unoccluded while looking from behind
    // the alcove's closed wall still counts as occluded.
    const headGrid = worldToContinuousGrid(headWorldPos, tf);
    const lanternGrid = worldToContinuousGrid(lanternWorldPos, tf);
    let sightLx = lanternGrid.fx;
    let sightLy = lanternGrid.fy;
    if (lanternInAlcove) {
      const [agx, agy] = nodes[this.activeNodeId]!.tile;
      sightLx = Math.max(agx - 0.48, Math.min(agx + 0.48, sightLx));
      sightLy = Math.max(agy - 0.48, Math.min(agy + 0.48, sightLy));
    }
    const sightPad = this.fixedReturnAnchor !== null ? 0.015 : 0;
    const lanternOccluded = isGridSegmentOccluded(
      headGrid.fx,
      headGrid.fy,
      sightLx,
      sightLy,
      floorMap,
      sightPad
    );

    // --- 3. Distance-Locked Head-Near-Wall & Out-of-Bounds Comfort Blackout ---
    let minClearanceMeters = Infinity;
    const headSample = worldToTile(headWorldPos, tf);
    const headCell = headSample ? floorMap.get(tileKey(headSample.tile)) : undefined;
    if (headSample && headCell) {
      const s = tf.tileSize;
      const ox = headSample.localOffsetX;
      const oy = headSample.localOffsetY;

      if (headCell.walls.E) minClearanceMeters = Math.min(minClearanceMeters, (0.5 - ox) * s);
      if (headCell.walls.W) minClearanceMeters = Math.min(minClearanceMeters, (0.5 + ox) * s);
      if (headCell.walls.N) minClearanceMeters = Math.min(minClearanceMeters, (0.5 - oy) * s);
      if (headCell.walls.S) minClearanceMeters = Math.min(minClearanceMeters, (0.5 + oy) * s);

      const [gx, gy] = headSample.tile;
      const corners: readonly [number, number][] = [
        [1, 1],
        [1, -1],
        [-1, 1],
        [-1, -1],
      ];
      for (const [dx, dy] of corners) {
        if (!floorMap.has(`${gx + dx},${gy + dy}`)) {
          const distCorner = Math.hypot((dx * 0.5 - ox) * s, (dy * 0.5 - oy) * s);
          minClearanceMeters = Math.min(minClearanceMeters, distCorner);
        }
      }
    } else if (carried && (lanternOccluded || headOutsideDist >= tf.tileSize)) {
      // Carrying the lantern while sticking the head past a closed wall (or far out of bounds)
      // triggers immediate 100% comfort blackout (preserving anti-wall-peek protection).
      minClearanceMeters = 0;
    } else {
      // Head is in unmounted darkness behind a thrown/extended lantern: allow clear viewing
      // down open darkness while still fading out if the head sits right inside a mounted wall.
      minClearanceMeters = distanceToMountedWalls(headWorldPos, tf, floorMap);
    }

    const headOutOfBounds = minClearanceMeters <= HEAD_FADE_FULL;
    const proximityAlpha =
      minClearanceMeters >= HEAD_FADE_START
        ? 0.0
        : minClearanceMeters <= HEAD_FADE_FULL
          ? 1.0
          : (HEAD_FADE_START - minClearanceMeters) / (HEAD_FADE_START - HEAD_FADE_FULL);

    if (proximityAlpha >= this.blackoutAlpha) {
      this.blackoutAlpha = proximityAlpha;
    } else {
      this.blackoutAlpha += (proximityAlpha - this.blackoutAlpha) * Math.min(1, dt * 10.0);
      if (this.blackoutAlpha < 0.005) this.blackoutAlpha = 0;
    }

    this.blackoutMat.opacity = this.blackoutAlpha;
    this.blackoutSphere.visible = this.blackoutAlpha > 0.01;
    this.blackoutSphere.position.copy(headWorldPos);

    // --- 4. Return Marker (only on off-path lantern, carried out-of-bounds, or out-of-sight lantern) ---
    if (this.fixedReturnAnchor === null) {
      const refSample = worldToTile(lanternWorldPos, tf);
      const refCell = refSample ? validFloor.get(tileKey(refSample.tile)) : undefined;
      if (refCell && !lanternOffPath) {
        this.lastValidReturnTile = refCell.tile;
        this.lastValidLanternY = Math.max(0.85, Math.min(1.25, lanternWorldPos.y));
      } else if (headSample) {
        const hCell = validFloor.get(tileKey(headSample.tile));
        if (hCell) {
          this.lastValidReturnTile = hCell.tile;
          this.lastValidLanternY = Math.max(0.85, Math.min(1.25, lanternWorldPos.y));
        }
      }
    }

    const lanternNeedsReturn =
      lanternOutsideDist >= RETURN_MARKER_OUTSIDE_THRESHOLD ||
      (lanternOffPath && (lanternOutsideDist >= LANTERN_OFFPATH_GRACE_METERS || lanternSample !== null));

    const carriedHeadOut =
      carried &&
      headOutsideDist >= RETURN_MARKER_OUTSIDE_THRESHOLD &&
      (lanternOccluded || headOutsideDist >= tf.tileSize);

    // Immersion-first: when the lantern is uncarried (thrown or set down), only show the guide
    // if the player is outside validFloor AND a closed wall hides the lantern from view.
    const uncarriedLanternHidden =
      !carried &&
      !lanternNeedsReturn &&
      headOutsideDist >= RETURN_MARKER_OUTSIDE_THRESHOLD &&
      lanternOccluded;

    const genuinelyLeftPlayArea = lanternNeedsReturn || carriedHeadOut || uncarriedLanternHidden;

    const cleanlyBackInside =
      lanternOutsideDist <= 0.04 &&
      !lanternOffPath &&
      (carried
        ? headOutsideDist <= 0.04 && handOutsideDist <= 0.09
        : headOutsideDist <= 0.04 || !lanternOccluded);

    if (uncarriedLanternHidden) {
      // Track the lantern's live active tile so a still-rolling hidden lantern never leaves a stale anchor.
      const activeTile = nodes[this.activeNodeId]!.tile;
      const guideY = Math.max(0.65, Math.min(1.25, lanternWorldPos.y));
      this.fixedReturnAnchor = gridToWorld(activeTile, tf, guideY);
    } else if (this.fixedReturnAnchor === null && genuinelyLeftPlayArea) {
      const returnTile = this.lastValidReturnTile ?? nodes[this.activeNodeId]!.tile;
      this.fixedReturnAnchor = gridToWorld(returnTile, tf, this.lastValidLanternY);
    } else if (this.fixedReturnAnchor !== null && cleanlyBackInside) {
      this.fixedReturnAnchor = null;
    }

    const returnMarkerActive = this.fixedReturnAnchor !== null;
    this.beaconGroup.visible = returnMarkerActive;
    if (this.fixedReturnAnchor) {
      this.pulseTime += dt;
      const anchor = this.fixedReturnAnchor;
      const pulse = 1.0 + 0.08 * Math.sin(this.pulseTime * 4.6);
      const baseScale = tf.tileSize / 0.5;

      this.beaconRing.position.set(anchor.x, 0.025, anchor.z);
      this.beaconRing.scale.set(baseScale * pulse, 1, baseScale * pulse);

      this.lanternBeaconHalo.position.set(anchor.x, anchor.y, anchor.z);
      this.lanternBeaconHalo.scale.set(pulse, pulse, pulse);

      this.beaconBeam.position.set(anchor.x, 0.825, anchor.z);

      // Tether connects from the player's lantern hand (or chest when locating an out-of-sight
      // uncarried lantern) back to the glowing return seal.
      const tetherStartX = uncarriedLanternHidden ? headWorldPos.x : handPos.x;
      const tetherStartY = uncarriedLanternHidden ? Math.max(0.6, headWorldPos.y - 0.42) : handPos.y;
      const tetherStartZ = uncarriedLanternHidden ? headWorldPos.z : handPos.z;
      const posAttr = this.tetherLine.geometry.getAttribute("position") as THREE.BufferAttribute;
      posAttr.setXYZ(0, anchor.x, anchor.y, anchor.z);
      posAttr.setXYZ(1, tetherStartX, tetherStartY, tetherStartZ);
      posAttr.needsUpdate = true;
    }

    return {
      activeNodeChanged,
      activeNodeId: this.activeNodeId,
      lanternOffPath,
      headOutOfBounds,
      returnMarkerActive,
      blackoutAlpha: this.blackoutAlpha,
    };
  }
}

/**
 * Axis-separated wall-sliding helper for Desktop Emulator WASD testing:
 * keeps the emulated tester smoothly gliding along rotated corridor walls unless Alt is held.
 */
export function slideDesktopPosition(
  director: DungeonDirector,
  activeNodeId: number,
  fromX: number,
  fromZ: number,
  toX: number,
  toZ: number,
  wallMargin = 0.12
): { x: number; z: number } {
  const tf = director.transform;
  const vis = director.getVisibleWorld(activeNodeId);
  const floorMap = new Map<string, VisibleTileCell>();
  for (const c of vis.cells) {
    if (c.isFloor) floorMap.set(tileKey(c.tile), c);
  }
  const marginNorm = Math.min(0.42, wallMargin / tf.tileSize);
  const limit = 0.5 - marginNorm;

  const isBlockedToward = (cell: VisibleTileCell, dx: number, dy: number): boolean => {
    if (cell.virtualNodeId === null) return true;
    const nbrCell = floorMap.get(`${cell.tile[0] + dx},${cell.tile[1] + dy}`);
    if (!nbrCell || nbrCell.virtualNodeId === null) return true;
    return director.isEdgeBlocked(cell.virtualNodeId, nbrCell.virtualNodeId);
  };

  const fromSample = worldToTile(new THREE.Vector3(fromX, 0, fromZ), tf);
  const fromCell = fromSample ? floorMap.get(tileKey(fromSample.tile)) : undefined;

  const isInsideWalkable = (wx: number, wz: number): boolean => {
    const sample = worldToTile(new THREE.Vector3(wx, 0, wz), tf);
    if (!sample) return false;
    const cell = floorMap.get(tileKey(sample.tile));
    if (!cell) return false;
    if (
      fromCell &&
      fromCell.virtualNodeId !== null &&
      cell.virtualNodeId !== null &&
      fromCell.virtualNodeId !== cell.virtualNodeId &&
      director.isEdgeBlocked(fromCell.virtualNodeId, cell.virtualNodeId)
    ) {
      return false;
    }
    if ((cell.walls.E || isBlockedToward(cell, 1, 0)) && sample.localOffsetX > limit) return false;
    if ((cell.walls.W || isBlockedToward(cell, -1, 0)) && sample.localOffsetX < -limit) return false;
    if ((cell.walls.N || isBlockedToward(cell, 0, 1)) && sample.localOffsetY > limit) return false;
    if ((cell.walls.S || isBlockedToward(cell, 0, -1)) && sample.localOffsetY < -limit) return false;
    return true;
  };

  if (isInsideWalkable(toX, toZ)) return { x: toX, z: toZ };

  // If the desktop tester was left outside the mounted floor (e.g. after throwing/dropping
  // the lantern far ahead), allow WASD steps that move closer to the mounted walkable floor.
  const outsideFrom = !fromCell
    ? distanceOutsideValidFloor(new THREE.Vector3(fromX, 0, fromZ), tf, floorMap)
    : 0;
  const canStep = (wx: number, wz: number, curOutside: number): boolean =>
    isInsideWalkable(wx, wz) ||
    (curOutside > 0 && distanceOutsideValidFloor(new THREE.Vector3(wx, 0, wz), tf, floorMap) < curOutside - 1e-4);

  if (outsideFrom > 0 && canStep(toX, toZ, outsideFrom)) {
    return { x: toX, z: toZ };
  }

  const { east, north } = gridBasisXZ(tf);
  const dx = toX - fromX;
  const dz = toZ - fromZ;
  const projE = dx * east.x + dz * east.z;
  const projN = dx * north.x + dz * north.z;

  let x = fromX;
  let z = fromZ;
  let curOut = outsideFrom;
  const stepEX = x + east.x * projE;
  const stepEZ = z + east.z * projE;
  if (canStep(stepEX, stepEZ, curOut)) {
    x = stepEX;
    z = stepEZ;
    curOut = curOut > 0 ? distanceOutsideValidFloor(new THREE.Vector3(x, 0, z), tf, floorMap) : 0;
  }
  const stepNX = x + north.x * projN;
  const stepNZ = z + north.z * projN;
  if (canStep(stepNX, stepNZ, curOut)) {
    x = stepNX;
    z = stepNZ;
  }
  return { x, z };
}
