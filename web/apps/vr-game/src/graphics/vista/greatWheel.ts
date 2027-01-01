import * as THREE from "three";
import type { VistaMotif } from "../../generators/core/types.js";
import { VISTA_MOTIF_YAW, VistaCollector } from "./sunkenCisternDiorama.js";

/** Radius and half width of the waterwheel, in metres. */
const R = 6, HALF = 0.95;
/** Full speed in radians per second, and how slowly so much wood starts to move. */
const SPEED = 0.24, SPIN_UP = 9;

type Tone = readonly [number, number, number];
const OAK: Tone = [0.5, 0.37, 0.25], DARK_OAK: Tone = [0.36, 0.27, 0.19], IRON: Tone = [0.24, 0.22, 0.21], BRONZE: Tone = [0.62, 0.42, 0.2], STONE: Tone = [0.49, 0.5, 0.5];

/** Clear places in front of each window, found by a search over the whole cistern. The lift passes the one in the stair chasm. */
const PLACES: Readonly<Record<VistaMotif, { at: Tone; yaw: number }>> = {
  aqueduct: { at: [0, -3, -18], yaw: 0.2 },
  cistern_shaft: { at: [0, -0.5, -19.5], yaw: 0.2 },
  stair_chasm: { at: [-4, -1.5, -11], yaw: 0.2 },
};

/** Wheel in the xy plane around z, and the two piers it turns between. */
export function buildGreatWheel() {
  const wheel = new VistaCollector(), frame = new VistaCollector(), sides = 16, half = Math.PI / sides;
  const turned = (collector: VistaCollector, angle: number, x: number, y: number, z: number, sx: number, sy: number, sz: number, tone: Tone) =>
    collector.add(new THREE.BoxGeometry(sx, sy, sz).translate(x, y, z).rotateZ(angle), ...tone);
  for (let i = 0; i < sides; i++) {
    const a = i * 2 * half;
    // Felloes of both rims, and one deep bucket board in every corner.
    for (const s of [-1, 1]) turned(wheel, a + half, R * Math.cos(half) - 0.3, 0, s * HALF, 0.62, 2 * R * Math.sin(half) + 0.1, 0.26, i % 2 ? OAK : DARK_OAK);
    turned(wheel, a, R + 0.12, 0, 0, 1.15, 0.16, 2 * HALF + 0.3, DARK_OAK);
    for (const s of [-1, 1]) if (i % 2 === 0) turned(wheel, a, R / 2 - 0.1, 0, s * HALF, R - 0.6, 0.34, 0.24, OAK);
  }
  const round = (collector: VistaCollector, r: number, length: number, tone: Tone) =>
    collector.add(new THREE.CylinderGeometry(r, r, length, 10).rotateX(Math.PI / 2), ...tone);
  round(wheel, 0.9, 2 * HALF + 0.5, DARK_OAK);
  round(wheel, 1.02, 2 * HALF + 0.14, IRON);
  round(wheel, 0.34, 2 * HALF + 2.6, IRON);
  round(wheel, 0.55, 2 * HALF + 0.7, BRONZE);
  // One bronze bar between the spokes makes the slow turning visible.
  turned(wheel, 0, R * 0.62, 0, 0, 0.5, 0.5, 2 * HALF + 0.34, BRONZE);
  for (const s of [-1, 1]) {
    const z = s * (HALF + 1.15);
    frame.addBox(0, -16, z, 2.4, 30.4, 1.1, STONE);
    frame.addBox(0, -0.75, z, 3, 0.5, 1.4, [0.6, 0.56, 0.5]);
    frame.addBox(0, -0.1, z, 1.5, 0.9, 1, DARK_OAK);
    frame.addBox(0, 0.48, z, 1.2, 0.26, 1.1, IRON);
  }
  return { wheel: wheel.build([]), frame: frame.build([]) };
}

/** What all copies of the wheel share. Once released it turns for the rest of the expedition. */
export class WheelDrive {
  private speed = 0;
  angle = 0.3;
  running = false;

  release() { this.running = true; }

  reset() {
    this.running = false;
    this.speed = 0;
  }

  update(dt: number) {
    if (!this.running) return;
    // It gives way with a jerk, hangs for a moment and then gathers speed.
    this.speed = Math.min(SPEED, this.speed + dt * SPEED / SPIN_UP);
    this.angle = (this.angle - this.speed * dt) % (2 * Math.PI);
  }
}

/** One copy of the wheel inside a vista. Only the one that this view can see is there. */
export class GreatWheel {
  readonly root = new THREE.Group();
  private readonly wheel: THREE.Mesh;

  constructor(geos: ReturnType<typeof buildGreatWheel>, material: THREE.Material, order: number) {
    this.root.name = "vista_great_wheel";
    this.wheel = new THREE.Mesh(geos.wheel, material);
    for (const mesh of [this.wheel, new THREE.Mesh(geos.frame, material)]) {
      mesh.renderOrder = order;
      this.root.add(mesh);
    }
  }

  show(view: VistaMotif, { angle }: WheelDrive) {
    const { at, yaw } = PLACES[view], turn = -VISTA_MOTIF_YAW[view];
    this.root.position.set(...at).applyAxisAngle(THREE.Object3D.DEFAULT_UP, turn);
    this.root.rotation.y = turn + yaw;
    this.wheel.rotation.z = angle;
  }
}
