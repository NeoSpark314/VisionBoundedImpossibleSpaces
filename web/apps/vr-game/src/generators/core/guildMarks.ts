import type { MaterialLibrary } from "../../graphics/materialLibrary.js";
import { DELVER_LORE_PLATES, LORE_COLUMNS, LORE_HEIGHT, LORE_ROWS, LORE_WIDTH } from "./delverLore.js";
import type { GeometryBatcher } from "./geometryBatcher.js";

/**
 * Quarry-native chiseled dark slate slab pinned into dressed limestone with 4 forged iron cramps.
 * Zero brass or `collectibleMetal` so bright gold remains exclusively a loot & trace-seal cue.
 */
export function emitLorePlate(
  batch: GeometryBatcher, mats: MaterialLibrary, index: number, scale = 1, depthScale = 1
): void {
  const size = scale * 0.001;
  const depth = depthScale * 0.001;

  // 1. Rough-dressed limestone backing stone (`z = 0 .. 11 mm`)
  batch.addBeveledStone(mats.trimStone, {
    x0: -154 * size, x1: 154 * size, y0: -102 * size, y1: 102 * size,
    zBase: 0, depth: 11 * depth, bevel: 6 * size, uvPhaseX: 0, uvPhaseY: 0,
    tone: [0.80, 0.78, 0.73], aoBase: 0.44, aoFace: 0.84,
  });

  // 2. Dark wet quarry slate tablet pinned proud of the limestone (`z = 11 .. 20 mm`)
  batch.addBeveledStone(mats.pitDarkStone, {
    x0: -136 * size, x1: 136 * size, y0: -84 * size, y1: 84 * size,
    zBase: 11 * depth, depth: 9 * depth, bevel: 4 * size, uvPhaseX: 0, uvPhaseY: 0,
    tone: [0.78, 0.82, 0.86], aoBase: 0.45, aoFace: 0.90,
  });

  // 3. Four forged iron cramps gripping the corners of the slate (`z = 18 .. 24 mm`, clear of text quad)
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      const cx = sx * 134 * size;
      const cy = sy * 62 * size;
      batch.addBox(mats.ironGrate, {
        cx, cy, cz: 21 * depth,
        sx: 24 * size, sy: 13 * size, sz: 6 * depth, omitBack: true,
        tone: [0.84, 0.80, 0.76],
      });
      batch.addBox(mats.ironGrate, {
        cx: sx * 141 * size, cy, cz: 24.5 * depth,
        sx: 8 * size, sy: 8 * size, sz: 3 * depth, omitBack: true,
        tone: [1.06, 0.98, 0.88],
      });
    }
  }

  // 4. Matte chalked/chiseled inscription quad strictly proud of the slate face (+1.5 mm, zero Z-fighting)
  const entry = Math.abs(Math.trunc(index)) % DELVER_LORE_PLATES.length;
  const u = entry % LORE_COLUMNS;
  const v = LORE_ROWS - 1 - Math.floor(entry / LORE_COLUMNS);
  const u0 = (u + 2 / LORE_WIDTH) / LORE_COLUMNS;
  const u1 = (u + 1 - 2 / LORE_WIDTH) / LORE_COLUMNS;
  const v0 = (v + 2 / LORE_HEIGHT) / LORE_ROWS;
  const v1 = (v + 1 - 2 / LORE_HEIGHT) / LORE_ROWS;
  const x = 118 * size;
  const y = 70 * size;
  const z = 21.5 * depth;
  batch.addQuad(
    mats.getLorePlateMaterial(),
    [-x, -y, z], [x, -y, z], [x, y, z], [-x, y, z],
    [u0, v0], [u1, v0], [u1, v1], [u0, v1]
  );
}
