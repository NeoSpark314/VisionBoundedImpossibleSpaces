import * as THREE from "three";
import type { MaterialLibrary } from "../../../graphics/materialLibrary.js";
import { GeometryBatcher } from "../../core/geometryBatcher.js";
import { turn } from "../../core/propProfiles.js";
import type { PropGeneratorSpec } from "../../core/registry.js";
import type { PropBuildResult } from "../../core/types.js";
import { disposeOwnedGeometries } from "../../core/uvTools.js";

export interface ChamberBrazierSockets extends Record<string, unknown> {
  /** Center of the ember bowl. The coals cast no light. */
  readonly emberBed: THREE.Object3D;
}

/** Open iron basket on a three-footed frame. The coals cast no light into the room. */
export function buildChamberBrazierProp(mats: MaterialLibrary): PropBuildResult<ChamberBrazierSockets> {
  const root = new THREE.Group();
  root.name = "prop_chamber_brazier";
  const batch = new GeometryBatcher();
  const iron = [0.18, 0.145, 0.12] as const;
  const bronze = [0.54, 0.28, 0.095] as const;
  function forge(geo: THREE.BufferGeometry, tone: readonly [number, number, number] = iron): void {
    batch.addBufferGeometry(mats.collectibleMetal, geo.scale(0.001, 0.001, 0.001), { tone });
  }

  for (let i = 0; i < 3; i++) {
    const angle = i * Math.PI * 2 / 3;
    const leg = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 18, 174), new THREE.Vector3(0, 60, 147),
      new THREE.Vector3(0, 258, 85), new THREE.Vector3(0, 394, 93),
      new THREE.Vector3(0, 473, 138),
    ]);
    forge(new THREE.TubeGeometry(leg, 9, 17, 6).rotateY(angle));
    forge(turn([
      [0, 0, 0.6], [30, 0, 0.7], [32, 9, 1], [23, 24, 0.94], [14, 33, 0.6], [0, 33, 0.5],
    ], 7, true).translate(0, 0, 174).rotateY(angle));
    for (const sign of [-1, 1]) {
      const talon = new THREE.ConeGeometry(13, 43, 5);
      forge(talon.rotateX(2.22).translate(12 * sign, 14, 193).rotateY(angle), bronze);
    }
    forge(new THREE.IcosahedronGeometry(25).translate(0, 270, 87).rotateY(angle), bronze);
  }
  forge(new THREE.TorusGeometry(85, 10, 5, 12).rotateX(Math.PI / 2).translate(0, 270, 0));

  // Dish and upper hoop are separate so the glowing bed shows between the ribs.
  forge(turn([
    [0, 425, 0.5], [62, 425, 0.72], [122, 449, 0.82], [153, 483, 1],
    [156, 498, 0.85], [145, 501, 0.61], [126, 470, 0.48], [0, 470, 0.4],
  ], 12, true));
  forge(turn([
    [186, 578, 0.63], [205, 578, 0.8], [211, 585, 1], [211, 607, 0.87],
    [205, 613, 1], [192, 613, 1], [186, 606, 0.72], [186, 578, 0.63],
  ], 12, true));
  for (let i = 0; i < 12; i++) {
    const angle = i * Math.PI / 6;
    const rib = new THREE.CylinderGeometry(13, 16, 136, 6);
    forge(rib.scale(1.25, 1, 0.82).rotateX(0.42).translate(0, 535, 174).rotateY(angle));
    forge(new THREE.OctahedronGeometry(12).translate(0, 596, 208).rotateY(angle), bronze);
  }

  const bed = turn([
    [0, 468, [0.08, 0.003, 0]], [125, 469, [0.24, 0.007, 0]],
    [144, 508, [0.32, 0.025, 0.002]], [170, 567, [0.65, 0.055, 0.002]],
    [169, 585, [0.68, 0.04, 0]], [97, 608, [2.4, 0.33, 0.008]], [0, 615, [3, 0.66, 0.04]],
  ], 12, true);
  const bedPos = bed.getAttribute("position");
  const bedTint = bed.getAttribute("color");
  for (let i = 0; i < bedPos.count; i++) {
    const angle = Math.atan2(bedPos.getX(i), bedPos.getZ(i));
    const intensity = 0.55 + 0.45 * Math.sin(5 * angle + bedPos.getY(i) * 0.042);
    bedTint.setXYZ(i, bedTint.getX(i) * intensity, bedTint.getY(i) * intensity, bedTint.getZ(i));
  }
  batch.addBufferGeometry(mats.embers, bed.scale(0.001, 0.001, 0.001));

  // A golden-angle spiral avoids radial rows of identical coals. Cooler crusts
  // shade into hot undersides, leaving narrow seams of orange between chunks.
  for (let i = 0; i < 26; i++) {
    const angle = i * 2.399963;
    const radius = 150 * Math.sqrt(i / 25);
    const coal = new THREE.IcosahedronGeometry(1);
    const vertices = coal.getAttribute("position");
    const colors: number[] = [];
    for (let j = 0; j < vertices.count; j++) {
      const heat = Math.max(0, 0.36 - vertices.getY(j)) * (0.7 + 0.13 * (i % 5));
      colors.push(0.026 + heat, 0.016 + heat * heat * 0.12, 0.012);
    }
    coal.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    coal.scale(41 + i % 4 * 3, 24 + i % 3 * 4, 36).rotateY(angle * 3);
    coal.translate(0, 618 - radius * radius * 0.0013, radius).rotateY(angle);
    batch.addBufferGeometry(mats.embers, coal.scale(0.001, 0.001, 0.001));
  }
  // Crusted chunks break up the glow between successive cage ribs.
  for (let i = 0; i < 12; i++) {
    const chunk = new THREE.OctahedronGeometry(1).scale(44, 49, 21)
      .rotateZ(i * 1.3).translate(0, 539 + 10 * Math.cos(i * 4), 153)
      .rotateY((i + 0.5) * Math.PI / 6);
    batch.addBufferGeometry(mats.embers, chunk.scale(0.001, 0.001, 0.001), { tone: [0.047, 0.017, 0.012] });
  }
  const emberBed = new THREE.Object3D();
  emberBed.name = "socket_emberBed";
  emberBed.position.set(0, 0.62, 0);
  root.add(emberBed);
  const stats = batch.flushToGroup(root);
  return {
    root,
    sockets: { emberBed },
    bounds: new THREE.Box3().setFromObject(root),
    colliderHint: { kind: "cylinder", center: [0, 0.32, 0], radius: 0.22, halfHeight: 0.32 },
    stats,
    dispose: () => disposeOwnedGeometries(root),
  };
}

export const chamberBrazierPropSpec: PropGeneratorSpec<ChamberBrazierSockets> = {
  id: "chamber_brazier",
  label: "Wrought-Iron Chamber Brazier",
  category: "decor",
  artStatus: "polished",
  requiredSockets: ["emberBed"],
  build: (mats) => buildChamberBrazierProp(mats),
};
