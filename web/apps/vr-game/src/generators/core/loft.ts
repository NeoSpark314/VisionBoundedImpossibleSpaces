import type * as THREE from "three";
import type { GeometryBatcher, RgbColor } from "./geometryBatcher.js";

export type Point3 = readonly [number, number, number];

export interface LoftOptions {
  readonly tone?: RgbColor;
  /** Texture repeats per metre across and along the sweep. Wood grain follows the sweep. */
  readonly uv: readonly [number, number];
  readonly uvPhase?: readonly [number, number];
  /** Brightness of the side that starts at section point `side`. Return 0 to leave a hidden side out. */
  readonly shade?: (side: number, ring: number) => number;
  /** Join the last ring to the first instead of capping both ends. */
  readonly closed?: boolean;
}

/**
 * Sweep a flat-shaded cross-section through `rings`. Sides face outward whichever
 * way round the section points run.
 */
export function loft(batch: GeometryBatcher, mat: THREE.Material, rings: readonly (readonly Point3[])[], o: LoftOptions) {
  const tone = o.tone ?? [1, 1, 1], [across, along] = o.uv, [pu, pv] = o.uvPhase ?? [0, 0];
  const color = (s: number): RgbColor => [tone[0] * s, tone[1] * s, tone[2] * s];
  const gap = (a: Point3, b: Point3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  const first = rings[0]!, count = first.length;
  const middle = (ring: readonly Point3[]) => [0, 1, 2].map(k => ring.reduce((sum, p) => sum + p[k]!, 0) / count);
  const from = middle(first), to = middle(rings[1]!), area = [0, 0, 0];
  for (let i = 0; i < count; i++) {
    const p = first[i]!.map((x, k) => x - from[k]!), q = first[(i + 1) % count]!.map((x, k) => x - from[k]!);
    for (let k = 0; k < 3; k++) area[k]! += p[(k + 1) % 3]! * q[(k + 2) % 3]! - p[(k + 2) % 3]! * q[(k + 1) % 3]!;
  }
  const flip = area.reduce((sum, n, k) => sum + n * (to[k]! - from[k]!), 0) < 0;
  const u = [pu];
  for (let i = 0; i < count; i++)
    u.push(u[i]! + Math.max(...rings.map(ring => gap(ring[i]!, ring[(i + 1) % count]!))) * across);
  let v = pv;
  for (let k = 0; k < rings.length - (o.closed ? 0 : 1); k++) {
    const a = rings[k]!, b = rings[(k + 1) % rings.length]!;
    const next = v + gap(a[0]!, b[0]!) * along;
    for (let i = 0; i < count; i++) {
      const j = (i + 1) % count, shade = o.shade?.(i, k) ?? 1;
      if (!shade) continue;
      const c = color(shade);
      const l = [a[i]!, b[i]!, u[i]!] as const, r = [a[j]!, b[j]!, u[i + 1]!] as const;
      const [p, q] = flip ? [r, l] : [l, r];
      batch.addQuad(mat, p[0], q[0], q[1], p[1], [p[2], v], [q[2], v], [q[2], next], [p[2], next], c, c, c, c);
    }
    v = next;
  }
  if (o.closed) return;
  const cap = (points: readonly Point3[], reverse: boolean) => {
    const [p, q] = [points[0]!, points[1]!], w = gap(p, q) || 1;
    const axis = [(q[0] - p[0]) / w, (q[1] - p[1]) / w, (q[2] - p[2]) / w] as const;
    const face = points.map(t => {
      const d = [t[0] - p[0], t[1] - p[1], t[2] - p[2]] as const;
      const s = d[0] * axis[0] + d[1] * axis[1] + d[2] * axis[2];
      return { p: t, c: color(0.8), uv: [pu + s * across, pv + Math.sqrt(Math.max(0, gap(t, p) ** 2 - s * s)) * across] as const };
    });
    batch.addPolygon(mat, reverse ? face.reverse() : face);
  };
  cap(first, !flip);
  cap(rings[rings.length - 1]!, flip);
}
