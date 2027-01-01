import * as THREE from "three";

/** Stock three.js shapes list their vertices row by row, followed by the caps of a cylinder. */
function gridOf(geo: THREE.BufferGeometry) {
  const p = (geo as THREE.BufferGeometry & { parameters?: Record<string, number> }).parameters;
  if (!p) return undefined;
  const full = (angle: number | undefined) => Math.abs((angle ?? 0) - Math.PI * 2) < 1e-4;
  switch (geo.type) {
    case "CylinderGeometry":
    case "ConeGeometry":
      return { columns: p.radialSegments! + 1, rows: p.heightSegments! + 1, closedU: full(p.thetaLength), closedV: false };
    case "TorusGeometry":
      return { columns: p.tubularSegments! + 1, rows: p.radialSegments! + 1, closedU: full(p.arc), closedV: true };
    default:
      return undefined;
  }
}

/**
 * Texture coordinates in meters for a stock cylinder, cone or torus, whose own coordinates squeeze the whole
 * map around any size. Closed directions run half way around and back, so the ends meet without a seam.
 */
export function roundUvInMeters(geo: THREE.BufferGeometry): Float32Array | undefined {
  const grid = gridOf(geo), pos = geo.getAttribute("position"), uv = geo.getAttribute("uv");
  if (!grid || !uv || pos.count < grid.columns * grid.rows) return undefined;
  const { columns, rows } = grid, a = new THREE.Vector3(), b = new THREE.Vector3();
  const gap = (i: number, j: number) => a.fromBufferAttribute(pos, i).distanceTo(b.fromBufferAttribute(pos, j));
  let around = 0, along = 0;
  for (let r = 0; r < rows; r++) for (let c = 0; c < columns; c++) {
    const i = r * columns + c;
    if (c) around += gap(i, i - 1) / rows;
    if (r) along += gap(i, i - columns) / columns;
  }
  const fold = (t: number, closed: boolean) => closed ? 0.5 - Math.abs(t - 0.5) : t;
  const out = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const side = i < columns * rows, u = uv.getX(i), v = uv.getY(i);
    out[2 * i] = side ? fold(u, grid.closedU) * around : u * around / Math.PI;
    out[2 * i + 1] = side ? fold(v, grid.closedV) * along : v * around / Math.PI;
  }
  return out;
}

/** A steady place on the map for each part, so equal parts next to each other do not repeat. */
export function uvPhaseAt(x: number, y: number, z: number): readonly [number, number] {
  const spread = (a: number, b: number, c: number) => {
    const s = Math.sin(Math.round(x * 1000) * a + Math.round(y * 1000) * b + Math.round(z * 1000) * c) * 43758.5453;
    return s - Math.floor(s);
  };
  return [spread(0.129898, 0.78233, 0.37719), spread(0.269513, 0.183361, 0.631153)];
}
