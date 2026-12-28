import type * as THREE from "three";
import type { BatchedBoxOptions, GeometryBatcher } from "./geometryBatcher.js";
import { deterministicRand } from "./uvTools.js";

/** Hewn beam with continuous lengthwise grain. A positive mitre slope extends
 * the outer edge of each windlass segment to meet the next octant. */
export function hewnOak(batch: GeometryBatcher, wood: THREE.Material, o: BatchedBoxOptions, mitre = 0) {
  const horizontal = o.sx > o.sy;
  const angle = (o.rotZ ?? 0) - (horizontal ? Math.PI / 2 : 0);
  const cos = Math.cos(angle), sin = Math.sin(angle);
  const w = Math.min(o.sx, o.sy) / 2, h = Math.max(o.sx, o.sy) / 2, d = o.sz / 2;
  const seed = Math.round(o.cx * 3193 + o.cy * 1013 + angle * 443);
  const rand = (i: number) => deterministicRand(seed, i);
  const n = Math.max(2, Math.ceil(h * 9));
  const size = Math.min(0.012, w * 0.34, d * 0.68);
  const ring = (k: number) => {
    const bevel = (i: number) => size * (0.46 + rand(k * 8 + i) * 0.54);
    const section = [
      [-w, d - bevel(0)], [-w + bevel(1), d], [w - bevel(2), d], [w, d - bevel(3)],
      [w, -d + bevel(4)], [w - bevel(5), -d], [-w + bevel(6), -d], [-w, -d + bevel(7)],
    ] as const;
    return section.map(([x, z], i) => {
      const y = (2 * k / n - 1) * (h + x * mitre);
      const p = [o.cx + x * cos - y * sin, o.cy + x * sin + y * cos, o.cz + z] as const;
      const shade = (z < 0 ? 0.54 : i === 1 || i === 2 ? 0.89 : 1.12) * (0.86 + rand(104 + k * 8 + i) * 0.2);
      const tone = o.tone ?? [1, 1, 1];
      const c = [tone[0]! * shade, tone[1]! * shade, tone[2]! * shade] as const;
      return { p, c, x, y, z };
    });
  };
  let a = ring(0);
  const cap = (points: typeof a) => {
    const v = points.map(t => ({ ...t, uv: [t.x * 3, t.z * 3] as const }));
    for (let i = 2; i < v.length; i++) batch.addTriangle(wood, v[0]!, v[i - 1]!, v[i]!);
  };
  cap([...a].reverse());
  for (let k = 1; k <= n; k++) {
    const b = ring(k);
    for (let i = 0; i < 8; i++) {
      if (i === 5 && o.omitBack) continue;
      const j = (i + 1) % 8;
      const u = (v: typeof a[number]) => {
        const across = i === 3 ? -v.z : i === 7 ? v.z : v.x;
        return [rand(97) + across * 3.8, rand(98) + v.y * 1.95] as const;
      };
      const l = a[i]!, r = a[j]!, t = b[j]!, s = b[i]!;
      batch.addQuad(wood, l.p, r.p, t.p, s.p, u(l), u(r), u(t), u(s), l.c, r.c, t.c, s.c);
    }
    a = b;
  }
  cap(a);
}
