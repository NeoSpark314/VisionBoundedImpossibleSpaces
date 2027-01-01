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

/**
 * Texture coordinates at true scale for a stock cylinder, cone, ring, ball or disc. Three.js stretches one whole
 * texture around each of them. Here it runs out and back again around the part, which leaves no seam.
 * Grain follows a cylinder's axis and the sweep of a ring. Returns undefined for any other shape.
 */
export function roundUv(geo: THREE.BufferGeometry, [across, along]: readonly [number, number]): Float32Array | undefined {
  const pos = geo.getAttribute("position"), uv = geo.getAttribute("uv");
  if (!uv) return undefined;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), out = new Float32Array(pos.count * 2);
  const gap = (i: number, j: number) => a.fromBufferAttribute(pos, i).distanceTo(b.fromBufferAttribute(pos, j));
  const disc = (i: number, diameter: number) => {
    out[2 * i] = uv.getX(i) * diameter * across;
    out[2 * i + 1] = uv.getY(i) * diameter * along;
  };
  if (geo.type === "CircleGeometry") {
    for (let i = 0; i < pos.count; i++) disc(i, 2 * gap(0, 1));
    return out;
  }
  const grid = gridOf(geo);
  if (!grid || pos.count < grid.columns * grid.rows) return undefined;
  const { columns, rows, turn, closedRow, closedColumn } = grid;
  let row = 0, column = 0;
  for (let r = 0; r < rows; r++) {
    let length = 0;
    for (let c = 1; c < columns; c++) length += gap(r * columns + c, r * columns + c - 1);
    row = Math.max(row, length);
  }
  for (let r = 1; r < rows; r++) column += gap(r * columns, (r - 1) * columns);
  const place = (t: number, closed: boolean) => closed ? 0.5 - Math.abs(t - 0.5) : t, ring = geo.type === "TorusGeometry";
  for (let i = 0; i < pos.count; i++) {
    if (i >= columns * rows) { disc(i, 2 * row / turn); continue; }
    const u = place(uv.getX(i), closedRow) * row, v = place(uv.getY(i), closedColumn) * column;
    out[2 * i] = (ring ? v : u) * across;
    out[2 * i + 1] = (ring ? u : v) * along;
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
