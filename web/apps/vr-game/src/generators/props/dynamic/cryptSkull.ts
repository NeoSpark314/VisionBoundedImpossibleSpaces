import * as THREE from "three";
import type { MaterialLibrary } from "../../../graphics/materialLibrary.js";
import { GeometryBatcher } from "../../core/geometryBatcher.js";
import type { PropGeneratorSpec } from "../../core/registry.js";
import type { PropBuildResult } from "../../core/types.js";
import { disposeOwnedGeometries } from "../../core/uvTools.js";

export interface CryptSkullSockets extends Record<string, unknown> {
  readonly centerOfMass: THREE.Object3D;
}

/** Palm-sized weathered skull. The face looks along +Z. Dimensions below are mm. */
export function buildCryptSkullProp(mats: MaterialLibrary): PropBuildResult<CryptSkullSockets> {
  const root = new THREE.Group();
  root.name = "prop_crypt_skull";
  const batch = new GeometryBatcher();
  function bone(geo: THREE.BufferGeometry, ao = 1): void {
    batch.addBufferGeometry(mats.agedBone, geo.scale(.001, .001, .001), { ao });
  }

  // The vault recedes below the brow to leave room for the orbital cavities.
  const dome = new THREE.SphereGeometry(1, 16, 11);
  const pos = dome.getAttribute("position");
  const shade: number[] = [];
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const forehead = THREE.MathUtils.smoothstep(y, -.12, .48);
    const depth = z > 0 ? 49 + 21 * forehead : 72;
    pos.setXYZ(i, x * (64 + 4 * y), 96 + 64 * y, -10 + z * depth);
    const ao = .62 + .35 * THREE.MathUtils.smoothstep(y, -.87, .3);
    shade.push(ao, ao, ao * .95);
  }
  dome.computeVertexNormals();
  dome.setAttribute("color", new THREE.Float32BufferAttribute(shade, 3));
  bone(dome);

  const outline = [
    [-33,22], [-36,43], [-53,49], [-58,64], [-53,81], [-54,96],
    [-39,108], [-18,111], [0,107], [18,111], [39,108], [54,96],
    [53,81], [58,64], [53,49], [36,43], [33,22], [15,18], [-15,18],
  ] as const;
  const face = new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y)));
  const orbit = [[9,80], [13,90], [26,96], [39,95], [46,90], [49,81], [46,69],
    [36,60], [22,59], [14,64], [10,72]] as const;
  for (const sign of [-1, 1]) {
    face.holes.push(new THREE.Path(orbit.map(([x, y]) => new THREE.Vector2(sign * x, y))));
  }
  const nose = [[0,65], [6,56], [12,39], [7,35], [0,38], [-7,35], [-12,39], [-6,56]] as const;
  face.holes.push(new THREE.Path(nose.map(([x, y]) => new THREE.Vector2(x, y))));

  // Wrap the orbital plate around the temples. The bevel runs all the way
  // around each opening, with a continuous dark falloff into the bone.
  const mask = new THREE.ExtrudeGeometry(face, {
    depth: 26, bevelThickness: 5, bevelSize: 2.5, bevelSegments: 1,
  });
  const vertices = mask.getAttribute("position");
  const colors: number[] = [];
  const faceFront: number[] = [];
  for (let i = 0; i < vertices.count; i++) {
    const x = vertices.getX(i), y = vertices.getY(i), z = vertices.getZ(i);
    if (mask.getAttribute("normal").getZ(i) > .999) faceFront.push(i);
    const depth = 39 + z - x * x * .0065 - Math.max(0, y - 93) * .53;
    vertices.setZ(i, depth);
    const ao = .08 + .89 * THREE.MathUtils.smoothstep(z, 21, 31);
    colors.push(ao, ao, ao * .96);
  }
  mask.computeVertexNormals();
  // Match the front normals to the curved surface rather than the long
  // triangles spanning the gaps between openings. Keep bevel edges crisp.
  const normals = mask.getAttribute("normal");
  const n = new THREE.Vector3();
  for (const i of faceFront) {
    n.set(vertices.getX(i) * .013, vertices.getY(i) > 93 ? .53 : 0, 1).normalize();
    normals.setXYZ(i, n.x, n.y, n.z);
  }
  mask.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  bone(mask);

  // Back each opening with its own inset floor. Extend the edge slightly
  // into the wall so an oblique view cannot see daylight through a seam.
  for (const hole of face.holes) {
    const path = hole.getPoints();
    const center = new THREE.Box2().setFromPoints(path).getCenter(new THREE.Vector2());
    const floor = new THREE.ShapeGeometry(new THREE.Shape(path));
    const points = floor.getAttribute("position");
    for (let i = 0; i < points.count; i++) {
      const x = center.x + 1.12 * (points.getX(i) - center.x);
      const y = center.y + 1.12 * (points.getY(i) - center.y);
      points.setXYZ(i, x, y, 52 - .0065 * x * x);
    }
    floor.computeVertexNormals();
    batch.addBufferGeometry(mats.pitDarkStone, floor.scale(.001, .001, .001), { ao: .45 });
  }
  for (const sign of [-1, 1]) {
    const brow = new THREE.IcosahedronGeometry(1, 1).scale(26, 7, 10);
    bone(brow.rotateZ(sign * .05).rotateY(sign * .34).translate(sign * 25, 100, 57), .94);
    const cheek = new THREE.IcosahedronGeometry(1, 1).scale(15, 11, 12);
    bone(cheek.rotateY(sign * .52).translate(sign * 45, 54, 46), .91);
    const arch = new THREE.CatmullRomCurve3([
      new THREE.Vector3(sign * 34, 54, 53), new THREE.Vector3(sign * 56, 55, 37),
      new THREE.Vector3(sign * 61, 58, 12), new THREE.Vector3(sign * 52, 65, -12),
    ]);
    bone(new THREE.TubeGeometry(arch, 6, 8, 6), .82);

    // Separate crowns follow the jaw arc. Narrow gaps and one broken incisor
    // keep the teeth legible without painting lines on the surface.
    for (let i = 0; i < 4; i++) {
      const height = sign === 1 && i === 1 ? 12 : 20 - i;
      const x = sign * (4.6 + i * 9.1);
      const crown = new THREE.CylinderGeometry(5.2, 4.6, height, 6).scale(1, 1, 1.18);
      crown.rotateY(Math.PI / 6).rotateX(-.22);
      bone(crown.translate(x, 23 - height / 2, 58 - .009 * x * x), .84);
    }
  }

  const stats = batch.flushToGroup(root);
  const centerOfMass = new THREE.Object3D();
  centerOfMass.name = "socket_centerOfMass";
  centerOfMass.position.set(0, 0.078, 0.005);
  root.add(centerOfMass);
  return {
    root,
    sockets: { centerOfMass },
    bounds: new THREE.Box3().setFromObject(root),
    colliderHint: { kind: "sphere", center: [0, 0.08, 0.005], radius: 0.082 },
    stats,
    dispose: () => disposeOwnedGeometries(root),
  };
}

export const cryptSkullPropSpec: PropGeneratorSpec<CryptSkullSockets> = {
  id: "crypt_skull",
  label: "Weathered Crypt Skull",
  category: "dynamic",
  artStatus: "polished",
  requiredSockets: ["centerOfMass"],
  build: (mats) => buildCryptSkullProp(mats),
};
