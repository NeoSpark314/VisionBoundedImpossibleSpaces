import * as THREE from "three";
import type { MaterialLibrary } from "../../../graphics/materialLibrary.js";
import { GeometryBatcher } from "../../core/geometryBatcher.js";
import type { PropGeneratorSpec } from "../../core/registry.js";
import type { PropBuildResult } from "../../core/types.js";
import { disposeOwnedGeometries } from "../../core/uvTools.js";

export interface ClayVaseSockets extends Record<string, unknown> {
  readonly centerOfMass: THREE.Object3D;
}

// Radius, height (mm), and baked shading. Follow the outside up over the
// rolled lip, then return down the interior to the raised floor.
type Row = readonly [radius: number, height: number, shade: number, slip?: boolean];
const profiles: readonly (readonly Row[])[] = [
  [
    [0,0,.5], [44,0,.6], [50,4,.9], [50,10,1], [43,15,.64],
    [54,32,.8], [75,85,.93], [82,128,1], [80,158,1], [76,173,.76],
    [78,177,1], [75,181,.74], [72,190,.93], [57,209,1], [38,222,.78],
    [36,235,.82], [39,263,.87], [49,266,.66], [53,271,1], [51,278,1],
    [45,280,1], [34,278,.92], [31,271,.66], [28,232,.44], [31,217,.4],
    [62,188,.42], [72,152,.48], [73,126,.46], [66,86,.39], [37,14,.32], [0,14,.32],
  ],
  [
    [0,0,.45], [59,0,.65], [64,5,1], [63,12,.93], [58,15,.62],
    [83,38,.85], [99,73,1], [102,104,1], [99,127,.85], [101,131,1],
    [99,135,.57], [96,140,.86], [98,144,1], [95,148,.65], [85,159,.98],
    [55,175,.83], [51,185,.72], [56,194,.63], [67,196,.92], [69,202,1],
    [64,208,1], [52,208,.91], [46,202,.68], [42,184,.48], [46,168,.38],
    [80,151,.37], [90,127,.43], [93,100,.46], [90,76,.4], [50,14,.32], [0,14,.32],
  ],
  [
    [0,0,.55], [61,0,.7], [67,6,1], [67,13,.83], [64,16,.68],
    [82,49,.9], [90,113,1], [88,159,1], [84,178,.76], [86,182,1],
    [83,186,.81], [77,196,1], [61,212,.82], [59,222,.68], [70,226,.9],
    [73,232,1], [69,240,1], [58,240,.94], [52,235,.73], [50,219,.54],
    [53,207,.45], [73,183,.42], [79,157,.47], [81,111,.45], [73,52,.41],
    [55,14,.35], [0,14,.35],
  ],
];
const tones = [[.66,.215,.082], [.13,.078,.054], [.76,.425,.21]] as const;
const shardCount = 5;
const segments = 20;

function pottery(mats: MaterialLibrary, seed: number, piece?: number, urn?: UrnShape): PropBuildResult<ClayVaseSockets> {
  const variant = urn ? 0 : Math.abs(Math.trunc(seed)) % profiles.length;
  const rows: readonly Row[] = urn
    ? urnProfile(urn.jade).map(([r,t,ao,slip]) => [urn.radius*r*1000, urn.height*t*1000, ao, slip])
    : profiles[variant]!;
  const tone = urn ? undefined : tones[variant]!;
  const material = urn || variant === 1 ? mats.glazedClay : mats.firedClay;
  const batch = new GeometryBatcher();
  const arc = 2 * Math.PI / shardCount;
  const start = piece === undefined ? -arc / 2 : (piece - 0.5) * arc;
  const span = piece === undefined ? 2 * Math.PI : arc;
  const profile = rows.map(([r, y]) => new THREE.Vector2(r, y));
  const body = new THREE.LatheGeometry(profile, piece === undefined ? segments : segments / shardCount, start, span);

  // Offset each course equally on both sides of a break. Adjacent shards
  // therefore meet on the same zigzag even when generated independently.
  function point(r: number, y: number, angle: number): THREE.Vector3 {
    const turn = urn ? angle : angle + 0.076 * Math.sin(y * 0.057) + 0.036 * Math.sin(y * 0.13);
    const chip = variant === 2 && y > 222 && Math.cos(angle) > 0.999 ? (y - 222) * 0.74 : 0;
    return new THREE.Vector3(Math.sin(turn) * r, y - chip, Math.cos(turn) * r);
  }
  const pos = body.getAttribute("position");
  const colors: number[] = [];
  for (let i = 0; i < pos.count; i++) {
    const [r, y, ao, slip] = rows[i % rows.length]!;
    const angle = start + Math.floor(i / rows.length) * 2 * Math.PI / segments;
    const v = point(r, y, angle);
    pos.setXYZ(i, v.x, v.y, v.z);
    if (urn) {
      glaze(colors, urn.jade, angle, y / (1000 * urn.height), ao, slip);
    } else {
      const shade = ao * (0.97 + 0.03 * Math.cos(angle * 3 + y / 80));
      colors.push(shade, shade, shade);
    }
  }
  body.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  batch.addBufferGeometry(material, body.scale(.001, .001, .001), { tone });

  if (piece !== undefined) {
    // Cap the exposed clay cross-sections with a lighter, unglazed fracture.
    const faces = THREE.ShapeUtils.triangulateShape(profile, []);
    for (const side of [0, 1]) {
      const cut: number[] = [];
      for (const face of faces) {
        for (const index of side ? face : face.slice().reverse()) {
          const [r, y] = rows[index]!;
          cut.push(...point(r, y, start + side * arc).toArray());
        }
      }
      const cap = new THREE.BufferGeometry();
      cap.setAttribute("position", new THREE.Float32BufferAttribute(cut, 3));
      batch.addBufferGeometry(mats.firedClay, cap.scale(.001, .001, .001), { tone: [.79,.43,.22] });
    }
  }

  if (!urn && variant !== 2) {
    for (const sign of [-1, 1]) {
      if (piece !== undefined && piece !== (sign > 0 ? 1 : 4)) continue;
      const path: [number, number][] = variant === 0
        ? [[35,253], [64,262], [86,247], [88,213], [73,181]]
        : [[51,187], [76,194], [97,181], [96,163], [85,153]];
      const curve = new THREE.CatmullRomCurve3(path.map(([x, y]) => new THREE.Vector3(sign * x, y, 0)));
      const handle = new THREE.TubeGeometry(curve, 12, 9, 8);
      batch.addBufferGeometry(material, handle.scale(.001, .001, .001), { tone, ao: .93 });
    }
  }

  if (!urn && variant === 2 && (piece === undefined || piece === 0)) {
    // Hairline fracture running down from the chipped lip along the front course.
    const crack = rows.slice(6, 18).map(([r, y]) => point(r + .3, y, 0));
    for (let i = 1; i < crack.length; i++) {
      const segment = new THREE.LineCurve3(crack[i - 1]!, crack[i]!);
      const groove = new THREE.TubeGeometry(segment, 1, i === 1 ? .65 : 1.05, 5);
      batch.addBufferGeometry(material, groove.scale(.001, .001, .001), { tone, ao: .12 });
    }
  }

  const root = new THREE.Group();
  root.name = piece === undefined ? "prop_clay_vase" : `prop_clay_shard_${piece}`;
  const stats = batch.flushToGroup(root);
  const bounds = new THREE.Box3().setFromObject(root);
  const centerOfMass = new THREE.Object3D();
  centerOfMass.name = "socket_centerOfMass";
  bounds.getCenter(centerOfMass.position);
  root.add(centerOfMass);
  const half = bounds.getSize(new THREE.Vector3()).multiplyScalar(.5);
  const center = centerOfMass.position.toArray();
  return {
    root, sockets: { centerOfMass }, bounds, stats,
    colliderHint: piece === undefined
      ? { kind: "cylinder", center, radius: half.z, halfHeight: half.y }
      : { kind: "box", center, halfExtents: half.toArray() },
    dispose: () => disposeOwnedGeometries(root),
  };
}

export interface UrnShape { height: number; radius: number; jade: boolean }

// Normalized courses shared by shelf models and their fragments.
function urnProfile(jade: boolean): readonly Row[] {
  const belly = jade ? .42 : .63;
  return [[0,0,.32], [.56,0,.52], [.59,.055,1], [.49,.085,.38],
    [.92,belly-.14,.8], [.99,belly-.04,.26], [1,belly-.025,.78,true], [1,belly+.015,1,true],
    [.99,belly+.03,.28], [.86,belly+.11,1.12], [jade ? .32 : .43,.82,.62],
    [.46,.9,.36], [.59,.925,.9], [.55,.965,1.12,true],
    // End horizontally so every copy of the lid center has an upward normal.
    [.42,1,.92,true], [0,1,.92,true]];
}

// Vary the glaze in vessel coordinates so adjoining shards agree along a break.
function glaze(colors: number[], jade: boolean, angle: number, t: number, ao: number, slip = false) {
  // The axis has no unique angle. Keep the flat lid a single glaze color.
  const shade = t >= .999 ? ao : ao * (1 + .07 * Math.cos(3 * angle + t * 6));
  if (slip) colors.push(.94*shade, .57*shade, .23*shade);
  else if (jade) colors.push(.038*shade, .31*shade, .29*shade);
  else colors.push(.49*shade, .108*shade, .052*shade);
}

export function emitUrn(batch: GeometryBatcher, m: MaterialLibrary, x: number, y: number, z: number,
                        { height: h, radius, jade }: UrnShape) {
  const profile = urnProfile(jade);
  const segments = h > 0.2 ? 10 : 8;
  const jar = new THREE.LatheGeometry(profile.map(([r, t]) => new THREE.Vector2(radius * r, h * t)), segments);

  const colors: number[] = [];
  for (let i = 0; i <= segments; i++) {
    const angle = i * 2 * Math.PI / segments;
    for (const [, t, ao, slip] of profile) glaze(colors, jade, angle, t, ao, slip);
  }
  jar.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  batch.addBufferGeometry(m.glazedClay, jar.translate(x, y, z));
}

export function buildUrn(mats: MaterialLibrary, shape: UrnShape): PropBuildResult<ClayVaseSockets> {
  const batch = new GeometryBatcher();
  emitUrn(batch, mats, 0, 0, 0, shape);
  const root = new THREE.Group();
  root.name = "prop_shelf_urn";
  const stats = batch.flushToGroup(root);
  const centerOfMass = new THREE.Object3D();
  centerOfMass.position.y = shape.height / 2;
  root.add(centerOfMass);
  return { root, sockets: { centerOfMass }, stats, bounds: new THREE.Box3().setFromObject(root),
    colliderHint: { kind: "cylinder", center: centerOfMass.position.toArray(), radius: shape.radius, halfHeight: shape.height / 2 },
    dispose: () => disposeOwnedGeometries(root) };
}

export function buildClayVaseProp(mats: MaterialLibrary, seed = 0): PropBuildResult<ClayVaseSockets> {
  return pottery(mats, seed);
}

/** Each piece starts in the intact vessel's local frame. */
export function buildClayVaseShards(mats: MaterialLibrary, seed = 0, urn?: UrnShape): PropBuildResult<ClayVaseSockets>[] {
  return Array.from({ length: shardCount }, (_, index) => pottery(mats, seed, index, urn));
}

export const clayVasePropSpec: PropGeneratorSpec<ClayVaseSockets> = {
  id: "clay_vase", variantCount: profiles.length,
  label: "Breakable Clay Vase / Amphora",
  category: "dynamic",
  artStatus: "polished",
  requiredSockets: ["centerOfMass"],
  build: (mats, _params, seed) => buildClayVaseProp(mats, seed ?? 0),
};
