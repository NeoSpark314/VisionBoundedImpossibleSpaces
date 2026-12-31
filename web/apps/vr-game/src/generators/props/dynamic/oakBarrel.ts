import * as THREE from "three";
import type { MaterialLibrary } from "../../../graphics/materialLibrary.js";
import { GeometryBatcher } from "../../core/geometryBatcher.js";
import { loft, type Point3 } from "../../core/loft.js";
import type { PropGeneratorSpec } from "../../core/registry.js";
import type { PropBuildResult } from "../../core/types.js";
import { deterministicRand, disposeOwnedGeometries } from "../../core/uvTools.js";
import { AGED_OAK, boltHead, ironStrap, OAK_UV } from "../../core/workshop.js";

export interface OakBarrelSockets extends Record<string, unknown> {
  readonly centerOfMass: THREE.Object3D;
  /** Middle of the lid, inside the raised rim that keeps a lantern from sliding off. */
  readonly tabletop: THREE.Object3D;
}

const HEIGHT = 0.74, BELLY = 0.19, END = 0.155, LID_DROP = 0.022, STAVES = 12;
const radiusAt = (y: number) => BELLY - (BELLY - END) * (y / HEIGHT * 2 - 1) ** 2;

/** Thick waist-high cask. Its flat lid is a table for the lantern. */
export function buildOakBarrelProp(mats: MaterialLibrary, seed = 0): PropBuildResult<OakBarrelSockets> {
  const root = new THREE.Group();
  root.name = "prop_oak_barrel";
  const batch = new GeometryBatcher();
  const rand = (i: number) => deterministicRand(seed + 211, i);

  const step = 2 * Math.PI / STAVES, levels = 6;
  for (let i = 0; i < STAVES; i++) {
    const a = i * step, shade = 0.84 + rand(i) * 0.32, lift = (rand(20 + i) - 0.5) * 0.006;
    const at = (angle: number, r: number, y: number): Point3 => [Math.sin(a + angle) * r, y, Math.cos(a + angle) * r];
    loft(batch, mats.timberWood, Array.from({ length: levels + 1 }, (_, k) => {
      const y = k / levels * HEIGHT, r = radiusAt(y) + (rand(40 + i) - 0.5) * 0.003;
      const edge = step / 2 - 0.007, top = y + (k === levels ? lift : 0);
      return [at(edge, r - 0.03, top), at(-edge, r - 0.03, top), at(-edge, r - 0.007, top),
        at(-edge * 0.8, r, top), at(edge * 0.8, r, top), at(edge, r - 0.007, top)];
    }), {
      tone: [AGED_OAK[0] * shade, AGED_OAK[1] * shade, AGED_OAK[2] * shade], uv: OAK_UV, uvPhase: [rand(60 + i), rand(80 + i)],
      // Inside, gap, bevel, face, bevel, gap. Only the rim shows the inside.
      shade: (side, k) => side === 0 ? (k === levels - 1 ? 0.6 : 0) : side === 3 ? 1.12 : side === 1 || side === 5 ? 0.45 : 1.25,
    });
  }

  // Lid boards run front to back and end at the staves.
  const y = HEIGHT - LID_DROP, r = END - 0.02, boards = 5;
  for (let i = 0; i < boards; i++) {
    const x0 = -r + i / boards * 2 * r + 0.0015, x1 = -r + (i + 1) / boards * 2 * r - 0.0015;
    const arc = (sign: number, k: number) => {
      const x = x0 + (x1 - x0) * (sign > 0 ? k / 3 : 1 - k / 3);
      return [x, sign * Math.sqrt(Math.max(0, r * r - x * x))] as const;
    };
    const shade = 0.86 + rand(100 + i) * 0.34, drop = rand(110 + i) * 0.002;
    const points = [0, 1, 2, 3].map(k => arc(1, k)).concat([0, 1, 2, 3].map(k => arc(-1, k)));
    batch.addPolygon(mats.timberWood, points.map(([x, z]) => {
      const ao = Math.hypot(x, z) > r * 0.97 ? 0.62 : 1.05;
      return { p: [x, y - drop, z] as const, uv: [x * OAK_UV[0] + rand(120 + i), z * OAK_UV[1] + rand(130 + i)] as const,
        c: [shade * ao, shade * ao * 0.97, shade * ao * 0.92] as const };
    }));
  }
  const dark = new THREE.CircleGeometry(r + 0.012, 24).rotateX(-Math.PI / 2).translate(0, y - 0.004, 0);
  batch.addBufferGeometry(mats.timberWood, dark, { tone: [0.12, 0.11, 0.1] });

  for (const [level, width] of [[0.06, 0.044], [0.25, 0.034], [0.75, 0.034], [0.94, 0.044]] as const) {
    const h = level * HEIGHT, segments = STAVES * 2;
    const slope = (radiusAt(h + 0.01) - radiusAt(h - 0.01)) / 0.02;
    const path = Array.from({ length: segments }, (_, i) => {
      const a = (i + 0.5) / segments * 2 * Math.PI, s = Math.sin(a), c = Math.cos(a), hoop = radiusAt(h) + 0.001;
      return { p: [s * hoop, h, c * hoop], n: [s, -slope, c] } as const;
    });
    ironStrap(batch, mats, path, [0, 1, 0], width, 0.007, true);
    const a = 0.4 + level * 2.1;
    for (const d of [-0.055, 0.055]) {
      const s = Math.sin(a + d), c = Math.cos(a + d), out = radiusAt(h) + 0.006;
      boltHead(batch, mats, [s * out, h, c * out], [s, -slope, c], 0.017);
    }
  }
  const stats = batch.flushToGroup(root);

  const centerOfMass = new THREE.Object3D(), tabletop = new THREE.Object3D();
  centerOfMass.name = "socket_centerOfMass";
  centerOfMass.position.y = y / 2;
  tabletop.name = "socket_tabletop";
  tabletop.position.y = y;
  root.add(centerOfMass, tabletop);
  return {
    root, sockets: { centerOfMass, tabletop }, stats, bounds: new THREE.Box3().setFromObject(root),
    colliderHint: { kind: "cylinder", center: [0, y / 2, 0], radius: BELLY, halfHeight: y / 2,
      rim: { height: LID_DROP, thickness: BELLY - END + 0.03 } },
    dispose: () => disposeOwnedGeometries(root),
  };
}

export const oakBarrelPropSpec: PropGeneratorSpec<OakBarrelSockets> = {
  id: "oak_barrel", label: "Thick oak barrel", category: "dynamic", artStatus: "polished",
  requiredSockets: ["centerOfMass", "tabletop"], build: (mats, _, seed) => buildOakBarrelProp(mats, seed),
};
