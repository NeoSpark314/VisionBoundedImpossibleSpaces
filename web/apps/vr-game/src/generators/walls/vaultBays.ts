import { emitUrn } from "../props/dynamic/clayVase.js";
import * as THREE from "three";
import { hewnOak } from "../core/hewnOak.js";
import type { GeometryBatcher, RgbColor } from "../core/geometryBatcher.js";
import { QUARRY_SETBACK } from "../core/masonryRelief.js";
import type { WallBuildContext, WallKitSpec } from "../core/registry.js";
import { MAX_EXCLUSIVE_RECESS_DEPTH, MAX_EXCLUSIVE_RECESS_HALF_WIDTH } from "../core/types.js";
import { hashInt, wallWorldUOrigin } from "../core/uvTools.js";
import { collectWallKeepOuts, emitWallMasonryShell, wallRelief, emitSocketTrimBands } from "./shared.js";

const ironHighlight: RgbColor = [1.14, 1.04, 0.92];
const limestone: RgbColor = [0.94, 0.88, 0.77];
export const recess = { recessHalfWidthRatio: 0.19, recessDepthRatio: 0.27, maxChestProtrusionRatio: 0.07 };
/** Deeper, wider bay envelope used automatically when `ctx.backingClearance === "exclusive"`. */
export const exclusiveRecess = {
  recessHalfWidthRatio: Math.min(0.29, MAX_EXCLUSIVE_RECESS_HALF_WIDTH),
  recessDepthRatio: Math.min(0.42, MAX_EXCLUSIVE_RECESS_DEPTH),
  maxChestProtrusionRatio: 0.07,
};
const shelfRecess = recess;
type Point = readonly [number, number];

function inferContactMaterial(mat: THREE.Material, m: WallBuildContext["mats"]): import("../core/contactGeometry.js").ContactMaterial {
  if (mat === m.timberWood) return "wood";
  if (mat === m.ironGrate || mat === m.brass || mat === m.collectibleMetal) return "iron";
  return "stone";
}

/** Local slice of a single opening. Automatically registers its physical cavity unless `sealed` is true. */
export function buildBay(
  ctx: WallBuildContext,
  batch: GeometryBatcher,
  bottom: number,
  top: number,
  vaulted = false,
  dimensions = recess,
  sealed = false,
  /** Height that other carvings need free of rough stone, above and below the opening. */
  around: readonly [number, number] = [0.08, 0.08]
) {
  const { tileSize: s, mats: m, span } = ctx;
  const half = s / 2, face = -half;
  const useExclusive = ctx.backingClearance === "exclusive" && dimensions === recess;
  const maxSafeHalfW = Math.max(
    dimensions.recessHalfWidthRatio,
    (half - Math.max(ctx.insetL, ctx.insetR) - 0.036) / s
  );
  const effHalfWidthRatio = useExclusive
    ? Math.min(exclusiveRecess.recessHalfWidthRatio, maxSafeHalfW)
    : dimensions.recessHalfWidthRatio;
  const effDepthRatio = useExclusive ? exclusiveRecess.recessDepthRatio : dimensions.recessDepthRatio;
  const depth = s * effDepthRatio;
  const index = span?.index ?? 0, length = span?.length ?? 1;
  const first = index === 0, last = index === length - 1;
  const edge = effHalfWidthRatio * s;
  const l = first ? -edge : -half, r = last ? edge : half;
  const maxFrame = Math.max(0.03, half - edge - Math.max(ctx.insetL, ctx.insetR) - 0.002);
  const frame = Math.min(0.064, useExclusive ? maxFrame : Math.min(maxFrame, Math.max(0.036, 0.27 * s - 0.084)));
  const a = first ? l - frame : l, b = last ? r + frame : r;
  const u = wallWorldUOrigin(ctx.virtualCoord, ctx.cardinal, s);
  const slot = collectWallKeepOuts(ctx)[0];
  const blocked = slot && slot.maxY > bottom - 0.09 && slot.minY < top + 0.09;
  const opening = { minX: l, maxX: r, minY: bottom, maxY: top };
  const border = { minX: a, maxX: b, minY: bottom - around[0], maxY: top + around[1] };
  const deep = emitWallMasonryShell(batch, ctx, {
    style: wallRelief(ctx),
    worldU0: u,
    cutouts: blocked ? [] : [opening],
    keepOuts: collectWallKeepOuts(ctx, blocked ? [] : [border]),
  });
  emitSocketTrimBands(batch, ctx, u, false);

  // Follow the opening counterclockwise. The reveal normals point into the bay.
  function reveal([x, y]: Point, [xx, yy]: Point) {
    const d = Math.hypot(xx - x, yy - y);
    const inner = [0.24, 0.22, 0.21] as const;
    batch.addQuad(m.trimStone, [x, y, face], [xx, yy, face], [xx, yy, face - depth], [x, y, face - depth],
      [0, 0], [d, 0], [d, depth], [0, depth], limestone, limestone, inner, inner);
  }
  // A reserved gameplay mount replaces this slice with solid masonry. Close its
  // exposed returns as seen from the neighboring bay, even at grazing angles.
  if (blocked) {
    if (!first) reveal([l, bottom], [l, top]);
    if (!last) reveal([r, top], [r, bottom]);
    return;
  }
  const seed = span?.spanSeed ?? ctx.faceSeed;
  const rand = (id: number) => hashInt(seed, index, id);
  const focus = Math.floor(hashInt(seed, 0, 73) * length) === index;
  function block(mat: THREE.Material, x0: number, x1: number, y0: number, y1: number,
                 z0: number, z1: number, tone: RgbColor = limestone, bevel = 0.005) {
    // When outer trim starts at z0 = 0 on a deep-stone wall, seat its back into the mortar safely.
    const seat = deep && z0 === 0 && z1 > 0
      ? Math.max(0, Math.min(QUARRY_SETBACK, half - Math.max(Math.abs(x0), Math.abs(x1)) - 0.02))
      : 0;
    batch.addBeveledStone(mat, {
      x0, x1, y0, y1, zBase: face + z0 - seat, depth: z1 - z0 + seat, bevel, tone,
      flushLeft: x0 === -half, flushRight: x1 === half, uvPhaseX: u + half, uvPhaseY: 0,
      aoBase: 0.36, aoFace: z1 < 0 ? 0.68 : 0.96,
    });
  }
  function solid(mat: THREE.Material, x0: number, x1: number, y0: number, y1: number,
                 z0: number, z1: number, tone: RgbColor = limestone, bevel = 0.005) {
    block(mat, x0, x1, y0, y1, z0, z1, tone, bevel);
    if (x1 > x0 && y1 > y0 && z1 > z0) {
      ctx.contacts?.boxes.push({ x0, x1, y0, y1, z0, z1, material: inferContactMaterial(mat, m) });
    }
  }
  batch.addFrontRect(m.stoneBlock, l, r, bottom, top, face - depth, u + half, 0, 1, 0.42, 0.3);
  reveal([l, bottom], [r, bottom]);
  const spring = vaulted ? 1.48 : top;
  if (!vaulted) reveal([r, top], [l, top]);
  if (first) reveal([l, spring], [l, bottom]);
  if (last) reveal([r, bottom], [r, spring]);
  if (ctx.contacts && !sealed) {
    ctx.contacts.opening = { left: l, right: r, bottom, top: spring, depth, sillOut: 0.03 };
  }
  for (const [x0, x1] of [[a, l], [r, b]] as const) {
    if (x1 <= x0) continue;
    const courses = Math.max(1, Math.round((spring - bottom) / 0.21));
    for (let i = 0; i < courses; i++) {
      const y = bottom + i * (spring - bottom) / courses;
      block(m.trimStone, x0, x1, y, y + (spring - bottom) / courses - 0.002, 0, 0.017 + rand(i) * 0.009);
    }
    if (courses > 1) block(m.trimStone, x0, x1, spring - 0.055, spring, 0, 0.03);
  }
  block(m.trimStone, a, b, bottom - 0.08, bottom - 0.024, 0, 0.019);
  block(m.trimStone, a, b, bottom - 0.031, bottom, 0, 0.03);
  if (!vaulted) block(m.trimStone, a, b, top, top + 0.08, 0, 0.027);
  else {
    block(m.trimStone, a, b, top + 0.058, top + 0.08, 0, 0.022);
    if (length > 1) {
      const x = first ? l + 0.048 : r - 0.048;
      batch.addBox(m.ironGrate, {
        cx: x, cy: top - 0.028, cz: face + 0.008, sx: 0.036, sy: 0.036, sz: 0.016,
        omitBack: true, tone: ironHighlight,
      });
    }
  }
  return { ctx, m, batch, face, l, r, depth, bottom, top, spring, frame, first, focus, rand, block, solid, reveal, u: u + half };
}

type Bay = NonNullable<ReturnType<typeof buildBay>>;

/** One quadrant per slice. The two halves meet on the span seam at the crown. */
function vault({ m, batch, face, l, r, spring, top, frame, first, rand, reveal, u }: Bay) {
  const center = first ? r : l;
  const rise = top - spring - 0.012;
  const curve = (i: number, offset: number): Point => {
    const theta = (i + (first ? 8 : 0)) * Math.PI / 16;
    return [center + (r - l + offset) * Math.cos(theta), spring + (rise + offset) * Math.sin(theta)];
  };
  const at = ([x, y]: Point, z: number) => [x, y, face + z] as const;
  const uv = ([x, y]: Point) => [x + u, y] as const;
  for (let i = 0; i < 8; i++) {
    const p = curve(i, 0), q = curve(i + 1, 0);
    reveal(p, q);
    // Seal the stone above the curved opening all the way to the shell.
    batch.addQuad(m.stoneBlock, at(q, 0), at(p, 0), [p[0], top, face], [q[0], top, face],
      uv(q), uv(p), [p[0] + u, top], [q[0] + u, top]);
    const crown = first ? i === 0 : i === 7;
    const w = crown ? frame + 0.014 : frame;
    const z = crown ? 0.032 : 0.02 + rand(10 + i) * 0.011;
    const base = [p, curve(i, w), curve(i + 1, w), q];
    const front = [curve(i + 0.06, 0.006), curve(i + 0.06, w - 0.006),
      curve(i + 0.94, w - 0.006), curve(i + 0.94, 0.006)] as const;
    const shade: RgbColor = [0.28, 0.25, 0.22];
    const tone: RgbColor = crown ? [1.1, 0.96, 0.74] : [0.78 + rand(i) * 0.26, 0.82, 0.74];
    for (let j = 0; j < 4; j++) {
      const k = (j + 1) % 4;
      const a = base[j]!, b = base[k]!, c = front[k]!, d = front[j]!;
      batch.addQuad(m.trimStone, at(a, 0), at(b, 0), at(c, z), at(d, z),
        uv(a), uv(b), uv(c), uv(d), shade, shade, tone, tone);
    }
    const [a, b, c, d] = front;
    batch.addQuad(m.trimStone, at(a, z), at(b, z), at(c, z), at(d, z),
      uv(a), uv(b), uv(c), uv(d), tone, tone, tone, tone);
  }
}

// Sealed funerary vessels. The foot, belly, collar and lid share a single profile.
function urn({ ctx, batch, m, face, depth }: Bay, x: number, y: number, height: number, jade: boolean, maxRadius = Infinity) {
  const radius = Math.min(depth * 0.41, height * 0.32, maxRadius);
  const z = face - depth * 0.48;
  const shape = { height, jade, radius };
  if (ctx.liveShelves && ctx.addMountAnchor) {
    ctx.addMountAnchor({ kind: "alcove_shelf", faceX: x, faceY: y + 0.002, faceZ: z,
      width: radius * 2, depth, urn: shape });
  } else emitUrn(batch, m, x, y + 0.002, z, shape);
}

/** Fixed metric gauge for the interaction room, even on larger grids. */
export const clearanceSlotKit: WallKitSpec = {
  id: "clearance_slot", label: "Block clearance gauge", ...shelfRecess, recessHalfWidthRatio: .13,
  emit(ctx, batch) {
    buildBay(ctx, batch, .95, 1.09, false,
      { ...shelfRecess, recessHalfWidthRatio: .065 / ctx.tileSize });
  },
};

export const concaveNicheKit: WallKitSpec = {
  id: "concave_niche", label: "Shuttered Votive Niche", artStatus: "polished", ...shelfRecess,
  emit(ctx, batch) {
    const bay = buildBay(ctx, batch, 0.965, 1.65, true, shelfRecess);
    if (!bay) return;
    const { l, r, m, block, solid, rand, depth, face } = bay;
    vault({ ...bay, first: true, r: 0 });
    vault({ ...bay, first: false, l: 0 });
    const side = rand(12) < 0.5 ? -1 : 1;
    const shelf = 1.135 + rand(13) * 0.083;
    const sillThick = ctx.backingClearance === "exclusive" ? 0.052 : 0.04;
    const sillOut = ctx.backingClearance === "exclusive" ? 0.03 : 0.024;
    solid(m.trimStone, l + 0.003, r - 0.003, shelf - sillThick, shelf, -depth + 0.003, sillOut, limestone, 0.009);
    for (const x of [l + 0.025, r - 0.025]) {
      block(m.trimStone, x - 0.016, x + 0.016, shelf - sillThick - 0.052, shelf - sillThick + 0.004, -depth + 0.002, -0.012);
    }
    urn(bay, -side * r * 0.46, shelf, 0.155 + rand(14) * 0.086, rand(15) < 0.55, r * 0.43);
    // Publish the exact open half of the procedural stone shelf so gameplay props snap flush
    ctx.addMountAnchor?.({
      kind: "alcove_shelf",
      faceX: side * r * 0.46,
      faceY: shelf + 0.002,
      faceZ: face - Math.min(0.082, depth * 0.44),
      width: r * 1.02,
      depth,
    });
    // Fold the shutter back against the jamb on narrow corner-safe niches; leave wide exclusive arches clean.
    const maxShutterW = Math.max(0, ctx.tileSize * 0.5 - r - Math.max(ctx.insetL, ctx.insetR) - 0.006);
    const w = Math.min(r * 0.38, maxShutterW);
    if (ctx.backingClearance !== "exclusive" && w >= 0.036) {
      const x = -side * (r + w / 2);
      for (let i = 0; i < 3; i++) {
        const px = x - w / 2 + w * i / 3;
        const lower = 0.975 + 0.032 * rand(18 + i);
        hewnOak(batch, m.timberWood, {
          cx: px + w / 6, cy: (lower + 1.475) / 2, cz: face + 0.011,
          sx: w / 3 - 0.001, sy: 1.475 - lower, sz: 0.014,
        });
      }
      for (const y of [1.052, 1.41]) {
        block(m.ironGrate, x - w / 2, x + w / 2, y - 0.014, y + 0.014, 0.015, 0.023);
        const pin = new THREE.CylinderGeometry(0.008, 0.008, 0.047, 8);
        batch.addBufferGeometry(m.ironGrate, pin.translate(-side * r, y, face + 0.02));
        batch.addBox(m.ironGrate, {
          cx: x + side * w * 0.26, cy: y, cz: face + 0.024,
          sx: 0.011, sy: 0.011, sz: 0.007, omitBack: true, tone: ironHighlight,
        });
      }
    }
  },
};

export const grandArchAlcoveKit: WallKitSpec = {
  id: "grand_arch_alcove", label: "Grand Sarcophagus Alcove", artStatus: "polished",
  supportedSpanLengths: [2], ...recess,
  emit(ctx, batch) {
    const top = Math.min(1.86, ctx.wallHeight - 0.18);
    const bay = buildBay(ctx, batch, 0.79, top, true);
    if (!bay) return;
    vault(bay);
    const { m, face, depth, l, r, first, block, solid, focus, rand } = bay;
    const a = first ? l + 0.026 : l, b = first ? r : r - 0.026;
    if (ctx.contacts?.opening) ctx.contacts.opening = { ...ctx.contacts.opening, bottom: 1.106, sillOut: 0.022 };
    block(m.stoneBlock, a, b, 0.79, 1.065, -depth, -0.024);
    solid(m.trimStone, a, b, 1.047, 1.106, -depth, 0.022, limestone, 0.012);
    const x = (a + b) / 2 + (rand(31) - 0.5) * Math.max(0, b - a - 0.29);
    block(m.ironGrate, x - 0.022, x + 0.022, 0.81, 1.097, -0.026, -0.005, [0.85, 0.82, 0.78]);
    if (focus) {
      urn(bay, a + (b - a) * 0.25, 1.106, 0.212, true, (b - a) * 0.22);
      urn(bay, a + (b - a) * 0.75, 1.106, 0.139, false, (b - a) * 0.22);
    } else {
      // Heavy forged iron wall mooring ring & bolted anchor plate on the rear alcove stone
      ctx.addMountAnchor?.({
        kind: "alcove_shelf",
        faceX: (a + b) * 0.5,
        faceY: 1.108,
        faceZ: face - Math.min(0.06, depth * 0.48),
        width: Math.max(0.12, (b - a) * 0.7),
        depth,
      });
      const y = 1.38, z = face - depth + 0.012;
      batch.addBox(m.ironGrate, {
        cx: x, cy: y, cz: z, sx: 0.088, sy: 0.088, sz: 0.012, omitBack: true,
      });
      for (const sx of [-1, 1]) {
        for (const sy of [-1, 1]) {
          batch.addBox(m.ironGrate, {
            cx: x + sx * 0.03, cy: y + sy * 0.03, cz: z + 0.008,
            sx: 0.012, sy: 0.012, sz: 0.008, omitBack: true, tone: ironHighlight,
          });
        }
      }
      const ring = new THREE.TorusGeometry(0.048, 0.01, 7, 16);
      batch.addBufferGeometry(m.ironGrate, ring.translate(x, y - 0.048, z + 0.012), { tone: [0.92, 0.88, 0.84] });
    }
    block(m.ironGrate, l, r, 0.939, 0.967, 0.002, 0.019);
    const count = Math.round((r - l) / 0.096);
    for (let i = 0; i < count; i++) {
      const px = l + (i + 0.5) * (r - l) / count;
      const tip = rand(61 + i) < 0.23 ? 0.99 : 1.018 + rand(81 + i) * 0.042;
      block(m.ironGrate, px - 0.009, px + 0.009, 0.785, tip, 0.005, 0.024);
      const spike = new THREE.OctahedronGeometry(1).scale(0.018, 0.036, 0.013);
      batch.addBufferGeometry(m.ironGrate, spike.translate(px, tip, face + 0.015));
    }
  },
};

export const urnGalleryKit: WallKitSpec = {
  id: "urn_gallery", label: "Gallery of Ashes", artStatus: "polished",
  supportedSpanLengths: [2, 3], ...recess,
  emit(ctx, batch) {
    const bay = buildBay(ctx, batch, 0.81, 1.78);
    if (!bay) return;
    const { m, depth, l, r, focus, block, solid, rand } = bay;
    const w = r - l;
    // Stagger shelves at the timber uprights. One tall void interrupts the rhythm.
    solid(m.timberWood, l, l + 0.03, 0.81, 1.78, -depth, 0.01);
    const rows = focus ? [0.81, 1.19 + rand(9) * 0.16] : [0.81, 1.11 + rand(8) * 0.08, 1.45 + rand(9) * 0.06];
    for (const [i, y] of rows.entries()) {
      if (i) {
        solid(m.timberWood, l + 0.03, r, y - 0.039, y, -depth, 0.022);
        block(m.ironGrate, l, l + 0.057, y - 0.051, y - 0.008, 0.009, 0.024, ironHighlight);
      }
      const n = focus && i === 1 ? 1 : Math.min(3, Math.floor((w - 0.035) / Math.max(depth, 0.11)));
      for (let j = 0; j < n; j++) {
        const k = i * 10 + j;
        if (j > 0 && rand(k + 20) < 0.32) continue;
        const x = l + 0.033 + (j + 0.5) * (w - 0.036) / n;
        const clearance = (rows[i+1] ?? bay.top) - y - .055;
        const slotHalf = (w - 0.036) / (2 * Math.max(1, n)) - 0.006;
        urn(bay, x, y, Math.min(clearance, n === 1 ? .303 : .119 + rand(k + 40) * .123), rand(k + 60) > .64, slotHalf);
      }
    }
  },
};

export const sluiceKit: WallKitSpec = {
  id: "sluice_works", clearFoot: true, label: "Sealed Sluice Works", artStatus: "polished",
  supportedSpanLengths: [2, 3], ...recess,
  emit(ctx, batch) {
    const bay = buildBay(ctx, batch, 0.61, 1.77, false, recess, true);
    if (!bay) return;
    const { m, face, depth, l, r, focus, block, rand } = bay;
    const w = r - l, n = Math.round(w / 0.095);
    for (let i = 0; i < n; i++) {
      const x = l + w * i / n;
      block(m.timberWood, x, x + w / n - 0.003, 0.61, 1.77, -depth, -0.064 + rand(i) * 0.01,
        [0.66 + rand(i + 8) * 0.46, 0.74, 0.58]);
    }
    for (const y of [0.82, 1.61]) {
      block(m.ironGrate, l, r, y - 0.037, y + 0.037, -0.067, -0.033);
      for (let i = 0; i < n; i++) {
        const bolt = new THREE.CylinderGeometry(0.012, 0.016, 0.013, 6).rotateX(Math.PI / 2);
        batch.addBufferGeometry(m.ironGrate,
          bolt.translate(l + w * (i + 0.5) / n, y, face - 0.029), { tone: ironHighlight });
      }
    }
    if (focus) {
      // A pinned diamond brace distinguishes this fixed shutter from a working crank.
      const x = (l + r) / 2, y = 1.21 + rand(23) * 0.11;
      for (const sign of [-1, 1]) {
        batch.addBox(m.ironGrate, {
          cx: x, cy: y, cz: face - 0.031 + sign * 0.012, sx: 0.057, sy: w, sz: 0.029,
          rotZ: sign * 0.59, uvPhaseX: x, uvPhaseY: y,
        });
      }
      const pin = new THREE.CylinderGeometry(0.032, 0.045, 0.037, 6).rotateX(Math.PI / 2);
      batch.addBufferGeometry(m.ironGrate, pin.translate(x, y, face + 0.006), { tone: ironHighlight });
    } else {
      for (let i = 0; i < 3; i++) {
        const x = l + w * (0.17 + i * 0.31);
        const y = 1.025 + rand(54 + i) * 0.39;
        block(m.ironGrate, x - 0.009, x + 0.009, y, 1.77, -0.027, -0.009);
        block(m.ironGrate, x - 0.037, x + 0.037, y - 0.143, y + 0.014, -0.045, 0.012);
        block(m.ironGrate, x - 0.04, x + 0.04, y - 0.039, y - 0.013, -0.046, 0.016, ironHighlight);
      }
    }
  },
};
