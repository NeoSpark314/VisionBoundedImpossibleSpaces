import type { Tile, TileKey, TurnDir, WalkableMask } from "./types.js";

export const DIRS: readonly Tile[] = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
];

export function tileKey(t: Tile): TileKey {
  return `${t[0]},${t[1]}`;
}

export function tileEq(a: Tile, b: Tile): boolean {
  return a[0] === b[0] && a[1] === b[1];
}

export function d1(a: Tile, b: Tile): number {
  return Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]);
}

export function dInf(a: Tile, b: Tile): number {
  return Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]));
}

export function inGrid(width: number, height: number, t: Tile): boolean {
  return t[0] >= 0 && t[0] < width && t[1] >= 0 && t[1] < height;
}

/** Signed quarter-turn at v from (u -> v) to (v -> w): +1 Left (CCW), 0 Straight, -1 Right (CW). */
export function turnOfTriple(u: Tile, v: Tile, w: Tile): TurnDir {
  const dx1 = v[0] - u[0];
  const dy1 = v[1] - u[1];
  const dx2 = w[0] - v[0];
  const dy2 = w[1] - v[1];
  const cross = dx1 * dy2 - dy1 * dx2;
  if (cross > 0) return 1;
  if (cross < 0) return -1;
  return 0;
}

export function makeRectMask(width: number, height: number, blocked: readonly Tile[] = []): WalkableMask {
  return { width, height, blocked };
}

export function buildWalkableSet(mask: WalkableMask): Set<TileKey> {
  const blockedSet = new Set(mask.blocked.map(tileKey));
  const walkable = new Set<TileKey>();
  for (let x = 0; x < mask.width; x++) {
    for (let y = 0; y < mask.height; y++) {
      const k = `${x},${y}`;
      if (!blockedSet.has(k)) walkable.add(k);
    }
  }
  return walkable;
}

export function roomTiles(origin: Tile, rw: number, rh: number): Tile[] {
  const out: Tile[] = [];
  for (let dx = 0; dx < rw; dx++) {
    for (let dy = 0; dy < rh; dy++) {
      out.push([origin[0] + dx, origin[1] + dy]);
    }
  }
  return out;
}

/** Deterministic 32-bit PRNG (Mulberry32). */
export function createRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
