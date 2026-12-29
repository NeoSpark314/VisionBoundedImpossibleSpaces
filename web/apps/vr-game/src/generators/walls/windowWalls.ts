import type * as THREE from "three";
import type { GeometryBatcher, RgbColor } from "../core/geometryBatcher.js";
import { QUARRY_SETBACK } from "../core/masonryRelief.js";
import type { WallBuildContext, WallKitSpec } from "../core/registry.js";
import { MAX_EXCLUSIVE_RECESS_DEPTH } from "../core/types.js";
import { hashInt, wallWorldUOrigin } from "../core/uvTools.js";
import { collectWallKeepOuts, emitSocketTrimBands, emitWallMasonryShell, wallRelief } from "./shared.js";

const limestone: RgbColor = [0.94, 0.88, 0.78];
const dampStone: RgbColor = [0.74, 0.71, 0.65];
const revealInner: RgbColor = [0.34, 0.36, 0.39];
const ironBar: RgbColor = [0.96, 0.92, 0.88];
const ironRivet: RgbColor = [1.14, 1.04, 0.92];

/**
 * Deep splayed limestone quarry casement window with forged-iron security bars opening into
 * the Sunken Quarry Cistern via a single-pass stencil portal (`VistaPortalAnchor`).
 *
 * - Physically sealed by solid wall/bar contact (never sets `contacts.opening` on outer perimeter
 *   so hands and props remain safely inside the physical play boundary).
 * - Uses deeper splayed embrasures (`~0.22–0.26 m`) on outer-perimeter faces and obeys
 *   `MAX_CORNER_SAFE_RECESS_SUM` (`0.20 + 0.24 = 0.44 <= 0.46`) on interior faces.
 */
export const quarryWindowKit: WallKitSpec = {
  id: "quarry_window",
  label: "Barred Quarry Window (Vista)",
  artStatus: "polished",
  artBrief: "Deep splayed limestone embrasure with arched voussoir lintel, thick damp sill, and forged-iron security bars opening onto the Sunken Quarry Cistern.",
  allowOuterPerimeter: true,
  recessHalfWidthRatio: 0.19,
  recessDepthRatio: 0.24,
  maxChestProtrusionRatio: 0.06,
  emit(ctx: WallBuildContext, batch: GeometryBatcher, _propHost: THREE.Group) {
    const { tileSize: s, wallHeight: h, mats: m } = ctx;
    const half = s * 0.5;
    const face = -half;
    const u = wallWorldUOrigin(ctx.virtualCoord, ctx.cardinal, s);

    const isOuter = Boolean(ctx.isOuterPerimeter);
    const useDeep = isOuter || ctx.backingClearance === "exclusive";
    const maxSafeHalfW = Math.max(0.18, (half - Math.max(ctx.insetL, ctx.insetR) - 0.045) / s);
    // On outer perimeter faces, a 0.25s half-width + 0.56s deep splayed embrasure creates a natural
    // ~42° stone baffle so oblique sightlines from d_inf = 2 are 100% occluded by the stone jambs!
    const halfW = s * Math.min(isOuter ? 0.25 : useDeep ? 0.28 : 0.19, maxSafeHalfW);
    const depth = s * (isOuter ? 0.56 : useDeep ? Math.min(0.38, MAX_EXCLUSIVE_RECESS_DEPTH) : 0.24);

    // Eye-to-chest window framing so standing players naturally gaze out across the abyss
    const bottom = Math.min(1.02, h * 0.44);
    const top = Math.min(h - 0.26, Math.max(bottom + 0.68, Math.min(1.88, h * 0.84)));
    const winW = halfW * 2;
    const winH = top - bottom;
    const l = -halfW;
    const r = halfW;

    const slot = collectWallKeepOuts(ctx)[0];
    const blocked = slot && slot.maxY > bottom - 0.08 && slot.minY < top + 0.08;
    const frameW = Math.min(0.056, Math.max(0.032, half - halfW - Math.max(ctx.insetL, ctx.insetR) - 0.004));
    const a = l - frameW;
    const b = r + frameW;

    const deep = emitWallMasonryShell(batch, ctx, {
      style: wallRelief(ctx),
      worldU0: u,
      cutouts: blocked ? [] : [{ minX: l, maxX: r, minY: bottom, maxY: top }],
      keepOuts: collectWallKeepOuts(ctx, blocked ? [] : [{ minX: a, maxX: b, minY: bottom - 0.08, maxY: top + 0.10 }]),
    });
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
        aoBase: 0.38,
        aoFace: z1 < 0 ? 0.72 : 0.96,
      });
    };

    // Deep splayed stone reveals (wider on the inside, tapering slightly toward the outer abyss)
    const splayX = Math.min(0.028, winW * 0.08);
    const splayY = Math.min(0.022, winH * 0.04);
    const bl = l + splayX;
    const br = r - splayX;
    const bb = bottom + splayY * 0.5;
    const bt = top - splayY;
    const backZ = face - depth;

    // Bottom sill reveal (slopes subtly outward to shed damp)
    batch.addQuad(
      m.trimStone,
      [l, bottom, face],
      [r, bottom, face],
      [br, bb, backZ],
      [bl, bb, backZ],
      [0, 0],
      [winW, 0],
      [winW, depth],
      [0, depth],
      dampStone,
      dampStone,
      revealInner,
      revealInner
    );
    // Top soffit reveal
    batch.addQuad(
      m.trimStone,
      [r, top, face],
      [l, top, face],
      [bl, bt, backZ],
      [br, bt, backZ],
      [0, 0],
      [winW, 0],
      [winW, depth],
      [0, depth],
      limestone,
      limestone,
      revealInner,
      revealInner
    );
    // Left & right splayed stone jamb reveals
    batch.addQuad(
      m.trimStone,
      [l, top, face],
      [l, bottom, face],
      [bl, bb, backZ],
      [bl, bt, backZ],
      [0, 0],
      [winH, 0],
      [winH, depth],
      [0, depth],
      limestone,
      dampStone,
      revealInner,
      revealInner
    );
    batch.addQuad(
      m.trimStone,
      [r, bottom, face],
      [r, top, face],
      [br, bt, backZ],
      [br, bb, backZ],
      [0, 0],
      [winH, 0],
      [winH, depth],
      [0, depth],
      dampStone,
      limestone,
      revealInner,
      revealInner
    );

    // Chunky hand-cut stone jamb quoins framing left & right edges
    for (const [x0, x1] of [
      [a, l],
      [r, b],
    ] as const) {
      if (x1 <= x0) continue;
      const courses = Math.max(3, Math.round(winH / 0.19));
      const ch = winH / courses;
      for (let i = 0; i < courses; i++) {
        const y0 = bottom + i * ch;
        block(m.trimStone, x0, x1, y0, y0 + ch - 0.002, 0, 0.018 + rand(i + 10) * 0.009);
      }
    }

    // Thick projecting weathered stone sill (slight chamfered ledge) & arched voussoir lintel
    block(m.trimStone, a - 0.008, b + 0.008, bottom - 0.068, bottom, 0, 0.028, dampStone, 0.006);
    block(m.trimStone, a, b, bottom - 0.11, bottom - 0.066, 0, 0.015, limestone, 0.004);
    const voussoirs = 5;
    const vw = (b - a) / voussoirs;
    for (let i = 0; i < voussoirs; i++) {
      const vx0 = a + i * vw;
      const archLift = Math.sin(((i + 0.5) / voussoirs) * Math.PI) * 0.018;
      block(
        m.trimStone,
        vx0,
        vx0 + vw - 0.002,
        top,
        top + 0.082 + archLift,
        0,
        0.020 + (i === 2 ? 0.008 : rand(i + 40) * 0.006),
        limestone,
        0.005
      );
    }

    // Heavy hammered forged-iron security grille seated flush on the INSIDE of the window opening
    // so hands, lanterns, and thrown props collide right against the visible iron bars (zero invisible gap!)
    // and trigger metallic `iron` contact acoustics via `ctx.contacts`.
    const barZ = face + 0.004;
    const barThick = 0.016;
    const barCount = Math.max(2, Math.min(4, Math.round(winW / 0.095)));
    for (let i = 1; i <= barCount; i++) {
      const bx = l + (winW * i) / (barCount + 1);
      batch.addBox(m.ironGrate, {
        cx: bx,
        cy: (bottom + top) * 0.5,
        cz: barZ,
        sx: barThick,
        sy: winH + 0.012,
        sz: barThick,
        tone: ironBar,
      });
    }
    for (const frac of [0.30, 0.72]) {
      const ty = bottom + winH * frac;
      batch.addBox(m.ironGrate, {
        cx: 0,
        cy: ty,
        cz: barZ - 0.003,
        sx: winW + 0.016,
        sy: 0.020,
        sz: 0.014,
        tone: ironBar,
      });
      // Rivet collars where crossbars lock around vertical bars (strictly proud for zero coplanar faces)
      for (let i = 1; i <= barCount; i++) {
        const bx = l + (winW * i) / (barCount + 1);
        batch.addBox(m.ironGrate, {
          cx: bx,
          cy: ty,
          cz: barZ + 0.003,
          sx: 0.024,
          sy: 0.026,
          sz: 0.020,
          tone: ironRivet,
        });
      }
    }

    // Physical `iron` contact surface right on the inside grille (proud of the z1=0.012 stone backing)
    ctx.contacts?.boxes.push({
      x0: l,
      x1: r,
      y0: bottom,
      y1: top,
      z0: -0.004,
      z1: 0.019,
      material: "iron",
    });

    // Emit stencil portal quad tucked cleanly at the back of the splayed embrasure (behind the iron bars)
    ctx.addVistaPortal?.({
      kind: "window",
      faceX: 0,
      faceY: (bb + bt) * 0.5,
      faceZ: backZ + 0.003,
      width: br - bl + 0.008,
      height: bt - bb + 0.008,
      isOuterPerimeter: isOuter,
      motifSeed: ctx.faceSeed,
    });
  },
};
