import * as THREE from "three";
import { roundUv, uvPatch, uvRepeats } from "./roundUv.js";
import { finish } from "./steps.js";

export type RgbColor = readonly [number, number, number];

/** One vertex of an indexed mesh. The normal need not be unit length. */
export interface MeshVertex {
  readonly p: RgbColor;
  readonly uv: readonly [number, number];
  readonly c: RgbColor;
  readonly n: RgbColor;
  /** 0..1 moss cover and edge wear, shown on stone layers only. The texture breaks up both. */
  readonly moss?: number;
  readonly wear?: number;
}

/** Local x and y (or z) limits, with an optional displacement applied after cutting. */
export interface ClipWindow {
  readonly left: number;
  readonly right: number;
  readonly bottom: number;
  readonly top: number;
  readonly axis: 1 | 2;
  readonly warp?: {
    readonly deform: (p: RgbColor) => RgbColor;
    readonly deformNormal: (p: RgbColor, n: RgbColor) => RgbColor;
  };
}

// Sutherland–Hodgman in local space. Interpolate all varyings at the exact
// boundary so independently streamed pieces retain the source triangle's shading.
function clipPlane(poly: MeshVertex[], axis: 0 | 1 | 2, limit: number, sign: number) {
  const out: MeshVertex[] = [];
  let a = poly[poly.length - 1]!;
  for (const b of poly) {
    const da = (a.p[axis] - limit) * sign, db = (b.p[axis] - limit) * sign;
    if (da * db < 0) {
      const t = da / (da - db);
      const mix = (x: number, y: number) => x + (y - x) * t;
      const lerp = (x: RgbColor, y: RgbColor): [number, number, number] =>
        [mix(x[0], y[0]), mix(x[1], y[1]), mix(x[2], y[2])];
      const p = lerp(a.p, b.p);
      p[axis] = limit;
      // Keep normal interpolation strictly linear through intermediate cuts so
      // multi-window clipping matches single-window clipping bit-for-bit; normalize at emit.
      out.push({ p, c: lerp(a.c, b.c), n: lerp(a.n, b.n), uv: [mix(a.uv[0], b.uv[0]), mix(a.uv[1], b.uv[1])],
        moss: mix(a.moss ?? 0, b.moss ?? 0), wear: mix(a.wear ?? 0, b.wear ?? 0) });
    }
    if (db >= 0) out.push(b);
    a = b;
  }
  return out;
}

const WHITE: RgbColor = [1, 1, 1];
const QUAD_TRIANGLES = [0, 1, 2, 0, 2, 3] as const;

interface MaterialBucket {
  readonly positions: number[];
  readonly normals: number[];
  readonly uvs: number[];
  readonly colors: number[];
  readonly indices: number[];
}

/** Writing the vertices is the slowest part of a tile, so it waits until `flushInSteps` can spread it. */
interface WaitingMesh {
  readonly bucket: MaterialBucket;
  /** Index of the stone layer, or -1. */
  readonly layer: number;
  readonly vertices: readonly MeshVertex[];
  readonly triangles: readonly number[];
  readonly transform: BatchTransform;
  readonly windows?: readonly ClipWindow[];
}

const VERTICES_PER_STEP = 1500;

interface BatchTransform {
  readonly cosY: number;
  readonly sinY: number;
  readonly tx: number;
  readonly ty: number;
  readonly tz: number;
}

export interface BeveledStoneOptions {
  readonly x0: number;
  readonly x1: number;
  readonly y0: number;
  readonly y1: number;
  readonly zBase: number;
  readonly depth: number;
  readonly bevel: number;
  readonly uvPhaseX: number;
  readonly uvPhaseY: number;
  readonly metersPerRepeat?: number;
  readonly tone?: RgbColor;
  /** Ambient occlusion multiplier along the recessed mortar base ring (e.g. 0.56). */
  readonly aoBase?: number;
  /** Ambient occlusion multiplier on the proud front face (e.g. 1.0). */
  readonly aoFace?: number;
  /** Keep left side vertical (no inward bevel slope) when brick straddles a straight tile seam. */
  readonly flushLeft?: boolean;
  /** Keep right side vertical (no inward bevel slope) when brick straddles a straight tile seam. */
  readonly flushRight?: boolean;
  /** Optional subtle organic corner wobble [dxBL, dyBL, dzBL, dxBR, dyBR, dzBR, dxTR, dyTR, dzTR, dxTL, dyTL, dzTL]. */
  readonly cornerJitter?: readonly [
    number, number, number,
    number, number, number,
    number, number, number,
    number, number, number,
  ];
}

export interface BatchedBoxOptions {
  /** Show an own patch of the texture where no phase is given. Iron always does. */
  readonly ownPatch?: boolean;
  readonly cx: number;
  readonly cy: number;
  readonly cz: number;
  readonly sx: number;
  readonly sy: number;
  readonly sz: number;
  readonly metersPerRepeat?: number;
  readonly uvPhaseX?: number;
  readonly uvPhaseY?: number;
  readonly alignVToLongest?: boolean;
  /** Omit the -Z back face (when flush against a wall shell at z = -s/2). */
  readonly omitBack?: boolean;
  /** Optional rotation around local Z axis (radians), e.g. for diagonal timber struts. */
  readonly rotZ?: number;
  readonly tone?: RgbColor;
  readonly aoFront?: number;
  readonly aoSide?: number;
  readonly aoBack?: number;
  /** Set to `false` to keep sharp edges where boxes must join invisibly. */
  readonly chamfer?: false;
}

/** Default worn edge of boxes, stored in `material.userData` so every kit finishes a material alike. */
export interface EdgeFinish {
  /** Width in metres of the bevel around the front and back faces. */
  readonly chamfer?: number;
  /** Brightness of the bevel relative to its face. */
  readonly edgeShade?: number;
}

export interface BatchBuildStats {
  readonly drawCalls: number;
  readonly triangles: number;
}

/**
 * Per-material indexed BufferGeometry merger with baked per-vertex color/AO.
 *
 * Collapses dozens of modular wall stones, plinths, cornices, timber rails, pilasters,
 * floors, and ceilings into ~3–5 draw calls per tile — keeping Meta Quest GPU overhead
 * tiny while supporting rich real-3D beveled stonework with zero coplanar back-faces.
 */
export class GeometryBatcher {
  // Tile generators append directly to the final quarry bucket. This avoids
  // copying four sets of vertex arrays and rebasing their indices at flush.
  // Each vertex holds its texture layer, moss and wear as bytes.
  private readonly stoneLayer: number[] = [];
  constructor(private readonly stone?: {
    quarry: THREE.Material;
    stoneLayers: readonly THREE.Material[];
  }) {}

  private windows?: readonly ClipWindow[];

  withClipWindows(windows: readonly ClipWindow[], emit: () => void): void {
    const saved: readonly ClipWindow[] | undefined = this.windows;
    this.windows = windows;
    try { emit(); } finally { this.windows = saved; }
  }

  private readonly waiting: WaitingMesh[] = [];
  private next = 0;
  private readonly buckets = new Map<THREE.Material, MaterialBucket>();
  private transform: BatchTransform = { cosY: 1, sinY: 0, tx: 0, ty: 0, tz: 0 };

  private getBucket(mat: THREE.Material): MaterialBucket {
    let b = this.buckets.get(mat);
    if (!b) {
      b = { positions: [], normals: [], uvs: [], colors: [], indices: [] };
      this.buckets.set(mat, b);
    }
    return b;
  }

  /** Execute `fn` under a local Y-rotation + translation relative to the tile root. */
  withTransform(rotY: number, tx: number, ty: number, tz: number, fn: () => void): void {
    const prev = this.transform;
    const c = Math.cos(rotY);
    const s = Math.sin(rotY);
    // Compose onto prev (for simple tile -> wallHolder nesting)
    const nCos = prev.cosY * c - prev.sinY * s;
    const nSin = prev.sinY * c + prev.cosY * s;
    const nTx = prev.tx + tx * prev.cosY + tz * prev.sinY;
    const nTy = prev.ty + ty;
    const nTz = prev.tz - tx * prev.sinY + tz * prev.cosY;
    this.transform = { cosY: nCos, sinY: nSin, tx: nTx, ty: nTy, tz: nTz };
    try {
      fn();
    } finally {
      this.transform = prev;
    }
  }

  /**
   * Append a FrontSide quad with CCW vertex order (p0 -> p1 -> p2 -> p3) and flat face normal.
   */
  addQuad(
    mat: THREE.Material,
    p0: readonly [number, number, number],
    p1: readonly [number, number, number],
    p2: readonly [number, number, number],
    p3: readonly [number, number, number],
    uv0: readonly [number, number],
    uv1: readonly [number, number],
    uv2: readonly [number, number],
    uv3: readonly [number, number],
    c0: RgbColor = WHITE,
    c1: RgbColor = WHITE,
    c2: RgbColor = WHITE,
    c3: RgbColor = WHITE
  ): void {
    // Compute local flat outward normal: (p1 - p0) x (p3 - p0)
    const e1x = p1[0] - p0[0];
    const e1y = p1[1] - p0[1];
    const e1z = p1[2] - p0[2];
    const e2x = p3[0] - p0[0];
    const e2y = p3[1] - p0[1];
    const e2z = p3[2] - p0[2];
    let nx = e1y * e2z - e1z * e2y;
    let ny = e1z * e2x - e1x * e2z;
    let nz = e1x * e2y - e1y * e2x;
    const len = Math.hypot(nx, ny, nz);
    if (len < 1e-9) return;
    nx /= len;
    ny /= len;
    nz /= len;

    const n: RgbColor = [nx, ny, nz];
    this.addMesh(mat, [
      { p: p0, uv: uv0, c: c0, n },
      { p: p1, uv: uv1, c: c1, n },
      { p: p2, uv: uv2, c: c2, n },
      { p: p3, uv: uv3, c: c3, n },
    ], QUAD_TRIANGLES);
  }

  /** Append a flat convex CCW polygon of any size, dropping it when it has no area. */
  addPolygon(mat: THREE.Material, points: readonly Omit<MeshVertex, "n">[]): void {
    const n: [number, number, number] = [0, 0, 0];
    const triangles: number[] = [];
    for (let i = 0; i < points.length; i++) {
      const a = points[i]!.p, b = points[(i + 1) % points.length]!.p;
      for (let k = 0; k < 3; k++) {
        const u = (k + 1) % 3, v = (k + 2) % 3;
        n[k]! += (a[u]! - b[u]!) * (a[v]! + b[v]!);
      }
      if (i > 1) triangles.push(0, i - 1, i);
    }
    if (Math.hypot(...n) < 1e-9) return;
    this.addMesh(mat, points.map(p => ({ ...p, n })), triangles);
  }

  /**
   * Append an indexed CCW triangle mesh. Vertices are shared between triangles, and only the
   * triangles that cross a clip window are cut into new ones.
   */
  addMesh(mat: THREE.Material, vertices: readonly MeshVertex[], triangles: readonly number[]): void {
    const layer = this.stone?.stoneLayers.indexOf(mat) ?? -1;
    const bucket = this.getBucket(layer < 0 ? mat : this.stone!.quarry);
    this.waiting.push({ bucket, layer, vertices, triangles, transform: this.transform, windows: this.windows });
  }

  /** Writes waiting meshes, at least one and about `limit` vertices. */
  private write(limit = Infinity) {
    for (let written = 0; written < limit && this.next < this.waiting.length; this.next++) {
      const mesh = this.waiting[this.next]!;
      this.writeMesh(mesh);
      written += mesh.vertices.length;
    }
    if (this.next < this.waiting.length) return true;
    this.waiting.length = this.next = 0;
    return false;
  }

  private writeMesh({ bucket: b, layer, vertices, triangles, transform, windows }: WaitingMesh): void {
    const { cosY, sinY, tx, ty, tz } = transform;

    const push = (v: MeshVertex, warp: ClipWindow["warp"]): number => {
      const [x, y, z] = warp ? warp.deform(v.p) : v.p;
      const [nx, ny, nz] = warp ? warp.deformNormal(v.p, v.n) : v.n;
      const inv = 1 / (Math.hypot(nx, ny, nz) || 1);
      if (layer >= 0) this.stoneLayer.push(layer, Math.round((v.moss ?? 0) * 255), Math.round((v.wear ?? 0) * 255));
      b.positions.push(x * cosY + z * sinY + tx, y + ty, -x * sinY + z * cosY + tz);
      b.normals.push((nx * cosY + nz * sinY) * inv, ny * inv, (-nx * sinY + nz * cosY) * inv);
      b.uvs.push(v.uv[0], v.uv[1]);
      b.colors.push(v.c[0], v.c[1], v.c[2]);
      return b.positions.length / 3 - 1;
    };

    for (const window of windows ?? [undefined]) {
      const emitted: number[] = [];
      const shared = (i: number) => emitted[i] ??= push(vertices[i]!, window?.warp);
      for (let t = 0; t < triangles.length; t += 3) {
        const ia = triangles[t]!, ib = triangles[t + 1]!, ic = triangles[t + 2]!;
        if (window) {
          const { left, right, bottom, top, axis, warp } = window;
          const a = vertices[ia]!, vb = vertices[ib]!, c = vertices[ic]!;
          const minX = Math.min(a.p[0], vb.p[0], c.p[0]), maxX = Math.max(a.p[0], vb.p[0], c.p[0]);
          const minY = Math.min(a.p[axis], vb.p[axis], c.p[axis]), maxY = Math.max(a.p[axis], vb.p[axis], c.p[axis]);
          if (maxX <= left || minX >= right || maxY <= bottom || minY >= top) continue;
          if (minX < left || maxX > right || minY < bottom || maxY > top) {
            let poly: MeshVertex[] = [a, vb, c];
            if (minX < left) poly = clipPlane(poly, 0, left, 1);
            if (maxX > right) poly = clipPlane(poly, 0, right, -1);
            if (minY < bottom) poly = clipPlane(poly, axis, bottom, 1);
            if (maxY > top) poly = clipPlane(poly, axis, top, -1);
            if (poly.length < 3) continue;
            const fan = poly.map(v => push(v, warp));
            for (let j = 2; j < fan.length; j++) b.indices.push(fan[0]!, fan[j - 1]!, fan[j]!);
            continue;
          }
        }
        b.indices.push(shared(ia), shared(ib), shared(ic));
      }
    }
  }

  /**
   * Append a FrontSide +Z-facing wall shell rectangle with world-metric UVs and optional vertical AO gradient.
   */
  addFrontRect(
    mat: THREE.Material,
    x0: number,
    x1: number,
    y0: number,
    y1: number,
    z: number,
    uvPhaseX: number,
    uvPhaseY: number,
    metersPerRepeat = 1.0,
    aoBottom = 1.0,
    aoTop = 1.0,
    tone: RgbColor = WHITE
  ): void {
    if (x1 - x0 <= 1e-5 || y1 - y0 <= 1e-5) return;
    const inv = 1 / metersPerRepeat;
    const u0 = (x0 + uvPhaseX) * inv;
    const u1 = (x1 + uvPhaseX) * inv;
    const v0 = (y0 + uvPhaseY) * inv;
    const v1 = (y1 + uvPhaseY) * inv;
    const cBot: RgbColor = [tone[0] * aoBottom, tone[1] * aoBottom, tone[2] * aoBottom];
    const cTop: RgbColor = [tone[0] * aoTop, tone[1] * aoTop, tone[2] * aoTop];
    this.addQuad(
      mat,
      [x0, y0, z],
      [x1, y0, z],
      [x1, y1, z],
      [x0, y1, z],
      [u0, v0],
      [u1, v0],
      [u1, v1],
      [u0, v1],
      cBot,
      cBot,
      cTop,
      cTop
    );
  }

  /**
   * Append a horizontal FrontSide quad (normal +Y for floor, -Y for ceiling) with world-metric UVs.
   */
  addHorizontalRect(
    mat: THREE.Material,
    x0: number,
    x1: number,
    z0: number,
    z1: number,
    y: number,
    facingUp: boolean,
    uvPhaseX: number,
    uvPhaseZ: number,
    metersPerRepeat = 1.0,
    ao = 1.0
  ): void {
    if (x1 - x0 <= 1e-5 || z1 - z0 <= 1e-5) return;
    const inv = 1 / metersPerRepeat;
    const u0 = (x0 + uvPhaseX) * inv;
    const u1 = (x1 + uvPhaseX) * inv;
    const v0 = (z0 + uvPhaseZ) * inv;
    const v1 = (z1 + uvPhaseZ) * inv;
    const c: RgbColor = [ao, ao, ao];
    if (facingUp) {
      // +Y normal: CCW viewed from above (+Y looking down)
      this.addQuad(
        mat,
        [x0, y, z1],
        [x1, y, z1],
        [x1, y, z0],
        [x0, y, z0],
        [u0, v1],
        [u1, v1],
        [u1, v0],
        [u0, v0],
        c,
        c,
        c,
        c
      );
    } else {
      // -Y normal: CCW viewed from below (-Y looking up)
      this.addQuad(
        mat,
        [x0, y, z0],
        [x1, y, z0],
        [x1, y, z1],
        [x0, y, z1],
        [u0, v0],
        [u1, v0],
        [u1, v1],
        [u0, v1],
        c,
        c,
        c,
        c
      );
    }
  }

  /**
   * Append a 5-sided chamfered/beveled 3D stone protruding from `zBase` to `zBase + depth`.
   * Emits ZERO back face at `zBase` (saving vertices & guaranteeing zero coplanar overlap
   * with the mortar shell) and bakes mortar-crevice vertex AO from `aoBase` to `aoFace`.
   */
  addBeveledStone(mat: THREE.Material, opts: BeveledStoneOptions): void {
    const w = opts.x1 - opts.x0;
    const h = opts.y1 - opts.y0;
    if (w <= 0.004 || h <= 0.004 || opts.depth <= 1e-4) return;

    const bxL = opts.flushLeft ? 0 : Math.min(opts.bevel, w * 0.24);
    const bxR = opts.flushRight ? 0 : Math.min(opts.bevel, w * 0.24);
    const by = Math.min(opts.bevel, h * 0.24);

    const z0 = opts.zBase;
    const z1 = opts.zBase + opts.depth;

    const fx0 = opts.x0 + bxL;
    const fx1 = opts.x1 - bxR;
    const fy0 = opts.y0 + by;
    const fy1 = opts.y1 - by;

    // Apply subtle organic stone-corner wobble (never moving flush seam edges in X!)
    const j = opts.cornerJitter;
    const jLx = opts.flushLeft ? 0 : 1;
    const jRx = opts.flushRight ? 0 : 1;
    const fBL: readonly [number, number, number] = j
      ? [fx0 + j[0] * jLx, fy0 + j[1], z1 + j[2]]
      : [fx0, fy0, z1];
    const fBR: readonly [number, number, number] = j
      ? [fx1 + j[3] * jRx, fy0 + j[4], z1 + j[5]]
      : [fx1, fy0, z1];
    const fTR: readonly [number, number, number] = j
      ? [fx1 + j[6] * jRx, fy1 + j[7], z1 + j[8]]
      : [fx1, fy1, z1];
    const fTL: readonly [number, number, number] = j
      ? [fx0 + j[9] * jLx, fy1 + j[10], z1 + j[11]]
      : [fx0, fy1, z1];

    const inv = 1 / (opts.metersPerRepeat ?? 1.0);
    const px = opts.uvPhaseX;
    const py = opts.uvPhaseY;
    const u = (x: number) => (x + px) * inv;
    const v = (y: number) => (y + py) * inv;
    const dUv = opts.depth * inv;

    const tone = opts.tone ?? WHITE;
    const aoB = opts.aoBase ?? 0.64;
    const aoF = opts.aoFace ?? 1.0;
    const cB: RgbColor = [tone[0] * aoB, tone[1] * aoB, tone[2] * aoB];
    const cF: RgbColor = [tone[0] * aoF, tone[1] * aoF, tone[2] * aoF];
    const aoEdge = aoB * 0.25 + aoF * 0.75;
    const cE: RgbColor = [tone[0] * aoEdge, tone[1] * aoEdge, tone[2] * aoEdge];

    // 1. Front proud face (+Z)
    this.addQuad(
      mat,
      fBL,
      fBR,
      fTR,
      fTL,
      [u(fBL[0]), v(fBL[1])],
      [u(fBR[0]), v(fBR[1])],
      [u(fTR[0]), v(fTR[1])],
      [u(fTL[0]), v(fTL[1])],
      cF,
      cF,
      cF,
      cF
    );

    // 2. Top bevel (+Y / +Z)
    this.addQuad(
      mat,
      fTL,
      fTR,
      [opts.x1, opts.y1, z0],
      [opts.x0, opts.y1, z0],
      [u(fTL[0]), v(fTL[1])],
      [u(fTR[0]), v(fTR[1])],
      [u(opts.x1), v(opts.y1) + dUv],
      [u(opts.x0), v(opts.y1) + dUv],
      cE,
      cE,
      cB,
      cB
    );

    // 3. Bottom bevel (-Y / +Z)
    this.addQuad(
      mat,
      [opts.x0, opts.y0, z0],
      [opts.x1, opts.y0, z0],
      fBR,
      fBL,
      [u(opts.x0), v(opts.y0) - dUv],
      [u(opts.x1), v(opts.y0) - dUv],
      [u(fBR[0]), v(fBR[1])],
      [u(fBL[0]), v(fBL[1])],
      cB,
      cB,
      cE,
      cE
    );

    // 4. Left bevel / cap (-X / +Z)
    this.addQuad(
      mat,
      [opts.x0, opts.y0, z0],
      fBL,
      fTL,
      [opts.x0, opts.y1, z0],
      [u(opts.x0) - dUv, v(opts.y0)],
      [u(fBL[0]), v(fBL[1])],
      [u(fTL[0]), v(fTL[1])],
      [u(opts.x0) - dUv, v(opts.y1)],
      cB,
      cE,
      cE,
      cB
    );

    // 5. Right bevel / cap (+X / +Z)
    this.addQuad(
      mat,
      fBR,
      [opts.x1, opts.y0, z0],
      [opts.x1, opts.y1, z0],
      fTR,
      [u(fBR[0]), v(fBR[1])],
      [u(opts.x1) + dUv, v(opts.y0)],
      [u(opts.x1) + dUv, v(opts.y1)],
      [u(fTR[0]), v(fTR[1])],
      cE,
      cB,
      cB,
      cE
    );
  }

  /**
   * Append a world-metric UV-mapped box (optionally omitting `-Z` back face and rotating around Z).
   */
  addBox(mat: THREE.Material, opts: BatchedBoxOptions): void {
    const { cx, cy, cz, sx, sy, sz, rotZ = 0, tone = WHITE, omitBack = false } = opts;
    const hx = sx / 2, hy = sy / 2, hz = sz / 2;
    const cos = Math.cos(rotZ), sin = Math.sin(rotZ);
    const inv = 1 / (opts.metersPerRepeat ?? 1);
    const own = opts.ownPatch || mat.userData.ownPatch ? uvPatch(cx + rotZ, cy, cz) : [0, 0] as const;
    const phX = (opts.uvPhaseX ?? own[0]) * inv, phY = (opts.uvPhaseY ?? own[1]) * inv;
    const shade = (ao: number): RgbColor => [tone[0] * ao, tone[1] * ao, tone[2] * ao];
    const cF = shade(opts.aoFront ?? 1), cS = shade(opts.aoSide ?? 0.92), cB = shade(opts.aoBack ?? 0.72);
    const { chamfer: size = 0, edgeShade = 1 } = mat.userData as EdgeFinish;
    const e = opts.chamfer === false ? 0 : Math.min(size, sx * 0.22, sy * 0.22, sz * 0.4);

    type P = readonly [number, number, number];
    // `u` and `v` are local coordinates measured from the lower left of a `w` by `h` face.
    const quad = (w: number, h: number, corners: readonly [P, number, number, RgbColor][], wear = 0) => {
      const rot = Boolean(opts.alignVToLongest) && w > h;
      const [a, b, , d] = corners.map(t => t[0]) as [P, P, P, P];
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
      const vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const n = [nx * cos - ny * sin, nx * sin + ny * cos, nz] as const;
      this.addMesh(mat, corners.map(([p, u, v, c]) => ({
        p: [cx + p[0] * cos - p[1] * sin, cy + p[0] * sin + p[1] * cos, cz + p[2]] as const,
        uv: [(rot ? v : u) * inv + phX, (rot ? u : v) * inv + phY] as const, c, n, wear,
      })), QUAD_TRIANGLES);
    };

    const zF = hz - e, zB = e && !omitBack ? e - hz : -hz;
    for (const side of omitBack ? [1] : [1, -1]) {
      // Mirror x for the back so both ends wind counterclockwise from outside.
      const at = (x: number, y: number, z: number): P => [x * side, y, z * side];
      const c = side > 0 ? cF : cB, ix = hx - e, iy = hy - e;
      quad(sx, sy, [
        [at(-ix, -iy, hz), e, e, c], [at(ix, -iy, hz), sx - e, e, c],
        [at(ix, iy, hz), sx - e, sy - e, c], [at(-ix, iy, hz), e, sy - e, c],
      ]);
      if (!e) continue;
      const lit = [c[0] * edgeShade, c[1] * edgeShade, c[2] * edgeShade] as const;
      const outer = [[-hx, -hy], [hx, -hy], [hx, hy], [-hx, hy]] as const;
      const inner = [[-ix, -iy], [ix, -iy], [ix, iy], [-ix, iy]] as const;
      for (let i = 0; i < 4; i++) {
        const j = (i + 1) % 4;
        const point = ([x, y]: readonly [number, number], z: number): [P, number, number, RgbColor] =>
          [at(x, y, z), x + hx, y + hy, lit];
        quad(sx, sy, [point(outer[i]!, zF), point(outer[j]!, zF), point(inner[j]!, hz), point(inner[i]!, hz)], 1);
      }
    }
    const d = zF - zB;
    quad(sz, sy, [[[hx, -hy, zF], 0, 0, cS], [[hx, -hy, zB], d, 0, cB], [[hx, hy, zB], d, sy, cB], [[hx, hy, zF], 0, sy, cS]]);
    quad(sz, sy, [[[-hx, -hy, zB], 0, 0, cB], [[-hx, -hy, zF], d, 0, cS], [[-hx, hy, zF], d, sy, cS], [[-hx, hy, zB], 0, sy, cB]]);
    quad(sx, sz, [[[-hx, hy, zF], 0, 0, cS], [[hx, hy, zF], sx, 0, cS], [[hx, hy, zB], sx, d, cB], [[-hx, hy, zB], 0, d, cB]]);
    quad(sx, sz, [[[-hx, -hy, zB], 0, 0, cB], [[hx, -hy, zB], sx, 0, cB], [[hx, -hy, zF], sx, d, cS], [[-hx, -hy, zF], 0, d, cS]]);
  }

  /**
   * Merge any standard Three.js `BufferGeometry` (CylinderGeometry, LatheGeometry, TorusGeometry,
   * ExtrudeGeometry, OctahedronGeometry, etc.) directly into the shared per-material bucket
   * under an optional local matrix transform + vertex tint/AO, then dispose `geo` by default.
   *
   * Enables rich sculpted procedural props & architectural details while keeping Quest draw calls tiny.
   */
  addBufferGeometry(
    mat: THREE.Material,
    geo: THREE.BufferGeometry,
    opts: {
      readonly matrix?: THREE.Matrix4;
      readonly tone?: RgbColor;
      readonly ao?: number;
      /** Show an own patch of the texture, at true scale on round stock shapes. Iron always does. */
      readonly ownPatch?: boolean;
      readonly disposeInput?: boolean;
    } = {}
  ): void {
    const posAttr = geo.getAttribute("position") as THREE.BufferAttribute | undefined;
    if (!posAttr || posAttr.count === 0) {
      if (opts.disposeInput !== false) geo.dispose();
      return;
    }

    if (!geo.getAttribute("normal")) {
      geo.computeVertexNormals();
    }
    const normAttr = geo.getAttribute("normal") as THREE.BufferAttribute;
    const uvAttr = geo.getAttribute("uv") as THREE.BufferAttribute | undefined;
    const colorAttr = geo.getAttribute("color") as THREE.BufferAttribute | undefined;
    const idxAttr = geo.getIndex();

    const layer = this.stone?.stoneLayers.indexOf(mat) ?? -1;
    const b = this.getBucket(layer < 0 ? mat : this.stone!.quarry);
    this.write();
    const base = b.positions.length / 3;
    const tone = opts.tone ?? WHITE;
    const ao = opts.ao ?? 1.0;

    const round = opts.ownPatch || mat.userData.ownPatch ? roundUv(geo, uvRepeats(mat)) : undefined;
    const phase = round ? uvPatch(posAttr.getX(0), posAttr.getY(0), posAttr.getZ(0)) : [0, 0] as const;

    const m = opts.matrix;
    const normalMat = m ? new THREE.Matrix3().getNormalMatrix(m) : null;
    const vPos = new THREE.Vector3();
    const vNorm = new THREE.Vector3();
    const t = this.transform;

    for (let i = 0; i < posAttr.count; i++) {
      vPos.fromBufferAttribute(posAttr, i);
      vNorm.fromBufferAttribute(normAttr, i);
      if (m && normalMat) {
        vPos.applyMatrix4(m);
        vNorm.applyMatrix3(normalMat).normalize();
      }
      // Apply current GeometryBatcher hierarchical transform
      const wx = t.tx + vPos.x * t.cosY + vPos.z * t.sinY;
      const wy = t.ty + vPos.y;
      const wz = t.tz - vPos.x * t.sinY + vPos.z * t.cosY;
      const nx = vNorm.x * t.cosY + vNorm.z * t.sinY;
      const ny = vNorm.y;
      const nz = -vNorm.x * t.sinY + vNorm.z * t.cosY;

      if (layer >= 0) this.stoneLayer.push(layer, 0, 0);
      b.positions.push(wx, wy, wz);
      b.normals.push(nx, ny, nz);
      if (round) {
        b.uvs.push(round[2 * i]! + phase[0], round[2 * i + 1]! + phase[1]);
      } else if (uvAttr) {
        b.uvs.push(uvAttr.getX(i), uvAttr.getY(i));
      } else {
        b.uvs.push(0, 0);
      }

      if (colorAttr) {
        b.colors.push(
          colorAttr.getX(i) * tone[0] * ao,
          colorAttr.getY(i) * tone[1] * ao,
          colorAttr.getZ(i) * tone[2] * ao
        );
      } else {
        b.colors.push(tone[0] * ao, tone[1] * ao, tone[2] * ao);
      }
    }

    if (idxAttr) {
      for (let i = 0; i < idxAttr.count; i++) {
        b.indices.push(base + idxAttr.getX(i));
      }
    } else {
      for (let i = 0; i < posAttr.count; i++) {
        b.indices.push(base + i);
      }
    }

    if (opts.disposeInput !== false) {
      geo.dispose();
    }
  }

  /**
   * Build one merged THREE.Mesh per material bucket and attach them to `parent`.
   */
  flushToGroup(parent: THREE.Group): BatchBuildStats {
    return finish(this.flushInSteps(parent));
  }

  /** One mesh per step. */
  *flushInSteps(parent: THREE.Group): Generator<void, BatchBuildStats> {
    while (this.write(VERTICES_PER_STEP)) yield;
    let drawCalls = 0;
    let triangles = 0;

    for (const [mat, b] of this.buckets) {
      if (b.indices.length === 0) continue;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.Float32BufferAttribute(b.positions, 3));
      geo.setAttribute("normal", new THREE.Float32BufferAttribute(b.normals, 3));
      geo.setAttribute("uv", new THREE.Float32BufferAttribute(b.uvs, 2));
      geo.setAttribute("color", new THREE.Float32BufferAttribute(b.colors, 3));
      if (mat === this.stone?.quarry) geo.setAttribute("stoneLayer", new THREE.Uint8BufferAttribute(this.stoneLayer, 3));
      geo.setIndex(b.indices);
      geo.computeBoundingSphere();

      const mesh = new THREE.Mesh(geo, mat);
      parent.add(mesh);
      drawCalls++;
      triangles += b.indices.length / 3;
      yield;
    }

    return { drawCalls, triangles };
  }
}
