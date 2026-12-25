import { DIRS, d1, tileEq, tileKey } from "./grid.js";
import type { Tile } from "./types.js";

/**
 * Exact Paper 3 local 1-tile alcove rule:
 * Grafting `u1` onto `v0` of a valid 5-tile backbone snippet `(vm2, vm1, v0, vp1, vp2)`
 * is V_box-realizable iff `u1` is walkable, adjacent to `v0`, distinct from `vm1, vp1`,
 * and satisfies `d1(u1, vm2) > 1` and `d1(u1, vp2) > 1`.
 */
export function isAlcoveValidLocal(
  vm2: Tile,
  vm1: Tile,
  v0: Tile,
  vp1: Tile,
  vp2: Tile,
  u1: Tile,
  walkable: ReadonlySet<string>
): boolean {
  if (!walkable.has(tileKey(u1))) return false;
  if (d1(v0, u1) !== 1 || tileEq(u1, vm1) || tileEq(u1, vp1)) return false;
  return d1(u1, vm2) > 1 && d1(u1, vp2) > 1;
}

/** Return all locally valid 1-tile alcove candidates off `v0` of a 5-tile corridor snippet. */
export function validAlcoveCandidates(
  vm2: Tile,
  vm1: Tile,
  v0: Tile,
  vp1: Tile,
  vp2: Tile,
  walkable: ReadonlySet<string>
): Tile[] {
  const out: Tile[] = [];
  for (const [dx, dy] of DIRS) {
    const u1: Tile = [v0[0] + dx, v0[1] + dy];
    if (isAlcoveValidLocal(vm2, vm1, v0, vp1, vp2, u1, walkable)) {
      out.push(u1);
    }
  }
  return out;
}
