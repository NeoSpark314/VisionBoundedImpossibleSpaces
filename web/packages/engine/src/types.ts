/**
 * Public spatial types for @vision-spaces/engine.
 *
 * Game and explorer code only need these types; internal graph/automaton
 * structures stay encapsulated inside the engine.
 */

export type Tile = readonly [number, number];
export type TileKey = string;
export type VisibilityMode = "box" | "occ" | "plus";
export type TurnDir = -1 | 0 | 1; // -1 = Right (CW), 0 = Straight, +1 = Left (CCW)

export interface WalkableMask {
  readonly width: number;
  readonly height: number;
  /** Row-major or getter: blocked tiles are excluded from the physical play area. */
  readonly blocked: readonly Tile[];
}

export interface RoomSize {
  readonly width: number;
  readonly height: number;
}

export interface FloorPlanGraph {
  readonly width: number;
  readonly height: number;
  readonly pos: readonly Tile[];
  readonly edges: readonly (readonly [number, number])[];
}

export interface VerificationResult {
  readonly valid: boolean;
  readonly mode: VisibilityMode;
  readonly reason: string;
}

export type VirtualNodeKind = "corridor" | "room" | "spur";

export interface VirtualNode {
  readonly id: number;
  readonly tile: Tile;
  readonly virtualCoord: Tile;
  readonly kind: VirtualNodeKind;
  readonly roomId: number | null;
  readonly backboneIndex: number | null;
}

export interface PlacedRoom {
  readonly id: number;
  readonly origin: Tile;
  readonly width: number;
  readonly height: number;
  readonly role: "start" | "passthrough" | "final";
  readonly nodeIds: readonly number[];
  readonly doorNodeIds: readonly number[];
}

export interface TileWalls {
  readonly N: boolean;
  readonly E: boolean;
  readonly S: boolean;
  readonly W: boolean;
}

export interface VisibleTileCell {
  readonly tile: Tile;
  readonly isFloor: boolean;
  readonly isBlocked: boolean;
  readonly virtualNodeId: number | null;
  readonly kind: VirtualNodeKind | null;
  readonly roomId: number | null;
  readonly walls: TileWalls;
}

export interface VisibleWorld {
  readonly playerNodeId: number;
  readonly playerTile: Tile;
  readonly visibleNodeIds: readonly number[];
  readonly cells: readonly VisibleTileCell[];
}

export interface PhysicalGridSnapshot {
  readonly width: number;
  readonly height: number;
  readonly playerNodeId: number;
  readonly playerTile: Tile;
  readonly visibleBoxTiles: readonly Tile[];
  readonly overlapTiles: readonly Tile[];
  readonly visibleFloorTiles: readonly Tile[];
  readonly visibleNodeByTile: Readonly<Record<TileKey, number>>;
  readonly flippedTiles: readonly Tile[];
  readonly activeRoomIds: readonly number[];
}

export interface PlayAreaCapabilities {
  readonly width: number;
  readonly height: number;
  readonly walkableTiles: number;
  readonly numStates: number;
  readonly numEdges: number;
  readonly sccSizes: readonly number[];
  readonly dominantSccSize: number;
  readonly parryLambda: number;
  readonly parryEntropyBits: number;
  readonly canReconfigure: boolean;
  readonly canUnwind: boolean;
  readonly boundedWindingSccSize: number | null;
  readonly boundedWindingLambda: number | null;
  readonly supportedRoomSizes: readonly RoomSize[];
  readonly finalRoomMaxSteer: Readonly<Record<string, number | null>>;
}

export interface StartAnchor {
  /** Exact physical grid origin of the start chamber (or exact 1x1 lift tile on corridor-only grids). */
  readonly origin: Tile;
  /** Exact physical tile the player is already standing on (preserved with zero VR teleportation). */
  readonly startTile?: Tile;
  /** Previous floor's doorway or corridor neighbor tile to avoid so the new floor opens a fresh heading when possible. */
  readonly avoidDoorTile?: Tile;
}

export interface SessionConfig {
  readonly playArea: WalkableMask;
  /** Maximum |W(t)| in quarter-turns (e.g., 4 = +-360 deg). Null disables cap. */
  readonly maxWinding?: number | null;
  /** Straightness tilt beta (0 = Parry max-entropy, >0 = straighter). */
  readonly straightness?: number;
  /** Online revisit-repulsion strength alpha >= 0 (0 = off, 15-30 recommended). */
  readonly revisitAvoidance?: number;
  /** Deterministic PRNG seed. */
  readonly seed?: number;
}

export interface SessionTelemetry {
  readonly totalNodes: number;
  readonly backboneLength: number;
  readonly uniquePhysicalTilesVisited: number;
  readonly windingSeries: readonly number[];
  readonly currentWinding: number;
  readonly maxAbsWinding: number;
  readonly minRevisitGap: number | null;
  readonly lastRevisitGap: number | null;
  readonly totalWallFlips: number;
  readonly validBox: boolean;
  readonly validOcc: boolean;
}
