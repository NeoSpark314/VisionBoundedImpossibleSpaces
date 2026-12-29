import { passageWall } from "../generators/core/registry.js";
import { ensureGeneratorsRegistered } from "../generators/index.js";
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
  readonly ceilingKit: CeilingKitId | null;
  readonly extraHeight?: number;
  readonly roomCornerPillar: boolean;
}

export const liftLanding: NodeDecoration = {
  cornerStyle: "stone_quoin",
  wallKits: { N:"brick_plain", E:"brick_plain", S:"brick_plain", W:"brick_plain" },
  romanLabel: null, floorKit: "flagstone", ceilingKit: null,
  extraHeight: 1.5, roomCornerPillar: false,
};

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
  overrides?: DecorationOverrides,
  outerFaces?: Partial<Record<Cardinal, boolean>>
): NodeDecoration {
  ensureGeneratorsRegistered();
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
    N: passageWall(hashInt(worldSeed, virtualNodeId, 21)),
    E: passageWall(hashInt(worldSeed, virtualNodeId, 22)),
    S: passageWall(hashInt(worldSeed, virtualNodeId, 23)),
    W: passageWall(hashInt(worldSeed, virtualNodeId, 24)),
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
    const outerList = CARDINALS.filter((f) => walls[f] && outerFaces?.[f]);
    const isCliffBalcony =
      kind === "spur" && outerList.length > 0 && hashInt(worldSeed, virtualNodeId, 91) < 0.65;
    const nicheProb = kind === "spur" ? 0.34 : kind === "room" ? 0.16 : 0.14;
    for (let i = 0; i < CARDINALS.length; i++) {
      const f = CARDINALS[i]!;
      if (!walls[f]) continue;
      if (isCliffBalcony && outerFaces?.[f]) {
        wallKits[f] = "cliff_parapet";
      } else if (outerFaces?.[f] && hashInt(worldSeed, virtualNodeId, 71 + i) < 0.20) {
        wallKits[f] = "quarry_window";
      } else if (hashInt(worldSeed, virtualNodeId, 50 + i) < nicheProb) {
        wallKits[f] = "concave_niche";
      }
    }
  }

  let floorKit: FloorKitId = "flagstone";
  if (kind === "corridor" && rFloor < 0.18) {
    floorKit = hashInt(worldSeed, virtualNodeId, 83) < 0.24 ? "abyss_grate" : "iron_grate";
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
