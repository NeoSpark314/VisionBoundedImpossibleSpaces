import type { TileWalls, VirtualNodeKind } from "@vision-spaces/engine";

export type Cardinal = "N" | "E" | "S" | "W";

/**
 * Unified weathered-stone crypt progression tiers (same cohesive quarry limestone visual language,
 * gradually shifting lower-wall dampness, moss height, cracking, and architectural wear with depth).
 */
export type DepthTier = "upper" | "damp" | "deep";
export type CornerStyle = "stone_quoin" | "timber_post";

export type WallKitId =
  | "brick_plain"
  | "sconce_wall"
  | "brick_cracked"
  | "irregular_stones"
  | "buttress_wall"
  | "drainage_vent"
  | "timber_braced"
  | "concave_niche"
  | "roman_plaque";

export type FloorKitId = "flagstone" | "cobble" | "iron_grate";
export type CeilingKitId = "slab" | "timber_rafters" | "shaft" | "room_vault";

export interface NodeDecoration {
  readonly depthTier: DepthTier;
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
 * Smooth spatial wear/dampness progression along virtual depth (`backboneIndex` / `virtualNodeId`),
 * with soft +-3-step transition zones so masonry ages organically as you descend deeper.
 */
export function selectDepthTier(
  worldSeed: number,
  virtualNodeId: number,
  backboneIndex: number | null
): DepthTier {
  const depth = backboneIndex ?? virtualNodeId;
  const blend = (hashInt(worldSeed, virtualNodeId, 11) - 0.5) * 6;
  const d = depth + blend;
  if (d < 20) return "upper";
  if (d < 45) return "damp";
  return "deep";
}

function defaultWallForTier(tier: DepthTier, r: number): WallKitId {
  switch (tier) {
    case "upper":
      if (r < 0.34) return "brick_plain";
      if (r < 0.54) return "sconce_wall";
      if (r < 0.72) return "buttress_wall";
      if (r < 0.85) return "drainage_vent";
      if (r < 0.94) return "brick_cracked";
      return "timber_braced";
    case "damp":
      if (r < 0.28) return "irregular_stones";
      if (r < 0.48) return "drainage_vent";
      if (r < 0.66) return "buttress_wall";
      if (r < 0.8) return "brick_cracked";
      if (r < 0.9) return "sconce_wall";
      return "timber_braced";
    case "deep":
      if (r < 0.28) return "brick_cracked";
      if (r < 0.48) return "irregular_stones";
      if (r < 0.68) return "buttress_wall";
      if (r < 0.84) return "sconce_wall";
      return "drainage_vent";
  }
}

export interface DecorationOverrides {
  readonly tierOverride?: "auto" | DepthTier;
  readonly showcaseKits?: boolean;
}

export const SHOWCASE_WALL_SEQUENCE: readonly WallKitId[] = [
  "sconce_wall",
  "concave_niche",
  "buttress_wall",
  "drainage_vent",
  "brick_plain",
  "brick_cracked",
  "irregular_stones",
  "timber_braced",
  "roman_plaque",
];

/**
 * Deterministic per-virtualNodeId architectural grammar.
 * Keyed strictly by `(worldSeed, virtualNodeId, kind, backboneIndex, walls)` so backtracking
 * reproduces every stone course, alcove, buttress, drainage grate, and Roman plaque identically.
 */
export function computeNodeDecoration(
  worldSeed: number,
  virtualNodeId: number,
  kind: VirtualNodeKind,
  backboneIndex: number | null,
  walls: TileWalls,
  overrides?: DecorationOverrides
): NodeDecoration {
  const depthTier =
    overrides?.tierOverride && overrides.tierOverride !== "auto"
      ? overrides.tierOverride
      : selectDepthTier(worldSeed, virtualNodeId, backboneIndex);
  const closedFaces = CARDINALS.filter((f) => walls[f]);
  const rFloor = hashInt(worldSeed, virtualNodeId, 2);
  const rCeil = hashInt(worldSeed, virtualNodeId, 3);
  const rFeature = hashInt(worldSeed, virtualNodeId, 4);

  // Cohesive sculpted limestone corner quoins throughout the crypt (occasional timber support posts)
  const cornerStyle: CornerStyle =
    kind === "corridor" && rFeature < 0.14 ? "timber_post" : "stone_quoin";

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
      depthTier,
      cornerStyle: "stone_quoin",
      wallKits,
      romanLabel: toRomanNumeral(Math.max(1, step)),
      floorKit,
      ceilingKit,
      roomCornerPillar: false,
    };
  }

  const wallKits: Record<Cardinal, WallKitId> = {
    N: defaultWallForTier(depthTier, hashInt(worldSeed, virtualNodeId, 21)),
    E: defaultWallForTier(depthTier, hashInt(worldSeed, virtualNodeId, 22)),
    S: defaultWallForTier(depthTier, hashInt(worldSeed, virtualNodeId, 23)),
    W: defaultWallForTier(depthTier, hashInt(worldSeed, virtualNodeId, 24)),
  };

  let romanLabel: string | null = null;
  if (
    kind === "corridor" &&
    backboneIndex !== null &&
    backboneIndex > 0 &&
    backboneIndex % 5 === 0
  ) {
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
    const nicheProb = kind === "spur" ? 0.34 : kind === "room" ? 0.16 : 0.14;
    for (let i = 0; i < CARDINALS.length; i++) {
      const f = CARDINALS[i]!;
      if (walls[f] && hashInt(worldSeed, virtualNodeId, 50 + i) < nicheProb) {
        wallKits[f] = "concave_niche";
      }
    }
  }

  let floorKit: FloorKitId = "flagstone";
  if (kind === "corridor" && rFloor < (depthTier === "damp" ? 0.24 : 0.14)) {
    floorKit = "iron_grate";
  } else if (depthTier === "damp" && kind !== "room" && rFloor < 0.6) {
    floorKit = "cobble";
  }

  let ceilingKit: CeilingKitId = "slab";
  if (kind === "room") {
    ceilingKit = "room_vault";
  } else if (rCeil < 0.24) {
    ceilingKit = "timber_rafters";
  } else if (kind !== "spur" && rCeil < 0.44) {
    ceilingKit = "shaft";
  }

  const roomCornerPillar = kind === "room" && closedFaces.length >= 2 && rFeature > 0.45;

  return {
    depthTier,
    cornerStyle,
    wallKits,
    romanLabel,
    floorKit,
    ceilingKit,
    roomCornerPillar,
  };
}
