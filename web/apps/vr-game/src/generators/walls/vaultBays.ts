import * as THREE from "three";
import type { GeometryBatcher, RgbColor } from "../core/geometryBatcher.js";
import { emitMasonryRelief, emitWallBaseShell } from "../core/masonryRelief.js";
import type { WallBuildContext, WallKitSpec } from "../core/registry.js";
import { CORNICE_HEIGHT, PLINTH_HEIGHT } from "../core/types.js";
import { hashInt, wallWorldUOrigin } from "../core/uvTools.js";
import { collectWallKeepOuts, defaultReliefForTier, emitSocketTrimBands, wallLineSeed } from "./shared.js";

const bronze: RgbColor = [0.83, 0.43, 0.13];
const limestone: RgbColor = [1, 0.94, 0.8];
const recess = { recessHalfWidthRatio: 0.23, recessDepthRatio: 0.21, maxChestProtrusionRatio: 0.07 };
type Point = readonly [number, number];

/** Local slice of a single opening. Depth offsets are relative to the mortar plane. */
function buildBay(ctx: WallBuildContext, batch: GeometryBatcher, bottom: number, top: number, vaulted = false) {
  const { tileSize: s, wallHeight, mats: m, span } = ctx;
  const half = s / 2, face = -half, depth = s * recess.recessDepthRatio;
  const index = span?.index ?? 0, length = span?.length ?? 1;
  const first = index === 0, last = index === length - 1;
  const edge = recess.recessHalfWidthRatio * s;
  const l = first ? -edge : -half, r = last ? edge : half;
  const frame = Math.min(0.064, 0.27 * s - 0.084);
  const a = first ? l - frame : l, b = last ? r + frame : r;
  const u = wallWorldUOrigin(ctx.virtualCoord, ctx.cardinal, s);
  const slot = collectWallKeepOuts(ctx)[0];
  const blocked = slot && slot.maxY > bottom - 0.09 && slot.minY < top + 0.09;
  const opening = { minX: l, maxX: r, minY: bottom, maxY: top };
  const border = { minX: a, maxX: b, minY: bottom - 0.08, maxY: top + 0.08 };
  emitWallBaseShell(batch, m.stoneMortarBed, s, wallHeight, u, blocked ? [] : [opening]);
  emitMasonryRelief(batch, m, {
    tileSize: s, depthTier: ctx.depthTier, style: defaultReliefForTier(ctx.depthTier),
    yMin: PLINTH_HEIGHT, yMax: wallHeight - CORNICE_HEIGHT, insetL: ctx.insetL, insetR: ctx.insetR,
    seed: wallLineSeed(ctx), worldU0: u, keepOuts: collectWallKeepOuts(ctx, blocked ? [] : [border]),
  });
  emitSocketTrimBands(batch, ctx, u, false);

  // Follow the opening counterclockwise. The reveal normals point into the bay.
  function reveal([x, y]: Point, [xx, yy]: Point) {
    const d = Math.hypot(xx - x, yy - y);
    const inner = [0.36, 0.34, 0.32] as const;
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
    batch.addBeveledStone(mat, {
      x0, x1, y0, y1, zBase: face + z0, depth: z1 - z0, bevel, tone,
      flushLeft: x0 === -half, flushRight: x1 === half, uvPhaseX: u + half, uvPhaseY: 0,
      aoBase: 0.44, aoFace: z1 < 0 ? 0.73 : 0.98,
    });
  }
  batch.addFrontRect(m.stoneBlock, l, r, bottom, top, face - depth, u + half, 0, 1, 0.42, 0.3);
  reveal([l, bottom], [r, bottom]);
  const spring = vaulted ? 1.48 : top;
  if (!vaulted) reveal([r, top], [l, top]);
  if (first) reveal([l, spring], [l, bottom]);
  if (last) reveal([r, bottom], [r, spring]);
  for (const [x0, x1] of [[a, l], [r, b]] as const) {
    if (x1 <= x0) continue;
    for (let i = 0; i < 5; i++) {
      const y = bottom + i * (spring - bottom) / 5;
      block(m.trimStone, x0, x1, y, y + (spring - bottom) / 5 - 0.002, 0, 0.017 + rand(i) * 0.009);
    }
    block(m.trimStone, x0, x1, spring - 0.055, spring, 0, 0.03);
  }
  block(m.trimStone, a, b, bottom - 0.08, bottom - 0.024, 0, 0.019);
  block(m.trimStone, a, b, bottom - 0.031, bottom, 0, 0.03);
  if (!vaulted) block(m.trimStone, a, b, top, top + 0.08, 0, 0.027);
  else {
    block(m.trimStone, a, b, top + 0.058, top + 0.08, 0, 0.022);
    if (length > 1) {
      const x = first ? l + 0.048 : r - 0.048;
      const boss = new THREE.OctahedronGeometry(1).scale(0.038, 0.041, 0.024);
      batch.addBufferGeometry(m.collectibleMetal, boss.translate(x, top - 0.028, face), { tone: bronze });
    }
  }
  return { m, batch, face, l, r, depth, bottom, top, spring, frame, first, focus, rand, block, reveal, u: u + half };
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
    const z = crown ? 0.03 : 0.019 + rand(10 + i) * 0.008;
    const base = [p, curve(i, w), curve(i + 1, w), q];
    const front = [curve(i + 0.055, 0.006), curve(i + 0.055, w - 0.006),
      curve(i + 0.945, w - 0.006), curve(i + 0.945, 0.006)] as const;
    const shade: RgbColor = [0.47, 0.43, 0.38];
    const tone: RgbColor = crown ? [1.18, 1.02, 0.76] : [0.86 + rand(i) * 0.26, 0.94, 0.85];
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
function urn({ batch, m, face, depth }: Bay, x: number, y: number, h: number, jade: boolean) {
  const radius = Math.min(depth * 0.435, h * 0.32);
  const z = face - depth * 0.48;
  const belly = jade ? 0.42 : 0.63;
  const profile = [[0.56, 0], [0.58, 0.07], [0.48, 0.11], [0.96, belly - 0.12], [1, belly],
    [0.84, belly + 0.1], [jade ? 0.27 : 0.46, 0.81], [0.46, 0.9], [0.58, 0.92], [0.56, 0.96], [0, 1]] as const;
  const segments = h > 0.2 ? 10 : 8;
  const jar = new THREE.LatheGeometry(profile.map(([r, t]) => new THREE.Vector2(radius * r, h * t)), segments);
  // Seat the foot just into the shelf's sloping bevel at mid-depth.
  y -= 0.004;
  batch.addBufferGeometry(m.glazedClay, jar.translate(x, y, z), {
    tone: jade ? [0.073, 0.35, 0.31] : [0.58, 0.17, 0.066],
  });
  const band = new THREE.CylinderGeometry(radius * 1.012, radius, 0.011, segments, 1, true);
  batch.addBufferGeometry(m.collectibleMetal, band.translate(x, y + h * belly - 0.005, z), { tone: bronze });
}

export const concaveNicheKit: WallKitSpec = {
  id: "concave_niche", label: "Shuttered Votive Niche", artStatus: "polished", ...recess,
  emit(ctx, batch) {
    const bay = buildBay(ctx, batch, 0.965, 1.65, true);
    if (!bay) return;
    const { l, r, m, block, rand, depth, face } = bay;
    vault({ ...bay, first: true, r: 0 });
    vault({ ...bay, first: false, l: 0 });
    const side = rand(12) < 0.5 ? -1 : 1;
    const shelf = 1.135 + rand(13) * 0.083;
    block(m.trimStone, l + 0.003, r - 0.003, shelf - 0.033, shelf, -depth + 0.003, 0.006);
    for (const x of [l + 0.023, r - 0.023]) {
      block(m.trimStone, x - 0.014, x + 0.014, shelf - 0.084, shelf - 0.027, -depth + 0.002, -0.02);
    }
    urn(bay, -side * r * 0.42, shelf, 0.155 + rand(14) * 0.086, rand(15) < 0.55);
    // Publish the exact open half of the procedural stone shelf so gameplay props snap flush
    ctx.addMountAnchor?.({
      kind: "alcove_shelf",
      faceX: side * r * 0.34,
      faceY: shelf + 0.002,
      faceZ: face - depth * 0.45,
      width: Math.max(0.08, r * 0.72),
      depth,
    });
    // One surviving shutter, fastened to its jamb by two iron hinges.
    const w = r * (0.65 + rand(16) * 0.28);
    const x = side * (r - w / 2);
    for (let i = 0; i < 3; i++) {
      const px = x - w / 2 + w * i / 3;
      block(m.timberWood, px, px + w / 3 - 0.001, 0.975 + 0.032 * rand(18 + i), 1.475, 0.004, 0.018);
    }
    for (const y of [1.052, 1.41]) {
      block(m.ironGrate, x - w / 2, x + w / 2, y - 0.014, y + 0.014, 0.015, 0.023);
      const pin = new THREE.CylinderGeometry(0.008, 0.008, 0.047, 8);
      batch.addBufferGeometry(m.ironGrate, pin.translate(side * r, y, face + 0.02));
      const stud = new THREE.OctahedronGeometry(0.007);
      batch.addBufferGeometry(m.collectibleMetal, stud.translate(x - side * w * 0.26, y, face + 0.023), { tone: bronze });
    }
  },
};

export const grandArchAlcoveKit: WallKitSpec = {
  id: "grand_arch_alcove", label: "Grand Sarcophagus Alcove", artStatus: "polished",
  supportedSpanLengths: [2], ...recess,
  emit(ctx, batch) {
    const bay = buildBay(ctx, batch, 0.79, 1.86, true);
    if (!bay) return;
    vault(bay);
    const { m, face, depth, l, r, first, block, focus, rand } = bay;
    const a = first ? l + 0.026 : l, b = first ? r : r - 0.026;
    block(m.stoneBlock, a, b, 0.79, 1.065, -depth, -0.024);
    block(m.trimStone, a, b, 1.047, 1.106, -depth, -0.009, limestone, 0.012);
    const x = (a + b) / 2 + (rand(31) - 0.5) * Math.max(0, b - a - 0.29);
    block(m.collectibleMetal, x - 0.021, x + 0.021, 0.81, 1.097, -0.026, -0.005, bronze);
    if (focus) {
      urn(bay, a + (b - a) * 0.37, 1.106, 0.212, true);
      urn(bay, a + (b - a) * 0.7, 1.106, 0.139, false);
    } else {
      // Off-centre solar seal in the vault, anchored to the rear stone.
      ctx.addMountAnchor?.({
        kind: "alcove_shelf",
        faceX: (a + b) * 0.5,
        faceY: 1.108,
        faceZ: face - depth * 0.48,
        width: Math.max(0.12, (b - a) * 0.7),
        depth,
      });
      const y = 1.355, z = face - depth + 0.012;
      const hub = new THREE.CylinderGeometry(0.048, 0.058, 0.024, 10).rotateX(Math.PI / 2);
      batch.addBufferGeometry(m.collectibleMetal, hub.translate(x, y, z), { tone: bronze });
      const bezel = new THREE.TorusGeometry(0.041, 0.0045, 5, 16);
      batch.addBufferGeometry(m.collectibleMetal, bezel.translate(x, y, z + 0.012), { tone: bronze });
      const eye = new THREE.OctahedronGeometry(1).scale(0.036, 0.018, 0.008);
      batch.addBufferGeometry(m.ironGrate, eye.translate(x, y, z + 0.014));
      const pupil = new THREE.OctahedronGeometry(1).scale(0.007, 0.015, 0.007);
      batch.addBufferGeometry(m.collectibleMetal, pupil.translate(x, y, z + 0.022), { tone: bronze });
      for (let i = 0; i < 13; i++) {
        const d = 0.023 + rand(45 + i) * 0.023;
        const ray = new THREE.OctahedronGeometry(1).scale(d, 0.015, 0.015);
        ray.translate(d + 0.046, 0, 0).rotateZ(i * Math.PI * 2 / 13).translate(x, y, z + 0.003);
        batch.addBufferGeometry(m.collectibleMetal, ray, { tone: bronze });
      }
    }
    block(m.ironGrate, l, r, 0.939, 0.967, 0.002, 0.019);
    const count = Math.round((r - l) / 0.096);
    for (let i = 0; i < count; i++) {
      const px = l + (i + 0.5) * (r - l) / count;
      const tip = rand(61 + i) < 0.23 ? 0.99 : 1.035 + rand(81 + i) * 0.089;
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
    const { m, depth, l, r, focus, block, rand } = bay;
    const w = r - l;
    // Stagger shelves at the timber uprights. One tall void interrupts the rhythm.
    block(m.timberWood, l, l + 0.03, 0.81, 1.78, -depth, 0.01);
    const rows = focus ? [0.81, 1.19 + rand(9) * 0.16] : [0.81, 1.11 + rand(8) * 0.08, 1.45 + rand(9) * 0.06];
    for (const [i, y] of rows.entries()) {
      if (i) {
        block(m.timberWood, l, r, y - 0.039, y, -depth, 0.014);
        block(m.collectibleMetal, l, l + 0.057, y - 0.051, y - 0.008, 0.009, 0.021, bronze);
      }
      const n = focus && i === 1 ? 1 : Math.min(3, Math.floor((w - 0.035) / depth));
      for (let j = 0; j < n; j++) {
        const k = i * 10 + j;
        if (j > 0 && rand(k + 20) < 0.32) continue;
        const x = l + 0.033 + (j + 0.5) * (w - 0.036) / n;
        urn(bay, x, y, n === 1 ? 0.303 : 0.119 + rand(k + 40) * 0.123, rand(k + 60) > 0.64);
      }
    }
  },
};

export const sluiceKit: WallKitSpec = {
  id: "sluice_works", label: "Sealed Sluice Works", artStatus: "polished",
  supportedSpanLengths: [2, 3], ...recess,
  emit(ctx, batch) {
    const bay = buildBay(ctx, batch, 0.61, 1.77);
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
        batch.addBufferGeometry(m.collectibleMetal,
          bolt.translate(l + w * (i + 0.5) / n, y, face - 0.029), { tone: bronze });
      }
    }
    if (focus) {
      const radius = Math.min(0.232, w / 2 - 0.041);
      const x = (l + r) / 2, y = 1.16 + rand(23) * 0.11;
      const rim = new THREE.TorusGeometry(radius, 0.018, 6, 24);
      batch.addBufferGeometry(m.ironGrate, rim.translate(x, y, face - 0.009));
      for (let i = 0; i < 18; i++) {
        const angle = (i + rand(24)) * Math.PI / 9;
        if (i % 3 === 0) {
          const spoke = new THREE.BoxGeometry(radius, 0.023, 0.022).translate(radius / 2, 0, 0);
          batch.addBufferGeometry(m.ironGrate, spoke.rotateZ(angle).translate(x, y, face - 0.01));
        }
        if (rand(30 + i) < 0.16) continue;
        const tooth = new THREE.BoxGeometry(0.026, 0.025, 0.024).translate(radius + 0.022, 0, 0);
        batch.addBufferGeometry(m.collectibleMetal, tooth.rotateZ(angle).translate(x, y, face - 0.009), { tone: bronze });
      }
      const axle = new THREE.CylinderGeometry(0.038, 0.06, 0.09, 8).rotateX(Math.PI / 2);
      batch.addBufferGeometry(m.collectibleMetal, axle.translate(x, y, face - 0.018), { tone: bronze });
    } else {
      for (let i = 0; i < 3; i++) {
        const x = l + w * (0.17 + i * 0.31);
        const y = 1.025 + rand(54 + i) * 0.39;
        block(m.ironGrate, x - 0.009, x + 0.009, y, 1.77, -0.027, -0.009);
        block(m.ironGrate, x - 0.037, x + 0.037, y - 0.143, y + 0.014, -0.045, 0.012);
        block(m.collectibleMetal, x - 0.04, x + 0.04, y - 0.039, y - 0.013, -0.046, 0.016, bronze);
      }
    }
  },
};
