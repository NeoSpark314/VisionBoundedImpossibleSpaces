import * as THREE from "three";
import type { RgbColor } from "../core/geometryBatcher.js";
import { hewnOak } from "../core/hewnOak.js";
import { registerCeilingKit, type CeilingKitSpec } from "../core/registry.js";

const rafterDepth = 0.106;
const shaftInner = (s: number) => s - 2 * Math.max(0.05, s * 0.14);
const rafterOffset = (s: number) => s * 0.25;
const barOffset = (s: number) => shaftInner(s) * 0.22;

function ceilHash(a: number, b: number): number {
  let h = Math.imul(a ^ 0x9e3779b9, 2654435761) ^ Math.imul(b ^ 0x85ebca6b, 2246822519);
  h = Math.imul(h ^ (h >>> 15), 2246822519);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/**
 * Coffered Quarry Lintel Ceiling: recessed dark mortar plane + real 3D stone ceiling slabs
 * + chunky dressed-stone transverse lintel beam & end corbels (0 extra draw calls).
 */
export const slabCeilingKit: CeilingKitSpec = {
  id: "slab",
  mount: (_s, h, x) => [x, h - 0.052, 0],
  label: "Coffered Quarry Slab Ceiling",
  emit: (ctx, batcher) => {
    const s = ctx.tileSize;
    const h = ctx.ceilingHeight;
    const halfS = s * 0.5;
    const mats = ctx.mats;

    // Dark recessed mortar bed plane at y = h
    batcher.addHorizontalRect(
      mats.stoneMortarBed,
      -halfS,
      halfS,
      -halfS,
      halfS,
      h,
      false,
      ctx.phaseX + halfS,
      ctx.phaseZ + halfS,
      1.0,
      0.42
    );

    // 2x2 real 3D stone ceiling slabs with shadowed mortar seams & subtle block-to-block variation
    const cols = Math.max(2, Math.round(s / 0.26));
    const rows = Math.max(2, Math.round(s / 0.26));
    const gap = 0.01;
    const cellW = s / cols;
    const cellD = s / rows;
    const tx = Math.round(ctx.phaseX / Math.max(0.1, s));
    const tz = Math.round(ctx.phaseZ / Math.max(0.1, s));

    for (let ix = 0; ix < cols; ix++) {
      for (let iz = 0; iz < rows; iz++) {
        const r = ceilHash(tx * 17 + ix, tz * 23 + iz);
        const drop = 0.018 + r * 0.008;
        const luma = 0.72 + r * 0.24;
        const warm = (ceilHash(tx * 31 + ix, tz * 13 + iz) - 0.5) * 0.08;
        const tone: RgbColor = [luma + warm, luma, luma - warm * 0.7];
        const cx = -halfS + (ix + 0.5) * cellW;
        const cz = -halfS + (iz + 0.5) * cellD;
        batcher.addBox(mats.ceilingStone, {
          cx,
          cy: h - drop * 0.5,
          cz,
          sx: cellW - gap,
          sy: drop,
          sz: cellD - gap,
          metersPerRepeat: 0.85,
          uvPhaseX: ctx.phaseX + cx,
          uvPhaseY: ctx.phaseZ + cz,
          tone,
          aoFront: 0.74,
          aoSide: 0.56,
          aoBack: 0.74,
        });
      }
    }

    // Dressed-stone transverse lintel beam across center + subtle end corbels
    const beamH = 0.052;
    const beamW = 0.088;
    batcher.addBox(mats.trimStone, {
      cx: 0,
      cy: h - beamH * 0.5,
      cz: 0,
      sx: s,
      sy: beamH,
      sz: beamW,
      metersPerRepeat: 0.9,
      uvPhaseX: ctx.phaseX,
      tone: [0.84, 0.81, 0.76],
      aoFront: 0.84,
      aoSide: 0.72,
      aoBack: 0.84,
    });
    for (const sx of [-1, 1]) {
      batcher.addBox(mats.trimStone, {
        cx: sx * (halfS - 0.028),
        cy: h - beamH - 0.016,
        cz: 0,
        sx: 0.056,
        sy: 0.032,
        sz: beamW + 0.014,
        tone: [0.78, 0.75, 0.71],
        aoFront: 0.78,
        aoSide: 0.66,
        aoBack: 0.78,
      });
    }
  },
};

/**
 * Hewn Oak Joist & Plank Ceiling: recessed dark oak ceiling planks with shadow joints
 * supported by heavy hewn oak cross-rafters, forged iron tie straps & stone end corbels.
 */
export const timberRaftersCeilingKit: CeilingKitSpec = {
  id: "timber_rafters",
  mount: (s, h, x, z) => [x, h - rafterDepth, Math.sign(z || 1) * rafterOffset(s)],
  label: "Timber Rafters & Plank Ceiling",
  emit: (ctx, batcher) => {
    const s = ctx.tileSize;
    const h = ctx.ceilingHeight;
    const halfS = s * 0.5;
    const mats = ctx.mats;

    // Dark recessed shadow backing above the oak planks
    batcher.addHorizontalRect(
      mats.stoneMortarBed,
      -halfS,
      halfS,
      -halfS,
      halfS,
      h,
      false,
      ctx.phaseX + halfS,
      ctx.phaseZ + halfS,
      1.0,
      0.34
    );

    // Individual weathered dark oak ceiling planks running perpendicular to the rafters
    const plankCount = Math.max(4, Math.round(s / 0.11));
    const plankW = s / plankCount;
    const plankGap = 0.005;
    const tx = Math.round(ctx.phaseX / Math.max(0.1, s));
    const tz = Math.round(ctx.phaseZ / Math.max(0.1, s));
    for (let i = 0; i < plankCount; i++) {
      const r = ceilHash(tx * 19 + i, tz * 29 + 7);
      const px = -halfS + (i + 0.5) * plankW;
      const thick = 0.018 + r * 0.005;
      const shade = 0.72 + r * 0.28;
      hewnOak(batcher, mats.timberWood, {
        cx: px,
        cy: h - thick * 0.5,
        cz: 0,
        sx: plankW - plankGap,
        sy: thick,
        sz: s,
        metersPerRepeat: 0.75,
        uvPhaseX: ctx.phaseZ + i * 0.17,
        alignVToLongest: true,
        tone: [shade, shade * 0.96, shade * 0.9],
        aoFront: 0.84,
        aoSide: 0.62,
        aoBack: 0.84,
      });
    }

    // Two chunky hewn oak cross-rafters with forged iron tie straps & stone end corbels
    const beamH = rafterDepth - 0.014;
    for (const off of [-rafterOffset(s), rafterOffset(s)]) {
      hewnOak(batcher, mats.timberWood, {
        cx: 0,
        cy: h - 0.014 - beamH * 0.5,
        cz: off,
        sx: s,
        sy: beamH,
        sz: 0.104,
        metersPerRepeat: 0.7,
        uvPhaseX: ctx.phaseX,
        alignVToLongest: true,
        aoFront: 0.92,
        aoSide: 0.82,
        aoBack: 0.68,
      });
      for (const sx of [-1, 1]) {
        batcher.addBox(mats.ironGrate, {
          cx: sx * (halfS - 0.055),
          cy: h - 0.014 - beamH * 0.5,
          cz: off,
          sx: 0.036,
          sy: beamH + 0.004,
          sz: 0.112,
          tone: [0.85, 0.82, 0.78],
        });
      }
    }
  },
};

/**
 * True 3D Ribbed Groin Vault Ceiling: recessed angled stone vault webs rising smoothly from
 * `h - 0.11` at the tile edges up to the crown at `h` (strictly `<= ceilingHeight`!), framed by
 * segmented stone arch ribs and a central carved stone & bronze keystone boss.
 */
export const roomVaultCeilingKit: CeilingKitSpec = {
  id: "room_vault",
  mount: (s, h, x) => [Math.sign(x || 1) * s * 0.25, h - 0.11 * 0.25 - 0.044, 0],
  label: "Ribbed Groin Vault Ceiling",
  emit: (ctx, batcher) => {
    const s = ctx.tileSize;
    const h = ctx.ceilingHeight;
    const halfS = s * 0.5;
    const mats = ctx.mats;

    const rise = 0.11;
    const ySpring = h - rise;
    const yCrown = h;
    const crownHalf = s * 0.14;

    // 1. Flat crown stone cap + 4 angled stone vault web trapezoids sloping cleanly up to crown
    batcher.addHorizontalRect(
      mats.ceilingStone,
      -crownHalf,
      crownHalf,
      -crownHalf,
      crownHalf,
      yCrown,
      false,
      ctx.phaseX + halfS,
      ctx.phaseZ + halfS,
      0.9,
      0.9
    );

    const edgeAo: RgbColor = [0.56, 0.55, 0.53];
    const topAo: RgbColor = [0.92, 0.9, 0.86];
    // Each web slopes from perimeter edge (ySpring) up to crown edge (yCrown), inward/downward facing
    const emitWeb = (
      p0: readonly [number, number, number],
      p1: readonly [number, number, number],
      p2: readonly [number, number, number],
      p3: readonly [number, number, number]
    ) => {
      batcher.addQuad(
        mats.ceilingStone,
        p0,
        p1,
        p2,
        p3,
        [p0[0] + ctx.phaseX, p0[2] + ctx.phaseZ],
        [p1[0] + ctx.phaseX, p1[2] + ctx.phaseZ],
        [p2[0] + ctx.phaseX, p2[2] + ctx.phaseZ],
        [p3[0] + ctx.phaseX, p3[2] + ctx.phaseZ],
        edgeAo,
        edgeAo,
        topAo,
        topAo
      );
    };
    // North (-Z), South (+Z), West (-X), East (+X) webs (CCW when viewed from below looking +Y)
    emitWeb([-halfS, ySpring, -halfS], [halfS, ySpring, -halfS], [crownHalf, yCrown, -crownHalf], [-crownHalf, yCrown, -crownHalf]);
    emitWeb([halfS, ySpring, halfS], [-halfS, ySpring, halfS], [-crownHalf, yCrown, crownHalf], [crownHalf, yCrown, crownHalf]);
    emitWeb([-halfS, ySpring, halfS], [-halfS, ySpring, -halfS], [-crownHalf, yCrown, -crownHalf], [-crownHalf, yCrown, crownHalf]);
    emitWeb([halfS, ySpring, -halfS], [halfS, ySpring, halfS], [crownHalf, yCrown, crownHalf], [crownHalf, yCrown, -crownHalf]);

    // 2. Stepped stone arch ribs along both cardinal cross-axes (stay strictly inside [-halfS, +halfS]^2)
    const segs = 3;
    const ribW = 0.056;
    const ribH = 0.044;
    for (let k = 0; k < segs; k++) {
      const t0 = k / segs;
      const t1 = (k + 1) / segs;
      const tm = (t0 + t1) * 0.5;
      // Parabolic arch profile rising from ySpring at outer edge (t=0) to yCrown at center (t=1)
      const yArch = ySpring + rise * (1 - (1 - tm) * (1 - tm));
      const r0 = halfS * (1 - t0);
      // Stop the innermost rib segment at ribW/2 inside the central keystone so crossing ribs never overlap coplanarly.
      const r1 = k === segs - 1 ? Math.min(r0 - 0.01, ribW * 0.5) : halfS * (1 - t1);
      const segLen = r0 - r1 + (k > 0 && k < segs - 1 ? 0.004 : 0);
      const rMid = r0 - segLen * 0.5;
      const shade = 0.74 + tm * 0.2;
      const tone: RgbColor = [shade * 1.02, shade * 0.98, shade * 0.9];

      for (const sign of [-1, 1]) {
        batcher.addBox(mats.trimStone, {
          cx: sign * rMid,
          cy: yArch - ribH * 0.5,
          cz: 0,
          sx: segLen,
          sy: ribH,
          sz: ribW,
          tone,
          aoFront: 0.9,
          aoSide: 0.76,
          aoBack: 0.9,
        });
        batcher.addBox(mats.trimStone, {
          cx: 0,
          cy: yArch - ribH * 0.5,
          cz: sign * rMid,
          sx: ribW,
          sy: ribH,
          sz: segLen,
          tone,
          aoFront: 0.9,
          aoSide: 0.76,
          aoBack: 0.9,
        });
      }
    }

    // 3. Central carved octagonal limestone keystone + forged iron ceiling tie-ring
    const keyStone = new THREE.CylinderGeometry(0.066, 0.056, 0.046, 8);
    batcher.addBufferGeometry(mats.trimStone, keyStone, {
      matrix: new THREE.Matrix4().makeTranslation(0, yCrown - 0.025, 0),
      tone: [0.88, 0.85, 0.78],
      ao: 0.92,
    });
    const ring = new THREE.TorusGeometry(0.024, 0.006, 6, 14);
    batcher.addBufferGeometry(mats.ironGrate, ring, {
      matrix: new THREE.Matrix4().makeTranslation(0, yCrown - 0.062, 0),
      tone: [0.92, 0.88, 0.84],
      ao: 0.94,
    });
  },
};

export const shaftCeilingKit: CeilingKitSpec = {
  id: "shaft",
  mount: (s, h, x) => [Math.sign(x || 1) * barOffset(s), h + 0.02, 0],
  label: "Barred Overhead Lightwell",
  emit: (ctx, batcher) => {
    const s = ctx.tileSize;
    const h = ctx.ceilingHeight;
    const mats = ctx.mats;
    const halfS = s * 0.5;
    // The stone frame owns the first section of the opening on all four sides.
    const frameHeight = 0.06;
    const shaftH = 0.44;
    const inner = shaftInner(s);
    const border = (s - inner) / 2;
    const hIn = inner * 0.5;

    batcher.addBox(mats.ceilingStone, {
      cx: 0,
      cy: h + frameHeight / 2,
      cz: -halfS + border * 0.5,
      sx: s,
      sy: frameHeight,
      sz: border,
      uvPhaseX: ctx.phaseX,
      uvPhaseY: ctx.phaseZ,
    });
    batcher.addBox(mats.ceilingStone, {
      cx: 0,
      cy: h + frameHeight / 2,
      cz: halfS - border * 0.5,
      sx: s,
      sy: frameHeight,
      sz: border,
      uvPhaseX: ctx.phaseX,
      uvPhaseY: ctx.phaseZ + s - border,
    });
    batcher.addBox(mats.ceilingStone, {
      cx: -halfS + border * 0.5,
      cy: h + frameHeight / 2,
      cz: 0,
      sx: border,
      sy: frameHeight,
      sz: inner,
      uvPhaseX: ctx.phaseX,
      uvPhaseY: ctx.phaseZ + border,
    });
    batcher.addBox(mats.ceilingStone, {
      cx: halfS - border * 0.5,
      cy: h + frameHeight / 2,
      cz: 0,
      sx: border,
      sy: frameHeight,
      sz: inner,
      uvPhaseX: ctx.phaseX + s - border,
      uvPhaseY: ctx.phaseZ + border,
    });

    // Sculpted downward-facing trim collar framing the lightwell rim
    const trimDrop = 0.024;
    const trimW = Math.min(border * 0.82, 0.044);
    batcher.addBox(mats.trimStone, { cx: 0, cy: h - trimDrop * 0.5, cz: -hIn - trimW * 0.5, sx: inner + trimW * 2, sy: trimDrop, sz: trimW, tone: [0.84, 0.8, 0.74] });
    batcher.addBox(mats.trimStone, { cx: 0, cy: h - trimDrop * 0.5, cz: hIn + trimW * 0.5, sx: inner + trimW * 2, sy: trimDrop, sz: trimW, tone: [0.84, 0.8, 0.74] });
    batcher.addBox(mats.trimStone, { cx: -hIn - trimW * 0.5, cy: h - trimDrop * 0.5, cz: 0, sx: trimW, sy: trimDrop, sz: inner, tone: [0.84, 0.8, 0.74] });
    batcher.addBox(mats.trimStone, { cx: hIn + trimW * 0.5, cy: h - trimDrop * 0.5, cz: 0, sx: trimW, sy: trimDrop, sz: inner, tone: [0.84, 0.8, 0.74] });

    batcher.addHorizontalRect(mats.pitDarkStone, -hIn, hIn, -hIn, hIn, h + shaftH, false, 0, 0, 1.0, 0.5);

    // Heavy forged iron bars + cross-tie bar across the overhead shaft opening
    for (const off of [-barOffset(s), barOffset(s)]) {
      batcher.addBox(mats.ironGrate, {
        cx: off,
        cy: h + 0.038,
        cz: 0,
        sx: 0.036,
        sy: 0.036,
        sz: inner,
        tone: [0.9, 0.86, 0.82],
      });
    }
    batcher.addBox(mats.ironGrate, {
      cx: 0,
      cy: h + 0.044,
      cz: 0,
      sx: inner,
      sy: 0.026,
      sz: 0.032,
      tone: [0.84, 0.8, 0.76],
    });

    batcher.addFrontRect(mats.pitDarkStone, -hIn, hIn, h + frameHeight, h + shaftH, -hIn, 0, 0, 1.0, 0.7, 0.45);
    batcher.withTransform(Math.PI, 0, 0, 0, () => {
      batcher.addFrontRect(mats.pitDarkStone, -hIn, hIn, h + frameHeight, h + shaftH, -hIn, 0, 0, 1.0, 0.7, 0.45);
    });
    batcher.withTransform(Math.PI / 2, 0, 0, 0, () => {
      batcher.addFrontRect(mats.pitDarkStone, -hIn, hIn, h + frameHeight, h + shaftH, -hIn, 0, 0, 1.0, 0.7, 0.45);
    });
    batcher.withTransform(-Math.PI / 2, 0, 0, 0, () => {
      batcher.addFrontRect(mats.pitDarkStone, -hIn, hIn, h + frameHeight, h + shaftH, -hIn, 0, 0, 1.0, 0.7, 0.45);
    });
  },
};

export function registerBuiltinCeilingKits(): void {
  registerCeilingKit(slabCeilingKit);
  registerCeilingKit(timberRaftersCeilingKit);
  registerCeilingKit(roomVaultCeilingKit);
  registerCeilingKit(shaftCeilingKit);
}
