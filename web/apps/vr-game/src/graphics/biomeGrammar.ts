import type { TileWalls, VirtualNodeKind } from "@vision-spaces/engine";
import type {
  Cardinal,
  CeilingKitId,
  CornerStyle,
  FloorKitId,
  WallKitId,
} from "../generators/core/types.js";
import { hashInt, toRomanNumeral } from "../generators/core/uvTools.js";

export interface NodeDecoration {
  readonly cornerStyle: CornerStyle;
  /** Per-face wall kit assignment (deterministic & persistent on backtracking). */
  readonly wallKits: Readonly<Record<Cardinal, WallKitId>>;
  readonly romanLabel: string | null;
  readonly floorKit: FloorKitId;
  readonly ceilingKit: CeilingKitId;
  readonly roomCornerPillar: boolean;
}

export interface DecorationOverrides {
  readonly showcaseKits?: boolean;
}

const CARDINALS: readonly Cardinal[] = ["N", "E", "S", "W"];

export const SHOWCASE_WALL_SEQUENCE: readonly WallKitId[] = [
  "sliding_bolt",
  "loose_stone",
  "fractured_cache",
  "concave_niche",
  "buttress_wall",
  "drainage_vent",
  "brick_plain",
  "brick_cracked",
  "irregular_stones",
  "timber_braced",
  "roman_plaque",
];

function wallKit(r: number): WallKitId {
  // One quarry and one construction vocabulary. Moisture changes the mix locally.
  if (r < 0.24) return "irregular_stones";
  if (r < 0.42) return "timber_braced";
  if (r < 0.55) return "buttress_wall";
  if (r < 0.66) return "brick_plain";
  if (r < 0.78) return "brick_cracked";
  if (r < 0.86) return "drainage_vent";
  if (r < 0.94) return "loose_stone";
  return r < .98 ? "fractured_cache" : "sliding_bolt";
}

/**
 * Deterministic visual biome & architectural style grammar.
 * Maps pure engine semantics `(worldSeed, virtualNodeId, kind, backboneIndex, walls)` to
 * registered procedural generator IDs while keeping `src/world/` 100% free of visual styles.
 */
export function computeNodeDecoration(
  worldSeed: number,
  virtualNodeId: number,
  kind: VirtualNodeKind,
  backboneIndex: number | null,
  walls: TileWalls,
  overrides?: DecorationOverrides
): NodeDecoration {
  const closedFaces = CARDINALS.filter((f) => walls[f]);
  const rFloor = hashInt(worldSeed, virtualNodeId, 2);
  const rCeil = hashInt(worldSeed, virtualNodeId, 3);
  const rFeature = hashInt(worldSeed, virtualNodeId, 4);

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
      cornerStyle: "stone_quoin",
      wallKits,
      romanLabel: toRomanNumeral(Math.max(1, step)),
      floorKit,
      ceilingKit,
      roomCornerPillar: false,
    };
  }

  const wallKits: Record<Cardinal, WallKitId> = {
    N: wallKit(hashInt(worldSeed, virtualNodeId, 21)),
    E: wallKit(hashInt(worldSeed, virtualNodeId, 22)),
    S: wallKit(hashInt(worldSeed, virtualNodeId, 23)),
    W: wallKit(hashInt(worldSeed, virtualNodeId, 24)),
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
  if (kind === "corridor" && rFloor < 0.18) {
    floorKit = "iron_grate";
  } else if (kind !== "room" && rFloor < 0.42) {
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
    cornerStyle,
    wallKits,
    romanLabel,
    floorKit,
    ceilingKit,
    roomCornerPillar,
  };
}
