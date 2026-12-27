import * as THREE from "three";
import type { Tile, VisibleTileCell } from "@vision-spaces/engine";
import { gridToWorld, rotateLocalXZ, type GridTransform } from "../core/types.js";
import type { BoxColliderSpec } from "../physics/physicsWorld.js";
import {
  computeNodeDecoration,
  type Cardinal,
  type CornerStyle,
  type DecorationOverrides,
  type NodeDecoration,
} from "../world/nodeMetadata.js";
import { GeometryBatcher, type BatchBuildStats } from "./architecture/geometryBatcher.js";
import { emitCornerQuoinColumn, emitFlagstoneFloor } from "./architecture/masonryRelief.js";
import type { AssetRegistry } from "./assetRegistry.js";
import type { MaterialLibrary } from "./materialLibrary.js";
import { CORNER_POST_SIZE, emitWallKit, WALL_THICKNESS } from "./wallKits.js";

export interface BuiltTileAssembly {
  readonly group: THREE.Group;
  readonly colliders: readonly BoxColliderSpec[];
  readonly stats: BatchBuildStats;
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
 * - Merges all procedural stonework, trim, pilasters, floors, ceilings, and doorway arches
 *   into 1 BufferGeometry per material (~3–5 draw calls per tile) via GeometryBatcher.
 * - Real 3D beveled stonework + micro-grain PBR normal maps + baked mortar-crevice vertex AO.
 * - Zero-overlap FrontSide shells at tile boundaries (mathematically zero convex-corner z-fighting).
 * - Sculpted alternating corner quoins / timber posts placed ONLY at concave 90-degree corners.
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
  const halfS = s * 0.5;
  const yaw = tf.rotationYaw ?? 0;
  const center = gridToWorld(cell.tile, tf, 0);
  group.position.copy(center);
  group.rotation.y = yaw;

  if (!cell.isFloor || cell.virtualNodeId === null || cell.kind === null) {
    return { group, colliders, stats: { drawCalls: 0, triangles: 0 } };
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

  const batcher = new GeometryBatcher();

  // --- 1. Floor Kit (real 3D beveled stone flagstones + mortar bed, batched with zero extra draw calls!) ---
  const phaseX = virtualCoord[0] * s;
  const phaseZ = virtualCoord[1] * s;
  if (deco.floorKit === "iron_grate") {
    emitIronGrateFloor(batcher, s, mats);
  } else {
    const floorVariant: "flagstone" | "cobble" | "room" =
      cell.kind === "room"
        ? "room"
        : deco.floorKit === "cobble"
          ? "cobble"
          : "flagstone";
    emitFlagstoneFloor(batcher, mats, s, virtualCoord, deco.depthTier, floorVariant, worldSeed);
  }

  // Flat walkable Rapier floor collider at y = 0
  colliders.push({
    center: new THREE.Vector3(center.x, -0.04, center.z),
    halfExtents: new THREE.Vector3(halfS, 0.04, halfS),
    rotationYaw: yaw,
  });

  // --- 2. Ceiling Kit ---
  if (!cutaway?.hideCeiling) {
    if (deco.ceilingKit === "shaft") {
      emitCeilingShaft(batcher, s, h, phaseX, phaseZ, mats);
    } else if (deco.ceilingKit === "timber_rafters") {
      emitTimberRafterCeiling(batcher, s, h, phaseX, phaseZ, mats);
    } else if (deco.ceilingKit === "room_vault") {
      emitRoomVaultCeiling(batcher, s, h, phaseX, phaseZ, mats);
    } else {
      batcher.addHorizontalRect(
        mats.ceilingStone,
        -halfS,
        halfS,
        -halfS,
        halfS,
        h,
        false,
        phaseX + halfS,
        phaseZ + halfS,
        1.0
      );
    }
  }

  // --- 3. Perimeter Walls via Composable 3D Masonry WallKit Registry ---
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
      const overrideHolder = new THREE.Group();
      overrideHolder.rotation.y = f.angleY;

      const kitId = deco.wallKits[f.dir];
      batcher.withTransform(f.angleY, 0, 0, 0, () => {
        emitWallKit(
          kitId,
          {
            tileSize: s,
            wallHeight: h,
            depthTier: deco.depthTier,
            cardinal: f.dir,
            virtualCoord,
            nodeId: cell.virtualNodeId!,
            worldSeed,
            faceSeed: worldSeed * 31 + cell.virtualNodeId! * 17 + f.salt,
            romanLabel: deco.romanLabel,
            insetL: visibleWalls[f.leftDir] ? pilasterSize : 0,
            insetR: visibleWalls[f.rightDir] ? pilasterSize : 0,
            mats,
            assets,
          },
          batcher,
          overrideHolder
        );
      });

      if (overrideHolder.children.length > 0) {
        group.add(overrideHolder);
      }
    }

    // Exact static Rapier wall collider recessed strictly outside walkable tile boundary
    const halfX = f.nx === 0 ? halfS : WALL_THICKNESS * 0.5;
    const halfZ = f.nz === 0 ? halfS : WALL_THICKNESS * 0.5;
    const wallOffset = rotateLocalXZ(
      f.nx * (halfS + WALL_THICKNESS * 0.5),
      f.nz * (halfS + WALL_THICKNESS * 0.5),
      yaw
    );
    colliders.push({
      center: new THREE.Vector3(
        center.x + wallOffset.x,
        h * 0.5,
        center.z + wallOffset.z
      ),
      halfExtents: new THREE.Vector3(halfX, h * 0.5, halfZ),
      rotationYaw: yaw,
    });
  }

  // --- 4. Concave 90-Degree Corner Pilasters / Sculpted Quoins ---
  emitCornerPilasters(
    batcher,
    group,
    s,
    h,
    visibleWalls,
    deco.cornerStyle,
    mats,
    assets,
    deco.roomCornerPillar,
    worldSeed * 19 + cell.virtualNodeId
  );

  // --- 5. Overhead Doorway Arch Lintels (framing corridor <-> room and corridor <-> spur transitions) ---
  const archSet = new Set(doorwayArches);
  for (const f of faces) {
    if (!cell.walls[f.dir] && archSet.has(f.dir)) {
      batcher.withTransform(f.angleY, 0, 0, 0, () => {
        emitDoorwayArchLintel(batcher, s, tf.ceilingHeight, h, deco.cornerStyle, mats);
      });
    }
  }

  const stats = batcher.flushToGroup(group);
  return { group, colliders, stats };
}

function emitCornerPilasters(
  batcher: GeometryBatcher,
  overrideHost: THREE.Group,
  s: number,
  h: number,
  walls: VisibleTileCell["walls"],
  style: CornerStyle,
  mats: MaterialLibrary,
  assets: AssetRegistry,
  emphasizeRoomPillar: boolean,
  seed: number
): void {
  const corners: readonly { sx: number; sz: number; bothWalls: boolean; idx: number }[] = [
    { sx: -1, sz: -1, bothWalls: walls.N && walls.W, idx: 0 },
    { sx: 1, sz: -1, bothWalls: walls.N && walls.E, idx: 1 },
    { sx: -1, sz: 1, bothWalls: walls.S && walls.W, idx: 2 },
    { sx: 1, sz: 1, bothWalls: walls.S && walls.E, idx: 3 },
  ];

  for (const c of corners) {
    if (!c.bothWalls) continue;

    const isGrand = emphasizeRoomPillar;
    const size = isGrand ? CORNER_POST_SIZE * 1.45 : CORNER_POST_SIZE;
    const cx = c.sx * (s * 0.5 - size * 0.5);
    const cz = c.sz * (s * 0.5 - size * 0.5);

    if (isGrand) {
      const override = assets.instantiateOverride("room_pillar");
      if (override) {
        mats.applyDungeonFog(override);
        override.position.set(cx, 0, cz);
        overrideHost.add(override);
        continue;
      }
    }

    if (style === "stone_quoin") {
      emitCornerQuoinColumn(batcher, mats.trimStone, cx, cz, size, h, seed + c.idx * 13);
    } else {
      batcher.addBox(mats.timberWood, {
        cx,
        cy: h * 0.5,
        cz,
        sx: size,
        sy: h,
        sz: size,
        metersPerRepeat: 0.8,
        alignVToLongest: true,
        aoFront: 0.96,
        aoSide: 0.9,
        aoBack: 0.72,
      });
    }
  }
}

/** Frame open transitions into rooms or spurs with a sculpted, non-overlapping stone/timber arch lintel. */
function emitDoorwayArchLintel(
  batcher: GeometryBatcher,
  s: number,
  corridorH: number,
  localH: number,
  style: CornerStyle,
  mats: MaterialLibrary
): void {
  const mat = style === "timber_post" ? mats.timberWood : mats.trimStone;
  const clearanceY = Math.max(2.04, corridorH - 0.24);
  const topSpan = Math.max(0.14, localH - clearanceY);

  const depth = 0.048;
  const zInset = -s / 2 + depth / 2 + 0.003;
  batcher.addBox(mat, {
    cx: 0,
    cy: clearanceY + topSpan * 0.5,
    cz: zInset,
    sx: s,
    sy: topSpan,
    sz: depth,
    metersPerRepeat: 1.0,
    uvPhaseY: clearanceY,
    alignVToLongest: style === "timber_post",
    aoFront: 0.98,
    aoSide: 0.9,
    aoBack: 0.72,
  });

  // Subtle carved keystone centered on transom face (strictly proud of header, zero z-fighting)
  const keyW = Math.min(0.12, s * 0.22);
  const keyH = Math.min(0.12, topSpan * 0.65);
  batcher.addBox(mats.trimStone, {
    cx: 0,
    cy: clearanceY + keyH * 0.45,
    cz: zInset + depth * 0.5 + 0.007,
    sx: keyW,
    sy: keyH,
    sz: 0.014,
    omitBack: true,
    aoFront: 1.0,
    aoSide: 0.9,
    aoBack: 0.72,
  });

  // Non-overlapping side corbel brackets strictly BELOW clearanceY
  const corbelH = 0.11;
  const corbelW = 0.052;
  const corbelD = 0.044;
  for (const sx of [-1, 1]) {
    batcher.addBox(mat, {
      cx: sx * (s * 0.5 - corbelW * 0.5),
      cy: clearanceY - corbelH * 0.5,
      cz: zInset,
      sx: corbelW,
      sy: corbelH,
      sz: corbelD,
      alignVToLongest: style === "timber_post",
      aoFront: 0.96,
      aoSide: 0.88,
      aoBack: 0.72,
    });
  }
}

function emitIronGrateFloor(batcher: GeometryBatcher, s: number, mats: MaterialLibrary): void {
  const halfS = s * 0.5;
  const pitDepth = 0.38;
  const border = Math.max(0.045, s * 0.11);
  const inner = s - 2 * border;
  const hIn = inner * 0.5;

  batcher.addBox(mats.trimStone, {
    cx: 0,
    cy: -0.025,
    cz: -halfS + border * 0.5,
    sx: s,
    sy: 0.05,
    sz: border,
  });
  batcher.addBox(mats.trimStone, {
    cx: 0,
    cy: -0.025,
    cz: halfS - border * 0.5,
    sx: s,
    sy: 0.05,
    sz: border,
  });
  batcher.addBox(mats.trimStone, {
    cx: -halfS + border * 0.5,
    cy: -0.025,
    cz: 0,
    sx: border,
    sy: 0.05,
    sz: inner,
  });
  batcher.addBox(mats.trimStone, {
    cx: halfS - border * 0.5,
    cy: -0.025,
    cz: 0,
    sx: border,
    sy: 0.05,
    sz: inner,
  });

  // Recessed pit interior (pure FrontSide quads)
  batcher.addHorizontalRect(mats.pitDarkStone, -hIn, hIn, -hIn, hIn, -pitDepth, true, 0, 0, 1.0, 0.65);
  batcher.addFrontRect(mats.pitDarkStone, -hIn, hIn, -pitDepth, 0, -hIn, 0, 0, 1.0, 0.55, 0.85);
  batcher.withTransform(Math.PI, 0, 0, 0, () => {
    batcher.addFrontRect(mats.pitDarkStone, -hIn, hIn, -pitDepth, 0, -hIn, 0, 0, 1.0, 0.55, 0.85);
  });
  batcher.withTransform(Math.PI / 2, 0, 0, 0, () => {
    batcher.addFrontRect(mats.pitDarkStone, -hIn, hIn, -pitDepth, 0, -hIn, 0, 0, 1.0, 0.55, 0.85);
  });
  batcher.withTransform(-Math.PI / 2, 0, 0, 0, () => {
    batcher.addFrontRect(mats.pitDarkStone, -hIn, hIn, -pitDepth, 0, -hIn, 0, 0, 1.0, 0.55, 0.85);
  });

  const bars = 4;
  for (let i = 1; i <= bars; i++) {
    const off = -hIn + (inner * i) / (bars + 1);
    batcher.addBox(mats.ironGrate, { cx: 0, cy: -0.008, cz: off, sx: inner, sy: 0.014, sz: 0.014 });
    batcher.addBox(mats.ironGrate, { cx: off, cy: -0.012, cz: 0, sx: 0.014, sy: 0.014, sz: inner });
  }
}

function emitTimberRafterCeiling(
  batcher: GeometryBatcher,
  s: number,
  h: number,
  phaseX: number,
  phaseZ: number,
  mats: MaterialLibrary
): void {
  const halfS = s * 0.5;
  batcher.addHorizontalRect(
    mats.ceilingStone,
    -halfS,
    halfS,
    -halfS,
    halfS,
    h,
    false,
    phaseX + halfS,
    phaseZ + halfS,
    1.0
  );

  for (const off of [-s * 0.25, s * 0.25]) {
    batcher.addBox(mats.timberWood, {
      cx: 0,
      cy: h - 0.0325,
      cz: off,
      sx: s,
      sy: 0.065,
      sz: 0.055,
      metersPerRepeat: 0.7,
      uvPhaseX: phaseX,
      alignVToLongest: true,
      aoFront: 0.92,
      aoSide: 0.85,
      aoBack: 0.68,
    });
  }
}

function emitRoomVaultCeiling(
  batcher: GeometryBatcher,
  s: number,
  h: number,
  phaseX: number,
  phaseZ: number,
  mats: MaterialLibrary
): void {
  const halfS = s * 0.5;
  batcher.addHorizontalRect(
    mats.ceilingStone,
    -halfS,
    halfS,
    -halfS,
    halfS,
    h,
    false,
    phaseX + halfS,
    phaseZ + halfS,
    1.0
  );

  // Subtle recessed stone ceiling coffer ribs (slightly offset in Y to avoid coplanar cross z-fighting)
  batcher.addBox(mats.trimStone, {
    cx: 0,
    cy: h - 0.024,
    cz: 0,
    sx: s,
    sy: 0.048,
    sz: 0.04,
    aoFront: 0.94,
    aoSide: 0.88,
    aoBack: 0.72,
  });
  batcher.addBox(mats.trimStone, {
    cx: 0,
    cy: h - 0.022,
    cz: 0,
    sx: 0.04,
    sy: 0.044,
    sz: s,
    aoFront: 0.94,
    aoSide: 0.88,
    aoBack: 0.72,
  });
}

function emitCeilingShaft(
  batcher: GeometryBatcher,
  s: number,
  h: number,
  phaseX: number,
  phaseZ: number,
  mats: MaterialLibrary
): void {
  const halfS = s * 0.5;
  const shaftH = 0.44;
  const border = Math.max(0.05, s * 0.14);
  const inner = s - 2 * border;
  const hIn = inner * 0.5;

  batcher.addBox(mats.ceilingStone, {
    cx: 0,
    cy: h + 0.03,
    cz: -halfS + border * 0.5,
    sx: s,
    sy: 0.06,
    sz: border,
    uvPhaseX: phaseX,
    uvPhaseY: phaseZ,
  });
  batcher.addBox(mats.ceilingStone, {
    cx: 0,
    cy: h + 0.03,
    cz: halfS - border * 0.5,
    sx: s,
    sy: 0.06,
    sz: border,
    uvPhaseX: phaseX,
    uvPhaseY: phaseZ + s - border,
  });
  batcher.addBox(mats.ceilingStone, {
    cx: -halfS + border * 0.5,
    cy: h + 0.03,
    cz: 0,
    sx: border,
    sy: 0.06,
    sz: inner,
    uvPhaseX: phaseX,
    uvPhaseY: phaseZ + border,
  });
  batcher.addBox(mats.ceilingStone, {
    cx: halfS - border * 0.5,
    cy: h + 0.03,
    cz: 0,
    sx: border,
    sy: 0.06,
    sz: inner,
    uvPhaseX: phaseX + s - border,
    uvPhaseY: phaseZ + border,
  });

  batcher.addHorizontalRect(mats.pitDarkStone, -hIn, hIn, -hIn, hIn, h + shaftH, false, 0, 0, 1.0, 0.55);

  for (const off of [-inner * 0.22, inner * 0.22]) {
    batcher.addBox(mats.ironGrate, {
      cx: 0,
      cy: h + 0.05,
      cz: off,
      sx: inner,
      sy: 0.025,
      sz: 0.025,
    });
  }
}
