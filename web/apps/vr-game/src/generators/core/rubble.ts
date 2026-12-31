import type * as THREE from "three";
import type { GeometryBatcher, MeshVertex } from "./geometryBatcher.js";
import { hashStone, mossField, stoneTone, STONE_UV_SCALE } from "./quarryRock.js";

const SIDES = 6;
const TRIANGLES: readonly number[] = Array.from({ length: SIDES }, (_, i) => {
  const j = (i + 1) % SIDES, top = 2 * SIDES;
  return [i, j, i + SIDES, i + SIDES, j, j + SIDES, i + SIDES, j + SIDES, top];
}).flat();

/** One broken stone lying on the ground at `(x, z)`, cut off flat underneath. */
export function emitChip(batch: GeometryBatcher, mat: THREE.Material, o: {
  readonly x: number; readonly z: number; readonly y: number;
  readonly radius: number; readonly height: number; readonly seed: number; readonly moss: number;
}): void {
  const rand = (i: number) => hashStone(i, 67, o.seed);
  const tone = stoneTone(o.seed, 3, 11, 1).map(c => c * (0.82 + rand(1) * 0.3)) as [number, number, number];
  const turn = rand(2) * Math.PI * 2, squash = 0.6 + rand(3) * 0.4;
  const tilt = (rand(4) - 0.5) * 0.9;
  const vertices: MeshVertex[] = [];
  const add = (angle: number, r: number, h: number, run: number, ao: number, moss: number, wear: number) => {
    const a = Math.cos(angle) * r, b = Math.sin(angle) * r * squash;
    const dx = a * Math.cos(turn) - b * Math.sin(turn), dz = a * Math.sin(turn) + b * Math.cos(turn);
    const k = r ? run / r : 0;
    vertices.push({
      p: [o.x + dx, o.y + h * o.height * (1 + tilt * a / o.radius), o.z + dz],
      uv: [(o.x + dx * k) * STONE_UV_SCALE + rand(5), (o.z + dz * k) * STONE_UV_SCALE + rand(6)],
      n: [r ? dx / r * 0.8 : 0, 0.3 + h, r ? dz / r * 0.8 : 0],
      c: [tone[0] * ao, tone[1] * ao, tone[2] * ao], moss: o.moss * moss, wear,
    });
  };
  // Negative angles wind the rings counterclockwise seen from above.
  const angles = Array.from({ length: SIDES }, (_, i) => -(i + (rand(10 + i) - 0.5) * 0.8) * Math.PI * 2 / SIDES);
  const radii = angles.map((_, i) => o.radius * (0.72 + rand(20 + i) * 0.28));
  angles.forEach((a, i) => add(a, radii[i]!, 0, radii[i]! + o.height, 0.26, 1, 0));
  angles.forEach((a, i) => {
    const r = radii[i]! * (0.55 + rand(30 + i) * 0.27);
    add(a, r, 0.55 + rand(40 + i) * 0.3, r, 0.92, 0.5, 1);
  });
  add(turn, o.radius * 0.2 * rand(50), 0.86 + rand(51) * 0.14, 0, 1, 0.15, 0.4);
  batch.addMesh(mat, vertices, TRIANGLES);
}

/** Spacing of possible chips along a wall. */
const CELL = 0.021;

/** Fallen chips and grit that bury the straight line where a wall meets the floor. Drawn in the
 * wall's frame. Each chip stays inside the tile, so neighbors never share one. */
export function emitWallRubble(batch: GeometryBatcher, mat: THREE.Material, o: {
  readonly tileSize: number;
  readonly insetL: number;
  readonly insetR: number;
  /** Local x to wall-line coordinate. */
  readonly phase: number;
  readonly seed: number;
}): void {
  const half = o.tileSize / 2;
  const left = -half + o.insetL, right = half - o.insetR;
  for (let i = Math.floor((left + o.phase) / CELL); i <= (right + o.phase) / CELL; i++) {
    const rand = (k: number) => hashStone(i, 200 + k, o.seed);
    const u = (i + rand(1)) * CELL;
    // Chips gather in drifts and leave stretches of clean floor between them.
    const drift = mossField(u * 1.4, 1.3, o.seed + 31);
    if (rand(2) > 0.45 + drift * 0.55) continue;
    const big = rand(3) < 0.2 + drift * 0.25;
    const radius = big ? 0.018 + rand(4) ** 2 * 0.032 : 0.007 + rand(4) * 0.011;
    const x = u - o.phase;
    if (x - radius < left || x + radius > right) continue;
    // Large pieces lean on the wall foot, small ones scatter farther out.
    const away = big ? 0.02 + radius * 0.8 : 0.022 + radius + rand(5) ** 2.5 * 0.09;
    emitChip(batch, mat, {
      x, y: -0.004, z: -half + away, radius, height: radius * (0.7 + rand(6) * 0.55),
      seed: Math.floor(rand(7) * 1e6), moss: mossField(u, 0.1, o.seed) * 0.9,
    });
  }
}
