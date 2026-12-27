import * as THREE from "three";
import { tileEq, tileKey, type VisibleTileCell } from "@vision-spaces/engine";
import { gridBasisXZ, gridToWorld, worldToTile } from "../core/types.js";
import type { DungeonDirector } from "./dungeonDirector.js";

export interface GuardUpdateResult {
  readonly activeNodeChanged: boolean;
  readonly activeNodeId: number;
  readonly lanternOffPath: boolean;
  readonly headOutOfBounds: boolean;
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
 * Enforces the two core VR spatial invariants:
 * 1. Linear lantern progression: `activeNodeId` advances ONLY when the left-hand lantern
 *    steps cleanly into a direct unblocked neighbor of `activeNodeId` (or open same-room tile).
 *    If the lantern strays off-path, progression freezes and a glowing un-fogged diegetic
 *    beacon highlights the exact tile to return to.
 * 2. Distance-locked head-near-wall comfort blackout: locks blackout opacity directly to
 *    physical distance to the nearest stone wall (11 cm -> 6 cm = 100% black BEFORE clipping),
 *    rendering an un-fogged eye-level + floor golden return guide straight through blackout.
 */
export class ProgressionGuard {
  readonly beaconGroup = new THREE.Group();
  readonly blackoutSphere: THREE.Mesh;

  private readonly beaconRing: THREE.Mesh;
  private readonly eyeBeaconRing: THREE.Mesh;
  private readonly beaconBeam: THREE.Mesh;
  private readonly tetherLine: THREE.Line;
  private readonly blackoutMat: THREE.MeshBasicMaterial;
  private activeNodeId = 0;
  private blackoutAlpha = 0;
  private pulseTime = 0;

  constructor() {
    // Diegetic return-to-valid-tile floor highlight (fog:false + depthTest:false so it shines cleanly through blackout & darkness!)
    const ringGeo = new THREE.RingGeometry(0.16, 0.21, 24);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xffb347,
      transparent: true,
      opacity: 0.95,
      side: THREE.DoubleSide,
      fog: false,
      depthTest: false,
      depthWrite: false,
    });
    this.beaconRing = new THREE.Mesh(ringGeo, ringMat);
    this.beaconRing.position.y = 0.025;
    this.beaconRing.renderOrder = 1002;
    this.beaconGroup.add(this.beaconRing);

    // Eye-level glowing return halo so players looking straight ahead in blackout instantly see which way to step back!
    const eyeRingGeo = new THREE.TorusGeometry(0.12, 0.011, 10, 24);
    eyeRingGeo.rotateX(Math.PI / 2);
    const eyeRingMat = new THREE.MeshBasicMaterial({
      color: 0xffd17a,
      transparent: true,
      opacity: 0.95,
      fog: false,
      depthTest: false,
      depthWrite: false,
    });
    this.eyeBeaconRing = new THREE.Mesh(eyeRingGeo, eyeRingMat);
    this.eyeBeaconRing.position.y = 1.28;
    this.eyeBeaconRing.renderOrder = 1003;
    this.beaconGroup.add(this.eyeBeaconRing);

    // Tall translucent golden pillar rising to eye height (1.85 m)
    const beamGeo = new THREE.CylinderGeometry(0.14, 0.19, 1.85, 16, 1, true);
    const beamMat = new THREE.MeshBasicMaterial({
      color: 0xffa030,
      transparent: true,
      opacity: 0.24,
      side: THREE.DoubleSide,
      fog: false,
      depthWrite: false,
      depthTest: false,
    });
    this.beaconBeam = new THREE.Mesh(beamGeo, beamMat);
    this.beaconBeam.position.y = 0.925;
    this.beaconBeam.renderOrder = 1001;
    this.beaconGroup.add(this.beaconBeam);

    // Crisp golden tether line pointing directly from player/lantern back to safe tile center
    const lineGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(),
      new THREE.Vector3(0, 1.2, 0),
    ]);
    const lineMat = new THREE.LineBasicMaterial({
      color: 0xffd27a,
      transparent: true,
      opacity: 0.95,
      fog: false,
      depthTest: false,
      depthWrite: false,
    });
    this.tetherLine = new THREE.Line(lineGeo, lineMat);
    this.tetherLine.renderOrder = 1003;
    this.beaconGroup.add(this.tetherLine);
    this.beaconGroup.visible = false;

    // Camera-attached full-FOV blackout sphere (fog:false, works identically in WebXR stereo & Desktop)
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

    const scale = tileSize / 0.5;
    this.beaconRing.scale.set(scale, 1, scale);
    this.beaconBeam.scale.set(scale, 1, scale);
  }

  getActiveNodeId(): number {
    return this.activeNodeId;
  }

  update(
    director: DungeonDirector,
    headWorldPos: THREE.Vector3,
    lanternWorldPos: THREE.Vector3,
    dt: number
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
      // Direct orthogonal unblocked neighbor
      let matchingNbr = nbrs.find(
        (nid) =>
          tileEq(nodes[nid]!.tile, lanternSample.tile) &&
          !director.isEdgeBlocked(this.activeNodeId, nid)
      );

      // Inside an open multi-tile rigid room, also permit stepping diagonally across the room floor
      // whenever an unblocked 2-step corner path exists within the same room.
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
        // Apply seam hysteresis so hovering near the tile border never flickers
        if (
          Math.abs(lanternSample.localOffsetX) < SEAM_HYSTERESIS &&
          Math.abs(lanternSample.localOffsetY) < SEAM_HYSTERESIS
        ) {
          // Head-in-box safeguard: if the player's head is standing cleanly on a floor tile
          // of the current V_box, don't advance activeNodeId so far ahead (e.g. long arm reach
          // on 45-50cm tiles) that the tile under the player's head gets unmounted!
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
        // Lantern strayed off the valid linear tile progression!
        lanternOffPath = true;
      }
    }

    // --- 2. Distance-Locked Head-Near-Wall & Out-of-Bounds Blackout ---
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

        // Distance to any closed cardinal wall on this tile
        if (cell.walls.E) minClearanceMeters = Math.min(minClearanceMeters, (0.5 - ox) * s);
        if (cell.walls.W) minClearanceMeters = Math.min(minClearanceMeters, (0.5 + ox) * s);
        if (cell.walls.N) minClearanceMeters = Math.min(minClearanceMeters, (0.5 - oy) * s);
        if (cell.walls.S) minClearanceMeters = Math.min(minClearanceMeters, (0.5 + oy) * s);

        // Also check solid diagonal inner corners (e.g. 90-degree corridor corner pilasters)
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

    // Zero lag when approaching a wall (hits 100% solid black strictly BEFORE clipping!),
    // smooth comfort easing when pulling head back into the open corridor.
    if (proximityAlpha >= this.blackoutAlpha) {
      this.blackoutAlpha = proximityAlpha;
    } else {
      this.blackoutAlpha += (proximityAlpha - this.blackoutAlpha) * Math.min(1, dt * 10.0);
      if (this.blackoutAlpha < 0.005) this.blackoutAlpha = 0;
    }

    this.blackoutMat.opacity = this.blackoutAlpha;
    this.blackoutSphere.visible = this.blackoutAlpha > 0.01;
    this.blackoutSphere.position.copy(headWorldPos);

    // Show un-fogged eye-level + floor return beacon whenever lantern is off-path OR head is fading/blacked out
    const showBeacon = lanternOffPath || this.blackoutAlpha > 0.25;
    this.beaconGroup.visible = showBeacon;
    if (showBeacon) {
      this.pulseTime += dt;
      const validCenter = gridToWorld(nodes[this.activeNodeId]!.tile, tf, 0);
      const eyeY = Math.max(0.95, Math.min(1.5, headWorldPos.y - 0.18));
      this.beaconRing.position.set(validCenter.x, 0.025, validCenter.z);
      this.eyeBeaconRing.position.set(validCenter.x, eyeY, validCenter.z);
      this.beaconBeam.position.set(validCenter.x, 0.925, validCenter.z);
      const pulse = 1.0 + 0.09 * Math.sin(this.pulseTime * 5.2);
      const baseScale = tf.tileSize / 0.5;
      this.beaconRing.scale.set(baseScale * pulse, 1, baseScale * pulse);
      this.eyeBeaconRing.scale.set(pulse, pulse, pulse);

      // Tether from head (if head is blacked out) or off-path lantern straight to safe tile center at eye level
      const posAttr = this.tetherLine.geometry.getAttribute("position") as THREE.BufferAttribute;
      if (this.blackoutAlpha > 0.25) {
        posAttr.setXYZ(0, validCenter.x, eyeY, validCenter.z);
        posAttr.setXYZ(1, headWorldPos.x, headWorldPos.y - 0.22, headWorldPos.z);
      } else {
        posAttr.setXYZ(0, validCenter.x, 0.12, validCenter.z);
        posAttr.setXYZ(1, lanternWorldPos.x, lanternWorldPos.y - 0.08, lanternWorldPos.z);
      }
      posAttr.needsUpdate = true;
    }

    return {
      activeNodeChanged,
      activeNodeId: this.activeNodeId,
      lanternOffPath,
      headOutOfBounds,
      blackoutAlpha: this.blackoutAlpha,
    };
  }
}

/**
 * Axis-separated wall-sliding helper for Desktop WASD playtesting:
 * keeps the player smoothly gliding along corridor walls unless Alt is held to test blackout.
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
    // Prevent tunneling across a barred edge (or closed wall) in a single large step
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

  // Slide independently along the rotated grid's East and North basis vectors so
  // Desktop WASD glides smoothly along arbitrarily rotated corridor walls.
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
