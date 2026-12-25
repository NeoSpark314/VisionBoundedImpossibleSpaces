import type { TileWalls, VirtualNodeKind } from "@vision-spaces/engine";

export type Cardinal = "N" | "E" | "S" | "W";
export type WallMaterialVariant = "mossy" | "dry" | "damp" | "room";
export type FloorVariant = "flagstone" | "iron_grate";
export type CeilingVariant = "slab" | "shaft";

export interface NodeDecoration {
  readonly wallVariant: WallMaterialVariant;
  readonly floorVariant: FloorVariant;
  readonly ceilingVariant: CeilingVariant;
  /** Optional wall face carved into a concave storage/relic niche. */
  readonly nicheFace: Cardinal | null;
  /** Optional chiseled Roman numeral milestone plaque on a solid wall face. */
  readonly romanPlaque: { readonly face: Cardinal; readonly label: string } | null;
  /** Optional decorative corner pillar inside rigid rooms. */
  readonly roomCornerPillar: boolean;
}

const CARDINALS: readonly Cardinal[] = ["N", "E", "S", "W"];

function hashInt(seed: number, id: number, salt: number): number {
  let h = Math.imul(seed ^ 0x9e3779b9, 2654435761) ^ Math.imul(id + 1, 2246822519) ^ Math.imul(salt + 3, 3266489917);
  h = Math.imul(h ^ (h >>> 15), 2246822519);
  h = Math.imul(h ^ (h >>> 13), 3266489917);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function toRomanNumeral(num: number): string {
  if (num <= 0) return "I";
  const table: readonly (readonly [number, string])[] = [
    [100, "C"],
    [90, "XC"],
    [50, "L"],
    [40, "XL"],
    [10, "X"],
    [9, "IX"],
    [5, "V"],
    [4, "IV"],
    [1, "I"],
  ];
  let n = num;
  let out = "";
  for (const [val, sym] of table) {
    while (n >= val) {
      out += sym;
      n -= val;
    }
  }
  return out;
}

/**
 * Deterministic per-virtualNodeId architectural metadata.
 * Because every decoration depends only on `(worldSeed, virtualNodeId, kind, walls)`,
 * rooms, niches, grates, and Roman milestone plaques remain 100% persistent when backtracking.
 */
export function computeNodeDecoration(
  worldSeed: number,
  virtualNodeId: number,
  kind: VirtualNodeKind,
  backboneIndex: number | null,
  walls: TileWalls
): NodeDecoration {
  const closedFaces = CARDINALS.filter((f) => walls[f]);
  const rWall = hashInt(worldSeed, virtualNodeId, 1);
  const rFloor = hashInt(worldSeed, virtualNodeId, 2);
  const rCeil = hashInt(worldSeed, virtualNodeId, 3);
  const rFeature = hashInt(worldSeed, virtualNodeId, 4);

  let wallVariant: WallMaterialVariant;
  if (kind === "room") {
    wallVariant = "room";
  } else if (rWall < 0.45) {
    wallVariant = "mossy";
  } else if (rWall < 0.78) {
    wallVariant = "dry";
  } else {
    wallVariant = "damp";
  }

  const floorVariant: FloorVariant =
    kind === "corridor" && rFloor < 0.2 ? "iron_grate" : "flagstone";
  const ceilingVariant: CeilingVariant =
    kind !== "spur" && rCeil < 0.2 ? "shaft" : "slab";

  let romanPlaque: NodeDecoration["romanPlaque"] = null;
  let nicheFace: Cardinal | null = null;

  if (closedFaces.length > 0) {
    // Place chiseled Roman numeral milestone every 5 virtual corridor steps
    if (
      kind === "corridor" &&
      backboneIndex !== null &&
      backboneIndex > 0 &&
      backboneIndex % 5 === 0
    ) {
      const f = closedFaces[Math.floor(rFeature * closedFaces.length)]!;
      romanPlaque = { face: f, label: toRomanNumeral(backboneIndex) };
    } else if (kind === "spur" || (kind === "corridor" && rFeature < 0.28) || (kind === "room" && rFeature < 0.22)) {
      // Carve a concave stone niche into one closed wall face (spurs always get a treasure/relic niche!)
      const f = closedFaces[Math.floor(hashInt(worldSeed, virtualNodeId, 5) * closedFaces.length)]!;
      nicheFace = f;
    }
  }

  const roomCornerPillar = kind === "room" && closedFaces.length >= 2 && rFeature > 0.55;

  return {
    wallVariant,
    floorVariant,
    ceilingVariant,
    nicheFace,
    romanPlaque,
    roomCornerPillar,
  };
}
