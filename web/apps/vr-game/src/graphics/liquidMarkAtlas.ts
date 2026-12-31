import * as THREE from "three";

/** Cells of the atlas, left to right. */
export const LIQUID_SHAPES = { splatA: 0, splatB: 1, drop: 2, run: 3 } as const;
export type LiquidShape = keyof typeof LIQUID_SHAPES;

export const LIQUID_CELL = 128;
export const LIQUID_CELLS = 4;
/** Field value lost per unit of distance. The outline sits at 0.5. */
const SLOPE = 2.4;

const smoothUnion = (a: number, b: number, k: number) => {
  const h = Math.max(0, k - Math.abs(a - b)) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};

/** Distance to a tapered finger that ends in a bead. */
function finger(x: number, y: number, dx: number, dy: number, length: number, neck: number, bead: number) {
  const t = Math.min(1, Math.max(0, (x * dx + y * dy) / length));
  const d = Math.hypot(x - dx * length * t, y - dy * length * t);
  const swell = Math.max(0, t - 0.72) / 0.28;
  return d - (neck * (1.8 - t) + (bead - neck) * swell * swell);
}

interface Arm { dx: number; dy: number; length: number; neck: number; bead: number }

function splat(seed: number) {
  let state = seed >>> 0;
  const rand = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 0x100000000;
  const arms: Arm[] = [], spots: [number, number, number][] = [], bays: [number, number, number][] = [];
  const count = 19;
  for (let i = 0; i < count; i++) {
    const a = (i + rand() * 0.95) / count * Math.PI * 2;
    const long = rand() * rand();
    const length = 0.34 + long * 0.5;
    arms.push({ dx: Math.cos(a), dy: Math.sin(a), length, neck: 0.012 + rand() * 0.014, bead: 0.018 + rand() * 0.026 });
    for (let r = length + 0.05 + rand() * 0.12, size = 0.026; r < 0.93 && rand() < 0.75; r += 0.06 + rand() * 0.14, size *= 0.8) {
      const turn = a + (rand() - 0.5) * 0.12;
      spots.push([Math.cos(turn) * r, Math.sin(turn) * r, size * (0.5 + rand() * 0.6)]);
    }
  }
  // Bites out of the outline keep the middle from reading as a disc.
  for (let i = 0; i < 6; i++) {
    const a = (i + rand()) / 6 * Math.PI * 2, r = 0.42 + rand() * 0.1;
    bays.push([Math.cos(a) * r, Math.sin(a) * r, 0.06 + rand() * 0.09]);
  }
  const phase = rand() * 6.28;
  return (x: number, y: number) => {
    const a = Math.atan2(y, x);
    let d = Math.hypot(x, y) - 0.36 - 0.04 * Math.sin(a * 3 + phase) - 0.025 * Math.sin(a * 7 - phase * 2) - 0.015 * Math.sin(a * 13 + phase);
    for (const [bx, by, r] of bays) d = -smoothUnion(-d, Math.hypot(x - bx, y - by) - r, 0.06);
    for (const m of arms) d = smoothUnion(d, finger(x, y, m.dx, m.dy, m.length, m.neck, m.bead), 0.05);
    for (const [sx, sy, r] of spots) d = Math.min(d, Math.hypot(x - sx, y - sy) - r);
    return d;
  };
}

/** One landed drop. The narrow tail points along +v, against the direction of travel. */
function drop(x: number, y: number) {
  const a = Math.atan2(y, x);
  const body = Math.hypot(x, y + 0.12) - 0.56 - 0.045 * Math.sin(a * 5 + 1) - 0.03 * Math.sin(a * 9);
  return smoothUnion(body, Math.hypot(x * 1.6, Math.max(0, Math.abs(y - 0.35) - 0.3)) - 0.13, 0.3);
}

/** A bead hanging under a thin film. The shader slides it down as the run grows. */
function run(x: number, y: number) {
  const film = Math.abs(x + 0.05 * Math.sin(y * 5)) - 0.24 - 0.05 * Math.sin(y * 9 + 1);
  const trail = y > -0.6 ? film : Math.hypot(film + 0.24, y + 0.6) - 0.24;
  return smoothUnion(trail, Math.hypot(x, (y + 0.55) * 0.8) - 0.4, 0.25);
}

/**
 * Outline and slope of every liquid mark: R holds a distance field, GB the direction
 * towards the middle, A slow thickness variation. The field stays sharp at arm's length
 * from 128 texels, and thresholds of it make the liquid spread without new geometry.
 */
export function buildLiquidMarkAtlas(): THREE.DataTexture {
  const size = LIQUID_CELL, width = size * LIQUID_CELLS;
  const data = new Uint8Array(width * size * 4);
  const shapes = [splat(0x51a7), splat(0x9e37), drop, run];
  const field = new Float32Array(size * size);
  shapes.forEach((shape, cell) => {
    for (let j = 0; j < size; j++) for (let i = 0; i < size; i++)
      field[j * size + i] = shape((i + 0.5) / size * 2 - 1, (j + 0.5) / size * 2 - 1);
    for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
      const at = (dx: number, dy: number) =>
        field[Math.min(size - 1, Math.max(0, j + dy)) * size + Math.min(size - 1, Math.max(0, i + dx))]!;
      const gx = at(-1, 0) - at(1, 0), gy = at(0, -1) - at(0, 1);
      const length = Math.max(1e-5, Math.hypot(gx, gy));
      const x = i / size, y = j / size;
      const k = (j * width + cell * size + i) * 4;
      // The run continues past the top of its cell. Everything else ends inside it.
      const border = cell === LIQUID_SHAPES.run ? Math.min(i, size - 1 - i, j) : Math.min(i, j, size - 1 - i, size - 1 - j);
      const value = border < 2 ? 0 : 0.5 - at(0, 0) * SLOPE;
      data[k] = Math.round(255 * Math.min(1, Math.max(0, value)));
      data[k + 1] = Math.round(127.5 + 127 * gx / length);
      data[k + 2] = Math.round(127.5 + 127 * gy / length);
      data[k + 3] = Math.round(255 * (0.5 + 0.25 * Math.sin(x * 11 + 3 * Math.sin(y * 7)) + 0.25 * Math.sin(y * 13 + 2 * Math.sin(x * 9))));
    }
  });
  const texture = new THREE.DataTexture(data, width, size, THREE.RGBAFormat);
  texture.name = "liquid_marks";
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}
