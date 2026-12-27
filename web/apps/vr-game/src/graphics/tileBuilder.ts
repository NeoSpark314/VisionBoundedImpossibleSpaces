import * as THREE from "three";
import type { Tile, VisibleTileCell } from "@vision-spaces/engine";
import { gridToWorld, type GridTransform } from "../core/types.js";
import { GeometryBatcher, type BatchBuildStats } from "../generators/core/geometryBatcher.js";
import { getCeilingKit, getFloorKit, getWallKit } from "../generators/core/registry.js";
import {
  CORNER_POST_SIZE,
  type Cardinal,
  type WallMountAnchor,
  type WallSlot,
} from "../generators/core/types.js";
import { ensureGeneratorsRegistered } from "../generators/index.js";
import { emitCornerPilasters } from "../generators/structures/cornerPilasters.js";
import { emitDoorwayArchLintel, type DoorwayMark } from "../generators/structures/doorwayArches.js";
import {
  computeNodeDecoration,
  type DecorationOverrides,
  type NodeDecoration,
} from "./biomeGrammar.js";
import type { MaterialLibrary } from "./materialLibrary.js";
import type { WallSpanAssignment } from "./wallSpanPlanner.js";

export interface BuiltTileAssembly {
  readonly group: THREE.Group;
  readonly stats: BatchBuildStats;
  /** Geometric mount anchors (e.g., recessed alcove shelves) emitted by this tile's wall kits. */
  readonly mountAnchors: readonly WallMountAnchor[];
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
  readonly doorwayMarks?: Partial<Record<Cardinal, DoorwayMark>>;
  /** Optional per-wall gameplay slots (levers, plaques, wall buttons) kept clear of 3D masonry. */
  readonly wallSlots?: Partial<Record<Cardinal, WallSlot>>;
  /** Optional sliced multi-tile wall spans (`length >= 2`) planned across contiguous collinear walls. */
  readonly wallSpans?: Partial<Record<Cardinal, WallSpanAssignment>>;
  /** Dev-preview-only cutaway options (never set in gameplay). */
  readonly cutaway?: TileCutawayOptions;
  /** Dev-preview-only explicit decoration override for deterministic showcase dioramas. */
  readonly forcedDecoration?: NodeDecoration;
}

const ROOM_VAULT_EXTRA_HEIGHT = 0.3;

const WALL_FACES: readonly {
  dir: Cardinal;
  leftDir: Cardinal;
  rightDir: Cardinal;
  angleY: number;
  salt: number;
}[] = [
  { dir: "N", leftDir: "W", rightDir: "E", angleY: 0, salt: 1 },
  { dir: "S", leftDir: "E", rightDir: "W", angleY: Math.PI, salt: 2 },
  { dir: "E", leftDir: "N", rightDir: "S", angleY: -Math.PI / 2, salt: 3 },
  { dir: "W", leftDir: "S", rightDir: "N", angleY: Math.PI / 2, salt: 4 },
];

/**
 * Pure visual tile composer driven strictly by self-registered procedural generators.
 * Merges floor, ceiling, walls, pilasters, and doorway arches into 1 BufferGeometry per
 * material (~3–6 draw calls/tile) via `GeometryBatcher`. Static Rapier colliders are built
 * independently in `src/physics/tileColliders.ts`.
 */
export function buildTileAssembly(
  input: TileBuildInput,
  worldSeed: number,
  tf: GridTransform,
  mats: MaterialLibrary,
  overrides?: DecorationOverrides
): BuiltTileAssembly {
  ensureGeneratorsRegistered();

  const {
    cell,
    virtualCoord,
    backboneIndex,
    doorwayArches,
    wallSlots,
    wallSpans,
    cutaway,
    forcedDecoration,
  } = input;
  const group = new THREE.Group();

  const s = tf.tileSize;
  const yaw = tf.rotationYaw ?? 0;
  const center = gridToWorld(cell.tile, tf, 0);
  group.position.copy(center);
  group.rotation.y = yaw;

  if (!cell.isFloor || cell.virtualNodeId === null || cell.kind === null) {
    return { group, stats: { drawCalls: 0, triangles: 0 }, mountAnchors: [] };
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
  const phaseX = virtualCoord[0] * s;
  const phaseZ = virtualCoord[1] * s;

  // 1. Floor Kit
  getFloorKit(deco.floorKit).emit(
    {
      tileSize: s,
      virtualCoord,
      depthTier: deco.depthTier,
      kind: cell.kind,
      worldSeed,
      mats,
    },
    batcher
  );

  // 2. Ceiling Kit
  if (!cutaway?.hideCeiling) {
    getCeilingKit(deco.ceilingKit).emit(
      {
        tileSize: s,
        ceilingHeight: h,
        phaseX,
        phaseZ,
        depthTier: deco.depthTier,
        mats,
      },
      batcher
    );
  }

  // 3. Perimeter Wall Kits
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
  const mountAnchors: WallMountAnchor[] = [];

  for (const f of WALL_FACES) {
    if (!cell.walls[f.dir] || hiddenWallSet?.has(f.dir)) continue;

    const propHost = new THREE.Group();
    propHost.rotation.y = f.angleY;
    const spanAssign = wallSpans?.[f.dir];
    const kit = getWallKit(spanAssign ? spanAssign.kitId : deco.wallKits[f.dir]);
    const cosY = Math.cos(f.angleY);
    const sinY = Math.sin(f.angleY);
    batcher.withTransform(f.angleY, 0, 0, 0, () => {
      kit.emit(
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
          slot: wallSlots?.[f.dir],
          span: spanAssign
            ? {
                index: spanAssign.index,
                length: spanAssign.length,
                spanSeed: spanAssign.spanSeed,
                isRoomWall: spanAssign.isRoomWall,
              }
            : undefined,
          addMountAnchor: (a) => {
            // Rotate wall-face (faceX, faceY, faceZ) into tile-local space around Y by f.angleY
            const lx = a.faceX * cosY + a.faceZ * sinY;
            const lz = -a.faceX * sinY + a.faceZ * cosY;
            mountAnchors.push({
              kind: a.kind,
              cardinal: f.dir,
              localPos: [lx, a.faceY, lz],
              localYaw: f.angleY,
              width: a.width,
              depth: a.depth,
            });
          },
          mats,
        },
        batcher,
        propHost
      );
    });
    if (propHost.children.length > 0) {
      group.add(propHost);
    }
  }

  // 4. Concave 90-Degree Corner Pilasters / Sculpted Quoins
  emitCornerPilasters(
    batcher,
    s,
    h,
    visibleWalls,
    deco.cornerStyle,
    mats,
    deco.roomCornerPillar,
    worldSeed * 19 + cell.virtualNodeId
  );

  // 5. Overhead Doorway Arch Lintels
  const archSet = new Set(doorwayArches);
  for (const f of WALL_FACES) {
    if (!cell.walls[f.dir] && archSet.has(f.dir)) {
      batcher.withTransform(f.angleY, 0, 0, 0, () => {
        emitDoorwayArchLintel(batcher, s, tf.ceilingHeight, h, deco.cornerStyle, mats, input.doorwayMarks?.[f.dir]);
      });
    }
  }

  const stats = batcher.flushToGroup(group);
  return { group, stats, mountAnchors };
}
