import type * as THREE from "three";
import type { TileWalls } from "@vision-spaces/engine";
import type { MaterialLibrary } from "../../graphics/materialLibrary.js";
import type { GeometryBatcher } from "../core/geometryBatcher.js";
import { hewnOak } from "../core/hewnOak.js";
import { hashStone } from "../core/quarryRock.js";
import { CORNER_POST_SIZE, type CornerStyle } from "../core/types.js";

/** Emit sculpted stone quoins or iron-collared hewn oak posts ONLY at concave 90-degree corners. */
export function emitCornerPilasters(
  batcher: GeometryBatcher,
  s: number,
  h: number,
  walls: TileWalls,
  style: CornerStyle,
  mats: MaterialLibrary,
  emphasizeRoomPillar: boolean,
  seed: number
): void {
  const corners: readonly { sx: number; sz: number; bothWalls: boolean; idx: number }[] = [
    { sx: -1, sz: -1, bothWalls: walls.N && walls.W, idx: 0 },
    { sx: 1, sz: -1, bothWalls: walls.N && walls.E, idx: 1 },
    { sx: -1, sz: 1, bothWalls: walls.S && walls.W, idx: 2 },
    { sx: 1, sz: 1, bothWalls: walls.S && walls.E, idx: 3 },
  ];

  for (const c of corners) {
    if (!c.bothWalls) continue;

    const size = emphasizeRoomPillar ? CORNER_POST_SIZE * 1.45 : CORNER_POST_SIZE;
    const cx = c.sx * (s * 0.5 - size * 0.5);
    const cz = c.sz * (s * 0.5 - size * 0.5);

    if (style === "stone_quoin") {
      emitCornerQuoinColumn(batcher, mats.trimStone, cx, cz, size, h, seed + c.idx * 13);
    } else {
      // Heavy stone plinth base + hewn oak post + forged iron collars with raised rivets (Ref: passage.png L)
      const plinthH = 0.24;
      const shaftS = size * 0.86;
      const collarS = size * 0.96;
      const shaftCx = c.sx * (s * 0.5 - shaftS * 0.5 - 0.002);
      const shaftCz = c.sz * (s * 0.5 - shaftS * 0.5 - 0.002);

      // Stone base block + bevel cap
      batcher.addBox(mats.trimStone, {
        cx,
        cy: plinthH * 0.5,
        cz,
        sx: size,
        sy: plinthH,
        sz: size,
        metersPerRepeat: 0.75,
        tone: [0.84, 0.81, 0.76],
        aoFront: 0.94,
        aoSide: 0.86,
        aoBack: 0.62,
      });

      // Hewn oak timber shaft above stone base
      const shaftH = Math.max(0.2, h - plinthH);
      hewnOak(batcher, mats.timberWood, {
        cx: shaftCx,
        cy: plinthH + shaftH * 0.5,
        cz: shaftCz,
        sx: shaftS,
        sy: shaftH,
        sz: shaftS,
        metersPerRepeat: 0.75,
        alignVToLongest: true,
        aoFront: 0.96,
        aoSide: 0.88,
        aoBack: 0.68,
      });

      // Forged iron collar straps & raised pyramidal rivets on the two passage-facing sides
      const collarYs = [plinthH + 0.048, 1.42, h - 0.14];
      const inwardX = -c.sx;
      const inwardZ = -c.sz;
      for (const cy of collarYs) {
        if (cy > h - 0.05) continue;
        batcher.addBox(mats.ironGrate, {
          cx: shaftCx,
          cy,
          cz: shaftCz,
          sx: collarS,
          sy: 0.056,
          sz: collarS,
          tone: [0.86, 0.82, 0.78],
          aoFront: 0.96,
          aoSide: 0.88,
          aoBack: 0.64,
        });
        // Two iron rivets on each exposed face of the collar
        const rOff = collarS * 0.5 + 0.002;
        const spread = collarS * 0.24;
        for (const t of [-spread, spread]) {
          batcher.addBox(mats.ironGrate, {
            cx: shaftCx + inwardX * rOff,
            cy,
            cz: shaftCz + t,
            sx: 0.007,
            sy: 0.011,
            sz: 0.011,
            tone: [1.22, 1.06, 0.88],
          });
          batcher.addBox(mats.ironGrate, {
            cx: shaftCx + t,
            cy,
            cz: shaftCz + inwardZ * rOff,
            sx: 0.011,
            sy: 0.011,
            sz: 0.007,
            tone: [1.22, 1.06, 0.88],
          });
        }
      }
    }
  }
}

/**
 * Sculpted concave 90-degree corner quoin stack (alternating beveled limestone blocks)
 * seated strictly inside `[cx - size/2, cx + size/2] x [cz - size/2, cz + size/2]`.
 */
function emitCornerQuoinColumn(
  batcher: GeometryBatcher,
  mat: THREE.Material,
  cx: number,
  cz: number,
  size: number,
  height: number,
  seed: number
): void {
  const courseH = 0.21;
  const gap = 0.004;
  let y = 0;
  let idx = 0;

  while (y < height - 0.02) {
    let nextY = y + courseH;
    if (height - nextY < courseH * 0.45) nextY = height;
    const blockH = nextY - y - gap;
    if (blockH > 0.02) {
      const shrink = idx % 2 === 0 ? 0 : 0.004;
      const sBlock = size - shrink;
      const shade = 0.9 + hashStone(idx, seed, 511) * 0.14;
      batcher.addBox(mat, {
        cx,
        cy: y + blockH * 0.5 + gap * 0.5,
        cz,
        sx: sBlock,
        sy: blockH,
        sz: sBlock,
        metersPerRepeat: 0.85,
        uvPhaseX: 0,
        uvPhaseY: y,
        tone: [shade, shade, shade],
        aoFront: 1.0,
        aoSide: 0.92,
        aoBack: 0.7,
      });
    }
    y = nextY;
    idx++;
  }

  const coreS = Math.max(0.01, size - 0.012);
  batcher.addBox(mat, {
    cx,
    cy: height * 0.5,
    cz,
    sx: coreS,
    sy: height,
    sz: coreS,
    metersPerRepeat: 0.85,
    aoFront: 0.56,
    aoSide: 0.56,
    aoBack: 0.56,
  });
}
