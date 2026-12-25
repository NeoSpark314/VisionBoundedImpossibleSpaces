import type { TileWalls, VirtualNodeKind } from "@vision-spaces/engine";

export type Cardinal = "N" | "E" | "S" | "W";
export type BiomeId = "hewn_crypt" | "timber_catacombs" | "mossy_cistern" | "ancient_sanctum";
export type CornerStyle = "stone_quoin" | "timber_post" | "iron_rib";

export type WallKitId =
  | "brick_plain"
  | "brick_cracked"
  | "irregular_stones"
  | "timber_braced"
  | "concave_niche"
  | "roman_plaque";

export type FloorKitId = "flagstone" | "cobble" | "iron_grate";
export type CeilingKitId = "slab" | "timber_rafters" | "shaft" | "room_vault";

export interface NodeDecoration {
  readonly biome: BiomeId;
  readonly cornerStyle: CornerStyle;
  /** Per-face wall kit assignment (deterministic & persistent on backtracking). */
  readonly wallKits: Readonly<Record<Cardinal, WallKitId>>;
  readonly romanLabel: string | null;
  readonly floorKit: FloorKitId;
  readonly ceilingKit: CeilingKitId;
  readonly roomCornerPillar: boolean;
}

const CARDINALS: readonly Cardinal[] = ["N", "E", "S", "W"];

function hashInt(seed: number, id: number, salt: number): number {
  let h =
    Math.imul(seed ^ 0x9e3779b9, 2654435761) ^
    Math.imul(id + 1, 2246822519) ^
    Math.imul(salt + 3, 3266489917);
  h = Math.imul(h ^ (h >>> 15), 2246822519);
  h = Math.imul(h ^ (h >>> 13), 3266489917);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function toRomanNumeral(num: number): string {
  if (num <= 0) return "I";
  const table: readonly (readonly [number, string])[] = [
    [1000, "M"],
    [900, "CM"],
    [500, "D"],
    [400, "CD"],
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
 * Coherent spatial progression along virtual depth (`backboneIndex` / `virtualNodeId`),
 * with soft +-3-step transition zones so biomes blend organically instead of snapping harshly.
 */
export function selectBiome(
  worldSeed: number,
  virtualNodeId: number,
  backboneIndex: number | null,
  kind: VirtualNodeKind
): BiomeId {
  const depth = backboneIndex ?? virtualNodeId;
  const blend = (hashInt(worldSeed, virtualNodeId, 11) - 0.5) * 6; // +-3 steps smooth transition
  const d = depth + blend;

  if (kind === "room" && depth >= 45) return "ancient_sanctum";
  if (d < 15) return "hewn_crypt";
  if (d < 35) return "timber_catacombs";
  if (d < 60) return "mossy_cistern";
  return "ancient_sanctum";
}

function defaultWallForBiome(biome: BiomeId, r: number): WallKitId {
  switch (biome) {
    case "hewn_crypt":
      return r < 0.65 ? "brick_plain" : "brick_cracked";
    case "timber_catacombs":
      return r < 0.52 ? "timber_braced" : r < 0.8 ? "brick_cracked" : "brick_plain";
    case "mossy_cistern":
      return r < 0.65 ? "irregular_stones" : "brick_cracked";
    case "ancient_sanctum":
      return r < 0.72 ? "brick_plain" : "irregular_stones";
  }
}

export interface DecorationOverrides {
  readonly biomeOverride?: "auto" | BiomeId;
  readonly showcaseKits?: boolean;
}

const SHOWCASE_WALL_SEQUENCE: readonly WallKitId[] = [
  "brick_plain",
  "brick_cracked",
  "irregular_stones",
  "timber_braced",
  "concave_niche",
  "roman_plaque",
];

/**
 * Deterministic per-virtualNodeId architectural grammar.
 * Keyed strictly by `(worldSeed, virtualNodeId, kind, backboneIndex, walls)` so backtracking
 * reproduces every brick crack, timber beam, niche, grate, and Roman plaque identically.
 * Optional `overrides` support Debug Mode (forced biome or sequential kit showcase).
 */
export function computeNodeDecoration(
  worldSeed: number,
  virtualNodeId: number,
  kind: VirtualNodeKind,
  backboneIndex: number | null,
  walls: TileWalls,
  overrides?: DecorationOverrides
): NodeDecoration {
  const biome =
    overrides?.biomeOverride && overrides.biomeOverride !== "auto"
      ? overrides.biomeOverride
      : selectBiome(worldSeed, virtualNodeId, backboneIndex, kind);
  const closedFaces = CARDINALS.filter((f) => walls[f]);

  const cornerStyle: CornerStyle =
    biome === "timber_catacombs"
      ? "timber_post"
      : biome === "mossy_cistern"
        ? "iron_rib"
        : "stone_quoin";

  // Debug Showcase Mode: deterministically cycle every wall/floor/ceiling kit on consecutive steps
  if (overrides?.showcaseKits && kind === "corridor") {
    const step = backboneIndex ?? virtualNodeId;
    const primaryKit = SHOWCASE_WALL_SEQUENCE[Math.abs(step) % SHOWCASE_WALL_SEQUENCE.length]!;
    const secondaryKit = SHOWCASE_WALL_SEQUENCE[(Math.abs(step) + 1) % SHOWCASE_WALL_SEQUENCE.length]!;
    const wallKits: Record<Cardinal, WallKitId> = {
      N: primaryKit,
      S: primaryKit,
      E: secondaryKit,
      W: secondaryKit,
    };
    const floorKit: FloorKitId =
      step % 3 === 0 ? "iron_grate" : step % 3 === 1 ? "cobble" : "flagstone";
    const ceilingKit: CeilingKitId =
      step % 3 === 0 ? "shaft" : step % 3 === 1 ? "timber_rafters" : "slab";
    return {
      biome,
      cornerStyle,
      wallKits,
      romanLabel: toRomanNumeral(Math.max(1, step)),
      floorKit,
      ceilingKit,
      roomCornerPillar: false,
    };
  }

  const rFloor = hashInt(worldSeed, virtualNodeId, 2);
  const rCeil = hashInt(worldSeed, virtualNodeId, 3);
  const rFeature = hashInt(worldSeed, virtualNodeId, 4);

  // Per-face base wall kit matched to biome (strictly independent per cardinal face!)
  const wallKits: Record<Cardinal, WallKitId> = {
    N: defaultWallForBiome(biome, hashInt(worldSeed, virtualNodeId, 21)),
    E: defaultWallForBiome(biome, hashInt(worldSeed, virtualNodeId, 22)),
    S: defaultWallForBiome(biome, hashInt(worldSeed, virtualNodeId, 23)),
    W: defaultWallForBiome(biome, hashInt(worldSeed, virtualNodeId, 24)),
  };

  let romanLabel: string | null = null;
  if (
    kind === "corridor" &&
    backboneIndex !== null &&
    backboneIndex > 0 &&
    backboneIndex % 5 === 0
  ) {
    // Pick a deterministic preferred face order independent of `closedFaces.length`
    const startOff = Math.floor(rFeature * 4);
    for (let k = 0; k < 4; k++) {
      const f = CARDINALS[(startOff + k) % 4]!;
      if (walls[f]) {
        wallKits[f] = "roman_plaque";
        romanLabel = toRomanNumeral(backboneIndex);
        break;
      }
    }
  } else {
    // Assign concave niches per cardinal face independently (zero cross-face coupling;
    // perpendicular niches on the same tile are already provably corner-safe: 0.22 + 0.22 <= 0.46)
    const nicheProb = kind === "spur" ? 0.34 : kind === "room" ? 0.14 : 0.13;
    for (let i = 0; i < CARDINALS.length; i++) {
      const f = CARDINALS[i]!;
      if (walls[f] && hashInt(worldSeed, virtualNodeId, 50 + i) < nicheProb) {
        wallKits[f] = "concave_niche";
      }
    }
  }

  let floorKit: FloorKitId = "flagstone";
  if (kind === "corridor" && rFloor < (biome === "timber_catacombs" || biome === "mossy_cistern" ? 0.26 : 0.14)) {
    floorKit = "iron_grate";
  } else if (biome === "mossy_cistern" && kind !== "room") {
    floorKit = "cobble";
  }

  let ceilingKit: CeilingKitId = "slab";
  if (kind === "room") {
    ceilingKit = "room_vault";
  } else if (biome === "timber_catacombs" && rCeil < 0.55) {
    ceilingKit = "timber_rafters";
  } else if (kind !== "spur" && rCeil < 0.22) {
    ceilingKit = "shaft";
  }

  const roomCornerPillar = kind === "room" && closedFaces.length >= 2 && rFeature > 0.45;

  return {
    biome,
    cornerStyle,
    wallKits,
    romanLabel,
    floorKit,
    ceilingKit,
    roomCornerPillar,
  };
}
