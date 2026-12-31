import type { LoreContextTag } from "../generators/core/delverLore.js";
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

export type ArchitecturalZone =
  | "dressed_quarry"
  | "timber_shoring"
  | "flooded_culvert"
  | "deep_masonry";

export interface NodeDecoration {
  readonly cornerStyle: CornerStyle;
  /** Per-face wall kit assignment (deterministic & persistent on backtracking). */
  readonly wallKits: Readonly<Record<Cardinal, WallKitId>>;
  readonly romanLabel: string | null;
  /** 1-indexed floor depth rendered on survey milestones & scaling trace puzzles. */
  readonly floorDepth?: number;
  /** Selected quarry delver slate inscription index when `delver_slate` appears on this tile. */
  readonly loreIndex?: number;
  readonly floorKit: FloorKitId;
  readonly ceilingKit: CeilingKitId | null;
  readonly extraHeight?: number;
  readonly roomCornerPillar: boolean;
}

export const liftLanding: NodeDecoration = {
  cornerStyle: "stone_quoin",
  wallKits: { N: "brick_plain", E: "brick_plain", S: "brick_plain", W: "brick_plain" },
  romanLabel: null,
  floorKit: "flagstone",
  ceilingKit: null,
  extraHeight: 1.5,
  roomCornerPillar: false,
};

export interface DecorationOverrides {
  readonly showcaseKits?: boolean;
}

const CARDINALS: readonly Cardinal[] = ["N", "E", "S", "W"];

export const SHOWCASE_WALL_SEQUENCE: readonly WallKitId[] = [
  "sliding_bolt",
  "loose_stone",
  "fractured_cache",
  "trace_tablet",
  "delver_slate",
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
 * Assign coherent multi-tile architectural zones (~7 backbone tiles each, or unified per room)
 * so corridors read as hand-built quarry stretches rather than noisy per-tile dice rolls.
 */
export function computeArchitecturalZone(
  worldSeed: number,
  depth: number,
  kind: VirtualNodeKind,
  backboneIndex: number | null,
  roomId: number | null = null
): ArchitecturalZone {
  const bucket =
    kind === "room" && roomId !== null
      ? roomId + 100
      : Math.floor(Math.max(0, backboneIndex ?? 0) / 7);
  const r = hashInt(worldSeed + depth * 97, bucket, 61);
  if (depth <= 1) {
    if (bucket === 0) return "dressed_quarry";
    if (r < 0.36) return "dressed_quarry";
    if (r < 0.72) return "timber_shoring";
    if (r < 0.88) return "flooded_culvert";
    return "deep_masonry";
  }
  if (depth === 2) {
    if (r < 0.36) return "flooded_culvert";
    if (r < 0.64) return "deep_masonry";
    if (r < 0.84) return "timber_shoring";
    return "dressed_quarry";
  }
  // Floor 3 — The Deep Vault
  if (r < 0.44) return "deep_masonry";
  if (r < 0.70) return "dressed_quarry";
  if (r < 0.88) return "flooded_culvert";
  return "timber_shoring";
}

function pickZoneWall(zone: ArchitecturalZone, roll: number, interior: boolean): WallKitId {
  // Never waste recessed secret kits on outer-perimeter faces where tileBuilder would reject them
  const secretRoll = interior ? roll : 0.99;
  if (zone === "timber_shoring") {
    if (secretRoll < 0.06) return "sliding_bolt";
    if (secretRoll < 0.13) return "loose_stone";
    if (roll < 0.46) return "timber_braced";
    if (roll < 0.68) return "irregular_stones";
    if (roll < 0.85) return "brick_cracked";
    return "buttress_wall";
  }
  if (zone === "flooded_culvert") {
    if (secretRoll < 0.08) return "fractured_cache";
    if (secretRoll < 0.15) return "loose_stone";
    if (roll < 0.38) return "drainage_vent";
    if (roll < 0.66) return "brick_cracked";
    if (roll < 0.86) return "irregular_stones";
    return "buttress_wall";
  }
  if (zone === "deep_masonry") {
    if (secretRoll < 0.09) return "fractured_cache";
    if (secretRoll < 0.19) return "loose_stone";
    if (secretRoll < 0.24) return "sliding_bolt";
    if (roll < 0.56) return "irregular_stones";
    if (roll < 0.78) return "buttress_wall";
    return "brick_plain";
  }
  // dressed_quarry
  const base = passageWall(roll);
  if (!interior && (base === "sliding_bolt" || base === "loose_stone" || base === "fractured_cache")) {
    return "irregular_stones";
  }
  return base;
}

export interface NodeDecorationContext {
  readonly floorDepth?: number;
  readonly roomId?: number | null;
  readonly resolveLoreIndex?: (tag: LoreContextTag, seed: number) => number;
}

/** A dead end with a wall on the edge of the play area opens it as a cliff balcony this often. */
export const rollsBalcony = (worldSeed: number, nodeId: number) => hashInt(worldSeed, nodeId, 91) < 0.65;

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
  outerFaces?: Partial<Record<Cardinal, boolean>>,
  context?: NodeDecorationContext
): NodeDecoration {
  ensureGeneratorsRegistered();
  const depth = Math.max(1, context?.floorDepth ?? 1);
  const closedFaces = CARDINALS.filter((f) => walls[f]);
  const rFloor = hashInt(worldSeed, virtualNodeId, 2);
  const rCeil = hashInt(worldSeed, virtualNodeId, 3);
  const rFeature = hashInt(worldSeed, virtualNodeId, 4);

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
      floorDepth: depth,
      loreIndex: Math.abs(step),
      floorKit,
      ceilingKit,
      roomCornerPillar: false,
    };
  }

  const zone = computeArchitecturalZone(worldSeed, depth, kind, backboneIndex, context?.roomId ?? null);

  const cornerStyle: CornerStyle =
    zone === "timber_shoring" && kind !== "room" && rFeature < 0.68
      ? "timber_post"
      : kind === "corridor" && rFeature < 0.14
        ? "timber_post"
        : "stone_quoin";

  const isInterior = (f: Cardinal) => walls[f] && !outerFaces?.[f];

  const wallKits: Record<Cardinal, WallKitId> = {
    N: pickZoneWall(zone, hashInt(worldSeed, virtualNodeId, 21), isInterior("N")),
    E: pickZoneWall(zone, hashInt(worldSeed, virtualNodeId, 22), isInterior("E")),
    S: pickZoneWall(zone, hashInt(worldSeed, virtualNodeId, 23), isInterior("S")),
    W: pickZoneWall(zone, hashInt(worldSeed, virtualNodeId, 24), isInterior("W")),
  };

  let romanLabel: string | null = null;
  let loreIndex: number | undefined;
  let specialFace: Cardinal | null = null;

  // 1. Functional Survey Milestones every 6 backbone steps (carved floor bars + step tallies)
  if (
    kind === "corridor" &&
    backboneIndex !== null &&
    backboneIndex > 0 &&
    backboneIndex % 6 === 0
  ) {
    const startOff = Math.floor(rFeature * 4);
    for (let k = 0; k < 4; k++) {
      const f = CARDINALS[(startOff + k) % 4]!;
      if (walls[f]) {
        wallKits[f] = "roman_plaque";
        romanLabel = toRomanNumeral(backboneIndex);
        specialFace = f;
        break;
      }
    }
  }

  // 2. Eulerian Trace Seal (`trace_tablet`) on interior-backed walls (corridors, rooms & spurs)
  //    Exclusive source of cut gems, so every floor reliably offers 1–3 puzzle vaults to hunt down.
  const interiorFaces = closedFaces.filter((f) => f !== specialFace && !outerFaces?.[f]);
  const wantsCorridorTrace =
    kind === "corridor" &&
    backboneIndex !== null &&
    (backboneIndex === 14 ||
      (depth >= 2 && backboneIndex === 22) ||
      (backboneIndex === 7 && hashInt(worldSeed + depth * 17, virtualNodeId, 111) < 0.55));
  const wantsRoomTrace =
    kind === "room" &&
    interiorFaces.length > 0 &&
    hashInt(worldSeed + depth * 43, virtualNodeId, 113) < 0.16;
  const wantsSpurTrace =
    kind === "spur" &&
    interiorFaces.length > 0 &&
    hashInt(worldSeed + depth * 61, virtualNodeId, 114) < 0.35;
  if ((wantsCorridorTrace || wantsRoomTrace || wantsSpurTrace) && interiorFaces.length > 0) {
    const f = interiorFaces[Math.floor(hashInt(worldSeed, virtualNodeId, 115) * interiorFaces.length)]!;
    wallKits[f] = "trace_tablet";
    specialFace = f;
  }

  // 3. Context-Aware Quarry Delver Slate (`delver_slate`) — never collides with milestones or trace seals
  const wantsOnboardingSlate = kind === "corridor" && depth === 1 && backboneIndex === 2;
  const wantsCorridorSlate =
    kind === "corridor" &&
    backboneIndex !== null &&
    backboneIndex >= 5 &&
    backboneIndex % 9 === 5;
  const wantsRoomSlate =
    kind === "room" &&
    closedFaces.length >= 2 &&
    hashInt(worldSeed + depth * 29, virtualNodeId, 127) < 0.12;
  const slateFaces = closedFaces.filter((f) => f !== specialFace && wallKits[f] !== "trace_tablet");
  if ((wantsOnboardingSlate || wantsCorridorSlate || wantsRoomSlate) && slateFaces.length > 0) {
    const f = slateFaces[Math.floor(hashInt(worldSeed, virtualNodeId, 131) * slateFaces.length)]!;
    wallKits[f] = "delver_slate";
    // Pick a contextual tag matching what actually lives on or ahead of this stretch!
    const allKits = CARDINALS.map((d) => wallKits[d]);
    let tag: LoreContextTag = "general";
    if (wantsOnboardingSlate) {
      tag = hashInt(worldSeed, virtualNodeId, 133) < 0.5 ? "onboarding" : "force_pull";
    } else if (allKits.includes("trace_tablet")) {
      tag = "trace_tablet";
    } else if (allKits.includes("fractured_cache")) {
      tag = "fractured_cache";
    } else if (allKits.includes("loose_stone")) {
      tag = "loose_stone";
    } else if (allKits.includes("sliding_bolt")) {
      tag = "sliding_bolt";
    } else if (backboneIndex !== null && backboneIndex >= 18) {
      tag = depth >= 3 ? "deep_vault" : "depth_lift";
    } else if (zone === "timber_shoring") {
      tag = hashInt(worldSeed, virtualNodeId, 135) < 0.5 ? "urns_crates" : "sliding_bolt";
    } else if (zone === "deep_masonry") {
      tag = hashInt(worldSeed, virtualNodeId, 137) < 0.5 ? "loose_stone" : "fractured_cache";
    } else if (kind === "room") {
      tag = hashInt(worldSeed, virtualNodeId, 139) < 0.5 ? "winch_gate" : "lantern_hook";
    }
    const loreSeed = worldSeed * 53 + depth * 131 + virtualNodeId * 17;
    loreIndex = context?.resolveLoreIndex ? context.resolveLoreIndex(tag, loreSeed) : Math.abs(loreSeed);
    specialFace = f;
  }

  // 4. Vistas (Cliff Overlook Balconies & Barred Quarry Windows) + Shuttered Votive Niches
  const outerList = CARDINALS.filter((f) => walls[f] && outerFaces?.[f]);
  const isCliffBalcony =
    kind === "spur" && outerList.length > 0 && rollsBalcony(worldSeed, virtualNodeId);
  const nicheProb = kind === "spur" ? 0.36 : kind === "room" ? 0.20 : zone === "deep_masonry" ? 0.20 : 0.14;
  for (let i = 0; i < CARDINALS.length; i++) {
    const f = CARDINALS[i]!;
    if (!walls[f] || f === specialFace) continue;
    if (wallKits[f] === "roman_plaque" || wallKits[f] === "delver_slate" || wallKits[f] === "trace_tablet") {
      continue;
    }
    if (isCliffBalcony && outerFaces?.[f]) {
      wallKits[f] = "cliff_parapet";
    } else if (outerFaces?.[f] && hashInt(worldSeed, virtualNodeId, 71 + i) < 0.22) {
      wallKits[f] = "quarry_window";
    } else if (!outerFaces?.[f] && hashInt(worldSeed, virtualNodeId, 50 + i) < nicheProb) {
      // Preserve interactive secrets we already rolled on interior walls!
      const cur = wallKits[f];
      if (cur !== "loose_stone" && cur !== "fractured_cache" && cur !== "sliding_bolt") {
        wallKits[f] = "concave_niche";
      }
    }
  }

  // 5. Coherent Floor & Ceiling Selection Driven by ArchitecturalZone
  let floorKit: FloorKitId = "flagstone";
  if (kind === "corridor" && zone === "flooded_culvert") {
    floorKit = rFloor < 0.78 ? "iron_grate" : "flagstone";
  } else if (kind === "corridor" && rFloor < 0.10) {
    floorKit = "iron_grate";
  } else if (kind !== "room" && (zone === "timber_shoring" || zone === "deep_masonry") && rFloor < 0.56) {
    floorKit = "cobble";
  } else if (kind !== "room" && rFloor < 0.32) {
    floorKit = "cobble";
  }

  let ceilingKit: CeilingKitId = "slab";
  if (kind === "room") {
    ceilingKit = "room_vault";
  } else if (zone === "timber_shoring") {
    ceilingKit = rCeil < 0.74 ? "timber_rafters" : "slab";
  } else if (zone === "flooded_culvert") {
    ceilingKit = kind !== "spur" && rCeil < 0.58 ? "shaft" : "slab";
  } else if (rCeil < 0.20) {
    ceilingKit = "timber_rafters";
  } else if (kind !== "spur" && rCeil < 0.42) {
    ceilingKit = "shaft";
  }

  const roomCornerPillar = kind === "room" && closedFaces.length >= 2 && rFeature > 0.45;

  return {
    cornerStyle,
    wallKits,
    romanLabel,
    floorDepth: depth,
    loreIndex,
    floorKit,
    ceilingKit,
    roomCornerPillar,
  };
}

const KEEP_WALL_KITS = new Set<WallKitId>(["trace_tablet", "roman_plaque", "delver_slate", "cliff_parapet", "quarry_window"]);

/** Put the push stone of a barred gate on one of this tile's walls, if possible not on one that shows something else. */
export function withPushStone(deco: NodeDecoration, walls: TileWalls, seed: number, nodeId: number): NodeDecoration {
  const closed = CARDINALS.filter(f => walls[f]);
  const free = closed.filter(f => !KEEP_WALL_KITS.has(deco.wallKits[f]));
  const faces = free.length ? free : closed;
  const face = faces[Math.floor(hashInt(seed, nodeId, 403) * faces.length)];
  return face ? { ...deco, wallKits: { ...deco.wallKits, [face]: "push_stone" } } : deco;
}
