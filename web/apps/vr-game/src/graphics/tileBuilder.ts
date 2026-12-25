import * as THREE from "three";
import type { Tile, VisibleTileCell } from "@vision-spaces/engine";
import { gridToWorld, type GridTransform } from "../core/types.js";
import type { BoxColliderSpec } from "../physics/physicsWorld.js";
import {
  computeNodeDecoration,
  type Cardinal,
  type CornerStyle,
  type DecorationOverrides,
  type NodeDecoration,
} from "../world/nodeMetadata.js";
import type { AssetRegistry } from "./assetRegistry.js";
import type { MaterialLibrary } from "./materialLibrary.js";
import {
  applyBoxWorldUvs,
  applyPlaneWorldUvs,
  buildWallKit,
  CORNER_POST_SIZE,
  WALL_THICKNESS,
} from "./wallKits.js";

export interface BuiltTileAssembly {
  readonly group: THREE.Group;
  readonly colliders: readonly BoxColliderSpec[];
}

export interface TileCutawayOptions {
  /** Skip emitting ceiling geometry (for semi-open orthographic cutaway previews). */
  readonly hideCeiling?: boolean;
  /** Skip emitting specified wall faces while preserving corner pilasters & decoration keys. */
  readonly hideWalls?: readonly Cardinal[];
}

export interface TileBuildInput {
  readonly cell: VisibleTileCell;
  readonly virtualCoord: Tile;
  readonly backboneIndex: number | null;
  /** Open faces that transition between corridor <-> room or corridor <-> spur (framed with arch lintels). */
  readonly doorwayArches: readonly Cardinal[];
  /** Dev-preview-only cutaway options (never set in gameplay). */
  readonly cutaway?: TileCutawayOptions;
  /** Dev-preview-only explicit decoration override for deterministic showcase dioramas. */
  readonly forcedDecoration?: NodeDecoration;
}

const ROOM_VAULT_EXTRA_HEIGHT = 0.3;

/**
 * Watertight modular tile assembler obeying the Architectural Socket Contract:
 * - Shared corner pilasters placed ONLY on corners adjacent to at least one closed wall
 *   (so interior corners of 2x2 / 3x3 rigid rooms stay completely open!)
 * - Pluggable WallKitSpec registry (bricks, cracks, irregular 3D stones, timber bars, niches, plaques)
 * - Floor kits (flagstone, damp cobble, recessed iron grate pits)
 * - Ceiling kits (stone slab, timber rafters, recessed ceiling shafts, +30cm vaulted room ceilings)
 * - Doorway arch lintels cleanly framing transitions into rooms and dead-end spurs
 */
export function buildTileAssembly(
  input: TileBuildInput,
  worldSeed: number,
  tf: GridTransform,
  mats: MaterialLibrary,
  assets: AssetRegistry,
  overrides?: DecorationOverrides
): BuiltTileAssembly {
  const { cell, virtualCoord, backboneIndex, doorwayArches, cutaway, forcedDecoration } = input;
  const group = new THREE.Group();
  const colliders: BoxColliderSpec[] = [];

  const s = tf.tileSize;
  const center = gridToWorld(cell.tile, tf, 0);
  group.position.copy(center);

  if (!cell.isFloor || cell.virtualNodeId === null || cell.kind === null) {
    return { group, colliders };
  }

  const deco =
    forcedDecoration ??
    computeNodeDecoration(
      worldSeed,
      cell.virtualNodeId,
      cell.kind,
      backboneIndex,
      cell.walls,
      overrides
    );
  const h =
    deco.ceilingKit === "room_vault"
      ? tf.ceilingHeight + ROOM_VAULT_EXTRA_HEIGHT
      : tf.ceilingHeight;

  // --- 1. Floor Kit (pure FrontSide surface plane -> zero side-face overlap with walls/neighbors!) ---
  const phaseX = virtualCoord[0] * s;
  const phaseZ = virtualCoord[1] * s;
  if (deco.floorKit === "iron_grate") {
    buildIronGrateFloor(group, s, mats);
  } else {
    const floorMat =
      cell.kind === "room"
        ? mats.floorRoom
        : deco.floorKit === "cobble"
          ? mats.floorCobble
          : mats.floorFlagstone;
    const floorGeo = applyPlaneWorldUvs(new THREE.PlaneGeometry(s, s), s, s, 1.0, phaseX, phaseZ);
    floorGeo.rotateX(-Math.PI / 2);
    const floorMesh = new THREE.Mesh(floorGeo, floorMat);
    group.add(floorMesh);
  }

  // Flat walkable Rapier floor collider at y = 0
  colliders.push({
    center: new THREE.Vector3(center.x, -0.04, center.z),
    halfExtents: new THREE.Vector3(s * 0.5, 0.04, s * 0.5),
  });

  // --- 2. Ceiling Kit ---
  if (!cutaway?.hideCeiling) {
    if (deco.ceilingKit === "shaft") {
      buildCeilingShaft(group, s, h, phaseX, phaseZ, mats);
    } else if (deco.ceilingKit === "timber_rafters") {
      buildTimberRafterCeiling(group, s, h, phaseX, phaseZ, mats);
    } else if (deco.ceilingKit === "room_vault") {
      buildRoomVaultCeiling(group, s, h, phaseX, phaseZ, mats);
    } else {
      const ceilGeo = applyPlaneWorldUvs(new THREE.PlaneGeometry(s, s), s, s, 1.0, phaseX, phaseZ);
      ceilGeo.rotateX(Math.PI / 2);
      const ceilMesh = new THREE.Mesh(ceilGeo, mats.ceilingStone);
      ceilMesh.position.y = h;
      group.add(ceilMesh);
    }
  }

  // --- 3. Perimeter Walls via Zero-Overlap WallKitSpec Registry ---
  const hiddenWallSet = cutaway?.hideWalls ? new Set(cutaway.hideWalls) : null;
  const visibleWalls = hiddenWallSet
    ? {
        N: cell.walls.N && !hiddenWallSet.has("N"),
        E: cell.walls.E && !hiddenWallSet.has("E"),
        S: cell.walls.S && !hiddenWallSet.has("S"),
        W: cell.walls.W && !hiddenWallSet.has("W"),
      }
    : cell.walls;
  const pilasterSize = deco.roomCornerPillar ? CORNER_POST_SIZE * 1.45 : CORNER_POST_SIZE;

  const faces: readonly {
    dir: Cardinal;
    leftDir: Cardinal;
    rightDir: Cardinal;
    angleY: number;
    nx: number;
    nz: number;
    salt: number;
  }[] = [
    { dir: "N", leftDir: "W", rightDir: "E", angleY: 0, nx: 0, nz: -1, salt: 1 },
    { dir: "S", leftDir: "E", rightDir: "W", angleY: Math.PI, nx: 0, nz: 1, salt: 2 },
    { dir: "E", leftDir: "N", rightDir: "S", angleY: -Math.PI / 2, nx: 1, nz: 0, salt: 3 },
    { dir: "W", leftDir: "S", rightDir: "N", angleY: Math.PI / 2, nx: -1, nz: 0, salt: 4 },
  ];

  for (const f of faces) {
    if (!cell.walls[f.dir]) continue;

    if (!hiddenWallSet?.has(f.dir)) {
      const wallHolder = new THREE.Group();
      wallHolder.rotation.y = f.angleY;
      group.add(wallHolder);

      const kitId = deco.wallKits[f.dir];
      const wallObj = buildWallKit(kitId, {
        tileSize: s,
        wallHeight: h,
        biome: deco.biome,
        virtualCoord,
        nodeId: cell.virtualNodeId,
        faceSeed: worldSeed * 31 + cell.virtualNodeId * 17 + f.salt,
        romanLabel: deco.romanLabel,
        insetL: visibleWalls[f.leftDir] ? pilasterSize : 0,
        insetR: visibleWalls[f.rightDir] ? pilasterSize : 0,
        mats,
        assets,
      });
      wallHolder.add(wallObj);
    }

    // Exact static Rapier wall collider recessed strictly outside walkable tile boundary
    const halfX = f.nx === 0 ? s * 0.5 : WALL_THICKNESS * 0.5;
    const halfZ = f.nz === 0 ? s * 0.5 : WALL_THICKNESS * 0.5;
    colliders.push({
      center: new THREE.Vector3(
        center.x + f.nx * (s * 0.5 + WALL_THICKNESS * 0.5),
        h * 0.5,
        center.z + f.nz * (s * 0.5 + WALL_THICKNESS * 0.5)
      ),
      halfExtents: new THREE.Vector3(halfX, h * 0.5, halfZ),
    });
  }

  // --- 4. Concave 90-Degree Corner Pilasters (strictly inside walkable tile, zero overlap with trims!) ---
  addCornerPilasters(group, s, h, visibleWalls, deco.cornerStyle, mats, assets, deco.roomCornerPillar);

  // --- 5. Overhead Doorway Arch Lintels (framing corridor <-> room and corridor <-> spur transitions) ---
  const archSet = new Set(doorwayArches);
  for (const f of faces) {
    if (!cell.walls[f.dir] && archSet.has(f.dir)) {
      const archHolder = new THREE.Group();
      archHolder.rotation.y = f.angleY;
      group.add(archHolder);
      buildDoorwayArchLintel(archHolder, s, tf.ceilingHeight, h, deco.cornerStyle, mats);
    }
  }

  return { group, colliders };
}

function addCornerPilasters(
  group: THREE.Group,
  s: number,
  h: number,
  walls: VisibleTileCell["walls"],
  style: CornerStyle,
  mats: MaterialLibrary,
  assets: AssetRegistry,
  emphasizeRoomPillar: boolean
): void {
  const mat =
    style === "timber_post"
      ? mats.timberWood
      : style === "iron_rib"
        ? mats.ironGrate
        : mats.trimStone;

  // Place corner pilasters + watertight outer backing blocks ONLY at true 90-degree corners
  // (where two perpendicular walls meet on this tile) so straight corridor/room walls flow
  // continuously without repetitive 50 cm vertical stripes or coplanar seam z-fighting!
  const corners: readonly { sx: number; sz: number; bothWalls: boolean }[] = [
    { sx: -1, sz: -1, bothWalls: walls.N && walls.W },
    { sx: 1, sz: -1, bothWalls: walls.N && walls.E },
    { sx: -1, sz: 1, bothWalls: walls.S && walls.W },
    { sx: 1, sz: 1, bothWalls: walls.S && walls.E },
  ];

  for (const c of corners) {
    if (!c.bothWalls) continue;

    // Clean interior corner pilaster seated strictly inside [-s/2, -s/2 + size]^2
    // (zero poke behind wall plane; adjacent wall trims are trimmed by `size` to butt flush!)
    const isGrand = emphasizeRoomPillar;
    const size = isGrand ? CORNER_POST_SIZE * 1.45 : CORNER_POST_SIZE;
    const cx = c.sx * (s * 0.5 - size * 0.5);
    const cz = c.sz * (s * 0.5 - size * 0.5);

    if (isGrand) {
      const override = assets.instantiateOverride("room_pillar");
      if (override) {
        mats.applyDungeonFog(override);
        override.position.set(cx, 0, cz);
        group.add(override);
        continue;
      }
    }

    const postGeo = applyBoxWorldUvs(
      new THREE.BoxGeometry(size, h, size),
      size,
      h,
      size,
      0.8,
      0,
      0,
      style === "timber_post"
    );
    const post = new THREE.Mesh(postGeo, mat);
    post.position.set(cx, h / 2, cz);
    group.add(post);
  }
}

/** Frame open transitions into rooms or spurs with a sculpted, non-overlapping stone/timber arch lintel. */
function buildDoorwayArchLintel(
  holder: THREE.Group,
  s: number,
  corridorH: number,
  localH: number,
  style: CornerStyle,
  mats: MaterialLibrary
): void {
  const mat = style === "timber_post" ? mats.timberWood : mats.trimStone;
  const clearanceY = Math.max(2.04, corridorH - 0.24);
  const topSpan = Math.max(0.14, localH - clearanceY);

  // Overhead transom header strictly inside this tile half (zero overlap / z-fighting across seam)
  const depth = 0.048;
  const zInset = -s / 2 + depth / 2 + 0.003;
  const header = new THREE.Mesh(
    applyBoxWorldUvs(
      new THREE.BoxGeometry(s, topSpan, depth),
      s,
      topSpan,
      depth,
      1.0,
      0,
      clearanceY,
      style === "timber_post"
    ),
    mat
  );
  header.position.set(0, clearanceY + topSpan / 2, zInset);
  holder.add(header);

  // Subtle carved keystone centered on transom face (strictly proud of header, zero z-fighting)
  const keyW = Math.min(0.12, s * 0.22);
  const keyH = Math.min(0.12, topSpan * 0.65);
  const keystone = new THREE.Mesh(
    applyBoxWorldUvs(new THREE.BoxGeometry(keyW, keyH, 0.014), keyW, keyH, 0.014, 1.0),
    mats.trimStone
  );
  keystone.position.set(0, clearanceY + keyH * 0.45, zInset + depth / 2 + 0.007);
  holder.add(keystone);

  // Non-overlapping side corbel brackets strictly BELOW clearanceY
  const corbelH = 0.11;
  const corbelW = 0.052;
  const corbelD = 0.044;
  for (const sx of [-1, 1]) {
    const corbel = new THREE.Mesh(
      applyBoxWorldUvs(
        new THREE.BoxGeometry(corbelW, corbelH, corbelD),
        corbelW,
        corbelH,
        corbelD,
        1.0,
        0,
        0,
        style === "timber_post"
      ),
      mat
    );
    corbel.position.set(sx * (s * 0.5 - corbelW / 2), clearanceY - corbelH / 2, zInset);
    holder.add(corbel);
  }
}

function buildIronGrateFloor(group: THREE.Group, s: number, mats: MaterialLibrary): void {
  const pitDepth = 0.38;
  const border = Math.max(0.045, s * 0.11);
  const inner = s - 2 * border;

  const frameN = new THREE.Mesh(new THREE.BoxGeometry(s, 0.05, border), mats.trimStone);
  frameN.position.set(0, -0.025, -s / 2 + border / 2);
  group.add(frameN);

  const frameS = new THREE.Mesh(new THREE.BoxGeometry(s, 0.05, border), mats.trimStone);
  frameS.position.set(0, -0.025, s / 2 - border / 2);
  group.add(frameS);

  const frameW = new THREE.Mesh(new THREE.BoxGeometry(border, 0.05, inner), mats.trimStone);
  frameW.position.set(-s / 2 + border / 2, -0.025, 0);
  group.add(frameW);

  const frameE = new THREE.Mesh(new THREE.BoxGeometry(border, 0.05, inner), mats.trimStone);
  frameE.position.set(s / 2 - border / 2, -0.025, 0);
  group.add(frameE);

  const pitBottom = new THREE.Mesh(new THREE.PlaneGeometry(inner, inner), mats.pitDarkStone);
  pitBottom.rotation.x = -Math.PI / 2;
  pitBottom.position.y = -pitDepth;
  group.add(pitBottom);

  const pw1 = new THREE.Mesh(new THREE.PlaneGeometry(inner, pitDepth), mats.pitDarkStone);
  pw1.position.set(0, -pitDepth / 2, -inner / 2);
  group.add(pw1);

  const pw2 = new THREE.Mesh(new THREE.PlaneGeometry(inner, pitDepth), mats.pitDarkStone);
  pw2.rotation.y = Math.PI;
  pw2.position.set(0, -pitDepth / 2, inner / 2);
  group.add(pw2);

  const pw3 = new THREE.Mesh(new THREE.PlaneGeometry(inner, pitDepth), mats.pitDarkStone);
  pw3.rotation.y = Math.PI / 2;
  pw3.position.set(-inner / 2, -pitDepth / 2, 0);
  group.add(pw3);

  const pw4 = new THREE.Mesh(new THREE.PlaneGeometry(inner, pitDepth), mats.pitDarkStone);
  pw4.rotation.y = -Math.PI / 2;
  pw4.position.set(inner / 2, -pitDepth / 2, 0);
  group.add(pw4);

  const bars = 4;
  for (let i = 1; i <= bars; i++) {
    const off = -inner / 2 + (inner * i) / (bars + 1);
    const barX = new THREE.Mesh(new THREE.BoxGeometry(inner, 0.014, 0.014), mats.ironGrate);
    barX.position.set(0, -0.008, off);
    group.add(barX);

    const barZ = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.014, inner), mats.ironGrate);
    barZ.position.set(off, -0.012, 0);
    group.add(barZ);
  }
}

function buildTimberRafterCeiling(
  group: THREE.Group,
  s: number,
  h: number,
  phaseX: number,
  phaseZ: number,
  mats: MaterialLibrary
): void {
  const ceilGeo = applyPlaneWorldUvs(new THREE.PlaneGeometry(s, s), s, s, 1.0, phaseX, phaseZ);
  ceilGeo.rotateX(Math.PI / 2);
  const ceil = new THREE.Mesh(ceilGeo, mats.ceilingStone);
  ceil.position.y = h;
  group.add(ceil);

  for (const off of [-s * 0.25, s * 0.25]) {
    const joist = new THREE.Mesh(
      applyBoxWorldUvs(new THREE.BoxGeometry(s, 0.065, 0.055), s, 0.065, 0.055, 0.7, phaseX, 0, true),
      mats.timberWood
    );
    joist.position.set(0, h - 0.0325, off);
    group.add(joist);
  }
}

function buildRoomVaultCeiling(
  group: THREE.Group,
  s: number,
  h: number,
  phaseX: number,
  phaseZ: number,
  mats: MaterialLibrary
): void {
  const ceilGeo = applyPlaneWorldUvs(new THREE.PlaneGeometry(s, s), s, s, 1.0, phaseX, phaseZ);
  ceilGeo.rotateX(Math.PI / 2);
  const ceil = new THREE.Mesh(ceilGeo, mats.ceilingStone);
  ceil.position.y = h;
  group.add(ceil);

  // Subtle recessed stone ceiling coffer ribs (slightly offset in Y to avoid coplanar cross z-fighting)
  const ribX = new THREE.Mesh(
    applyBoxWorldUvs(new THREE.BoxGeometry(s, 0.048, 0.04), s, 0.048, 0.04, 1.0),
    mats.trimStone
  );
  ribX.position.set(0, h - 0.024, 0);
  group.add(ribX);

  const ribZ = new THREE.Mesh(
    applyBoxWorldUvs(new THREE.BoxGeometry(0.04, 0.044, s), 0.04, 0.044, s, 1.0),
    mats.trimStone
  );
  ribZ.position.set(0, h - 0.022, 0);
  group.add(ribZ);
}

function buildCeilingShaft(
  group: THREE.Group,
  s: number,
  h: number,
  phaseX: number,
  phaseZ: number,
  mats: MaterialLibrary
): void {
  const shaftH = 0.44;
  const border = Math.max(0.05, s * 0.14);
  const inner = s - 2 * border;

  const cN = new THREE.Mesh(
    applyBoxWorldUvs(new THREE.BoxGeometry(s, 0.06, border), s, 0.06, border, 1.0, phaseX, phaseZ),
    mats.ceilingStone
  );
  cN.position.set(0, h + 0.03, -s / 2 + border / 2);
  group.add(cN);

  const cS = new THREE.Mesh(
    applyBoxWorldUvs(new THREE.BoxGeometry(s, 0.06, border), s, 0.06, border, 1.0, phaseX, phaseZ + s - border),
    mats.ceilingStone
  );
  cS.position.set(0, h + 0.03, s / 2 - border / 2);
  group.add(cS);

  const cW = new THREE.Mesh(
    applyBoxWorldUvs(new THREE.BoxGeometry(border, 0.06, inner), border, 0.06, inner, 1.0, phaseX, phaseZ + border),
    mats.ceilingStone
  );
  cW.position.set(-s / 2 + border / 2, h + 0.03, 0);
  group.add(cW);

  const cE = new THREE.Mesh(
    applyBoxWorldUvs(new THREE.BoxGeometry(border, 0.06, inner), border, 0.06, inner, 1.0, phaseX + s - border, phaseZ + border),
    mats.ceilingStone
  );
  cE.position.set(s / 2 - border / 2, h + 0.03, 0);
  group.add(cE);

  const cap = new THREE.Mesh(new THREE.PlaneGeometry(inner, inner), mats.pitDarkStone);
  cap.rotation.x = Math.PI / 2;
  cap.position.y = h + shaftH;
  group.add(cap);

  for (const off of [-inner * 0.22, inner * 0.22]) {
    const beam = new THREE.Mesh(new THREE.BoxGeometry(inner, 0.025, 0.025), mats.ironGrate);
    beam.position.set(0, h + 0.05, off);
    group.add(beam);
  }
}
