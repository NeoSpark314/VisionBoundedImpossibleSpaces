import * as THREE from "three";
import { DEFAULT_CEILING_HEIGHT, type GridTransform } from "../core/types.js";
import type { DepthTier } from "../generators/core/types.js";
import type { MaterialLibrary } from "../graphics/materialLibrary.js";
import { buildTileAssembly, type TileBuildInput } from "../graphics/tileBuilder.js";
import { makeCell, makeDeco } from "./fixtures.js";

export function buildDioramaTiles(
  panelIdx: number,
  depthTier: DepthTier,
  tileSize: number,
  seed: number,
  mats: MaterialLibrary
): { group: THREE.Group; drawCalls: number; triangles: number } {
  const group = new THREE.Group();
  let drawCalls = 0;
  let triangles = 0;

  const addTile = (input: TileBuildInput, tf: GridTransform): void => {
    const built = buildTileAssembly(input, seed, tf, mats);
    group.add(built.group);
    drawCalls += built.stats.drawCalls;
    triangles += built.stats.triangles;
  };

  if (panelIdx === 0) {
    // 1. Four Reference Wall Archetypes Side-by-Side (4x1 straight corridor on 3D flagstone floors)
    const tf: GridTransform = { width: 4, height: 1, tileSize, ceilingHeight: DEFAULT_CEILING_HEIGHT };
    addTile(
      {
        cell: makeCell(0, 0, 10, "corridor", { N: true, S: true, W: true, E: false }),
        virtualCoord: [0, 0],
        backboneIndex: 10,
        doorwayArches: [],
        cutaway: { hideCeiling: true, hideWalls: ["S", "W"] },
        forcedDecoration: makeDeco(depthTier, {
          wallKits: { N: "loose_stone" },
          floorKit: "flagstone",
        }),
      },
      tf
    );
    addTile(
      {
        cell: makeCell(1, 0, 11, "corridor", { N: true, S: true, W: false, E: false }),
        virtualCoord: [1, 0],
        backboneIndex: 11,
        doorwayArches: [],
        cutaway: { hideCeiling: true, hideWalls: ["S"] },
        forcedDecoration: makeDeco(depthTier, {
          wallKits: { N: "concave_niche" },
          floorKit: "flagstone",
        }),
      },
      tf
    );
    addTile(
      {
        cell: makeCell(2, 0, 12, "corridor", { N: true, S: true, W: false, E: false }),
        virtualCoord: [2, 0],
        backboneIndex: 12,
        doorwayArches: [],
        cutaway: { hideCeiling: true, hideWalls: ["S"] },
        forcedDecoration: makeDeco(depthTier, {
          wallKits: { N: "buttress_wall" },
          floorKit: "flagstone",
        }),
      },
      tf
    );
    addTile(
      {
        cell: makeCell(3, 0, 13, "corridor", { N: true, S: true, W: false, E: true }),
        virtualCoord: [3, 0],
        backboneIndex: 13,
        doorwayArches: [],
        cutaway: { hideCeiling: true, hideWalls: ["S", "E"] },
        forcedDecoration: makeDeco(depthTier, {
          wallKits: { N: "drainage_vent" },
          floorKit: "flagstone",
        }),
      },
      tf
    );
  } else if (panelIdx === 1) {
    // 2. Protruding OUTER (Convex) 90-Degree Corner!
    // L-corridor (0,0) -> (0,1) -> (1,1) wrapping around solid corner tile W=(1,0).
    // Camera looks from NW (-X, -Z) straight at the protruding convex corner edge (0, y, 0)
    // where A=(0,0)'s East wall meets C=(1,1)'s South wall!
    const tf: GridTransform = { width: 2, height: 2, tileSize, ceilingHeight: DEFAULT_CEILING_HEIGHT };
    addTile(
      {
        cell: makeCell(0, 0, 19, "corridor", { N: false, E: true, S: true, W: true }),
        virtualCoord: [0, 0],
        backboneIndex: 19,
        doorwayArches: [],
        cutaway: { hideCeiling: true, hideWalls: ["S", "W"] },
        forcedDecoration: makeDeco(depthTier, {
          wallKits: { E: "concave_niche" },
          floorKit: "flagstone",
        }),
      },
      tf
    );
    addTile(
      {
        cell: makeCell(0, 1, 20, "corridor", { N: true, W: true, S: false, E: false }),
        virtualCoord: [0, 1],
        backboneIndex: 20,
        doorwayArches: [],
        cutaway: { hideCeiling: true, hideWalls: ["N", "W"] },
        forcedDecoration: makeDeco(depthTier, {
          floorKit: "flagstone",
        }),
      },
      tf
    );
    addTile(
      {
        cell: makeCell(1, 1, 21, "corridor", { N: true, E: true, S: true, W: false }),
        virtualCoord: [1, 1],
        backboneIndex: 21,
        doorwayArches: [],
        cutaway: { hideCeiling: true, hideWalls: ["N", "E"] },
        forcedDecoration: makeDeco(depthTier, {
          wallKits: { S: "buttress_wall" },
          floorKit: "cobble",
        }),
      },
      tf
    );
  } else if (panelIdx === 2) {
    // 3. Corridor -> Vaulted 2x2 Room + Doorway Arch Lintel & Open Interior Corners
    const tf: GridTransform = { width: 2, height: 3, tileSize, ceilingHeight: DEFAULT_CEILING_HEIGHT };
    addTile(
      {
        cell: makeCell(0, 0, 30, "corridor", { N: false, S: true, W: true, E: true }),
        virtualCoord: [0, 0],
        backboneIndex: 30,
        doorwayArches: ["N"],
        doorwayMarks: { N: "forward" },
        cutaway: { hideCeiling: true, hideWalls: ["S", "E"] },
        forcedDecoration: makeDeco(depthTier, {
          wallKits: { W: "brick_plain" },
          floorKit: "flagstone",
          ceilingKit: "timber_rafters",
        }),
      },
      tf
    );
    addTile(
      {
        cell: makeCell(0, 1, 31, "room", { N: false, S: false, W: true, E: false }, 1),
        virtualCoord: [0, 1],
        backboneIndex: null,
        doorwayArches: ["S"],
        cutaway: { hideCeiling: true },
        forcedDecoration: makeDeco(depthTier, {
          wallKits: { W: "brick_cracked" },
          floorKit: "flagstone",
          ceilingKit: "room_vault",
        }),
      },
      tf
    );
    addTile(
      {
        cell: makeCell(1, 1, 32, "room", { N: false, S: true, W: false, E: true }, 1),
        virtualCoord: [1, 1],
        backboneIndex: null,
        doorwayArches: [],
        cutaway: { hideCeiling: true, hideWalls: ["S", "E"] },
        forcedDecoration: makeDeco(depthTier, {
          floorKit: "flagstone",
          ceilingKit: "room_vault",
        }),
      },
      tf
    );
    addTile(
      {
        cell: makeCell(0, 2, 33, "room", { N: true, S: false, W: true, E: false }, 1),
        virtualCoord: [0, 2],
        backboneIndex: null,
        doorwayArches: [],
        cutaway: { hideCeiling: false },
        forcedDecoration: makeDeco(depthTier, {
          wallKits: { N: "concave_niche", W: "brick_plain" },
          floorKit: "flagstone",
          ceilingKit: "room_vault",
          roomCornerPillar: true,
        }),
      },
      tf
    );
    addTile(
      {
        cell: makeCell(1, 2, 34, "room", { N: true, S: false, W: false, E: true }, 1),
        virtualCoord: [1, 2],
        backboneIndex: null,
        doorwayArches: [],
        cutaway: { hideCeiling: false, hideWalls: ["E"] },
        forcedDecoration: makeDeco(depthTier, {
          wallKits: { N: "roman_plaque" },
          romanLabel: "XXV",
          floorKit: "flagstone",
          ceilingKit: "room_vault",
        }),
      },
      tf
    );
  } else {
    // 4. First-Person Grazing Lantern Close-Up (enclosed 3x1 corridor, realistic 25cm distance!)
    const tf: GridTransform = { width: 3, height: 1, tileSize, ceilingHeight: DEFAULT_CEILING_HEIGHT };
    addTile(
      {
        cell: makeCell(0, 0, 40, "corridor", { N: true, S: true, W: true, E: false }),
        virtualCoord: [0, 0],
        backboneIndex: 40,
        doorwayArches: [],
        forcedDecoration: makeDeco(depthTier, {
          wallKits: { N: "loose_stone", S: "buttress_wall", W: "brick_plain" },
          floorKit: "flagstone",
          ceilingKit: "slab",
        }),
      },
      tf
    );
    addTile(
      {
        cell: makeCell(1, 0, 41, "corridor", { N: true, S: true, W: false, E: false }),
        virtualCoord: [1, 0],
        backboneIndex: 41,
        doorwayArches: [],
        forcedDecoration: makeDeco(depthTier, {
          wallKits: {
            N: depthTier === "damp" ? "irregular_stones" : "buttress_wall",
            S: "drainage_vent",
          },
          floorKit: "flagstone",
          ceilingKit: "shaft",
        }),
      },
      tf
    );
    addTile(
      {
        cell: makeCell(2, 0, 42, "corridor", { N: true, S: true, W: false, E: true }),
        virtualCoord: [2, 0],
        backboneIndex: 42,
        doorwayArches: [],
        forcedDecoration: makeDeco(depthTier, {
          wallKits: { N: "concave_niche", E: "drainage_vent", S: "brick_plain" },
          floorKit: "flagstone",
          ceilingKit: "slab",
        }),
      },
      tf
    );
  }

  return { group, drawCalls, triangles };
}
