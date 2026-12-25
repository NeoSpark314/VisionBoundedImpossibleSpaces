import * as THREE from "three";
import { tileEq, tileKey, type VisibleTileCell } from "@vision-spaces/engine";
import { gridToWorld, worldToTile } from "../core/types.js";
import type { DungeonDirector } from "./dungeonDirector.js";

export interface GuardUpdateResult {
  readonly activeNodeChanged: boolean;
  readonly activeNodeId: number;
  readonly lanternOffPath: boolean;
  readonly headOutOfBounds: boolean;
  readonly blackoutAlpha: number;
}

const HEAD_WALL_MARGIN = 0.08;
const SEAM_HYSTERESIS = 0.38; // lantern must step cleanly past seam (|offset| < 0.38 from new center)

/**
 * Enforces the two core VR spatial invariants:
 * 1. Linear lantern progression: `activeNodeId` advances ONLY when the left-hand lantern
 *    steps cleanly into a direct unblocked neighbor of `activeNodeId`. If the lantern strays
 *    off-path, progression freezes and a glowing diegetic floor beacon highlights the exact
 *    tile to return to.
 * 2. Head-in-wall / out-of-bounds comfort blackout: smoothly fades the headset view to black
 *    if the player's head clips a stone wall or drifts outside the active visible floor.
 */
export class ProgressionGuard {
  readonly beaconGroup = new THREE.Group();
  readonly blackoutSphere: THREE.Mesh;

  private readonly beaconRing: THREE.Mesh;
  private readonly beaconBeam: THREE.Mesh;
  private readonly tetherLine: THREE.Line;
  private readonly blackoutMat: THREE.MeshBasicMaterial;
  private activeNodeId = 0;
  private blackoutAlpha = 0;
  private pulseTime = 0;

  constructor() {
    // Diegetic return-to-valid-tile floor highlight (visible even through blackout via renderOrder!)
    const ringGeo = new THREE.RingGeometry(0.16, 0.21, 24);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xffb347,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      depthTest: false,
    });
    this.beaconRing = new THREE.Mesh(ringGeo, ringMat);
    this.beaconRing.position.y = 0.025;
    this.beaconRing.renderOrder = 1002;
    this.beaconGroup.add(this.beaconRing);

    const beamGeo = new THREE.CylinderGeometry(0.18, 0.2, 0.9, 16, 1, true);
    const beamMat = new THREE.MeshBasicMaterial({
      color: 0xffa030,
      transparent: true,
      opacity: 0.18,
      side: THREE.DoubleSide,
      depthWrite: false,
      depthTest: false,
    });
    this.beaconBeam = new THREE.Mesh(beamGeo, beamMat);
    this.beaconBeam.position.y = 0.45;
    this.beaconBeam.renderOrder = 1001;
    this.beaconGroup.add(this.beaconBeam);

    // Subtle tether line from off-path lantern back to valid tile center
    const lineGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(),
      new THREE.Vector3(0, 0.5, 0),
    ]);
    const lineMat = new THREE.LineBasicMaterial({
      color: 0xffc266,
      transparent: true,
      opacity: 0.85,
      depthTest: false,
    });
    this.tetherLine = new THREE.Line(lineGeo, lineMat);
    this.tetherLine.renderOrder = 1002;
    this.beaconGroup.add(this.tetherLine);
    this.beaconGroup.visible = false;

    // Camera-attached full-FOV blackout sphere (works seamlessly in both WebXR stereo and Desktop!)
    const sphereGeo = new THREE.SphereGeometry(0.28, 16, 12);
    this.blackoutMat = new THREE.MeshBasicMaterial({
      color: 0x000000,
      side: THREE.BackSide,
      transparent: true,
      opacity: 0.0,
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

    // --- 1. Linear Lantern Progression Check ---
    const lanternSample = worldToTile(lanternWorldPos, tf);
    if (!lanternSample) {
      lanternOffPath = true;
    } else if (!tileEq(lanternSample.tile, curNode.tile)) {
      // Check if lantern moved into a direct unblocked virtual neighbor
      const nbrs = director.session.getNeighbors(this.activeNodeId);
      const matchingNbr = nbrs.find(
        (nid) =>
          tileEq(nodes[nid]!.tile, lanternSample.tile) &&
          !director.isEdgeBlocked(this.activeNodeId, nid)
      );

      if (matchingNbr !== undefined) {
        // Apply seam hysteresis so hovering near the tile border never flickers
        if (
          Math.abs(lanternSample.localOffsetX) < SEAM_HYSTERESIS &&
          Math.abs(lanternSample.localOffsetY) < SEAM_HYSTERESIS
        ) {
          this.activeNodeId = matchingNbr;
          director.markVisited(this.activeNodeId);
          director.ensureFrontierAhead(this.activeNodeId);
          activeNodeChanged = true;
        }
      } else {
        // Lantern strayed off the valid linear tile progression!
        lanternOffPath = true;
      }
    }

    // --- 2. Head-in-Wall & Outside-Visible-Floor Check ---
    const vis = director.getVisibleWorld(this.activeNodeId);
    const floorMap = new Map<string, VisibleTileCell>();
    for (const c of vis.cells) {
      if (c.isFloor) floorMap.set(tileKey(c.tile), c);
    }

    let headOutOfBounds = false;
    const headSample = worldToTile(headWorldPos, tf);
    if (!headSample) {
      headOutOfBounds = true;
    } else {
      const cell = floorMap.get(tileKey(headSample.tile));
      if (!cell) {
        headOutOfBounds = true;
      } else {
        // Check head sphere margin against any closed wall on this tile
        const marginNorm = Math.min(0.42, HEAD_WALL_MARGIN / tf.tileSize);
        const limit = 0.5 - marginNorm;
        if (cell.walls.E && headSample.localOffsetX > limit) headOutOfBounds = true;
        if (cell.walls.W && headSample.localOffsetX < -limit) headOutOfBounds = true;
        if (cell.walls.N && headSample.localOffsetY > limit) headOutOfBounds = true;
        if (cell.walls.S && headSample.localOffsetY < -limit) headOutOfBounds = true;
      }
    }

    // Smooth comfort fade-to-black when head clips wall or leaves valid space
    const targetBlackout = headOutOfBounds ? 1.0 : 0.0;
    const rate = targetBlackout > this.blackoutAlpha ? 9.0 : 6.0;
    this.blackoutAlpha += (targetBlackout - this.blackoutAlpha) * Math.min(1, dt * rate);
    if (this.blackoutAlpha < 0.005) this.blackoutAlpha = 0;

    this.blackoutMat.opacity = this.blackoutAlpha;
    this.blackoutSphere.visible = this.blackoutAlpha > 0.01;
    this.blackoutSphere.position.copy(headWorldPos);

    // Show diegetic floor beacon whenever lantern is off-path OR head is blacked out
    const showBeacon = lanternOffPath || headOutOfBounds;
    this.beaconGroup.visible = showBeacon;
    if (showBeacon) {
      this.pulseTime += dt;
      const validCenter = gridToWorld(nodes[this.activeNodeId]!.tile, tf, 0);
      this.beaconRing.position.set(validCenter.x, 0.025, validCenter.z);
      this.beaconBeam.position.set(validCenter.x, 0.45, validCenter.z);
      const pulse = 1.0 + 0.08 * Math.sin(this.pulseTime * 5.0);
      const baseScale = tf.tileSize / 0.5;
      this.beaconRing.scale.set(baseScale * pulse, 1, baseScale * pulse);

      const posAttr = this.tetherLine.geometry.getAttribute("position") as THREE.BufferAttribute;
      posAttr.setXYZ(0, validCenter.x, 0.08, validCenter.z);
      posAttr.setXYZ(1, lanternWorldPos.x, lanternWorldPos.y - 0.1, lanternWorldPos.z);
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
  wallMargin = 0.115
): { x: number; z: number } {
  const tf = director.transform;
  const vis = director.getVisibleWorld(activeNodeId);
  const floorMap = new Map<string, VisibleTileCell>();
  for (const c of vis.cells) {
    if (c.isFloor) floorMap.set(tileKey(c.tile), c);
  }
  const marginNorm = Math.min(0.42, wallMargin / tf.tileSize);
  const limit = 0.5 - marginNorm;

  const isInsideWalkable = (wx: number, wz: number): boolean => {
    const sample = worldToTile(new THREE.Vector3(wx, 0, wz), tf);
    if (!sample) return false;
    const cell = floorMap.get(tileKey(sample.tile));
    if (!cell) return false;
    if (cell.walls.E && sample.localOffsetX > limit) return false;
    if (cell.walls.W && sample.localOffsetX < -limit) return false;
    if (cell.walls.N && sample.localOffsetY > limit) return false;
    if (cell.walls.S && sample.localOffsetY < -limit) return false;
    return true;
  };

  if (isInsideWalkable(toX, toZ)) return { x: toX, z: toZ };
  let x = fromX;
  let z = fromZ;
  if (isInsideWalkable(toX, fromZ)) x = toX;
  if (isInsideWalkable(x, toZ)) z = toZ;
  return { x, z };
}
