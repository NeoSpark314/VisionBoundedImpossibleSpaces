import type { MechanismPart } from "../generators/core/types.js";

type Piece = readonly [dx: number, dy: number, dz: number, gem?: boolean];

const COIN = 0.006;

/** Offsets from the shelf of a mechanism to the coins and gems behind it. */
export function pocketLoot(part: MechanismPart, tier: NonNullable<MechanismPart["lootTier"]>, seed: number, depth: number): readonly Piece[] {
  if (tier === "puzzle") {
    // Trace vaults are the only source of cut gems. The third floor adds a second one.
    return depth >= 3
      ? [[-0.036, 0.006, -0.006, true], [0.036, 0.006, -0.004, true], [-0.004, 0, 0.012], [0.001, 0.006, 0.011], [0.044, 0, 0.016]]
      : [[0, 0.006, -0.006, true], [-0.042, 0, 0.006], [-0.040, 0.006, 0.005], [0.042, 0, 0.004]];
  }
  if (tier === "rich") {
    const back = part.deepPocket ? -0.022 : -0.004;
    return [[-0.034, 0, back], [-0.032, COIN, back + 0.002], [-0.035, 2 * COIN, back + 0.001], [0.030, 0, 0.006], [0.032, COIN, 0.007]];
  }
  if (tier === "hoard") {
    // Uneven stacks across a chest floor, tallest in the middle, with loose coins between them.
    const spots = [[-0.105, 0.03, 2], [-0.055, -0.035, 3], [0.002, 0.012, 5], [0.058, -0.03, 3], [0.1, 0.034, 2],
      [-0.13, -0.05, 1], [-0.062, 0.022, 1], [-0.03, 0.062, 1], [0.014, -0.058, 1], [0.05, 0.05, 1], [0.112, -0.045, 1],
      [-0.1, 0.075, 1], [0.13, 0.07, 1]] as const;
    return spots.flatMap(([x, z, height]) => Array.from({ length: height }, (_, i) =>
      [x + Math.sin(seed + i * 2.4 + x * 90) * 0.004, i * COIN, z + Math.cos(seed + i * 1.7 + x * 70) * 0.004] as const));
  }
  return seed & 1
    ? [[-0.041, 0, -0.006], [0.003, 0, 0.007], [0.043, 0, -0.003]]
    : [[-0.024, 0, -0.004], [-0.022, COIN, -0.002], [0.026, 0, 0.006]];
}
