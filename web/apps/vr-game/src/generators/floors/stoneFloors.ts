import type * as THREE from "three";
import type { GeometryBatcher, MeshVertex, RgbColor } from "../core/geometryBatcher.js";
import { hashStone, mossField } from "../core/quarryRock.js";
import { emitChip } from "../core/rubble.js";
import type { FloorBuildContext, FloorKitSpec } from "../core/registry.js";

const RIM = 12;
const FLAG_TRIANGLES: readonly number[] = Array.from({ length: RIM }, (_, i) => {
  const j = (i + 1) % RIM;
  return [i, j, i + RIM, i + RIM, j, j + RIM, i + RIM, j + RIM, 2 * RIM];
}).flat();

/** Flagstone with knocked-off corners and bowed edges. Its top stays flush with the floor
 * collider, so all relief is cut downward. */
function emitFlag(batch: GeometryBatcher, mat: THREE.Material, o: {
  readonly x0: number; readonly x1: number; readonly z0: number; readonly z1: number;
  readonly yBase: number; readonly thickness: number;
  readonly phaseX: number; readonly phaseZ: number;
  readonly tone: RgbColor; readonly seed: number; readonly mossSeed: number;
  /** Height offsets at the corners `(x0, z1)`, `(x1, z1)`, `(x1, z0)`, `(x0, z0)`. */
  readonly tilt: readonly [number, number, number, number];
}): void {
  const { x0, x1, z0, z1, tone, tilt } = o;
  const rand = (i: number) => hashStone(i, 71, o.seed);
  const w = x1 - x0, d = z1 - z0, mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
  const broken = rand(1) < 0.5 ? Math.floor(rand(2) * 4) : -1;
  const outer: [number, number][] = [];
  // Counterclockwise seen from above, starting at the corner (x0, z1).
  for (let i = 0; i < 4; i++) {
    const sx = i === 1 || i === 2 ? 1 : -1, sz = i < 2 ? 1 : -1;
    const cut = i === broken ? 0.24 : 0.09;
    const a = (0.02 + rand(10 + i) * cut) * w, b = (0.02 + rand(20 + i) * cut) * d;
    const alongX = [mx + sx * (w / 2 - a), mz + sz * d / 2] as [number, number];
    const alongZ = [mx + sx * w / 2, mz + sz * (d / 2 - b)] as [number, number];
    const bow = rand(30 + i) * 0.007;
    outer.push(...(i % 2 ? [alongX, alongZ] : [alongZ, alongX]));
    outer.push(i % 2 ? [mx + sx * (w / 2 - bow), mz] : [mx, mz + sz * (d / 2 - bow)]);
  }
  const vertices: MeshVertex[] = [];
  for (const top of [false, true]) {
    outer.forEach(([ox, oz], i) => {
      const dx = mx - ox, dz = mz - oz, len = Math.hypot(dx, dz);
      const t = top ? Math.min(0.2, (0.005 + rand(40 + i) * 0.009) / len) : 0;
      const x = ox + dx * t, z = oz + dz * t, u = (x - x0) / w, v = (z1 - z) / d;
      const lift = (tilt[0] * (1 - u) + tilt[1] * u) * (1 - v) + (tilt[3] * (1 - u) + tilt[2] * u) * v;
      const ao = top ? 0.86 + rand(60 + i) * 0.14 : 0.3;
      const moss = mossField(x + o.phaseX, z + o.phaseZ, o.mossSeed) * (top ? 0.3 : 1);
      vertices.push({
        p: [x, o.yBase + (top ? o.thickness + lift : 0), z], uv: [x + o.phaseX, z + o.phaseZ],
        n: top ? [-dx / len * 0.12, 1, -dz / len * 0.12] : [-dx / len, 0.6, -dz / len],
        c: [tone[0] * ao, tone[1] * ao, tone[2] * ao], moss, wear: top ? 0.75 : 0,
      });
    });
  }
  // Bowed edges make the outline slightly concave, so the top fans out from its middle.
  const midLift = (tilt[0] + tilt[1] + tilt[2] + tilt[3]) / 4;
  vertices.push({
    p: [mx, o.yBase + o.thickness + midLift, mz], uv: [mx + o.phaseX, mz + o.phaseZ],
    n: [0, 1, 0], c: tone, moss: 0, wear: 0.3,
  });
  batch.addMesh(mat, vertices, FLAG_TRIANGLES);
  // Flat splinters fill the gap where a corner has broken away.
  if (broken < 0) return;
  const sx = broken === 1 || broken === 2 ? 1 : -1, sz = broken < 2 ? 1 : -1;
  const gap = Math.min((0.02 + rand(10 + broken) * 0.24) * w, (0.02 + rand(20 + broken) * 0.24) * d);
  for (let i = 0; i < 2 && gap > 0.022; i++) {
    const reach = gap * (i ? 0.52 : 0.26);
    emitChip(batch, mat, {
      x: mx + sx * (w / 2 - (i ? gap * 0.16 : reach)), z: mz + sz * (d / 2 - (i ? reach : gap * 0.26)),
      y: o.yBase, radius: gap * (i ? 0.16 : 0.27), height: 0.0045, seed: o.seed + 401 + i, moss: 0.3,
    });
  }
}

/**
 * Flagstone floor with worn, irregular slabs (zero extra draw calls — shares `stoneBlock` + `stoneMortarBed`!).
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
  const slabW = 0.326, slabD = 0.281, gap = 0.006, jitterScale = 0.04;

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
      const tone: RgbColor = [luma + warm, luma + warm * 0.2, luma - warm * 0.72];

      const tAmp = dressed ? 0.0006 : 0.0012;
      const tilt: readonly [number, number, number, number] = [
        (hashStone(col, row, seed + 131) - 0.5) * tAmp,
        (hashStone(col, row, seed + 137) - 0.5) * tAmp,
        (hashStone(col, row, seed + 139) - 0.5) * tAmp,
        (hashStone(col, row, seed + 149) - 0.5) * tAmp,
      ];

      const slab = (x0: number, x1: number, z0: number, z1: number, part = 0) =>
        emitFlag(batcher, stoneMat, {
          x0, x1, z0, z1, yBase: yMortar, thickness, phaseX: uvPhaseX, phaseZ: uvPhaseZ, tone, tilt,
          seed: seed + row * 211 + col * 37 + part, mossSeed: seed,
        });
      if (whole && variant === "cobble") {
        const mx = (rawX0 + rawX1) / 2, mz = (rawZ0 + rawZ1) / 2;
        for (const [a, b] of [[rawX0, mx - gap / 2], [mx + gap / 2, rawX1]] as const) {
          slab(a, b, rawZ0, mz - gap / 2, a === rawX0 ? 5 : 6);
          slab(a, b, mz + gap / 2, rawZ1, a === rawX0 ? 7 : 8);
        }
      } else if (whole) slab(rawX0, rawX1, rawZ0, rawZ1);
      else batcher.withClipWindows([{ left: -halfS, right: halfS, bottom: -halfS, top: halfS, axis: 2 }],
        () => slab(rawX0, rawX1, rawZ0, rawZ1));
    }
  }
}

export const flagstoneFloorKit: FloorKitSpec = {
  id: "flagstone",
  label: "Worn Flagstone",
  emit: (ctx, batcher) => emitFlagstoneFloor(ctx, batcher, false),
};

export const cobbleFloorKit: FloorKitSpec = {
  id: "cobble",
  label: "Damp Cobblestone",
  emit: (ctx, batcher) => emitFlagstoneFloor(ctx, batcher, true),
};
