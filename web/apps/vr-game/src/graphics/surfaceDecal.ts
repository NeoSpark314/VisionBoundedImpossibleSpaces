import * as THREE from "three";

/** A box projected along `-normal`. `up` gives the direction of the mark's v axis. */
export interface DecalProjection {
  readonly point: THREE.Vector3;
  readonly normal: THREE.Vector3;
  readonly up: THREE.Vector3;
  readonly halfWidth: number;
  readonly halfHeight: number;
  /** Reach in front of and behind the point. Must cover the relief of the masonry. */
  readonly depth: number;
}

/** Triangles in the space of the tile, three vertices each. `uv` runs from -1 to 1 across the box. */
export interface DecalPatch {
  readonly position: Float32Array;
  readonly normal: Float32Array;
  readonly uv: Float32Array;
}

interface Surface {
  readonly position: Float32Array;
  readonly normal: Float32Array;
  readonly index: ArrayLike<number>;
  /** Bounds of each run of `RUN` triangles. Generators emit neighbours together, so runs stay compact. */
  readonly runs: Float32Array;
}

const RUN = 48;
/** Sides of a stone facing further away than this stay dry instead of smearing the projection. */
const MIN_FACING = 0.22;
const surfaces = new WeakMap<THREE.Object3D, readonly Surface[]>();

/** Marks the subtree as moving or temporary, so liquid never stays behind in the air. */
export function excludeFromDecals(root: THREE.Object3D): void {
  root.userData.noDecals = true;
}

function readSurface(mesh: THREE.Mesh, toTile: THREE.Matrix4): Surface {
  const geo = mesh.geometry;
  const count = geo.attributes.position!.count;
  const still = toTile.equals(new THREE.Matrix4());
  const baked = (name: "position" | "normal") => {
    const source = geo.attributes[name] as THREE.BufferAttribute;
    if (still && source.array instanceof Float32Array) return source.array;
    const copy = new THREE.Float32BufferAttribute(new Float32Array(count * 3), 3);
    for (let i = 0; i < count; i++) copy.setXYZ(i, source.getX(i), source.getY(i), source.getZ(i));
    if (name === "position") copy.applyMatrix4(toTile);
    else copy.applyNormalMatrix(new THREE.Matrix3().getNormalMatrix(toTile));
    return copy.array as Float32Array;
  };
  const position = baked("position");
  const index = geo.index?.array ?? Uint32Array.from({ length: count }, (_, i) => i);
  const runs = new Float32Array(Math.ceil(index.length / (RUN * 3)) * 6);
  for (let r = 0; r * 6 < runs.length; r++) {
    runs.fill(Infinity, r * 6, r * 6 + 3);
    runs.fill(-Infinity, r * 6 + 3, r * 6 + 6);
    const end = Math.min(index.length, (r + 1) * RUN * 3);
    for (let i = r * RUN * 3; i < end; i++) {
      for (let k = 0; k < 3; k++) {
        const v = position[index[i]! * 3 + k]!;
        runs[r * 6 + k] = Math.min(runs[r * 6 + k]!, v);
        runs[r * 6 + 3 + k] = Math.max(runs[r * 6 + 3 + k]!, v);
      }
    }
  }
  return { position, normal: baked("normal"), index, runs };
}

/** Index a tile's stone while it is being built, so the first mark on it costs no more than the next. */
export function prepareDecals(tile: THREE.Object3D): void {
  surfacesOf(tile);
}

function surfacesOf(tile: THREE.Object3D): readonly Surface[] {
  let found = surfaces.get(tile);
  if (found) return found;
  const list: Surface[] = [];
  const visit = (node: THREE.Object3D, matrix: THREE.Matrix4) => {
    if (node.userData.noDecals || node.userData.isLiftDeck) return;
    if (node instanceof THREE.Mesh && !(node instanceof THREE.InstancedMesh)) {
      const mat = node.material as THREE.Material;
      if (!Array.isArray(node.material) && !mat.transparent && mat.alphaTest === 0 && node.geometry.attributes.normal)
        list.push(readSurface(node, matrix));
    }
    for (const child of node.children) {
      child.updateMatrix();
      visit(child, matrix.clone().multiply(child.matrix));
    }
  };
  visit(tile, new THREE.Matrix4());
  found = list;
  surfaces.set(tile, found);
  return found;
}

// Clip scratch: x, y, z, nx, ny, nz, u, v, w per vertex. A triangle gains at most one vertex per plane.
const STRIDE = 9;
let polygon = new Float32Array(STRIDE * 12);
let clipped = new Float32Array(STRIDE * 12);
let output = new Float32Array(8 * 3 * 512);

/** Keep the part of the polygon where `sign * component <= 1`. */
function clip(count: number, component: number, sign: number): number {
  let out = 0;
  for (let i = 0; i < count; i++) {
    const a = i * STRIDE, b = (i + 1) % count * STRIDE;
    const da = 1 - sign * polygon[a + component]!, db = 1 - sign * polygon[b + component]!;
    if (da >= 0) {
      for (let k = 0; k < STRIDE; k++) clipped[out * STRIDE + k] = polygon[a + k]!;
      out++;
    }
    if (da >= 0 !== db >= 0) {
      const t = da / (da - db);
      for (let k = 0; k < STRIDE; k++) clipped[out * STRIDE + k] = polygon[a + k]! + (polygon[b + k]! - polygon[a + k]!) * t;
      out++;
    }
  }
  [polygon, clipped] = [clipped, polygon];
  return out;
}

/**
 * Cut the box out of a tile's visible stone, so a mark follows every bulge and joint.
 * The projection is in the space of the tile. Costs one bounds check per 48 triangles
 * plus the triangles near the mark, and allocates only the result.
 */
export function projectDecal(tile: THREE.Object3D, box: DecalProjection, lift = 0.0008): DecalPatch | null {
  const n = box.normal;
  const v = box.up.clone().addScaledVector(n, -box.up.dot(n)).normalize();
  const u = new THREE.Vector3().crossVectors(v, n);
  const o = box.point;
  const reach = [0, 1, 2].map(k => {
    const [a, b, c] = [u, v, n].map(axis => Math.abs(axis.getComponent(k)));
    return a! * box.halfWidth + b! * box.halfHeight + c! * box.depth;
  });
  const lo = [o.x - reach[0]!, o.y - reach[1]!, o.z - reach[2]!];
  const hi = [o.x + reach[0]!, o.y + reach[1]!, o.z + reach[2]!];
  let written = 0;

  for (const s of surfacesOf(tile)) {
    const p = s.position;
    for (let r = 0; r * 6 < s.runs.length; r++) {
      const at = r * 6;
      if (s.runs[at]! > hi[0]! || s.runs[at + 1]! > hi[1]! || s.runs[at + 2]! > hi[2]! ||
          s.runs[at + 3]! < lo[0]! || s.runs[at + 4]! < lo[1]! || s.runs[at + 5]! < lo[2]!) continue;
      const end = Math.min(s.index.length, (r + 1) * RUN * 3);
      for (let i = r * RUN * 3; i < end; i += 3) {
        const a = s.index[i]! * 3, b = s.index[i + 1]! * 3, c = s.index[i + 2]! * 3;
        if ((p[a]! > hi[0]! && p[b]! > hi[0]! && p[c]! > hi[0]!) || (p[a]! < lo[0]! && p[b]! < lo[0]! && p[c]! < lo[0]!) ||
            (p[a + 1]! > hi[1]! && p[b + 1]! > hi[1]! && p[c + 1]! > hi[1]!) || (p[a + 1]! < lo[1]! && p[b + 1]! < lo[1]! && p[c + 1]! < lo[1]!) ||
            (p[a + 2]! > hi[2]! && p[b + 2]! > hi[2]! && p[c + 2]! > hi[2]!) || (p[a + 2]! < lo[2]! && p[b + 2]! < lo[2]! && p[c + 2]! < lo[2]!)) continue;
        const e1x = p[b]! - p[a]!, e1y = p[b + 1]! - p[a + 1]!, e1z = p[b + 2]! - p[a + 2]!;
        const e2x = p[c]! - p[a]!, e2y = p[c + 1]! - p[a + 1]!, e2z = p[c + 2]! - p[a + 2]!;
        const fx = e1y * e2z - e1z * e2y, fy = e1z * e2x - e1x * e2z, fz = e1x * e2y - e1y * e2x;
        const facing = fx * n.x + fy * n.y + fz * n.z;
        if (facing <= 0 || facing * facing < MIN_FACING * MIN_FACING * (fx * fx + fy * fy + fz * fz)) continue;
        for (let j = 0; j < 3; j++) {
          const src = j === 0 ? a : j === 1 ? b : c, dst = j * STRIDE;
          const x = p[src]!, y = p[src + 1]!, z = p[src + 2]!;
          const dx = x - o.x, dy = y - o.y, dz = z - o.z;
          polygon[dst] = x; polygon[dst + 1] = y; polygon[dst + 2] = z;
          for (let k = 0; k < 3; k++) polygon[dst + 3 + k] = s.normal[src + k]!;
          polygon[dst + 6] = (dx * u.x + dy * u.y + dz * u.z) / box.halfWidth;
          polygon[dst + 7] = (dx * v.x + dy * v.y + dz * v.z) / box.halfHeight;
          polygon[dst + 8] = (dx * n.x + dy * n.y + dz * n.z) / box.depth;
        }
        let count = 3;
        for (let k = 6; k < 9 && count; k++) {
          count = clip(count, k, 1);
          if (count) count = clip(count, k, -1);
        }
        for (let j = 1; j + 1 < count; j++) {
          if (written + 24 > output.length) {
            const larger = new Float32Array(output.length * 2);
            larger.set(output);
            output = larger;
          }
          for (let corner = 0; corner < 3; corner++) {
            const q = (corner === 0 ? 0 : j + corner - 1) * STRIDE;
            const nx = polygon[q + 3]!, ny = polygon[q + 4]!, nz = polygon[q + 5]!;
            output[written] = polygon[q]! + nx * lift;
            output[written + 1] = polygon[q + 1]! + ny * lift;
            output[written + 2] = polygon[q + 2]! + nz * lift;
            output[written + 3] = nx;
            output[written + 4] = ny;
            output[written + 5] = nz;
            output[written + 6] = polygon[q + 6]!;
            output[written + 7] = polygon[q + 7]!;
            written += 8;
          }
        }
      }
    }
  }
  if (!written) return null;
  const count = written / 8;
  const patch = { position: new Float32Array(count * 3), normal: new Float32Array(count * 3), uv: new Float32Array(count * 2) };
  for (let i = 0; i < count; i++) {
    for (let k = 0; k < 3; k++) {
      patch.position[i * 3 + k] = output[i * 8 + k]!;
      patch.normal[i * 3 + k] = output[i * 8 + 3 + k]!;
    }
    patch.uv[i * 2] = output[i * 8 + 6]!;
    patch.uv[i * 2 + 1] = output[i * 8 + 7]!;
  }
  return patch;
}
