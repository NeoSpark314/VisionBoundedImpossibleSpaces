import type * as THREE from "three";
import type { GeometryBatcher, RgbColor } from "../core/geometryBatcher.js";
import { QUARRY_SETBACK } from "../core/masonryRelief.js";
import type { WallBuildContext, WallKitSpec } from "../core/registry.js";
import { hashInt, wallWorldUOrigin } from "../core/uvTools.js";
import { collectWallKeepOuts, cornerLegs, emitSocketTrimBands, emitWallMasonryShell, wallRelief } from "./shared.js";

const limestone: RgbColor = [0.95, 0.89, 0.79];
const copingStone: RgbColor = [0.84, 0.79, 0.71];
const ironRail: RgbColor = [0.94, 0.90, 0.86];
const ironRivet: RgbColor = [1.14, 1.04, 0.92];

/**
 * Waist-high carved limestone cliff parapet & forged-iron overlook railing for dead-end
 * outer-perimeter balcony spurs (`node.kind === "spur"`).
 *
 * - Leaves the entire upper aperture (`0.94 m .. wallHeight - 0.14 m`) wide open into the
 *   Sunken Quarry Cistern via a panoramic stencil portal (`kind: "balcony"`).
 * - Stays strictly within the visual quarry setback envelope (`recessDepthRatio: 0`) and keeps
 *   a solid perimeter safety barrier (`contacts.opening === undefined`) so players never step
 *   outside their physical room boundary.
 */
export const cliffParapetKit: WallKitSpec = {
  id: "cliff_parapet",
  label: "Cliff Overlook Parapet (Balcony Vista)",
  artStatus: "polished",
  artBrief: "Waist-high rough-cut limestone parapet with dressed stone coping, hammered forged-iron safety rail, and open panoramic upper bay overlooking the Sunken Quarry Cistern.",
  allowOuterPerimeter: true,
  recessHalfWidthRatio: 0,
  recessDepthRatio: 0,
  maxChestProtrusionRatio: 0.07,
  emit(ctx: WallBuildContext, batch: GeometryBatcher, _propHost: THREE.Group) {
    const { tileSize: s, wallHeight: h, mats: m } = ctx;
    const half = s * 0.5;
    const face = -half;
    const u = wallWorldUOrigin(ctx.virtualCoord, ctx.cardinal, s);

    const parapetTop = Math.min(0.94, h * 0.44);
    const lintelBottom = Math.max(parapetTop + 0.72, h - 0.16);
    const [legL, legR] = cornerLegs(ctx);
    const marginL = Math.max(0.032, ctx.insetL + 0.014, legL);
    const marginR = Math.max(0.032, ctx.insetR + 0.014, legR);
    const openL = -half + marginL;
    const openR = half - marginR;
    const openW = Math.max(0.18, openR - openL);

    const slot = collectWallKeepOuts(ctx)[0];
    const blocked = Boolean(slot && slot.maxY > parapetTop - 0.06 && slot.minY < lintelBottom + 0.06);

    const deep = emitWallMasonryShell(batch, ctx, {
      style: wallRelief(ctx),
      worldU0: u,
      cutouts: blocked ? [] : [{ minX: openL, maxX: openR, minY: parapetTop, maxY: lintelBottom }],
      keepOuts: collectWallKeepOuts(
        ctx,
        blocked ? [] : [{ minX: openL - 0.02, maxX: openR + 0.02, minY: parapetTop - 0.08, maxY: lintelBottom + 0.10 }]
      ),
    });
    // Emit only the base plinth (top cornice is replaced by the balcony eave lintel)
    emitSocketTrimBands(batch, ctx, u, false);

    if (blocked) return;

    const rand = (id: number) => hashInt(ctx.faceSeed, ctx.nodeId, id);
    const block = (
      mat: THREE.Material,
      x0: number,
      x1: number,
      y0: number,
      y1: number,
      z0: number,
      z1: number,
      tone: RgbColor = limestone,
      bevel = 0.005
    ) => {
      const seat =
        deep && z0 === 0 && z1 > 0
          ? Math.max(0, Math.min(QUARRY_SETBACK, half - Math.max(Math.abs(x0), Math.abs(x1)) - 0.02))
          : 0;
      batch.addBeveledStone(mat, {
        x0,
        x1,
        y0,
        y1,
        zBase: face + z0 - seat,
        depth: z1 - z0 + seat,
        bevel,
        tone,
        flushLeft: x0 === -half,
        flushRight: x1 === half,
        uvPhaseX: u + half,
        uvPhaseY: 0,
        aoBase: 0.40,
        aoFace: 0.96,
      });
    };

    // Dressed limestone coping slabs capping the waist-high parapet wall
    const copingBlocks = Math.max(2, Math.round(openW / 0.22));
    const cw = (openR - openL + 0.02) / copingBlocks;
    for (let i = 0; i < copingBlocks; i++) {
      const x0 = openL - 0.01 + i * cw;
      block(m.trimStone, x0, x0 + cw - 0.002, parapetTop - 0.062, parapetTop, 0, 0.028 + rand(i + 5) * 0.004, copingStone, 0.006);
    }

    // Overhead rough-cut curved stone voussoir arch eave framing the balcony vista
    // (matches `vista_balcony_lift.png` left panel; non-overlapping stepped voussoirs for zero Z-fighting)
    const archBlocks = Math.max(5, Math.round(openW / 0.11) | 1);
    const aw = (openR - openL + 0.02) / archBlocks;
    const midIdx = (archBlocks - 1) * 0.5;
    const archDrop = Math.min(0.11, openW * 0.24);
    for (let i = 0; i < archBlocks; i++) {
      const x0 = openL - 0.01 + i * aw;
      const uNorm = midIdx > 0 ? (i - midIdx) / midIdx : 0; // -1 at sides .. 0 at keystone .. +1 at sides
      // Parabolic arch soffit drops gently at outer shoulders while rising cleanly to the keystone
      const soffitDrop = archDrop * uNorm * uNorm;
      const isKeystone = i === Math.floor(archBlocks / 2);
      const yBot = lintelBottom - soffitDrop;
      const yTop = Math.min(h, lintelBottom + 0.11 + (isKeystone ? 0.025 : 0));
      const depth = 0.024 + (isKeystone ? 0.008 : rand(i + 19) * 0.004);
      block(m.trimStone, x0, x0 + aw - 0.0025, yBot, yTop, 0, depth, limestone, 0.005);
    }
    // Flanking stone pier corbels seated cleanly below the outer arch springers
    const pierW = Math.min(0.052, openW * 0.13);
    const springY = lintelBottom - archDrop;
    block(m.trimStone, openL, openL + pierW, springY - 0.095, springY - 0.002, 0, 0.026, limestone, 0.005);
    block(m.trimStone, openR - pierW, openR, springY - 0.095, springY - 0.002, 0, 0.026, limestone, 0.005);

    // Forged-iron safety rail & stanchions mounted atop the stone coping (y = parapetTop .. parapetTop + 0.15 m)
    const railH = 0.145;
    const railY = parapetTop + railH;
    const railZ = face + 0.018;
    batch.addBox(m.ironGrate, {
      cx: (openL + openR) * 0.5,
      cy: railY,
      cz: railZ,
      sx: openW + 0.012,
      sy: 0.018,
      sz: 0.020,
      tone: ironRail,
    });
    // Mid horizontal iron guard bar for classic hand-forged balustrade feel
    batch.addBox(m.ironGrate, {
      cx: (openL + openR) * 0.5,
      cy: parapetTop + railH * 0.5,
      cz: railZ,
      sx: openW + 0.008,
      sy: 0.012,
      sz: 0.014,
      tone: ironRail,
    });

    const posts = Math.max(2, Math.round(openW / 0.18) + 1);
    for (let i = 0; i < posts; i++) {
      const px = openL + 0.022 + ((openW - 0.044) * i) / Math.max(1, posts - 1);
      batch.addBox(m.ironGrate, {
        cx: px,
        cy: parapetTop + railH * 0.5,
        cz: railZ,
        sx: 0.015,
        sy: railH,
        sz: 0.015,
        tone: ironRail,
      });
      // Riveted anchor foot seated onto coping stone
      batch.addBox(m.ironGrate, {
        cx: px,
        cy: parapetTop + 0.008,
        cz: railZ,
        sx: 0.032,
        sy: 0.014,
        sz: 0.032,
        tone: ironRivet,
      });
    }

    // Physical acoustic contact surfaces: forged-iron handrail + limestone coping ledge
    ctx.contacts?.boxes.push(
      {
        x0: openL,
        x1: openR,
        y0: parapetTop,
        y1: railY + 0.012,
        z0: 0.004,
        z1: 0.032,
        material: "iron",
      },
      {
        x0: openL,
        x1: openR,
        y0: parapetTop - 0.064,
        y1: parapetTop,
        z0: 0,
        z1: 0.032,
        material: "stone",
      }
    );

    // Emit panoramic upper stencil aperture (gated by the solid balcony doorway shutter!)
    ctx.addVistaPortal?.({
      kind: "balcony",
      faceX: (openL + openR) * 0.5,
      faceY: (parapetTop + lintelBottom) * 0.5,
      faceZ: face + 0.002,
      width: openW + 0.008,
      height: lintelBottom - parapetTop + 0.008,
      isOuterPerimeter: Boolean(ctx.isOuterPerimeter),
      motifSeed: ctx.worldSeed * 41 + ctx.nodeId * 13,
      gateKey: `balcony_door:${ctx.nodeId}`,
    });
  },
};
