import * as THREE from "three";
import { GeometryBatcher, type RgbColor } from "../../core/geometryBatcher.js";
import { deterministicRand } from "../../core/uvTools.js";

type Point = readonly [number, number, number];
export const PANEL_CLIP = 0.016;

/** A single batch of chipped stone around a z=0 slate. The back is solid from either side. */
export function buildMenuFrame(width: number, height: number, slate: boolean, material: THREE.Material) {
  const batch = new GeometryBatcher();
  const rim = slate ? 0.006 : 0.022;
  const depth = slate ? 0.012 : 0.03;
  const x = width / 2, y = height / 2, c = PANEL_CLIP;
  const corners = [
    [-x+c,-y], [x-c,-y], [x,-y+c], [x,y-c],
    [x-c,y], [-x+c,y], [-x,y-c], [-x,-y+c],
  ] as const;
  const sections: Point[][] = [];
  for (const [i, [ax, ay]] of corners.entries()) {
    const [bx, by] = corners[(i+1) % corners.length]!;
    const steps = slate ? 1 : Math.ceil(Math.hypot(bx-ax, by-ay) / 0.023);
    for (let j = 0; j < steps; j++) {
      const t = j / steps;
      const chip = deterministicRand(187, sections.length);
      // Expand the clipped corners along the bisectors of adjoining edges.
      const point = (offset: number, z: number): Point => {
        const expand = (a: number, b: number, limit: number) =>
          a + (b-a)*t + offset * THREE.MathUtils.lerp(
            Math.sign(a) * (Math.abs(a) === limit ? 1 : 0.414),
            Math.sign(b) * (Math.abs(b) === limit ? 1 : 0.414), t);
        return [expand(ax,bx,x), expand(ay,by,y), z];
      };
      const wear = slate ? 0 : chip ** 4;
      sections.push([
        point(rim * 0.8, -depth), point(rim * (1 - 0.12*wear), -0.003),
        point(rim * (0.76 - 0.27*wear), rim * (0.36 - 0.1*wear)),
        point(rim * (0.18 + 0.18*wear), rim * 0.32), point(-0.002, -0.001),
      ]);
    }
  }

  const uv = ([u,v,z]: Point) => [u*3 + z, v*3 + z] as const;
  const quad = (a: Point, b: Point, d: Point, e: Point, shade: number) => {
    const color: RgbColor = slate ? [shade*0.23,shade*0.23,shade*0.22] : [shade,shade*0.88,shade*0.74];
    batch.addQuad(material,a,b,d,e,uv(a),uv(b),uv(d),uv(e),color,color,color,color);
  };
  sections.forEach((a,i) => {
    const b = sections[(i+1)%sections.length]!;
    const dx = b[0]![0]-a[0]![0], dy = b[0]![1]-a[0]![1];
    const light = (-dx-0.4*dy) / Math.hypot(dx,dy);
    const tone = slate ? 1 : 0.78 + deterministicRand(92,i)*0.4;
    [0.09+0.055*light, 0.26+0.17*light, 0.32, 0.14-0.1*light].forEach((value,k) =>
      quad(a[k]!,b[k]!,b[k+1]!,a[k+1]!,value*tone));
    const rear: Point = [0,0,-depth], face: Point = [0,0,-0.001];
    quad(b[0]!,a[0]!,rear,rear,0.07);
    quad(a[4]!,b[4]!,face,face,0.015);
  });
  const group = new THREE.Group();
  batch.flushToGroup(group);
  return group;
}
