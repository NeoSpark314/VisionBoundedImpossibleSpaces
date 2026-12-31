import type { GeometryBatcher, RgbColor } from "../core/geometryBatcher.js";
import { hashStone } from "../core/quarryRock.js";
import type { FloorBuildContext, FloorKitSpec } from "../core/registry.js";

/**
 * Real 3D beveled stone flagstone floor (zero extra draw calls — shares `stoneBlock` + `stoneMortarBed`!).
 * Slabs sit flush around `y = 0` (`yBase = -0.007 m`, peaking at `-0.001 .. +0.0018 m`) with
 * seamless global cross-tile alignment, subtle slab-to-slab tilt, and recessed mortar AO.
 */
function emitFlagstoneFloor(ctx: FloorBuildContext, batcher: GeometryBatcher, cobbled: boolean): void {
  const { mats, tileSize, virtualCoord, worldSeed } = ctx;
  const variant = ctx.kind === "room" ? "room" : cobbled ? "cobble" : "flagstone";
  const halfS = tileSize * 0.5;
  const yMortar = -0.007;
  // World-space origin of this tile's local (0, 0) in grid-aligned meters
  // Note: Grid +gy maps to World -Z, so local +Z corresponds to -gy!
  const worldX0 = virtualCoord[0] * tileSize;
  const worldZ0 = -virtualCoord[1] * tileSize;
  const uvPhaseX = worldX0 + halfS;
  const uvPhaseZ = worldZ0 + halfS;

  // Recessed mortar bed plane strictly inside [-halfS, +halfS]^2
  batcher.addHorizontalRect(
    mats.stoneMortarBed,
    -halfS,
    halfS,
    -halfS,
    halfS,
    yMortar,
    true,
    uvPhaseX,
    uvPhaseZ,
    1.0,
    0.66
  );

  const stoneMat = mats.stoneBlock;
  // Use one pavement grid. Only subdivide complete cells for local cobbles.
  const seed = worldSeed * 43 + 3;
  const slabW = 0.326, slabD = 0.281, gap = 0.006, bevel = 0.0065, jitterScale = 0.04;

  const uMin = worldX0 - halfS;
  const uMax = worldX0 + halfS;
  const vMin = worldZ0 - halfS;
  const vMax = worldZ0 + halfS;

  const rStart = Math.floor(vMin / slabD) - 1;
  const rEnd = Math.ceil(vMax / slabD) + 1;

  for (let row = rStart; row <= rEnd; row++) {
    const zJ0 = (hashStone(row, 19, seed) - 0.5) * jitterScale * 0.5;
    const zJ1 = (hashStone(row + 1, 19, seed) - 0.5) * jitterScale * 0.5;
    const gZ0 = row * slabD + zJ0 + gap * 0.5;
    const gZ1 = (row + 1) * slabD + zJ1 - gap * 0.5;
    const rawZ0 = gZ0 - worldZ0;
    const rawZ1 = gZ1 - worldZ0;
    if (rawZ1 <= -halfS || rawZ0 >= halfS) continue;

    const stagger = (row % 2) * slabW * 0.48;
    const cStart = Math.floor((uMin - stagger) / slabW) - 1;
    const cEnd = Math.ceil((uMax - stagger) / slabW) + 1;

    for (let col = cStart; col <= cEnd; col++) {
      const xJ0 = (hashStone(col, row, seed + 61) - 0.5) * jitterScale;
      const xJ1 = (hashStone(col + 1, row, seed + 61) - 0.5) * jitterScale;
      const gX0 = col * slabW + stagger + xJ0 + gap * 0.5;
      const gX1 = (col + 1) * slabW + stagger + xJ1 - gap * 0.5;
      const rawX0 = gX0 - worldX0;
      const rawX1 = gX1 - worldX0;
      if (rawX1 <= -halfS || rawX0 >= halfS) continue;
      const whole = rawX0 >= -halfS && rawX1 <= halfS && rawZ0 >= -halfS && rawZ1 <= halfS;
      const dressed = whole && variant === "room";

      const hRand = hashStone(col, row, seed + 97);
      // Peak smoothly around y = -0.0008 .. +0.0015 m (flush with Rapier floor collider at y = 0!)
      const thickness = 0.0062 + hRand * 0.0024;
      const damp = hashStone(col, row, seed + 83);
      const luma = ((dressed ? 0.76 : 0.62) + hashStone(col, row, seed + 31) * 0.28) * (1 - damp * 0.18);
      const warm = (hashStone(col, row, seed + 47) - 0.5) * 0.08;
      const mossBit = !dressed && damp > 0.72 ? 0.12 : 0;
      const tone: RgbColor = [luma + warm - mossBit * 0.4, luma + warm * 0.2 + mossBit * 0.25, luma - warm * 0.72 - mossBit * 0.45];

      const tAmp = dressed ? 0.0006 : 0.0012;
      const tilt: readonly [number, number, number, number] = [
        (hashStone(col, row, seed + 131) - 0.5) * tAmp,
        (hashStone(col, row, seed + 137) - 0.5) * tAmp,
        (hashStone(col, row, seed + 139) - 0.5) * tAmp,
        (hashStone(col, row, seed + 149) - 0.5) * tAmp,
      ];

      const slab = (x0: number, x1: number, z0: number, z1: number) =>
        batcher.addBeveledFloorSlab(stoneMat, {
          x0, x1, z0, z1, yBase: yMortar, thickness, bevel, uvPhaseX, uvPhaseZ,
          tone, aoBase: 0.34, aoTop: 0.94, cornerTilt: tilt,
        });
      if (whole && variant === "cobble") {
        const mx = (rawX0 + rawX1) / 2, mz = (rawZ0 + rawZ1) / 2;
        for (const [a, b] of [[rawX0, mx - gap / 2], [mx + gap / 2, rawX1]] as const) {
          slab(a, b, rawZ0, mz - gap / 2);
          slab(a, b, mz + gap / 2, rawZ1);
        }
      } else if (whole) slab(rawX0, rawX1, rawZ0, rawZ1);
      else batcher.withClipWindows([{ left: -halfS, right: halfS, bottom: -halfS, top: halfS, axis: 2 }],
        () => slab(rawX0, rawX1, rawZ0, rawZ1));
    }
  }
}

export const flagstoneFloorKit: FloorKitSpec = {
  id: "flagstone",
  label: "3D Beveled Flagstone",
  emit: (ctx, batcher) => emitFlagstoneFloor(ctx, batcher, false),
};

export const cobbleFloorKit: FloorKitSpec = {
  id: "cobble",
  label: "Damp Cobblestone",
  emit: (ctx, batcher) => emitFlagstoneFloor(ctx, batcher, true),
};
