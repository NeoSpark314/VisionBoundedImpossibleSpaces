import { emitDeckFloor, type DeckSlice } from "../generators/props/hero/liftDeck.js";
import { emitBalconyDoor } from "../generators/walls/balconyDoor.js";
import { emitPassageGate } from "../generators/walls/passageGate.js";
import * as THREE from "three";
import type { Tile, WalkableMask, VisibleTileCell } from "@vision-spaces/engine";
import { gridToWorld, rotateLocalXZ, type GridTransform } from "../core/types.js";
import { finish } from "../generators/core/steps.js";
import { GeometryBatcher, type BatchBuildStats } from "../generators/core/geometryBatcher.js";
import { getCeilingKit, getFloorKit, getWallKit } from "../generators/core/registry.js";
import { emitOutsideCorner } from "../generators/core/masonryRelief.js";
import { emitWallRubble } from "../generators/core/rubble.js";
import { hashInt, wallWorldUOrigin } from "../generators/core/uvTools.js";
import { turnCorner } from "../generators/core/wallCorners.js";
import { IRON_GRATE_WATER_Y } from "../generators/floors/ironGrateFloor.js";
import type { WaterDripSite } from "./atmosphere.js";
import {
  CORNER_POST_SIZE,
  type Cardinal,
  type VistaPortalAnchor,
  type WallBackingClearance,
  type WallKitId,
  type WallMountAnchor,
  type MechanismPart,
} from "../generators/core/types.js";
import { ensureGeneratorsRegistered } from "../generators/index.js";
import { emitCornerPilasters } from "../generators/structures/cornerPilasters.js";
import { emitDoorwayArchLintel, type DoorwayMark } from "../generators/structures/doorwayArches.js";
import {
  computeNodeDecoration,
  withPushStone,
  type DecorationOverrides,
  type NodeDecoration,
} from "./biomeGrammar.js";
import type { MaterialLibrary } from "./materialLibrary.js";
import { hasInteriorBacking, kitThatFits, type TileCorners, type WallSpanAssignment } from "./wallSpanPlanner.js";
import { excludeFromDecals } from "./surfaceDecal.js";

export interface BuiltTileAssembly {
  readonly suspension?: (x:number,z:number) => [number,number,number];
  readonly contacts?: import("../generators/core/contactGeometry.js").TileContacts;
  readonly group: THREE.Group;
  readonly stats: BatchBuildStats;
  /** Geometric mount anchors (e.g., recessed alcove shelves) emitted by this tile's wall kits. */
  readonly mountAnchors: readonly WallMountAnchor[];
  /** Pure geometric subterranean vista portal apertures emitted by perimeter windows or balconies. */
  readonly vistaPortals: readonly VistaPortalAnchor[];
  /** World-space position of flowing culvert water when this tile uses `iron_grate`. */
  readonly waterPos?: THREE.Vector3;
  /** Optional deterministic ceiling water-drip site for `AmbientWaterDrips`. */
  readonly dripSite?: WaterDripSite;
}

export interface TileCutawayOptions {
  /** Skip emitting ceiling geometry (for semi-open orthographic cutaway previews). */
  readonly hideCeiling?: boolean;
  /** Skip emitting specified wall faces while preserving corner pilasters & decoration keys. */
  readonly hideWalls?: readonly Cardinal[];
}

export interface TileBuildInput {
  readonly cell: VisibleTileCell;
  readonly deck?: DeckSlice;
  /** Live physical fit. Standalone art fixtures have no room boundary. */
  readonly liveShelves?: boolean;
  readonly playArea?: WalkableMask;
  readonly addMechanism?: (part: MechanismPart) => void;
  readonly virtualCoord: Tile;
  readonly backboneIndex: number | null;
  /** Open faces that transition between corridor <-> room or corridor <-> spur (framed with arch lintels). */
  readonly doorwayArches: readonly Cardinal[];
  readonly doorwayMarks?: Partial<Record<Cardinal, DoorwayMark>>;
  /** Optional sliced multi-tile wall spans (`length >= 2`) planned across contiguous collinear walls. */
  readonly wallSpans?: Partial<Record<Cardinal, WallSpanAssignment>>;
  /** Optional visibility-proven backing-cell clearance per closed wall face (defaults to `"corner_shared"`). */
  readonly backingClearance?: Partial<Record<Cardinal, WallBackingClearance>>;
  /** Optional `[straightL, straightR]` flags per closed face for continuous deep-mortar seams. */
  readonly straightEdges?: Partial<Record<Cardinal, readonly [boolean, boolean]>>;
  /** Outside corners shared with neighboring tiles. Omitted in isolated art fixtures. */
  readonly corners?: TileCorners;
  /** Optional sightline-safe vista flags per closed face (true iff occluded from all `d_inf >= 2` tiles). */
  readonly vistaSafe?: Partial<Record<Cardinal, boolean>>;
  /** Dev-preview-only cutaway options (never set in gameplay). */
  readonly cutaway?: TileCutawayOptions;
  /** This tile holds the push stone of the barred gate ahead. */
  readonly pushStone?: boolean;
  /** A puzzle builds this on one wall. */
  readonly puzzleWall?: { readonly kit: WallKitId; readonly side: Cardinal };
  /** A barred gate closes the open face `side`, and `stoneNode` holds its push stone. */
  readonly gate?: { readonly side: Cardinal; readonly stoneNode: number };
  /** Explicit room or fixture palette. */
  readonly forcedDecoration?: NodeDecoration;
  /** 1-indexed floor depth passed into `computeNodeDecoration` and wall kits. */
  readonly floorDepth?: number;
  /** Optional contextual quarry slate resolver (keeps `tileBuilder` decoupled from run state). */
  readonly resolveLoreIndex?: (tag: import("../generators/core/delverLore.js").LoreContextTag, seed: number) => number;
}

/**
 * Resolve the actual ceiling height of a tile while strictly respecting `maxCeilingHeight`
 * as the player's real physical ceiling cap:
 * - Vaulted rooms (`kind === "room"`) reach right up to `maxCeilingHeight` (never higher).
 * - Corridors & spurs step slightly lower when generous headroom is available so entering a
 *   chamber still feels lofty, tapering smoothly to 0 drop on low ceilings (`<= 2.08 m`).
 */
export function resolveTileCeilingHeight(
  maxCeilingHeight: number,
  kind: "corridor" | "room" | "spur",
  extraHeight?: number
): number {
  if (extraHeight !== undefined) {
    // Cap open-top lift shaft walls strictly below the Lower Gatehouse dock apron (`3.44 m`)
    // across all valid play-area ceilings (`1.9..3.0 m`) so arriving walls never protrude above the dock!
    return Math.min(3.4, maxCeilingHeight + extraHeight);
  }
  if (kind === "room") return maxCeilingHeight;
  const corridorDrop = Math.max(0, Math.min(0.14, (maxCeilingHeight - 2.08) * 0.55));
  return Math.round((maxCeilingHeight - corridorDrop) * 1000) / 1000;
}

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
 * material (~3–6 draw calls/tile) via `GeometryBatcher`. Wall kits emit contact intervals consumed by `src/physics/tileColliders.ts`.
 */
export function buildTileAssembly(...args: Parameters<typeof buildTileInSteps>): BuiltTileAssembly {
  return finish(buildTileInSteps(...args));
}

/** The same tile, in steps of at most one wall each, so that a frame during play never waits for a whole tile. */
export function* buildTileInSteps(
  input: TileBuildInput,
  worldSeed: number,
  tf: GridTransform,
  mats: MaterialLibrary,
  overrides?: DecorationOverrides
): Generator<void, BuiltTileAssembly> {
  ensureGeneratorsRegistered();

  const {
    cell,
    virtualCoord,
    backboneIndex,
    doorwayArches,
    wallSpans,
    cutaway,
    forcedDecoration,
  } = input;
  const group = new THREE.Group();
  const addMechanism = (part: MechanismPart) => {
    excludeFromDecals(part.root);
    input.addMechanism?.(part);
  };

  const s = tf.tileSize;
  const yaw = tf.rotationYaw ?? 0;
  const center = gridToWorld(cell.tile, tf, 0);
  group.position.copy(center);
  group.rotation.y = yaw;
  group.userData.nodeId = cell.virtualNodeId;
  group.userData.halfSize = s / 2;

  if (!cell.isFloor || cell.virtualNodeId === null || cell.kind === null) {
    return { group, stats: { drawCalls: 0, triangles: 0 }, mountAnchors: [], vistaPortals: [] };
  }

  const outerFaces: Partial<Record<Cardinal, boolean>> | undefined = input.playArea
    ? {
        N: cell.walls.N && !hasInteriorBacking(input.playArea, cell.tile, "N") && (input.vistaSafe?.N ?? true),
        E: cell.walls.E && !hasInteriorBacking(input.playArea, cell.tile, "E") && (input.vistaSafe?.E ?? true),
        S: cell.walls.S && !hasInteriorBacking(input.playArea, cell.tile, "S") && (input.vistaSafe?.S ?? true),
        W: cell.walls.W && !hasInteriorBacking(input.playArea, cell.tile, "W") && (input.vistaSafe?.W ?? true),
      }
    : undefined;

  const palette =
    forcedDecoration ??
    computeNodeDecoration(
      worldSeed,
      cell.virtualNodeId,
      cell.kind,
      backboneIndex,
      cell.walls,
      overrides,
      outerFaces,
      {
        floorDepth: input.floorDepth,
        roomId: cell.roomId,
        resolveLoreIndex: input.resolveLoreIndex,
      }
    );
  const dressed = input.pushStone ? withPushStone(palette, cell.walls, worldSeed, cell.virtualNodeId) : palette;
  const deco = input.puzzleWall ? { ...dressed, wallKits: { ...dressed.wallKits, [input.puzzleWall.side]: input.puzzleWall.kit } } : dressed;
  const h = resolveTileCeilingHeight(tf.ceilingHeight, cell.kind, deco.extraHeight);
  const corridorH = resolveTileCeilingHeight(tf.ceilingHeight, "corridor");

  const batcher = new GeometryBatcher(mats);
  const phaseX = virtualCoord[0] * s;
  const phaseZ = virtualCoord[1] * s;
  const vistaPortals: VistaPortalAnchor[] = [];

  // 1. Floor Kit (flush lift decks as direct tagged children of `group` so tile consumers keep
  //    flat mesh traversal while mid-dungeon lifts can hide only the oak planks cleanly)
  if (input.deck) {
    const deckBatch = new GeometryBatcher(mats);
    emitDeckFloor(deckBatch, mats, s, input.deck);
    const prevCount = group.children.length;
    deckBatch.flushToGroup(group);
    for (let i = prevCount; i < group.children.length; i++) {
      group.children[i]!.userData.isLiftDeck = true;
    }
  } else {
    getFloorKit(deco.floorKit).emit(
      {
        tileSize: s,
        virtualCoord,
        kind: cell.kind,
        worldSeed,
        mats,
      },
      batcher
    );
  }
  yield;

  const ceiling = deco.ceilingKit && getCeilingKit(deco.ceilingKit);
  if (ceiling && !cutaway?.hideCeiling) {
    ceiling.emit(
      {
        tileSize: s,
        ceilingHeight: h,
        phaseX,
        phaseZ,
        mats,
      },
      batcher
    );
  }
  yield;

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
  const contacts: import("../generators/core/contactGeometry.js").TileContacts = {
    height: h, openTop: !ceiling, postSize: pilasterSize, postMaterial: deco.cornerStyle === "timber_post" ? "wood" : "stone", faces: {},
  };

  for (const f of WALL_FACES) {
    if (!cell.walls[f.dir] || hiddenWallSet?.has(f.dir)) continue;

    const propHost = new THREE.Group();
    propHost.rotation.y = f.angleY;
    const planned = wallSpans?.[f.dir];
    const requested = getWallKit(planned?.kitId ?? deco.wallKits[f.dir]);
    const hasBacking = !input.playArea || hasInteriorBacking(input.playArea, cell.tile, f.dir, planned);
    const isOuterPerimeter = Boolean(input.playArea) && !hasBacking;
    const kit = kitThatFits(requested, input.playArea, cell.tile, f.dir, planned);
    const [straightL, straightR] = input.straightEdges?.[f.dir] ?? [false, false];
    const clearance: WallBackingClearance =
      hasBacking ? (input.backingClearance?.[f.dir] ?? "corner_shared") : "corner_shared";
    const cosY = Math.cos(f.angleY);
    const sinY = Math.sin(f.angleY);
    batcher.withTransform(f.angleY, 0, 0, 0, () => {
      kit.emit(
        {
          tileSize: s,
          wallHeight: h,
          cardinal: f.dir,
          contacts: contacts.faces[f.dir] = { boxes: [] },
          deepStone: kit.recessDepthRatio === 0 || clearance === "exclusive",
          deepEdgeL: straightL && !visibleWalls[f.leftDir],
          deepEdgeR: straightR && !visibleWalls[f.rightDir],
          backingClearance: clearance,
          isOuterPerimeter,
          virtualCoord,
          nodeId: cell.virtualNodeId!,
          worldSeed,
          faceSeed: worldSeed * 31 + cell.virtualNodeId! * 17 + f.salt,
          floorDepth: deco.floorDepth ?? input.floorDepth ?? 1,
          loreIndex: deco.loreIndex,
          romanLabel: deco.romanLabel,
          insetL: visibleWalls[f.leftDir] ? pilasterSize : 0,
          insetR: visibleWalls[f.rightDir] ? pilasterSize : 0,
          lineEnds: input.corners?.lineEnds[f.dir],
          addMechanism,
          span: planned
            ? {
                index: planned.index,
                length: planned.length,
                spanSeed: planned.spanSeed,
                isRoomWall: planned.isRoomWall,
              }
            : undefined,
          liveShelves: input.liveShelves,
          addMountAnchor: (a) => {
            // Rotate wall-face (faceX, faceY, faceZ) into tile-local space around Y by f.angleY
            const lx = a.faceX * cosY + a.faceZ * sinY;
            const lz = -a.faceX * sinY + a.faceZ * cosY;
            mountAnchors.push({
              kind: a.kind, urn: a.urn,
              cardinal: f.dir,
              localPos: [lx, a.faceY, lz],
              localYaw: f.angleY,
              width: a.width,
              depth: a.depth,
            });
          },
          addVistaPortal: (p) => {
            const lx = p.faceX * cosY + p.faceZ * sinY;
            const lz = -p.faceX * sinY + p.faceZ * cosY;
            vistaPortals.push({
              kind: p.kind,
              localPos: [lx, p.faceY, lz],
              localRot: [0, f.angleY, 0],
              width: p.width,
              height: p.height,
              isOuterPerimeter: p.isOuterPerimeter,
              motifSeed: p.motifSeed,
              gateKey: p.gateKey,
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
    yield;
    if (!input.deck && !kit.clearFoot && deco.floorKit !== "iron_grate") {
      batcher.withTransform(f.angleY, 0, 0, 0, () => emitWallRubble(batcher, mats.stoneBlock, {
        tileSize: s, insetL: visibleWalls[f.leftDir] ? pilasterSize : 0, insetR: visibleWalls[f.rightDir] ? pilasterSize : 0,
        phase: wallWorldUOrigin(virtualCoord, f.dir, s) + s / 2,
        seed: worldSeed * 23 + cell.virtualNodeId! * 7 + f.salt,
      }));
      yield;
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
  yield;

  // 4b. Outside corners of the walls this tile turns around
  for (const f of WALL_FACES) {
    if (!input.corners?.turns.includes(f.dir)) continue;
    batcher.withTransform(f.angleY, 0, 0, 0, () => emitOutsideCorner(batcher, mats, {
      corner: turnCorner(virtualCoord, f.dir, s, worldSeed),
      tileSize: s, wallHeight: h, worldSeed,
    }));
    yield;
  }

  // 5. Overhead Doorway Arch Lintels
  const archSet = new Set(doorwayArches);
  for (const f of WALL_FACES) {
    if (!cell.walls[f.dir] && archSet.has(f.dir)) {
      batcher.withTransform(f.angleY, 0, 0, 0, () => {
        emitDoorwayArchLintel(batcher, s, corridorH, h, deco.cornerStyle, mats, input.doorwayMarks?.[f.dir]);
      });
    }
  }

  // 5b. Physical Counterweighted Balcony Door sealing the archway of every Cliff Overlook Balcony
  if (cell.virtualNodeId !== null && vistaPortals.some((p) => p.kind === "balcony")) {
    const entryFace = WALL_FACES.find((f) => !cell.walls[f.dir]);
    if (entryFace) {
      emitBalconyDoor(mats, s, h, cell.virtualNodeId, entryFace.angleY, batcher, group, addMechanism);
    }
  }

  // 5c. Barred gate across the passage, raised by a push stone on the tile before it
  const gateFace = input.gate && WALL_FACES.find(f => f.dir === input.gate!.side);
  if (gateFace) emitPassageGate(mats, s, h, cell.virtualNodeId, input.gate!.stoneNode, gateFace.angleY, batcher, group, input.addMechanism);

  yield;

  // Separately movable wall parts are outside the static material batches.
  let draws = 0, triangles = 0;
  group.traverse(o => {
    if (!(o instanceof THREE.Mesh)) return;
    draws++;
    triangles += (o.geometry.index?.count ?? o.geometry.attributes.position!.count) / 3;
  });
  const shell = yield* batcher.flushInSteps(group);
  const stats = { drawCalls: shell.drawCalls + draws, triangles: shell.triangles + triangles };

  const hasWater = !input.deck && deco.floorKit === "iron_grate";
  const waterPos = hasWater ? new THREE.Vector3(center.x, IRON_GRATE_WATER_Y, center.z) : undefined;
  let dripSite: WaterDripSite | undefined;
  if (!input.deck && ceiling) {
    const dripRoll = hashInt(worldSeed, cell.virtualNodeId, 613);
    const shouldDrip =
      hasWater || (deco.ceilingKit === "shaft" && dripRoll < 0.55) || dripRoll < 0.18;
    if (shouldDrip) {
      const lx = (hashInt(worldSeed, cell.virtualNodeId, 617) - 0.5) * s * (hasWater ? 0.36 : 0.48);
      const lz = (hashInt(worldSeed, cell.virtualNodeId, 619) - 0.5) * s * (hasWater ? 0.36 : 0.48);
      const off = rotateLocalXZ(lx, lz, yaw);
      const [_, yMount] = ceiling.mount(s, h, lx, lz);
      dripSite = {
        id: cell.virtualNodeId,
        x: center.x + off.x,
        yTop: Math.min(h, yMount),
        yFloor: hasWater ? IRON_GRATE_WATER_Y : 0.002,
        z: center.z + off.z,
        intoWater: hasWater,
      };
    }
  }

  return { group, stats, mountAnchors, vistaPortals, contacts, waterPos, dripSite,
    suspension: ceiling ? (x,z) => ceiling.mount(s,h,x,z) : undefined };
}
