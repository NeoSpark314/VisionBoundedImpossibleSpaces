import * as THREE from "three";

interface Grid {
  readonly columns: number;
  readonly rows: number;
  /** Angle of a whole row, and whether rows and columns close into a ring. */
  readonly turn: number;
  readonly closedRow: boolean;
  readonly closedColumn: boolean;
}

/** Stock three.js shapes list their vertices row by row. The caps of a cylinder follow after that. */
function gridOf(geo: THREE.BufferGeometry): Grid | undefined {
  const p = (geo as THREE.BufferGeometry & { parameters?: Record<string, number> }).parameters;
  if (!p) return undefined;
  const grid = (columns: number, rows: number, turn: number, closedColumn = false): Grid =>
    ({ columns: columns + 1, rows: rows + 1, turn, closedRow: Math.abs(turn - Math.PI * 2) < 1e-4, closedColumn });
  switch (geo.type) {
    case "CylinderGeometry":
    case "ConeGeometry": return grid(p.radialSegments!, p.heightSegments!, p.thetaLength!);
    case "SphereGeometry": return grid(p.widthSegments!, p.heightSegments!, p.phiLength!);
    case "TorusGeometry": return grid(p.tubularSegments!, p.radialSegments!, p.arc!, true);
    default: return undefined;
  }
}

/** Texture repeats per meter, across and along the grain. Only oak differs from the rest. */
export const uvRepeats = (mat: THREE.Material): readonly [number, number] => mat.userData.repeats ?? [1, 1];

/** Distance along a row of points. A closed row runs out and back again, turning at a point, so that it has no seam. */
function walked(steps: readonly number[], closed: boolean): number[] {
  const at = [0];
  for (const step of steps) at.push(at[at.length - 1]! + step);
  if (!closed) return at;
  const turn = Math.ceil(steps.length / 2), far = at[turn]!, end = at[steps.length]!;
  return at.map((d, i) => i <= turn ? d : (end - d) * far / (end - far));
}

/**
 * Texture coordinates at true scale for a stock cylinder, cone, ring, ball, disc or octahedron, measured on its
 * vertices, so the shape may be bent or stretched first. Three.js stretches one whole texture around each of them.
 * Grain follows a cylinder's axis and the sweep of a ring. Returns undefined for any other shape.
 */
export function roundUv(geo: THREE.BufferGeometry, [across, along]: readonly [number, number]): Float32Array | undefined {
  const pos = geo.getAttribute("position"), uv = geo.getAttribute("uv");
  if (!uv) return undefined;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), out = new Float32Array(pos.count * 2);
  const gap = (i: number, j: number) => a.fromBufferAttribute(pos, i).distanceTo(b.fromBufferAttribute(pos, j));
  const set = (i: number, u: number, v: number) => { out[2 * i] = u * across; out[2 * i + 1] = v * along; };
  const disc = (i: number, diameter: number) => set(i, uv.getX(i) * diameter, uv.getY(i) * diameter);
  if (geo.type === "CircleGeometry") {
    for (let i = 0; i < pos.count; i++) disc(i, 2 * gap(0, 1));
    return out;
  }
  if (geo.type === "OctahedronGeometry") {
    // Lay every facet flat.
    for (let i = 0; i < pos.count; i += 3) {
      const width = gap(i + 1, i), side = b.subVectors(a, b).divideScalar(width);
      c.fromBufferAttribute(pos, i + 2).sub(a.fromBufferAttribute(pos, i));
      const u = c.dot(side);
      set(i, 0, 0);
      set(i + 1, width, 0);
      set(i + 2, u, Math.sqrt(Math.max(0, c.lengthSq() - u * u)));
    }
    return out;
  }
  const grid = gridOf(geo);
  if (!grid || pos.count < grid.columns * grid.rows) return undefined;
  const { columns, rows, turn, closedRow, closedColumn } = grid;
  // The longest row and column set the scale, so nothing gets blurred.
  const longest = (lines: number, count: number, at: (line: number, k: number) => number) =>
    Array.from({ length: lines }, (_, line) => Array.from({ length: count - 1 }, (_, k) => gap(at(line, k), at(line, k + 1))))
      .reduce((best, steps) => sum(steps) > sum(best) + 1e-9 ? steps : best);
  const sum = (steps: readonly number[]) => steps.reduce((total, step) => total + step, 0);
  const row = longest(rows, columns, (r, k) => r * columns + k), column = longest(columns, rows, (k, r) => r * columns + k);
  const us = walked(row, closedRow), vs = walked(column, closedColumn), ring = geo.type === "TorusGeometry";
  for (let i = 0; i < pos.count; i++) {
    if (i >= columns * rows) { disc(i, 2 * sum(row) / turn); continue; }
    const u = us[i % columns]!, v = vs[Math.floor(i / columns)]!;
    set(i, ring ? v : u, ring ? u : v);
  }
  return out;
}

/** Every part shows another patch of the one shared texture, so that no two look copied. */
export const uvPatch = (x: number, y: number, z: number): readonly [number, number] =>
  [(x * 7.31 + z * 3.17 + 5) % 1, (y * 5.23 + z * 4.41 + 5) % 1];

/** The same for a whole shape, by the middle of its vertices. */
export function uvPatchOf(geo: THREE.BufferGeometry): readonly [number, number] {
  const pos = geo.getAttribute("position"), middle = [0, 0, 0];
  for (let i = 0; i < pos.count; i++) for (let k = 0; k < 3; k++) middle[k]! += pos.getComponent(i, k) / pos.count;
  return uvPatch(middle[0]!, middle[1]!, middle[2]!);
}
