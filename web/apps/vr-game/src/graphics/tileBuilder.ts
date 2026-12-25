import * as THREE from "three";
import type { Tile, VisibleTileCell } from "@vision-spaces/engine";
import { gridToWorld, type GridTransform } from "../core/types.js";
import type { BoxColliderSpec } from "../physics/physicsWorld.js";
import {
  computeNodeDecoration,
  type Cardinal,
  type CornerStyle,
  type DecorationOverrides,
} from "../world/nodeMetadata.js";
import type { AssetRegistry } from "./assetRegistry.js";
import type { MaterialLibrary } from "./materialLibrary.js";
import { buildWallKit, CORNER_POST_SIZE, WALL_THICKNESS } from "./wallKits.js";

export interface BuiltTileAssembly {
  readonly group: THREE.Group;
  readonly colliders: readonly BoxColliderSpec[];
}

export interface TileBuildInput {
  readonly cell: VisibleTileCell;
  readonly virtualCoord: Tile;
  readonly backboneIndex: number | null;
  /** Open faces that transition between corridor <-> room or corridor <-> spur (framed with arch lintels). */
  readonly doorwayArches: readonly Cardinal[];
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
  const { cell, virtualCoord, backboneIndex, doorwayArches } = input;
  const group = new THREE.Group();
  const colliders: BoxColliderSpec[] = [];

  const s = tf.tileSize;
  const center = gridToWorld(cell.tile, tf, 0);
  group.position.copy(center);

  if (!cell.isFloor || cell.virtualNodeId === null || cell.kind === null) {
    return { group, colliders };
  }

  const deco = computeNodeDecoration(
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

  // --- 1. Floor Kit ---
  if (deco.floorKit === "iron_grate") {
    buildIronGrateFloor(group, s, mats);
  } else {
    const floorMat =
      cell.kind === "room"
        ? mats.floorRoom
        : deco.floorKit === "cobble"
          ? mats.floorCobble
          : mats.floorFlagstone;
    const floorMesh = new THREE.Mesh(new THREE.BoxGeometry(s, 0.06, s), floorMat);
    floorMesh.position.y = -0.03;
    group.add(floorMesh);
  }

  // Flat walkable Rapier floor collider at y = 0
  colliders.push({
    center: new THREE.Vector3(center.x, -0.04, center.z),
    halfExtents: new THREE.Vector3(s * 0.5, 0.04, s * 0.5),
  });

  // --- 2. Ceiling Kit ---
  if (deco.ceilingKit === "shaft") {
    buildCeilingShaft(group, s, h, mats);
  } else if (deco.ceilingKit === "timber_rafters") {
    buildTimberRafterCeiling(group, s, h, mats);
  } else if (deco.ceilingKit === "room_vault") {
    buildRoomVaultCeiling(group, s, h, mats);
  } else {
    const ceilMesh = new THREE.Mesh(new THREE.BoxGeometry(s, 0.08, s), mats.ceilingStone);
    ceilMesh.position.y = h + 0.04;
    group.add(ceilMesh);
  }

  // --- 3. Perimeter Walls via WallKitSpec Registry ---
  const faces: readonly { dir: Cardinal; angleY: number; nx: number; nz: number; salt: number }[] = [
    { dir: "N", angleY: 0, nx: 0, nz: -1, salt: 1 },
    { dir: "S", angleY: Math.PI, nx: 0, nz: 1, salt: 2 },
    { dir: "E", angleY: -Math.PI / 2, nx: 1, nz: 0, salt: 3 },
    { dir: "W", angleY: Math.PI / 2, nx: -1, nz: 0, salt: 4 },
  ];

  for (const f of faces) {
    if (!cell.walls[f.dir]) continue;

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
      mats,
      assets,
    });
    wallHolder.add(wallObj);

    // Exact static wall collider recessed strictly outside walkable tile boundary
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

  // --- 4. Shared Watertight Corner Pilasters (only at corners bordering at least one wall) ---
  addCornerPilasters(group, s, h, cell.walls, deco.cornerStyle, mats, assets, deco.roomCornerPillar);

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

  const corners: readonly { sx: number; sz: number; hasWall: boolean; bothWalls: boolean }[] = [
    { sx: -1, sz: -1, hasWall: walls.N || walls.W, bothWalls: walls.N && walls.W },
    { sx: 1, sz: -1, hasWall: walls.N || walls.E, bothWalls: walls.N && walls.E },
    { sx: -1, sz: 1, hasWall: walls.S || walls.W, bothWalls: walls.S && walls.W },
    { sx: 1, sz: 1, hasWall: walls.S || walls.E, bothWalls: walls.S && walls.E },
  ];

  for (const c of corners) {
    if (!c.hasWall) continue;
    const isGrand = emphasizeRoomPillar && c.bothWalls;
    const size = isGrand ? CORNER_POST_SIZE * 1.45 : CORNER_POST_SIZE;
    const cx = c.sx * (s * 0.5 - size * 0.35);
    const cz = c.sz * (s * 0.5 - size * 0.35);

    if (isGrand) {
      const override = assets.instantiateOverride("room_pillar");
      if (override) {
        override.position.set(cx, 0, cz);
        group.add(override);
        continue;
      }
    }

    const post = new THREE.Mesh(new THREE.BoxGeometry(size, h, size), mat);
    post.position.set(cx, h / 2, cz);
    group.add(post);
  }
}

/** Frame open transitions into rooms or spurs with a clean overhead arch lintel (clear above 2.02 m). */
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

  // Overhead transom header (closes the +30cm ceiling step cleanly when looking from a vaulted room into a corridor!)
  const header = new THREE.Mesh(new THREE.BoxGeometry(s, topSpan, 0.06), mat);
  header.position.set(0, clearanceY + topSpan / 2, -s / 2 + 0.02);
  holder.add(header);

  // Subtle corbel brackets on left and right top corners
  for (const sx of [-1, 1]) {
    const corbel = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.14, 0.06), mat);
    corbel.position.set(sx * (s * 0.5 - 0.03), clearanceY - 0.05, -s / 2 + 0.02);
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

function buildTimberRafterCeiling(group: THREE.Group, s: number, h: number, mats: MaterialLibrary): void {
  const ceil = new THREE.Mesh(new THREE.BoxGeometry(s, 0.08, s), mats.ceilingStone);
  ceil.position.y = h + 0.04;
  group.add(ceil);

  for (const off of [-s * 0.25, s * 0.25]) {
    const joist = new THREE.Mesh(new THREE.BoxGeometry(s, 0.065, 0.055), mats.timberWood);
    joist.position.set(0, h - 0.032, off);
    group.add(joist);
  }
}

function buildRoomVaultCeiling(group: THREE.Group, s: number, h: number, mats: MaterialLibrary): void {
  const ceil = new THREE.Mesh(new THREE.BoxGeometry(s, 0.08, s), mats.ceilingStone);
  ceil.position.y = h + 0.04;
  group.add(ceil);

  // Subtle recessed stone ceiling coffer ribs
  const ribX = new THREE.Mesh(new THREE.BoxGeometry(s, 0.05, 0.04), mats.trimStone);
  ribX.position.set(0, h - 0.025, 0);
  group.add(ribX);

  const ribZ = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.05, s), mats.trimStone);
  ribZ.position.set(0, h - 0.025, 0);
  group.add(ribZ);
}

function buildCeilingShaft(group: THREE.Group, s: number, h: number, mats: MaterialLibrary): void {
  const shaftH = 0.44;
  const border = Math.max(0.05, s * 0.14);
  const inner = s - 2 * border;

  const cN = new THREE.Mesh(new THREE.BoxGeometry(s, 0.06, border), mats.ceilingStone);
  cN.position.set(0, h + 0.03, -s / 2 + border / 2);
  group.add(cN);

  const cS = new THREE.Mesh(new THREE.BoxGeometry(s, 0.06, border), mats.ceilingStone);
  cS.position.set(0, h + 0.03, s / 2 - border / 2);
  group.add(cS);

  const cW = new THREE.Mesh(new THREE.BoxGeometry(border, 0.06, inner), mats.ceilingStone);
  cW.position.set(-s / 2 + border / 2, h + 0.03, 0);
  group.add(cW);

  const cE = new THREE.Mesh(new THREE.BoxGeometry(border, 0.06, inner), mats.ceilingStone);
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
