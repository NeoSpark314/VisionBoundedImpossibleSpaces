import * as THREE from "three";
import { applyHorizontalLanternFog, type MaterialLibrary } from "./materialLibrary.js";
import { FOG_FAR_RATIO } from "./lighting.js";

interface MoteSeed {
  readonly ox: number;
  readonly oy: number;
  readonly oz: number;
  readonly phase: number;
  readonly driftX: number;
  readonly driftY: number;
  readonly driftZ: number;
  readonly size: number;
}

const MOTE_COUNT = 72;

function wrapCentered(value: number, center: number, span: number): number {
  const half = span * 0.5;
  const rel = ((((value - center + half) % span) + span) % span) - half;
  return center + rel;
}

/**
 * Single-draw-call ambient floating dust motes (`InstancedMesh`) shared across
 * both the Lobby (including AR passthrough) and Dungeon exploration:
 * - Zero per-frame allocations, zero physics overhead.
 * - Uses `AdditiveBlending` + `applyHorizontalLanternFog` so dungeon motes catch
 *   warm lantern light nearby and vanish smoothly to zero at `fogFar` (`r = 1`).
 */
export class AmbientDust {
  readonly mesh: THREE.InstancedMesh<THREE.OctahedronGeometry, THREE.MeshBasicMaterial>;
  private readonly seeds: readonly MoteSeed[];
  private readonly matrix = new THREE.Matrix4();
  private elapsed = 0;

  constructor(mats: MaterialLibrary) {
    const geo = new THREE.OctahedronGeometry(1, 0);
    const mat = applyHorizontalLanternFog(
      new THREE.MeshBasicMaterial({
        color: 0xffdea6,
        transparent: true,
        opacity: 0.34,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
      mats.lanternXZUniform
    );
    this.mesh = new THREE.InstancedMesh(geo, mat, MOTE_COUNT);
    this.mesh.name = "ambient_dust_motes";
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;

    // Deterministic golden-ratio-spaced seeds so motes fill space evenly with zero clumping
    const seeds: MoteSeed[] = [];
    for (let i = 0; i < MOTE_COUNT; i++) {
      const a = (i * 0.61803398875) % 1;
      const b = (i * 0.38196601125 + 0.17) % 1;
      const c = (i * 0.75487766625 + 0.43) % 1;
      seeds.push({
        ox: (a - 0.5) * 2.4,
        oy: 0.18 + b * 1.95,
        oz: (c - 0.5) * 2.4,
        phase: i * 1.37,
        driftX: (a - 0.5) * 0.055,
        driftY: -0.014 - (b * 0.022),
        driftZ: (c - 0.5) * 0.055,
        size: 0.0021 + (i % 5) * 0.00055,
      });
    }
    this.seeds = seeds;
  }

  update(
    dt: number,
    focusPos: THREE.Vector3,
    mode: "lobby" | "dungeon",
    tileSize: number,
    lanternPos?: THREE.Vector3
  ): void {
    this.elapsed += Math.min(0.05, Math.max(0, dt));
    const t = this.elapsed;
    const isDungeon = mode === "dungeon";
    const spanXZ = isDungeon ? Math.max(1.3, tileSize * 2.2) : 2.3;
    const spanY = 1.95;
    const centerY = isDungeon ? 1.1 : 1.15;
    const halfXZ = spanXZ * 0.5;
    const maxLanternR = isDungeon ? tileSize * (FOG_FAR_RATIO + 0.04) : 2.2;
    const lx = lanternPos?.x ?? focusPos.x;
    const ly = lanternPos?.y ?? 1.15;
    const lz = lanternPos?.z ?? focusPos.z;

    this.mesh.material.opacity = isDungeon ? 0.42 : 0.28;

    let count = 0;
    for (let i = 0; i < MOTE_COUNT; i++) {
      const s = this.seeds[i]!;
      const rawX = s.ox + s.driftX * t + Math.sin(t * 0.52 + s.phase) * 0.09;
      const rawY = s.oy + s.driftY * t + Math.cos(t * 0.41 + s.phase * 1.3) * 0.06;
      const rawZ = s.oz + s.driftZ * t + Math.cos(t * 0.48 + s.phase * 0.7) * 0.09;

      const x = wrapCentered(rawX, focusPos.x, spanXZ);
      const y = wrapCentered(rawY, centerY, spanY);
      const z = wrapCentered(rawZ, focusPos.z, spanXZ);
      if (y < 0.06 || y > 2.25) continue;

      // Smooth fade near wrap edges so motes never pop in or out
      const edgeX = 1 - Math.abs(x - focusPos.x) / halfXZ;
      const edgeZ = 1 - Math.abs(z - focusPos.z) / halfXZ;
      const edgeFade = Math.min(1, Math.min(edgeX, edgeZ) * 4.5);
      if (edgeFade <= 0.02) continue;

      let glow = 1;
      if (isDungeon) {
        const horiz = Math.hypot(x - lx, z - lz);
        if (horiz >= maxLanternR) continue;
        const d3 = Math.hypot(x - lx, y - ly, z - lz);
        // Motes brighten subtly when drifting close to the lantern flame
        const nearBoost = 0.55 + 0.95 / (1 + d3 * d3 * 2.8);
        const rimFade = Math.max(0, 1 - horiz / maxLanternR);
        glow = nearBoost * Math.min(1, rimFade * 2.4);
      }

      const pulse = 0.8 + 0.2 * Math.sin(t * 1.9 + s.phase);
      const radius = s.size * edgeFade * glow * pulse;
      if (radius < 0.00045) continue;

      this.matrix.makeScale(radius, radius, radius).setPosition(x, y, z);
      this.mesh.setMatrixAt(count++, this.matrix);
    }

    this.mesh.count = count;
    this.mesh.visible = count > 0;
    if (count > 0) this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
