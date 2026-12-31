import type { Tile } from "@vision-spaces/engine";
import type { GeometryBatcher, RgbColor } from "./geometryBatcher.js";
import type * as THREE from "three";
import type { Cardinal } from "./types.js";
import { bedWarp, hashStone, mossField, stoneTone, STONE_UV_SCALE, unrolledDepth } from "./quarryRock.js";

/** Grid step out through a face (`+gy` is north). */
export const FACE_STEP: Readonly<Record<Cardinal, Tile>> = { N: [0, 1], E: [1, 0], S: [0, -1], W: [-1, 0] };

/** Grid step along a face's local `+X` axis, to the right as the player faces the wall. */
export const FACE_RIGHT: Readonly<Record<Cardinal, Tile>> = { N: [1, 0], E: [0, -1], S: [-1, 0], W: [0, 1] };

/** The wall met after walking off the right end of a face and around an outside corner. */
export const FACE_AROUND_CORNER: Readonly<Record<Cardinal, Cardinal>> = { N: "W", W: "S", S: "E", E: "N" };

/**
 * An outside (convex) wall edge, where the inner side of an L-turn folds away from the player.
 * Three tiles meet here: both walls end on the edge and the turn tile owns the quadrant in
 * front of it. Each tile streams separately, so all three derive the same stones from `seed`.
 */
export interface OutsideCorner {
  readonly seed: number;
  /** Bed height offset shared by both walls, which otherwise undulate along their own axes. */
  readonly bed: (y: number) => number;
}

/** `face` is the wall whose right end lies on the corner, `tile` is any tile touching that end. */
function outsideCorner(face: Cardinal, x2: number, y2: number, tileSize: number, worldSeed: number): OutsideCorner {
  const along = (f: Cardinal) => (FACE_RIGHT[f][0] * x2 + FACE_RIGHT[f][1] * y2 + 1) * tileSize / 2;
  const a = along(face), b = along(FACE_AROUND_CORNER[face]);
  return {
    seed: Math.floor(hashStone(x2, y2, worldSeed) * 0x7fffffff),
    bed: y => (bedWarp(a, y) + bedWarp(b, y)) / 2,
  };
}

/** Corner at the left (`side = -1`) or right (`side = 1`) end of a wall face. */
export function wallEndCorner(coord: Tile, face: Cardinal, side: -1 | 1, tileSize: number, worldSeed: number): OutsideCorner {
  const [fx, fy] = FACE_STEP[face], [rx, ry] = FACE_RIGHT[face];
  const rightEnd = side > 0 ? face
    : (Object.keys(FACE_AROUND_CORNER) as Cardinal[]).find(f => FACE_AROUND_CORNER[f] === face)!;
  return outsideCorner(rightEnd, 2 * coord[0] + fx + side * rx, 2 * coord[1] + fy + side * ry, tileSize, worldSeed);
}

/** Corner a turn tile folds around, where `face` is the open face that would have continued the
 * wall ending there. */
export function turnCorner(coord: Tile, face: Cardinal, tileSize: number, worldSeed: number): OutsideCorner {
  const [fx, fy] = FACE_STEP[face], [rx, ry] = FACE_RIGHT[face];
  return outsideCorner(face, 2 * coord[0] + fx - rx, 2 * coord[1] + fy - ry, tileSize, worldSeed);
}

/** Silhouette of one corner stone where it crosses the wall end, listed from bottom to top. */
export interface CornerCourse {
  readonly points: readonly {
    y: number; z: number; ny: number; nz: number; ao: number; moss: number; wear: number;
    /** Height with the top and bottom sides unrolled, for texture mapping. */
    v: number;
  }[];
  readonly tone: RgbColor;
  readonly depth: number;
  /** Texture origin at the right end of the first wall. */
  readonly uv: readonly [number, number];
}

/** Texture distance spent on the edge itself, between the two wall ends. */
export const CORNER_ARC = 0.034;
/** How far wall-end normals already lean round the edge. */
const EDGE_LEAN = 0.3;

export function cornerCourse(corner: OutsideCorner, row: number, y0: number, y1: number): CornerCourse {
  const rand = (i: number) => hashStone(row, i, corner.seed);
  const h = y1 - y0, depth = 0.015 + 0.007 * rand(1);
  const heights = [0, 0.03 + 0.03 * rand(2), 0.07 + 0.07 * rand(3), 0.42 + 0.16 * rand(4),
    0.93 - 0.07 * rand(5), 0.97 - 0.03 * rand(6), 1];
  const out = [0, 0.36 + 0.24 * rand(7), 0.78 + 0.2 * rand(8), 0.9 + 0.1 * rand(9),
    0.78 + 0.2 * rand(10), 0.36 + 0.24 * rand(11), 0];
  const shade = [0.042, 0.34, 0.92, 1, 0.96, 0.36, 0.042];
  const base = heights.map((t, i) => {
    const y = y0 + h * t;
    return { y: y + corner.bed(y), z: depth * out[i]!, ao: shade[i]! };
  });
  const v = base.map(p => p.y);
  for (const step of [-1, 1]) {
    for (let i = 3 + step * 2; i >= 0 && i < 7; i += step) {
      const p = base[i]!, q = base[i - step]!;
      v[i] = v[i - step]! + step * Math.hypot(p.y - q.y, unrolledDepth(p.z) - unrolledDepth(q.z));
    }
  }
  const spill = [0.8, 0.8, 0.3, 0, 0.72, 1, 1];
  return {
    points: base.map((p, i) => {
      const a = base[Math.max(0, i - 1)]!, b = base[Math.min(6, i + 1)]!;
      const dy = b.y - a.y, dz = b.z - a.z, len = Math.hypot(dy, dz);
      return {
        ...p, ny: -dz / len, nz: dy / len, v: v[i]!, wear: i > 1 && i < 5 ? 0.92 : 0,
        moss: spill[i]! * mossField(0, p.y, corner.seed),
      };
    }),
    tone: stoneTone(row, row, corner.seed, (y0 + y1) / 2), depth, uv: [rand(12), rand(13)],
  };
}

/** Normal of a corner silhouette point in the frame of the wall it ends. */
export function cornerEdgeNormal(p: CornerCourse["points"][number], side: -1 | 1): RgbColor {
  const k = Math.hypot(1, EDGE_LEAN);
  return [side * EDGE_LEAN * p.nz / k, p.ny, p.nz / k];
}

/** Turn tile's share of a corner stone: a chipped edge joining both wall ends. Local to the
 * wall whose right end lies on the corner, with the corner at `(-half, -half)`. */
export function emitCornerEdge(batch: GeometryBatcher, mat: THREE.Material, half: number,
                               corner: OutsideCorner, course: CornerCourse, row: number): void {
  const chip = 0.5 + 0.34 * hashStone(row, 14, corner.seed);
  const columns = [[0, 1, 0], [chip, 0.97, 0.36], [0.97, chip, 0.64], [1, 0, 1]] as const;
  const { points, tone, uv } = course;
  const vertices = columns.flatMap(([a, b, t]) => {
    const nx = EDGE_LEAN + (1 - EDGE_LEAN) * t, nz = 1 - (1 - EDGE_LEAN) * t;
    const k = Math.hypot(nx, nz);
    return points.map(({ y, z, ny, nz: out, ao, v, moss, wear }) => ({
      p: [-half + a * z, y, -half + b * z] as const,
      uv: [uv[0] + t * CORNER_ARC * STONE_UV_SCALE, uv[1] + v * STONE_UV_SCALE] as const,
      c: [tone[0] * ao, tone[1] * ao, tone[2] * ao] as const,
      n: [nx / k * out, ny, nz / k * out] as const, moss, wear,
    }));
  });
  const triangles: number[] = [];
  const n = points.length;
  for (let j = 0; j < columns.length - 1; j++) {
    for (let i = 0; i < n - 1; i++) {
      const a = j * n + i, b = a + n;
      // Every column meets the mortar at the same corner point.
      if (i > 0) triangles.push(a, b, b + 1);
      triangles.push(...(i < n - 2 ? [a, b + 1, a + 1] : []));
    }
  }
  batch.addMesh(mat, vertices, triangles);
}
