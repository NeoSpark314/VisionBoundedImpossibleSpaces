import * as THREE from "three";

export interface CoplanarTri {
  nx: number;
  ny: number;
  nz: number;
  d: number;
  v0: [number, number, number];
  v1: [number, number, number];
  v2: [number, number, number];
  cx: number;
  cy: number;
  cz: number;
}

export interface CoplanarOverlapHit {
  areaM2: number;
  planeDistM: number;
  center: [number, number, number];
  normal: [number, number, number];
}

export interface CoplanarCheckOptions {
  /** Maximum perpendicular plane separation in metres to flag as coplanar Z-fighting. */
  distTol?: number;
  /** Minimum overlapping triangle area in m² to flag (ignores tiny grazing edges). */
  minArea?: number;
  /** Cosine threshold for matching face normals (same-facing triangles). */
  normalDotMin?: number;
  /** Optional filter returning true to skip triangles that are never player-visible (e.g. solid backfaces). */
  ignoreTri?: (tri: CoplanarTri) => boolean;
}

export interface CoplanarCheckResult {
  hitCount: number;
  maxAreaM2: number;
  worst: CoplanarOverlapHit | null;
}

type Pt2 = [number, number];

function clipPolyHalfPlane(poly: Pt2[], ax: number, ay: number, bx: number, by: number): Pt2[] {
  if (poly.length === 0) return [];
  const ex = bx - ax;
  const ey = by - ay;
  const out: Pt2[] = [];
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i]!;
    const q = poly[(i + 1) % poly.length]!;
    const dp = ex * (p[1] - ay) - ey * (p[0] - ax);
    const dq = ex * (q[1] - ay) - ey * (q[0] - ax);
    const inP = dp >= -1e-9;
    const inQ = dq >= -1e-9;
    if (inP && inQ) {
      out.push(q);
    } else if (inP && !inQ) {
      const t = dp / (dp - dq);
      out.push([p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])]);
    } else if (!inP && inQ) {
      const t = dp / (dp - dq);
      out.push([p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])]);
      out.push(q);
    }
  }
  return out;
}

function polyArea2D(poly: Pt2[]): number {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i]!;
    const q = poly[(i + 1) % poly.length]!;
    a += p[0] * q[1] - q[0] * p[1];
  }
  return Math.abs(a) * 0.5;
}

function ensureCCW(t: [Pt2, Pt2, Pt2]): [Pt2, Pt2, Pt2] {
  const cross =
    (t[1][0] - t[0][0]) * (t[2][1] - t[0][1]) - (t[1][1] - t[0][1]) * (t[2][0] - t[0][0]);
  return cross >= 0 ? t : [t[0], t[2], t[1]];
}

function triOverlap2D(a: [Pt2, Pt2, Pt2], b: [Pt2, Pt2, Pt2]): number {
  const ca = ensureCCW(a);
  const cb = ensureCCW(b);
  let poly: Pt2[] = ca;
  for (let i = 0; i < 3; i++) {
    const p = cb[i]!;
    const q = cb[(i + 1) % 3]!;
    poly = clipPolyHalfPlane(poly, p[0], p[1], q[0], q[1]);
    if (poly.length < 3) return 0;
  }
  return polyArea2D(poly);
}

/**
 * Pure-geometry coplanar-triangle Z-fighting detector.
 *
 * Extracts world-space triangles from every visible `THREE.Mesh` under `root`, buckets them
 * by quantized face normal and plane offset, and clips candidate pairs in 2D via
 * Sutherland–Hodgman polygon clipping to measure exact overlapping surface area.
 */
export function findCoplanarOverlaps(
  root: THREE.Object3D,
  opts: CoplanarCheckOptions = {}
): CoplanarCheckResult {
  const distTol = opts.distTol ?? 0.00015;
  const minArea = opts.minArea ?? 2e-4;
  const normalDotMin = opts.normalDotMin ?? 0.9985;
  const ignoreTri = opts.ignoreTri;

  root.updateMatrixWorld(true);
  const tris: CoplanarTri[] = [];
  const v0 = new THREE.Vector3();
  const v1 = new THREE.Vector3();
  const v2 = new THREE.Vector3();
  const e1 = new THREE.Vector3();
  const e2 = new THREE.Vector3();
  const n = new THREE.Vector3();

  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh) || !obj.visible) return;
    const pos = obj.geometry.getAttribute("position");
    if (!pos) return;
    const idx = obj.geometry.index;
    const count = idx ? idx.count : pos.count;
    for (let i = 0; i + 2 < count; i += 3) {
      const i0 = idx ? idx.getX(i) : i;
      const i1 = idx ? idx.getX(i + 1) : i + 1;
      const i2 = idx ? idx.getX(i + 2) : i + 2;
      v0.fromBufferAttribute(pos, i0).applyMatrix4(obj.matrixWorld);
      v1.fromBufferAttribute(pos, i1).applyMatrix4(obj.matrixWorld);
      v2.fromBufferAttribute(pos, i2).applyMatrix4(obj.matrixWorld);
      e1.subVectors(v1, v0);
      e2.subVectors(v2, v0);
      n.crossVectors(e1, e2);
      const len = n.length();
      if (len < 1e-6) continue;
      n.divideScalar(len);
      const tri: CoplanarTri = {
        nx: n.x,
        ny: n.y,
        nz: n.z,
        d: n.dot(v0),
        v0: [v0.x, v0.y, v0.z],
        v1: [v1.x, v1.y, v1.z],
        v2: [v2.x, v2.y, v2.z],
        cx: (v0.x + v1.x + v2.x) / 3,
        cy: (v0.y + v1.y + v2.y) / 3,
        cz: (v0.z + v1.z + v2.z) / 3,
      };
      if (ignoreTri?.(tri)) continue;
      tris.push(tri);
    }
  });

  const buckets = new Map<string, number[]>();
  const keyOf = (qx: number, qy: number, qz: number, qd: number) => `${qx},${qy},${qz}:${qd}`;
  const stepD = Math.max(0.001, distTol * 1.5);
  for (let i = 0; i < tris.length; i++) {
    const t = tris[i]!;
    const qx = Math.round(t.nx * 20);
    const qy = Math.round(t.ny * 20);
    const qz = Math.round(t.nz * 20);
    const qd = Math.round(t.d / stepD);
    const key = keyOf(qx, qy, qz, qd);
    let arr = buckets.get(key);
    if (!arr) {
      arr = [];
      buckets.set(key, arr);
    }
    arr.push(i);
  }

  let hitCount = 0;
  let maxAreaM2 = 0;
  let worst: CoplanarOverlapHit | null = null;

  for (let i = 0; i < tris.length; i++) {
    const a = tris[i]!;
    const qx = Math.round(a.nx * 20);
    const qy = Math.round(a.ny * 20);
    const qz = Math.round(a.nz * 20);
    const qd = Math.round(a.d / stepD);

    const ax = Math.abs(a.nx);
    const ay = Math.abs(a.ny);
    const az = Math.abs(a.nz);
    const p1 = ax >= ay && ax >= az ? 1 : 0;
    const p2 = az >= ax && az >= ay ? 1 : 2;
    const scaleCos = Math.max(ax, ay, az);
    const a2: [Pt2, Pt2, Pt2] = [
      [a.v0[p1], a.v0[p2]],
      [a.v1[p1], a.v1[p2]],
      [a.v2[p1], a.v2[p2]],
    ];
    const aMin1 = Math.min(a2[0][0], a2[1][0], a2[2][0]);
    const aMax1 = Math.max(a2[0][0], a2[1][0], a2[2][0]);
    const aMin2 = Math.min(a2[0][1], a2[1][1], a2[2][1]);
    const aMax2 = Math.max(a2[0][1], a2[1][1], a2[2][1]);

    for (let dd = -1; dd <= 1; dd++) {
      const list = buckets.get(keyOf(qx, qy, qz, qd + dd));
      if (!list) continue;
      for (const j of list) {
        if (j <= i) continue;
        const b = tris[j]!;
        const dotN = a.nx * b.nx + a.ny * b.ny + a.nz * b.nz;
        if (dotN < normalDotMin) continue;
        const planeDistM = Math.abs(a.nx * b.cx + a.ny * b.cy + a.nz * b.cz - a.d);
        if (planeDistM > distTol) continue;
        const b2: [Pt2, Pt2, Pt2] = [
          [b.v0[p1], b.v0[p2]],
          [b.v1[p1], b.v1[p2]],
          [b.v2[p1], b.v2[p2]],
        ];
        if (
          Math.max(b2[0][0], b2[1][0], b2[2][0]) <= aMin1 + 1e-6 ||
          Math.min(b2[0][0], b2[1][0], b2[2][0]) >= aMax1 - 1e-6 ||
          Math.max(b2[0][1], b2[1][1], b2[2][1]) <= aMin2 + 1e-6 ||
          Math.min(b2[0][1], b2[1][1], b2[2][1]) >= aMax2 - 1e-6
        ) {
          continue;
        }
        const area2D = triOverlap2D(a2, b2);
        const areaM2 = area2D / Math.max(0.1, scaleCos);
        if (areaM2 > minArea) {
          hitCount++;
          if (areaM2 > maxAreaM2) {
            maxAreaM2 = areaM2;
            worst = {
              areaM2,
              planeDistM,
              center: [a.cx, a.cy, a.cz],
              normal: [a.nx, a.ny, a.nz],
            };
          }
        }
      }
    }
  }

  return { hitCount, maxAreaM2, worst };
}
