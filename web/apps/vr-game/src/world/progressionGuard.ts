import * as THREE from "three";
import { tileEq, tileKey, type VisibleTileCell } from "@vision-spaces/engine";
import { gridToWorld, gridBasisXZ, worldToContinuousGrid, worldToTile, type GridTransform } from "../core/types.js";
import { THEME } from "../ui/theme.js";
import type { DungeonDirector } from "./dungeonDirector.js";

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
 * Clamp a world XZ position safely inside a valid floor tile (with wall margin) so the latched
 * return beacon always rests cleanly in open walkable space near where the player exited.
 */
function clampInsideTile(
  worldPos: THREE.Vector3,
  cell: VisibleTileCell,
  tf: GridTransform,
  wallMargin = 0.09
): THREE.Vector3 {
  const { fx, fy } = worldToContinuousGrid(worldPos, tf);
  const [gx, gy] = cell.tile;
  const marginNorm = Math.min(0.38, wallMargin / tf.tileSize);
  const minX = gx - (cell.walls.W ? 0.5 - marginNorm : 0.48);
  const maxX = gx + (cell.walls.E ? 0.5 - marginNorm : 0.48);
  const minY = gy - (cell.walls.S ? 0.5 - marginNorm : 0.48);
  const maxY = gy + (cell.walls.N ? 0.5 - marginNorm : 0.48);
  const cx = Math.max(minX, Math.min(maxX, fx));
  const cy = Math.max(minY, Math.min(maxY, fy));
  const tileCenter = gridToWorld(cell.tile, tf, 0);
  const { east, north } = gridBasisXZ(tf);
  const offE = (cx - gx) * tf.tileSize;
  const offN = (cy - gy) * tf.tileSize;
  return new THREE.Vector3(
    tileCenter.x + east.x * offE + north.x * offN,
    Math.max(0.85, Math.min(1.25, worldPos.y)),
    tileCenter.z + east.z * offE + north.z * offN
  );
}

/**
 * Enforces the two core VR spatial invariants:
 * 1. Linear lantern progression: `activeNodeId` advances ONLY when the left-hand lantern
 *    steps cleanly into a direct unblocked neighbor of `activeNodeId` (or open same-room tile).
 * 2. Distance-locked head-near-wall comfort blackout (11 cm -> 6 cm = 100% black BEFORE clipping),
 *    kept calm & uncluttered on casual wall leans.
 * 3. Fixed-anchor lantern Return Marker: activates ONLY once the player genuinely steps outside
 *    the valid play area (> 14 cm outside valid floor) or moves the lantern off-path past grace,
 *    latching fixed at the exact spot where they exited valid space and tethering cleanly from
 *    their physical lantern/left-hand back to that fixed return point.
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

  /** Continuously updated valid position (at lantern height) while cleanly inside the play area. */
  private lastValidExitPos = new THREE.Vector3(0, 1.05, 0);
  private hasLastValidPos = false;
  /** Latched rock-solid exit point frozen the moment the player leaves valid space. */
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
    this.hasLastValidPos = false;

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
    lanternHandWorldPos?: THREE.Vector3 | null
  ): GuardUpdateResult {
    const tf = director.transform;
    const nodes = director.session.getNodes();
    const curNode = nodes[this.activeNodeId]!;
    let activeNodeChanged = false;
    let lanternOffPath = false;

    // --- 1. Linear Lantern Progression Check (including diagonal moves inside rigid rooms) ---
    const curVis = director.getVisibleWorld(this.activeNodeId);
    const headSampleInitial = worldToTile(headWorldPos, tf);
    const headTileKeyInitial = headSampleInitial ? tileKey(headSampleInitial.tile) : null;
    const headInCurFloor =
      headTileKeyInitial !== null &&
      curVis.cells.some((c) => c.isFloor && tileKey(c.tile) === headTileKeyInitial);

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

      if (matchingNbr === undefined && curNode.roomId !== null) {
        const targetKey = tileKey(lanternSample.tile);
        const roomCell = curVis.cells.find(
          (c) =>
            c.isFloor &&
            c.virtualNodeId !== null &&
            c.roomId === curNode.roomId &&
            tileKey(c.tile) === targetKey
        );
        if (roomCell && roomCell.virtualNodeId !== null) {
          const targetId = roomCell.virtualNodeId;
          const hasUnblockedRoomCorner = nbrs.some(
            (midId) =>
              nodes[midId]!.roomId === curNode.roomId &&
              !director.isEdgeBlocked(this.activeNodeId, midId) &&
              director.session.getNeighbors(midId).includes(targetId) &&
              !director.isEdgeBlocked(midId, targetId)
          );
          if (hasUnblockedRoomCorner) {
            matchingNbr = targetId;
          }
        }
      }

      if (matchingNbr !== undefined) {
        if (
          Math.abs(lanternSample.localOffsetX) < SEAM_HYSTERESIS &&
          Math.abs(lanternSample.localOffsetY) < SEAM_HYSTERESIS
        ) {
          const nextVis = director.getVisibleWorld(matchingNbr);
          const headInNextFloor =
            headTileKeyInitial !== null &&
            nextVis.cells.some((c) => c.isFloor && tileKey(c.tile) === headTileKeyInitial);

          if (!headInCurFloor || headInNextFloor) {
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

    // --- 2. Distance-Locked Head-Near-Wall & Out-of-Bounds Comfort Blackout ---
    const vis = activeNodeChanged ? director.getVisibleWorld(this.activeNodeId) : curVis;
    const floorMap = new Map<string, VisibleTileCell>();
    for (const c of vis.cells) {
      if (c.isFloor) floorMap.set(tileKey(c.tile), c);
    }

    let minClearanceMeters = 0;
    const headSample = worldToTile(headWorldPos, tf);
    if (headSample) {
      const cell = floorMap.get(tileKey(headSample.tile));
      if (cell) {
        minClearanceMeters = Infinity;
        const s = tf.tileSize;
        const ox = headSample.localOffsetX;
        const oy = headSample.localOffsetY;

        if (cell.walls.E) minClearanceMeters = Math.min(minClearanceMeters, (0.5 - ox) * s);
        if (cell.walls.W) minClearanceMeters = Math.min(minClearanceMeters, (0.5 + ox) * s);
        if (cell.walls.N) minClearanceMeters = Math.min(minClearanceMeters, (0.5 - oy) * s);
        if (cell.walls.S) minClearanceMeters = Math.min(minClearanceMeters, (0.5 + oy) * s);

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
      }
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

    // --- 3. Fixed-Anchor Lantern Return Marker (never triggered on casual wall leans!) ---
    const headOutsideDist = distanceOutsideValidFloor(headWorldPos, tf, validFloor);
    const lanternOutsideDist = distanceOutsideValidFloor(lanternWorldPos, tf, validFloor);
    const handPos = lanternHandWorldPos ?? lanternWorldPos;
    const handOutsideDist = distanceOutsideValidFloor(handPos, tf, validFloor);

    // Track the most recent valid lantern position inside open walkable floor so we can freeze it
    // the instant the player actually steps outside the play area.
    if (this.fixedReturnAnchor === null) {
      const refSample = worldToTile(lanternWorldPos, tf);
      const refCell = refSample ? validFloor.get(tileKey(refSample.tile)) : undefined;
      if (refCell && !lanternOffPath) {
        this.lastValidExitPos.copy(clampInsideTile(lanternWorldPos, refCell, tf));
        this.hasLastValidPos = true;
      } else if (headSample) {
        const headCell = validFloor.get(tileKey(headSample.tile));
        if (headCell) {
          this.lastValidExitPos.copy(
            clampInsideTile(
              new THREE.Vector3(headWorldPos.x, Math.max(0.95, lanternWorldPos.y), headWorldPos.z),
              headCell,
              tf
            )
          );
          this.hasLastValidPos = true;
        }
      }
    }

    // Trigger ONLY when genuinely outside the valid play area (past threshold) or off-path lantern;
    // keep hysteresis so returning cleanly inside the valid floor releases the latched anchor.
    const genuinelyLeftPlayArea =
      headOutsideDist >= RETURN_MARKER_OUTSIDE_THRESHOLD ||
      lanternOutsideDist >= RETURN_MARKER_OUTSIDE_THRESHOLD ||
      (lanternOffPath && (lanternOutsideDist >= LANTERN_OFFPATH_GRACE_METERS || lanternSample !== null));

    const cleanlyBackInside =
      headOutsideDist <= 0.04 &&
      lanternOutsideDist <= 0.04 &&
      handOutsideDist <= 0.09 &&
      !lanternOffPath;

    if (this.fixedReturnAnchor === null && genuinelyLeftPlayArea) {
      if (this.hasLastValidPos) {
        this.fixedReturnAnchor = this.lastValidExitPos.clone();
      } else {
        const fallback = gridToWorld(nodes[this.activeNodeId]!.tile, tf, 1.05);
        this.fixedReturnAnchor = fallback;
      }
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

      // Tether connects the player's physical lantern hand back to the fixed exit point
      const posAttr = this.tetherLine.geometry.getAttribute("position") as THREE.BufferAttribute;
      posAttr.setXYZ(0, anchor.x, anchor.y, anchor.z);
      posAttr.setXYZ(1, handPos.x, handPos.y, handPos.z);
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

  const { east, north } = gridBasisXZ(tf);
  const dx = toX - fromX;
  const dz = toZ - fromZ;
  const projE = dx * east.x + dz * east.z;
  const projN = dx * north.x + dz * north.z;

  let x = fromX;
  let z = fromZ;
  const stepEX = x + east.x * projE;
  const stepEZ = z + east.z * projE;
  if (isInsideWalkable(stepEX, stepEZ)) {
    x = stepEX;
    z = stepEZ;
  }
  const stepNX = x + north.x * projN;
  const stepNZ = z + north.z * projN;
  if (isInsideWalkable(stepNX, stepNZ)) {
    x = stepNX;
    z = stepNZ;
  }
  return { x, z };
}
