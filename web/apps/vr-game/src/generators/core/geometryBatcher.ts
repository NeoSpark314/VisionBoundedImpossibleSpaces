import * as THREE from "three";

export type RgbColor = readonly [number, number, number];

type Vertex = { p: RgbColor; uv: readonly [number, number]; c: RgbColor; n?: RgbColor };
type ClipWindow = {
  left: number;
  right: number;
  bottom: number;
  top: number;
  axis: 1 | 2;
  deform?: (p: Vertex["p"]) => Vertex["p"];
  deformNormal?: (p: Vertex["p"], n: RgbColor) => RgbColor;
};

// Sutherland–Hodgman in local space. Interpolate all varyings at the exact
// boundary so independently streamed pieces retain the source triangle's shading.
function clipPlane(poly: Vertex[], axis: 0 | 1 | 2, limit: number, sign: number) {
  const out: Vertex[] = [];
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
      const n = a.n && b.n ? lerp(a.n, b.n) : undefined;
      out.push({ p, c: lerp(a.c, b.c), uv: [mix(a.uv[0], b.uv[0]), mix(a.uv[1], b.uv[1])], n });
    }
    if (db >= 0) out.push(b);
    a = b;
  }
  return out;
}

const WHITE: RgbColor = [1, 1, 1];

interface MaterialBucket {
  readonly positions: number[];
  readonly normals: number[];
  readonly uvs: number[];
  readonly colors: number[];
  readonly indices: number[];
}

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

export interface BeveledFloorSlabOptions {
  readonly x0: number;
  readonly x1: number;
  readonly z0: number;
  readonly z1: number;
  readonly yBase: number;
  readonly thickness: number;
  readonly bevel: number;
  readonly uvPhaseX: number;
  readonly uvPhaseZ: number;
  readonly metersPerRepeat?: number;
  readonly tone?: RgbColor;
  readonly aoBase?: number;
  readonly aoTop?: number;
  readonly flushMinX?: boolean;
  readonly flushMaxX?: boolean;
  readonly flushMinZ?: boolean;
  readonly flushMaxZ?: boolean;
  readonly cornerTilt?: readonly [number, number, number, number];
}

export interface BatchedBoxOptions {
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

  addTriangle(mat: THREE.Material, a: Vertex, b: Vertex, c: Vertex) {
    this.addQuad(mat, a.p, b.p, c.p, c.p, a.uv, b.uv, c.uv, c.uv, a.c, b.c, c.c, c.c, a.n, b.n, c.n, c.n);
  }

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
    c3: RgbColor = WHITE,
    n0?: RgbColor,
    n1?: RgbColor,
    n2?: RgbColor,
    n3?: RgbColor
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

    const tf = this.transform;
    const rotateN = (ln: RgbColor): readonly [number, number, number] => {
      const nLen = Math.hypot(ln[0], ln[1], ln[2]);
      const inv = nLen > 1e-9 ? 1 / nLen : 1;
      const sx = ln[0] * inv;
      const sy = ln[1] * inv;
      const sz = ln[2] * inv;
      return [
        sx * tf.cosY + sz * tf.sinY,
        sy,
        -sx * tf.sinY + sz * tf.cosY,
      ];
    };
    const wnx = nx * tf.cosY + nz * tf.sinY;
    const wny = ny;
    const wnz = -nx * tf.sinY + nz * tf.cosY;

    const layer = this.stone?.stoneLayers.indexOf(mat) ?? -1;
    const b = this.getBucket(layer < 0 ? mat : this.stone!.quarry);
    const base = b.positions.length / 3;
    const pts = [p0, p1, p2, p3] as const;
    const uvs = [uv0, uv1, uv2, uv3] as const;
    const cols = [c0, c1, c2, c3] as const;
    const norms = [n0, n1, n2, n3] as const;

    const count = p2 === p3 ? 3 : 4;
    if (this.windows) {
      const vertices: Vertex[] = pts.map((p, i) => ({ p, uv: uvs[i]!, c: cols[i]!, n: norms[i] }));
      for (const { left, right, bottom, top, axis, deform, deformNormal } of this.windows) {
        if (pts.every(p => p[0] < left) || pts.every(p => p[0] > right) ||
            pts.every(p => p[axis] < bottom) || pts.every(p => p[axis] > top)) continue;
        for (let k = 1; k < count - 1; k++) {
          let poly: Vertex[] = [vertices[0]!, vertices[k]!, vertices[k + 1]!];
          poly = clipPlane(poly, 0, left, 1);
          poly = clipPlane(poly, 0, right, -1);
          poly = clipPlane(poly, axis, bottom, 1);
          poly = clipPlane(poly, axis, top, -1);
          if (poly.length < 3) continue;
          if (deform) {
            // Deform after cutting the source triangles, preserving interpolation
            // at streaming boundaries. Transform smooth normals via exact J^-T when present.
            const face = poly.map(v => ({
              ...v,
              p: deform(v.p),
              n: v.n && deformNormal ? deformNormal(v.p, v.n) : undefined,
            }));
            const saved: readonly ClipWindow[] | undefined = this.windows;
            this.windows = undefined;
            try {
              for (let j = 2; j < face.length; j++) this.addTriangle(mat, face[0]!, face[j - 1]!, face[j]!);
            } finally { this.windows = saved; }
            continue;
          }
          const start = b.positions.length / 3;
          for (const { p, uv, c, n } of poly) {
            if (layer >= 0) this.stoneLayer.push(layer);
            b.positions.push(p[0] * tf.cosY + p[2] * tf.sinY + tf.tx, p[1] + tf.ty,
              -p[0] * tf.sinY + p[2] * tf.cosY + tf.tz);
            if (n) {
              const wn = rotateN(n);
              b.normals.push(wn[0], wn[1], wn[2]);
            } else {
              b.normals.push(wnx, wny, wnz);
            }
            b.uvs.push(...uv);
            b.colors.push(...c);
          }
          for (let j = 2; j < poly.length; j++) b.indices.push(start, start + j - 1, start + j);
        }
      }
      return;
    }
    for (let i = 0; i < count; i++) {
      const p = pts[i]!;
      if (layer >= 0) this.stoneLayer.push(layer);
      b.positions.push(
        p[0] * tf.cosY + p[2] * tf.sinY + tf.tx,
        p[1] + tf.ty,
        -p[0] * tf.sinY + p[2] * tf.cosY + tf.tz
      );
      const vn = norms[i];
      if (vn) {
        const wn = rotateN(vn);
        b.normals.push(wn[0], wn[1], wn[2]);
      } else {
        b.normals.push(wnx, wny, wnz);
      }
      const uv = uvs[i]!;
      b.uvs.push(uv[0], uv[1]);
      const col = cols[i]!;
      b.colors.push(col[0], col[1], col[2]);
    }
    b.indices.push(base, base + 1, base + 2);
    if (count === 4) b.indices.push(base, base + 2, base + 3);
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
   * Append a 5-sided chamfered 3D floor flagstone protruding upward (+Y) from `yBase` to `yBase + thickness`.
   * Zero bottom face -> zero overlap with the mortar bed; flush edge options align slabs cleanly across tiles!
   */
  addBeveledFloorSlab(mat: THREE.Material, opts: BeveledFloorSlabOptions): void {
    const w = opts.x1 - opts.x0;
    const d = opts.z1 - opts.z0;
    if (w <= 0.008 || d <= 0.008 || opts.thickness <= 1e-4) return;

    const bx0 = opts.flushMinX ? 0 : Math.min(opts.bevel, w * 0.22);
    const bx1 = opts.flushMaxX ? 0 : Math.min(opts.bevel, w * 0.22);
    const bz0 = opts.flushMinZ ? 0 : Math.min(opts.bevel, d * 0.22);
    const bz1 = opts.flushMaxZ ? 0 : Math.min(opts.bevel, d * 0.22);

    const y0 = opts.yBase;
    const y1 = opts.yBase + opts.thickness;
    const t = opts.cornerTilt ?? [0, 0, 0, 0];
    // Prevent vertical step across flush seam edges
    const dySW = opts.flushMinX || opts.flushMaxZ ? 0 : t[0];
    const dySE = opts.flushMaxX || opts.flushMaxZ ? 0 : t[1];
    const dyNE = opts.flushMaxX || opts.flushMinZ ? 0 : t[2];
    const dyNW = opts.flushMinX || opts.flushMinZ ? 0 : t[3];

    const tx0 = opts.x0 + bx0;
    const tx1 = opts.x1 - bx1;
    const tz0 = opts.z0 + bz0;
    const tz1 = opts.z1 - bz1;

    const pSW: readonly [number, number, number] = [tx0, y1 + dySW, tz1];
    const pSE: readonly [number, number, number] = [tx1, y1 + dySE, tz1];
    const pNE: readonly [number, number, number] = [tx1, y1 + dyNE, tz0];
    const pNW: readonly [number, number, number] = [tx0, y1 + dyNW, tz0];

    const inv = 1 / (opts.metersPerRepeat ?? 1.0);
    const u = (x: number) => (x + opts.uvPhaseX) * inv;
    const v = (z: number) => (z + opts.uvPhaseZ) * inv;

    const tone = opts.tone ?? WHITE;
    const aoB = opts.aoBase ?? 0.62;
    const aoT = opts.aoTop ?? 1.0;
    const aoE = aoB * 0.28 + aoT * 0.72;
    const cB: RgbColor = [tone[0] * aoB, tone[1] * aoB, tone[2] * aoB];
    const cT: RgbColor = [tone[0] * aoT, tone[1] * aoT, tone[2] * aoT];
    const cE: RgbColor = [tone[0] * aoE, tone[1] * aoE, tone[2] * aoE];

    // 1. Top surface (+Y)
    this.addQuad(
      mat,
      pSW,
      pSE,
      pNE,
      pNW,
      [u(tx0), v(tz1)],
      [u(tx1), v(tz1)],
      [u(tx1), v(tz0)],
      [u(tx0), v(tz0)],
      cT,
      cT,
      cT,
      cT
    );

    // 2. South bevel (+Z / +Y)
    this.addQuad(
      mat,
      [opts.x0, y0, opts.z1],
      [opts.x1, y0, opts.z1],
      pSE,
      pSW,
      [u(opts.x0), v(opts.z1)],
      [u(opts.x1), v(opts.z1)],
      [u(tx1), v(tz1)],
      [u(tx0), v(tz1)],
      cB,
      cB,
      cE,
      cE
    );

    // 3. North bevel (-Z / +Y)
    this.addQuad(
      mat,
      [opts.x1, y0, opts.z0],
      [opts.x0, y0, opts.z0],
      pNW,
      pNE,
      [u(opts.x1), v(opts.z0)],
      [u(opts.x0), v(opts.z0)],
      [u(tx0), v(tz0)],
      [u(tx1), v(tz0)],
      cB,
      cB,
      cE,
      cE
    );

    // 4. West bevel (-X / +Y)
    this.addQuad(
      mat,
      [opts.x0, y0, opts.z0],
      [opts.x0, y0, opts.z1],
      pSW,
      pNW,
      [u(opts.x0), v(opts.z0)],
      [u(opts.x0), v(opts.z1)],
      [u(tx0), v(tz1)],
      [u(tx0), v(tz0)],
      cB,
      cB,
      cE,
      cE
    );

    // 5. East bevel (+X / +Y)
    this.addQuad(
      mat,
      [opts.x1, y0, opts.z1],
      [opts.x1, y0, opts.z0],
      pNE,
      pSE,
      [u(opts.x1), v(opts.z1)],
      [u(opts.x1), v(opts.z0)],
      [u(tx1), v(tz0)],
      [u(tx1), v(tz1)],
      cB,
      cB,
      cE,
      cE
    );
  }

  /**
   * Append a world-metric UV-mapped box (optionally omitting `-Z` back face and rotating around Z).
   */
  addBox(mat: THREE.Material, opts: BatchedBoxOptions): void {
    const hx = opts.sx * 0.5;
    const hy = opts.sy * 0.5;
    const hz = opts.sz * 0.5;
    const rotZ = opts.rotZ ?? 0;
    const czRot = Math.cos(rotZ);
    const szRot = Math.sin(rotZ);

    const pt = (lx: number, ly: number, lz: number): readonly [number, number, number] => [
      opts.cx + lx * czRot - ly * szRot,
      opts.cy + lx * szRot + ly * czRot,
      opts.cz + lz,
    ];

    const inv = 1 / (opts.metersPerRepeat ?? 1.0);
    const phX = (opts.uvPhaseX ?? 0) * inv;
    const phY = (opts.uvPhaseY ?? 0) * inv;
    const align = opts.alignVToLongest ?? false;

    const makeUvs = (
      fw: number,
      fh: number
    ): readonly [
      readonly [number, number],
      readonly [number, number],
      readonly [number, number],
      readonly [number, number],
    ] => {
      const rot = align && fw > fh;
      const ru = (rot ? fh : fw) * inv;
      const rv = (rot ? fw : fh) * inv;
      if (rot) {
        return [
          [phX, phY],
          [phX, rv + phY],
          [ru + phX, rv + phY],
          [ru + phX, phY],
        ];
      }
      return [
        [phX, phY],
        [ru + phX, phY],
        [ru + phX, rv + phY],
        [phX, rv + phY],
      ];
    };

    const tone = opts.tone ?? WHITE;
    const cF: RgbColor = [
      tone[0] * (opts.aoFront ?? 1.0),
      tone[1] * (opts.aoFront ?? 1.0),
      tone[2] * (opts.aoFront ?? 1.0),
    ];
    const cS: RgbColor = [
      tone[0] * (opts.aoSide ?? 0.92),
      tone[1] * (opts.aoSide ?? 0.92),
      tone[2] * (opts.aoSide ?? 0.92),
    ];
    const cB: RgbColor = [
      tone[0] * (opts.aoBack ?? 0.72),
      tone[1] * (opts.aoBack ?? 0.72),
      tone[2] * (opts.aoBack ?? 0.72),
    ];

    // +Z (Front)
    {
      const [u0, u1, u2, u3] = makeUvs(opts.sx, opts.sy);
      this.addQuad(
        mat,
        pt(-hx, -hy, hz),
        pt(hx, -hy, hz),
        pt(hx, hy, hz),
        pt(-hx, hy, hz),
        u0,
        u1,
        u2,
        u3,
        cF,
        cF,
        cF,
        cF
      );
    }

    // -Z (Back, optional)
    if (!opts.omitBack) {
      const [u0, u1, u2, u3] = makeUvs(opts.sx, opts.sy);
      this.addQuad(
        mat,
        pt(hx, -hy, -hz),
        pt(-hx, -hy, -hz),
        pt(-hx, hy, -hz),
        pt(hx, hy, -hz),
        u0,
        u1,
        u2,
        u3,
        cB,
        cB,
        cB,
        cB
      );
    }

    // +X (Right)
    {
      const [u0, u1, u2, u3] = makeUvs(opts.sz, opts.sy);
      this.addQuad(
        mat,
        pt(hx, -hy, hz),
        pt(hx, -hy, -hz),
        pt(hx, hy, -hz),
        pt(hx, hy, hz),
        u0,
        u1,
        u2,
        u3,
        cS,
        cB,
        cB,
        cS
      );
    }

    // -X (Left)
    {
      const [u0, u1, u2, u3] = makeUvs(opts.sz, opts.sy);
      this.addQuad(
        mat,
        pt(-hx, -hy, -hz),
        pt(-hx, -hy, hz),
        pt(-hx, hy, hz),
        pt(-hx, hy, -hz),
        u0,
        u1,
        u2,
        u3,
        cB,
        cS,
        cS,
        cB
      );
    }

    // +Y (Top)
    {
      const [u0, u1, u2, u3] = makeUvs(opts.sx, opts.sz);
      this.addQuad(
        mat,
        pt(-hx, hy, hz),
        pt(hx, hy, hz),
        pt(hx, hy, -hz),
        pt(-hx, hy, -hz),
        u0,
        u1,
        u2,
        u3,
        cS,
        cS,
        cB,
        cB
      );
    }

    // -Y (Bottom)
    {
      const [u0, u1, u2, u3] = makeUvs(opts.sx, opts.sz);
      this.addQuad(
        mat,
        pt(-hx, -hy, -hz),
        pt(hx, -hy, -hz),
        pt(hx, -hy, hz),
        pt(-hx, -hy, hz),
        u0,
        u1,
        u2,
        u3,
        cB,
        cB,
        cS,
        cS
      );
    }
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
    const base = b.positions.length / 3;
    const tone = opts.tone ?? WHITE;
    const ao = opts.ao ?? 1.0;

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

      if (layer >= 0) this.stoneLayer.push(layer);
      b.positions.push(wx, wy, wz);
      b.normals.push(nx, ny, nz);
      if (uvAttr) {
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
    let drawCalls = 0;
    let triangles = 0;

    for (const [mat, b] of this.buckets) {
      if (b.indices.length === 0) continue;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.Float32BufferAttribute(b.positions, 3));
      geo.setAttribute("normal", new THREE.Float32BufferAttribute(b.normals, 3));
      geo.setAttribute("uv", new THREE.Float32BufferAttribute(b.uvs, 2));
      geo.setAttribute("color", new THREE.Float32BufferAttribute(b.colors, 3));
      if (mat === this.stone?.quarry) geo.setAttribute("stoneLayer", new THREE.Uint8BufferAttribute(this.stoneLayer, 1));
      geo.setIndex(b.indices);
      geo.computeBoundingSphere();

      const mesh = new THREE.Mesh(geo, mat);
      parent.add(mesh);
      drawCalls++;
      triangles += b.indices.length / 3;
    }

    return { drawCalls, triangles };
  }
}
