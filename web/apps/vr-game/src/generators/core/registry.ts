import type * as THREE from "three";
import type { Tile, VirtualNodeKind } from "@vision-spaces/engine";
import type { MaterialLibrary } from "../../graphics/materialLibrary.js";
import type { GeometryBatcher } from "./geometryBatcher.js";
import type {
  Cardinal,
  CeilingKitId,
  FloorKitId,
  PropArtStatus,
  PropBuildResult,
  PropCategory,
  WallKitId,
  WallBackingClearance,
  WallLineEnds,
  WallMountAnchor,
  MechanismPart,
  WallSlot,
  WallSpanContext,
  VistaPortalKind,
} from "./types.js";

export interface WallBuildContext {
  readonly contacts?: import("./contactGeometry.js").WallContacts;
  /** Purely visual quarry mortar setback behind the solid wall plane. */
  readonly deepStone?: boolean;
  /** Keep full quarry mortar setback continuously across the left (-X) or right (+X) straight tile seam. */
  readonly deepEdgeL?: boolean;
  readonly deepEdgeR?: boolean;
  /** Visibility-proven backing-cell clearance behind this wall face (defaults to `"corner_shared"`). */
  readonly backingClearance?: WallBackingClearance;
  /** True when this face sits on the outer physical perimeter of the play area (`!hasInteriorBacking`). */
  readonly isOuterPerimeter?: boolean;
  readonly tileSize: number;
  readonly wallHeight: number;
  readonly cardinal: Cardinal;
  readonly virtualCoord: Tile;
  readonly nodeId: number;
  readonly worldSeed: number;
  readonly faceSeed: number;
  /** 1-indexed dungeon floor depth (`1..3`, defaults to `1` in standalone previews). */
  readonly floorDepth?: number;
  /** Selected quarry delver slate inscription index when emitting `delver_slate`. */
  readonly loreIndex?: number;
  readonly addMechanism?: (part: MechanismPart) => void;
  readonly romanLabel: string | null;
  /** Width of any concave corner pilaster on the left (-X) edge of this face (0 if open/straight). */
  readonly insetL: number;
  /** Width of any concave corner pilaster on the right (+X) edge of this face (0 if open/straight). */
  readonly insetR: number;
  /** Whole tiles from the left and right end of this face to an outside corner on the same wall line. */
  readonly lineEnds?: WallLineEnds;
  /** Optional gameplay/architectural wall slot (lever mount, plaque, niche) kept clear of masonry. */
  readonly slot?: WallSlot;
  /** Present when this face is one slice of a contiguous multi-tile wall structure (`length >= 2`). */
  readonly span?: WallSpanContext;
  /** Optional callback to publish geometric mount anchors (e.g., alcove shelf surface) in wall-face coordinates. */
  readonly liveShelves?: boolean;
  readonly addMountAnchor?: (anchor: {
    readonly urn?: WallMountAnchor["urn"];
    readonly kind: WallMountAnchor["kind"];
    readonly faceX: number;
    readonly faceY: number;
    readonly faceZ: number;
    readonly width: number;
    readonly depth: number;
  }) => void;
  readonly addVistaPortal?: (portal: {
    readonly kind: VistaPortalKind;
    readonly faceX: number;
    readonly faceY: number;
    readonly faceZ: number;
    readonly width: number;
    readonly height: number;
    readonly isOuterPerimeter: boolean;
    readonly motifSeed: number;
    readonly gateKey?: string;
  }) => void;
  readonly mats: MaterialLibrary;
}

export interface WallKitSpec {
  /** Opt into ordinary passage selection. Stable ordering preserves existing seeds. */
  readonly passage?: { order: number; weight: number };
  readonly id: WallKitId;
  readonly label?: string;
  /** Permit this recessed wall kit on outer-perimeter faces (sealed by bars/parapet, no physical opening). */
  readonly allowOuterPerimeter?: boolean;
  /** This kit opens the gate behind its tile, with these loose items and how many of each. */
  readonly opensGate?: Readonly<Record<string, number>>;
  /** Works only on a wall that no other tile can see from behind (`backingClearance === "exclusive"`). */
  readonly needsDepth?: boolean;
  /** Art production status (`"placeholder"` until upgraded by the art/geometry pass). */
  readonly artStatus?: PropArtStatus;
  /** Short 1-line sculpting brief shown in Generator Studio (`preview.html?mode=walls`). */
  readonly artBrief?: string;
  /**
   * Supported contiguous tile span lengths (defaults to `[1]` for single-tile walls).
   * Multi-tile kits declare e.g. `[2]` or `[2, 3]` and read `ctx.span` to emit Left/Center/Right slices.
   */
  readonly supportedSpanLengths?: readonly number[];
  /** Half-width of any outward recess as a fraction of tileSize (0 if solid). */
  readonly recessHalfWidthRatio: number;
  /** Outward recess depth as a fraction of tileSize (0 if solid). */
  readonly recessDepthRatio: number;
  /** Maximum inward protrusion at chest height (0.8..1.8 m) as a fraction of tileSize. */
  readonly maxChestProtrusionRatio: number;
  /** Keep fallen rubble away from the foot of this wall, for water channels and lift machinery. */
  readonly clearFoot?: boolean;
  /** Emit this wall face's composable layers into a shared GeometryBatcher. */
  readonly emit: (ctx: WallBuildContext, batcher: GeometryBatcher, propHost: THREE.Group) => void;
}

export interface FloorBuildContext {
  readonly tileSize: number;
  readonly virtualCoord: Tile;
  readonly kind: VirtualNodeKind;
  readonly worldSeed: number;
  readonly mats: MaterialLibrary;
}

export interface FloorKitSpec {
  readonly id: FloorKitId;
  readonly label?: string;
  readonly emit: (ctx: FloorBuildContext, batcher: GeometryBatcher) => void;
}

export interface CeilingBuildContext {
  readonly tileSize: number;
  readonly ceilingHeight: number;
  readonly phaseX: number;
  readonly phaseZ: number;
  readonly mats: MaterialLibrary;
}

export interface CeilingKitSpec {
  /** Resolve a planned anchor onto actual supporting geometry in tile metres. */
  readonly mount: (size: number, height: number, x: number, z: number) => [number, number, number];
  readonly id: CeilingKitId;
  readonly label?: string;
  readonly emit: (ctx: CeilingBuildContext, batcher: GeometryBatcher) => void;
}

export interface PropGeneratorSpec<
  TSockets extends Record<string, unknown> = Record<string, unknown>,
  TParams = Record<string, never>,
> {
  readonly id: string;
  readonly label: string;
  readonly category: PropCategory;
  /** Art production status (`"placeholder"` until upgraded by the art/geometry pass). */
  readonly artStatus?: PropArtStatus;
  /** Short 1-line sculpting brief shown to the art team in Generator Studio (`preview.html`). */
  readonly artBrief?: string;
  /** Period of the integer variation seed for physically spawnable props. */
  readonly variantCount?: number;
  /** Required named socket keys validated by automated generator contract tests. */
  readonly requiredSockets: readonly (keyof TSockets & string)[];
  readonly build: (mats: MaterialLibrary, params?: TParams, seed?: number) => PropBuildResult<TSockets>;
}

const wallKits = new Map<string, WallKitSpec>();
const floorKits = new Map<string, FloorKitSpec>();
const ceilingKits = new Map<string, CeilingKitSpec>();
const propGenerators = new Map<string, PropGeneratorSpec<Record<string, unknown>, unknown>>();

let passage: WallKitSpec[] = [];
let totalWeight = 0;

export function passageWall(roll: number): WallKitId {
  let sum = 0;
  for (const kit of passage) {
    sum += kit.passage!.weight;
    if (roll < sum / totalWeight) return kit.id;
  }
  if (!passage.length) throw new Error("Register passage walls before decoration");
  return passage[passage.length - 1]!.id;
}

export function registerWallKit(spec: WallKitSpec): void {
  if (spec.passage && !(Number.isFinite(spec.passage.weight) && spec.passage.weight > 0))
    throw new Error("Invalid passage weight for " + spec.id);
  wallKits.set(spec.id, spec);
  passage = [...wallKits.values()].filter(k => k.passage).sort((a,b) => a.passage!.order - b.passage!.order);
  totalWeight = passage.reduce((sum,k) => sum + k.passage!.weight, 0);
}

export function getWallKit(id: WallKitId): WallKitSpec {
  const spec = wallKits.get(id);
  if (!spec) throw new Error(`Unknown procedural wall kit: "${id}"`);
  return spec;
}

export function listWallKits(): readonly WallKitSpec[] {
  return [...wallKits.values()];
}

/** Return registered wall kits that support multi-tile spans (optionally filtered to `spanLength`). */
export function listMultiTileWallKits(spanLength?: number): readonly WallKitSpec[] {
  return [...wallKits.values()].filter((k) => {
    const lens = k.supportedSpanLengths;
    if (!lens || lens.length === 0) return false;
    return spanLength === undefined ? lens.some((l) => l >= 2) : lens.includes(spanLength);
  });
}

export function registerFloorKit(spec: FloorKitSpec): void {
  floorKits.set(spec.id, spec);
}

export function getFloorKit(id: FloorKitId): FloorKitSpec {
  const spec = floorKits.get(id);
  if (!spec) throw new Error(`Unknown procedural floor kit: "${id}"`);
  return spec;
}

export function listFloorKits(): readonly FloorKitSpec[] {
  return [...floorKits.values()];
}

export function registerCeilingKit(spec: CeilingKitSpec): void {
  ceilingKits.set(spec.id, spec);
}

export function getCeilingKit(id: CeilingKitId): CeilingKitSpec {
  const spec = ceilingKits.get(id);
  if (!spec) throw new Error(`Unknown procedural ceiling kit: "${id}"`);
  return spec;
}

export function listCeilingKits(): readonly CeilingKitSpec[] {
  return [...ceilingKits.values()];
}

export function registerPropGenerator<
  TSockets extends Record<string, unknown>,
  TParams = Record<string, never>,
>(spec: PropGeneratorSpec<TSockets, TParams>): void {
  propGenerators.set(spec.id, spec as unknown as PropGeneratorSpec<Record<string, unknown>, unknown>);
}

export function getPropGenerator<
  TSockets extends Record<string, unknown> = Record<string, unknown>,
  TParams = Record<string, never>,
>(id: string): PropGeneratorSpec<TSockets, TParams> {
  const spec = propGenerators.get(id);
  if (!spec) throw new Error(`Unknown procedural prop generator: "${id}"`);
  return spec as unknown as PropGeneratorSpec<TSockets, TParams>;
}

export function listPropGenerators(category?: PropCategory): readonly PropGeneratorSpec[] {
  const all = [...propGenerators.values()];
  return category ? all.filter((p) => p.category === category) : all;
}
