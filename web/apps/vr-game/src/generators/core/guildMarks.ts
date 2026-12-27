import * as THREE from "three";
import type { MaterialLibrary } from "../../graphics/materialLibrary.js";
import { DELVER_LORE_PLATES, LORE_COLUMNS, LORE_HEIGHT, LORE_ROWS, LORE_WIDTH } from "./delverLore.js";
import type { GeometryBatcher, RgbColor } from "./geometryBatcher.js";

const bronze = [0.46, 0.235, 0.078] as const;
const brass = [0.91, 0.54, 0.17] as const;
const patina = [0.075, 0.109, 0.091] as const;

// Work in millimetres on the XY plane, with relief facing the viewer (+Z).
function octagon(x: number, y: number, cut: number): THREE.Shape {
  return new THREE.Shape([
    new THREE.Vector2(-x + cut, -y), new THREE.Vector2(x - cut, -y),
    new THREE.Vector2(x, -y + cut), new THREE.Vector2(x, y - cut),
    new THREE.Vector2(x - cut, y), new THREE.Vector2(-x + cut, y),
    new THREE.Vector2(-x, y - cut), new THREE.Vector2(-x, -y + cut),
  ]);
}

function relief(shape: THREE.Shape, back: number, front: number, bevel: number): THREE.BufferGeometry {
  return new THREE.ExtrudeGeometry(shape, {
    depth: front - back - 2 * bevel, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1,
  }).translate(0, 0, back + bevel);
}

/** Centered at the mounting surface. A shallow version fits a guild frieze without
 * shrinking the type relative to the frame or exceeding the walkway clearance. */
export function emitLorePlate(
  batch: GeometryBatcher, mats: MaterialLibrary, index: number, scale = 1, depthScale = 1
): void {
  const size = scale * 0.001;
  const depth = depthScale * 0.001;
  function metal(geo: THREE.BufferGeometry, tone: RgbColor): void {
    batch.addBufferGeometry(mats.collectibleMetal, geo.scale(size, size, depth), { tone });
  }
  batch.addBeveledStone(mats.trimStone, {
    x0: -158 * size, x1: 158 * size, y0: -113 * size, y1: 113 * size,
    zBase: 0, depth: 14 * depth, bevel: 7 * size, uvPhaseX: 0, uvPhaseY: 0,
    aoBase: 0.51, aoFace: 0.82,
  });

  metal(relief(octagon(144, 99, 22), 12, 22, 3), patina);
  const frame = octagon(139, 94, 21);
  frame.holes.push(octagon(114, 60, 5));
  metal(relief(frame, 19, 30, 3), bronze);
  const lip = octagon(118, 64, 7);
  lip.holes.push(octagon(111, 57, 4));
  metal(relief(lip, 26, 31, 1.5), brass);

  for (const sign of [-1, 1]) {
    for (const side of [-1, 1]) {
      const x = sign * 122, y = side * 76;
      metal(new THREE.CylinderGeometry(11, 12, 3, 8).rotateX(Math.PI / 2).translate(x, y, 30), patina);
      metal(new THREE.IcosahedronGeometry(8).scale(1, 1, 0.63).translate(x, y, 31), brass);
    }
    const y = sign * 79;
    for (const side of [-1, 1]) {
      metal(new THREE.OctahedronGeometry(1).scale(42, 2.8, 2).translate(62 * side, y, 30), brass);
      metal(new THREE.OctahedronGeometry(1).scale(4, 4, 2).translate(15 * side, y, 30), brass);
    }
    metal(new THREE.OctahedronGeometry(1).scale(10, 9, 4).translate(0, y, 30), brass);
  }

  // Canvas rows run down from the top. Inset the UVs by two pixels to keep
  // adjacent inscriptions out of the texture filter at oblique viewing angles.
  const entry = Math.abs(Math.trunc(index)) % DELVER_LORE_PLATES.length;
  const u = entry % LORE_COLUMNS;
  const v = LORE_ROWS - 1 - Math.floor(entry / LORE_COLUMNS);
  const u0 = (u + 2 / LORE_WIDTH) / LORE_COLUMNS, u1 = (u + 1 - 2 / LORE_WIDTH) / LORE_COLUMNS;
  const v0 = (v + 2 / LORE_HEIGHT) / LORE_ROWS, v1 = (v + 1 - 2 / LORE_HEIGHT) / LORE_ROWS;
  const x = 111 * size, y = 57 * size, z = 27.5 * depth;
  batch.addQuad(mats.getLorePlateMaterial(), [-x, -y, z], [x, -y, z], [x, y, z], [-x, y, z],
    [u0, v0], [u1, v0], [u1, v1], [u0, v1]);
}

/** A single forged V with a deep central notch. Its tip points along local +X. */
export function emitCompass(
  batch: GeometryBatcher, mats: MaterialLibrary, transform: THREE.Matrix4
): void {
  function metal(geometry: THREE.BufferGeometry, tone: RgbColor): void {
    batch.addBufferGeometry(mats.collectibleMetal, geometry, { matrix: transform, tone });
  }
  metal(relief(octagon(72, 37, 19), 10, 17, 2), patina);
  const bezel = octagon(69, 34, 18);
  bezel.holes.push(octagon(64, 29, 16));
  metal(relief(bezel, 15, 20, 1.5), bronze);
  // Two peaked arms meet on the centerline. The ridge catches a grazing
  // light from either side while the open notch stays dark.
  const tip = [33, 0, 17] as const;
  const notch = [0, 0, 17] as const;
  const ridge = [15, 0, 25] as const;
  for (const sign of [-1, 1]) {
    const wing = [-27, sign * 25, 17] as const;
    const crest = [-17, sign * 19, 21] as const;
    const triangles = [
      [tip, wing, crest], [tip, crest, ridge],
      [ridge, crest, notch], [notch, crest, wing],
    ];
    const faces = new THREE.BufferGeometry();
    faces.setAttribute("position", new THREE.Float32BufferAttribute(
      triangles.flatMap(tri => (sign > 0 ? tri : tri.reverse()).flat()), 3
    ));
    metal(faces, brass);
  }
  for (const sign of [-1, 1]) {
    metal(new THREE.OctahedronGeometry(1).scale(9, 6, 5).translate(sign * 48, 0, 17), brass);
  }
  for (let i = 0; i < 4; i++) {
    const point = new THREE.OctahedronGeometry(1).scale(7, 3.8, 4);
    metal(point.translate(6, 0, 0).rotateZ(i * Math.PI / 2).translate(-22, 0, 17), bronze);
  }
}
