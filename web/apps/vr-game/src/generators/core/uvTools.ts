import * as THREE from "three";
import type { Tile } from "@vision-spaces/engine";
import type { Cardinal } from "./types.js";

/** Deterministic 32-bit integer hash in `[0, 1)`. */
export function hashInt(seed: number, id: number, salt: number): number {
  let h =
    Math.imul(seed ^ 0x9e3779b9, 2654435761) ^
    Math.imul(id + 1, 2246822519) ^
    Math.imul(salt + 3, 3266489917);
  h = Math.imul(h ^ (h >>> 15), 2246822519);
  h = Math.imul(h ^ (h >>> 13), 3266489917);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Fast deterministic per-index pseudo-random float in `[0, 1)` for procedural geometry variation. */
export function deterministicRand(seed: number, idx: number): number {
  let h = Math.imul(seed ^ 0x85ebca6b, 3266489917) ^ Math.imul(idx + 1, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Convert a positive integer to standard Roman numeral notation (for carved milestone plaques). */
export function toRomanNumeral(num: number): string {
  if (num <= 0) return "I";
  const table: readonly (readonly [number, string])[] = [
    [1000, "M"],
    [900, "CM"],
    [500, "D"],
    [400, "CD"],
    [100, "C"],
    [90, "XC"],
    [50, "L"],
    [40, "XL"],
    [10, "X"],
    [9, "IX"],
    [5, "V"],
    [4, "IV"],
    [1, "I"],
  ];
  let n = num;
  let out = "";
  for (const [val, sym] of table) {
    while (n >= val) {
      out += sym;
      n -= val;
    }
  }
  return out;
}

/** Compute the world-space horizontal phase (in meters) along a cardinal wall's local +X axis. */
export function wallWorldUOrigin(virtualCoord: Tile, cardinal: Cardinal, tileSize: number): number {
  const [vx, vy] = virtualCoord;
  switch (cardinal) {
    case "N":
      return vx * tileSize;
    case "S":
      return -vx * tileSize;
    case "E":
      return -vy * tileSize;
    case "W":
      return vy * tileSize;
  }
}

/** Standard safe disposal helper for a procedural group (never disposes shared materials or sharedGeometry). */
export function disposeOwnedGeometries(root: THREE.Object3D): void {
  root.traverse((obj) => {
    if (
      (obj instanceof THREE.Mesh || obj instanceof THREE.Line || obj instanceof THREE.LineSegments || obj instanceof THREE.Points) &&
      obj.geometry &&
      !obj.userData?.sharedGeometry
    ) {
      obj.geometry.dispose();
    }
  });
}
