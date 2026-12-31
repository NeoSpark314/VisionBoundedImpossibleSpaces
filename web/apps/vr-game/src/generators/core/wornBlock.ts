import type * as THREE from "three";
import type { GeometryBatcher, MeshVertex, RgbColor } from "./geometryBatcher.js";
import { hashStone } from "./quarryRock.js";

const RINGS = 4, SIDES = 8;
const TRIANGLES: readonly number[] = [
  ...Array.from({ length: (RINGS - 1) * SIDES }, (_, k) => {
    const j = k % SIDES === SIDES - 1 ? k + 1 - SIDES : k + 1;
    return [k, j, k + SIDES, k + SIDES, j, j + SIDES];
  }).flat(),
  ...Array.from({ length: SIDES - 2 }, (_, i) => {
    const top = (RINGS - 1) * SIDES;
    return [top, top + i + 1, top + i + 2];
  }).flat(),
];

/** Upright dressed block seen from any side, with uneven knocked-off edges. It has no underside. */
export function emitWornBlock(batch: GeometryBatcher, mat: THREE.Material, o: {
  readonly cx: number; readonly cz: number; readonly y0: number; readonly y1: number;
  readonly size: number; readonly tone: RgbColor; readonly seed: number; readonly moss?: number;
}): void {
  const half = o.size / 2, h = o.y1 - o.y0;
  const rand = (i: number) => hashStone(i, 83, o.seed);
  const cuts = Array.from({ length: SIDES }, (_, i) => half * (0.08 + rand(i) ** 2 * 0.3));
  const vertices: MeshVertex[] = [];
  for (let ring = 0; ring < RINGS; ring++) {
    const end = ring === 0 || ring === RINGS - 1;
    const inset = end ? half * 0.09 : 0;
    for (let i = 0; i < SIDES; i++) {
      // Two points per corner, counterclockwise seen from above.
      const corner = i >> 1, sx = corner === 1 || corner === 2 ? 1 : -1, sz = corner < 2 ? 1 : -1;
      const cutX = (i + corner) % 2 === 1 ? cuts[i]! : 0, cutZ = cutX ? 0 : cuts[i]!;
      const x = sx * (half - inset - cutX), z = sz * (half - inset - cutZ);
      const bevel = h * 0.03 + rand(20 + i + ring * SIDES) * 0.01;
      const y = ring === 0 ? o.y0 : ring === 1 ? o.y0 + bevel : ring === 2 ? o.y1 - bevel : o.y1;
      const ao = ring === 0 ? 0.42 : ring === 3 ? 0.7 : 0.94;
      const around = (corner + (i % 2 ? 0.15 : -0.15)) * o.size;
      vertices.push({
        p: [o.cx + x, y, o.cz + z], uv: [around + rand(90), y + rand(91)],
        n: [cutX ? sx * 0.35 : sx, ring === 0 ? -0.5 : ring === 3 ? 0.8 : 0, cutZ ? sz * 0.35 : sz],
        c: [o.tone[0] * ao, o.tone[1] * ao, o.tone[2] * ao],
        moss: (o.moss ?? 0) * (end ? 1 : 0.4), wear: end ? 0.4 : 0.85,
      });
    }
  }
  batch.addMesh(mat, vertices, TRIANGLES);
}
