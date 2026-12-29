import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { VistaMotif } from "../../generators/core/types.js";

export interface SunkenCisternGeometries {
  readonly masonry: THREE.BufferGeometry;
  readonly mistDome: THREE.BufferGeometry;
  readonly water: THREE.BufferGeometry;
  readonly embers: THREE.BufferGeometry;
  readonly triangleCount: number;
  dispose(): void;
}

/** Canonical sector yaw (radians) aligning each architectural motif toward local -Z (window outward). */
export const VISTA_MOTIF_YAW: Readonly<Record<VistaMotif, number>> = {
  aqueduct: 0,
  cistern_shaft: (Math.PI * 2) / 3,
  stair_chasm: (Math.PI * 4) / 3,
};

/** Deterministic vertex-colored non-indexed BufferGeometry collector for ultra-low-draw-call vistas. */
class VistaCollector {
  private readonly geos: THREE.BufferGeometry[] = [];

  add(geo: THREE.BufferGeometry, r: number, g: number, b: number, yAoMin = 0.72): void {
    const g0 = geo.index ? geo.toNonIndexed() : geo.clone();
    geo.dispose();
    if (!g0.getAttribute("normal")) g0.computeVertexNormals();
    if (!g0.getAttribute("uv")) {
      const n = g0.getAttribute("position").count;
      g0.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(n * 2), 2));
    }
    const pos = g0.getAttribute("position");
    const norm = g0.getAttribute("normal");
    const colors = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const ny = norm.getY(i);
      const ao = yAoMin + (1 - yAoMin) * Math.max(0, Math.min(1, ny * 0.5 + 0.5));
      colors[i * 3] = r * ao;
      colors[i * 3 + 1] = g * ao;
      colors[i * 3 + 2] = b * ao;
    }
    g0.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    this.geos.push(g0);
  }

  addBox(
    cx: number,
    cy: number,
    cz: number,
    sx: number,
    sy: number,
    sz: number,
    tone: readonly [number, number, number],
    rotY = 0,
    rotZ = 0
  ): void {
    const geo = new THREE.BoxGeometry(sx, sy, sz);
    if (rotZ !== 0) geo.rotateZ(rotZ);
    if (rotY !== 0) geo.rotateY(rotY);
    geo.translate(cx, cy, cz);
    this.add(geo, tone[0], tone[1], tone[2]);
  }

  /** Monumental Piranesi arched stone viaduct (battered piers + curved voussoir arch rings + parapet). */
  addArchedBridge(
    cx: number,
    cy: number,
    cz: number,
    spanLen: number,
    width: number,
    pierDrop: number,
    rotY: number,
    arches: number,
    tone: readonly [number, number, number]
  ): void {
    const m = new THREE.Matrix4().makeTranslation(cx, cy, cz).multiply(new THREE.Matrix4().makeRotationY(rotY));
    const emitLocal = (
      lx: number,
      ly: number,
      lz: number,
      sx: number,
      sy: number,
      sz: number,
      shade = 1.0,
      rz = 0
    ) => {
      const geo = new THREE.BoxGeometry(sx, sy, sz);
      if (rz !== 0) geo.rotateZ(rz);
      geo.translate(lx, ly, lz);
      geo.applyMatrix4(m);
      this.add(geo, tone[0] * shade, tone[1] * shade, tone[2] * shade);
    };

    // Roadway / aqueduct deck + chunky side parapets with coping stones
    emitLocal(0, 0.38, 0, spanLen, 0.76, width, 1.05);
    emitLocal(0, 1.06, -width * 0.44, spanLen, 0.68, width * 0.16, 1.12);
    emitLocal(0, 1.06, width * 0.44, spanLen, 0.68, width * 0.16, 1.12);

    const bayW = spanLen / arches;
    const pierW = Math.min(1.85, bayW * 0.27);
    const clear = bayW - pierW;
    const archR = clear * 0.5;
    const springY = -archR - 0.55;

    for (let i = 0; i <= arches; i++) {
      const px = -spanLen * 0.5 + i * bayW;
      // Stepped battered pier descending into the chasm + capital corbel at springline
      emitLocal(px, -pierDrop * 0.5, 0, pierW, pierDrop, width * 1.18, 0.90);
      emitLocal(px, springY, 0, pierW * 1.26, 0.58, width * 1.34, 1.06);
      emitLocal(px, -0.32, 0, pierW * 1.20, 0.50, width * 1.28, 1.04);
    }

    // True curved 9-segment voussoir arch rings + clean recessed spandrel fill under each bay
    const segs = 9;
    const voussoirThick = Math.max(0.46, archR * 0.20);
    const rMid = archR + voussoirThick * 0.5;
    const segChord = (Math.PI * rMid) / segs * 1.06;
    for (let i = 0; i < arches; i++) {
      const bx = -spanLen * 0.5 + (i + 0.5) * bayW;
      for (let k = 0; k < segs; k++) {
        const ang = ((k + 0.5) / segs) * Math.PI;
        const vx = bx - Math.cos(ang) * rMid;
        const vy = springY + Math.sin(ang) * rMid;
        emitLocal(vx, vy, 0, segChord, voussoirThick, width * 1.02, 0.93 + 0.07 * Math.sin(ang), Math.PI * 0.5 - ang);
        // Spandrel wall fill strictly above the arch extrados up to deck soffit
        const topY = vy + voussoirThick * 0.48;
        const topGap = 0.02 - topY;
        if (topGap > 0.08) {
          emitLocal(vx, topY + topGap * 0.5, 0, segChord * 0.92, topGap, width * 0.88, 0.84);
        }
      }
    }
  }

  /** Hanging forged-iron hoist chain column (low-poly faceted vertical cable + periodic bulky links). */
  addHangingChain(x: number, topY: number, bottomY: number, z: number, radius = 0.045): void {
    const len = topY - bottomY;
    if (len <= 0.5) return;
    const core = new THREE.CylinderGeometry(radius * 0.55, radius * 0.55, len, 5, 1);
    core.translate(x, (topY + bottomY) * 0.5, z);
    this.add(core, 0.22, 0.21, 0.20, 0.65);

    const step = Math.max(0.55, radius * 12);
    const count = Math.min(28, Math.floor(len / step));
    for (let i = 0; i < count; i++) {
      const y = topY - (i + 0.5) * step;
      const link = new THREE.BoxGeometry(
        i % 2 === 0 ? radius * 2.2 : radius * 1.1,
        step * 0.68,
        i % 2 === 0 ? radius * 1.1 : radius * 2.2
      );
      link.translate(x, y, z);
      this.add(link, 0.26, 0.24, 0.22, 0.68);
    }
  }

  /** Steep Piranesi stone stairway spanning between two elevated landings. */
  addStairFlight(
    x0: number,
    y0: number,
    z0: number,
    x1: number,
    y1: number,
    z1: number,
    width: number,
    tone: readonly [number, number, number]
  ): void {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const dz = z1 - z0;
    const horiz = Math.hypot(dx, dz);
    const totalLen = Math.hypot(horiz, dy);
    const yaw = Math.atan2(dx, dz);
    const pitch = Math.atan2(dy, horiz);

    const m = new THREE.Matrix4()
      .makeTranslation((x0 + x1) * 0.5, (y0 + y1) * 0.5, (z0 + z1) * 0.5)
      .multiply(new THREE.Matrix4().makeRotationY(yaw))
      .multiply(new THREE.Matrix4().makeRotationX(-pitch));

    const deck = new THREE.BoxGeometry(width, 0.72, totalLen);
    deck.applyMatrix4(m);
    this.add(deck, tone[0], tone[1], tone[2]);

    for (const side of [-1, 1]) {
      const rail = new THREE.BoxGeometry(0.28, 0.98, totalLen);
      rail.translate(side * (width * 0.48), 0.64, 0);
      rail.applyMatrix4(m);
      this.add(rail, tone[0] * 1.08, tone[1] * 1.08, tone[2] * 1.08);
    }
  }

  build(emberLights?: readonly THREE.Vector3[]): THREE.BufferGeometry {
    if (this.geos.length === 0) return new THREE.BufferGeometry();
    const merged = mergeGeometries(this.geos, false);
    for (const g of this.geos) g.dispose();
    this.geos.length = 0;
    if (!merged) throw new Error("Failed to merge Sunken Cistern vista geometry");

    // Bake soft warm lantern pools directly into vertex attribute `aGlow` (zero real-time lights!)
    if (emberLights) {
      const pos = merged.getAttribute("position");
      const glow = new Float32Array(pos.count);
      const radiusSq = 4.6 * 4.6;
      for (let i = 0; i < pos.count; i++) {
        const vx = pos.getX(i);
        const vy = pos.getY(i);
        const vz = pos.getZ(i);
        let acc = 0;
        for (const e of emberLights) {
          const dx = vx - e.x;
          const dy = vy - e.y;
          const dz = vz - e.z;
          const dSq = dx * dx + dy * dy + dz * dz;
          if (dSq < radiusSq) {
            const t = 1 - Math.sqrt(dSq) / 4.6;
            acc += t * t;
          }
        }
        glow[i] = Math.min(1.0, acc);
      }
      merged.setAttribute("aGlow", new THREE.BufferAttribute(glow, 1));
    }
    return merged;
  }
}

/**
 * Build the shared, single-allocation 3D Sunken Quarry Cistern megastructure.
 *
 * Designed for Quest 3 VR stereo:
 * - Total cost: 4 draw calls (~16k-20k triangles), shared across all active stencil portal slots
 *   and reused in open 360° mode for the Open-Air Vista Lift.
 * - Three distinct architectural sectors at 0°, 120°, and 240° (`aqueduct`, `cistern_shaft`, `stair_chasm`)
 *   plus a continuous 34 m vertical flooded quarry shaft directly beneath `(0, 0, 0)` for `abyss_grate`
 *   and lift descents.
 */
export function buildSunkenCisternGeometries(): SunkenCisternGeometries {
  const stone = new VistaCollector();
  const water = new VistaCollector();
  const embers = new VistaCollector();
  const emberPositions: THREE.Vector3[] = [];

  const stoneWarm: readonly [number, number, number] = [0.60, 0.57, 0.52];
  const stoneCool: readonly [number, number, number] = [0.50, 0.53, 0.56];
  const stoneDark: readonly [number, number, number] = [0.39, 0.41, 0.44];
  const oakBeam: readonly [number, number, number] = [0.46, 0.36, 0.25];
  const emberGold: readonly [number, number, number] = [1.0, 0.68, 0.26];

  const addEmberLantern = (x: number, y: number, z: number, scale = 0.24) => {
    emberPositions.push(new THREE.Vector3(x, y, z));
    const orb = new THREE.OctahedronGeometry(scale, 0);
    orb.translate(x, y, z);
    embers.add(orb, emberGold[0], emberGold[1], emberGold[2], 0.95);
    stone.addBox(x, y - scale * 1.8, z, scale * 0.45, scale * 3.0, scale * 0.45, stoneDark);
  };

  // =========================================================================
  // 1. OUTER MONUMENTAL RING — Open-Arch Piranesi Quarry Galleries (R = 36 m)
  // =========================================================================
  const ringPiers = 12;
  const ringR = 36;
  for (let i = 0; i < ringPiers; i++) {
    const a = (i / ringPiers) * Math.PI * 2;
    const x = Math.sin(a) * ringR;
    const z = -Math.cos(a) * ringR;
    const rotY = -a;
    const pierTone = i % 2 === 0 ? stoneWarm : stoneCool;

    stone.addBox(x, 2, z, 5.2, 74, 5.8, pierTone, rotY);
    stone.addBox(
      Math.sin(a) * (ringR - 3.2),
      -12,
      -Math.cos(a) * (ringR - 3.2),
      3.6,
      46,
      3.4,
      stoneDark,
      rotY
    );

    // Connecting open gallery lintels between adjacent piers (leaving mist-lit bays open!)
    const nextA = ((i + 0.5) / ringPiers) * Math.PI * 2;
    const mx = Math.sin(nextA) * (ringR + 1.4);
    const mz = -Math.cos(nextA) * (ringR + 1.4);
    const chord = 2 * ringR * Math.sin(Math.PI / ringPiers);
    for (const tierY of [-20, -6, 9, 24]) {
      stone.addBox(mx, tierY, mz, chord, 2.3, 3.8, stoneCool, -nextA);
    }

    if (i % 2 === 0) {
      const beamY = i % 4 === 0 ? 11.2 : -3.8;
      const bx = Math.sin(a) * (ringR - 5.5);
      const bz = -Math.cos(a) * (ringR - 5.5);
      stone.addBox(bx, beamY, bz, 0.72, 0.85, 9.5, oakBeam, rotY);
      stone.addHangingChain(
        Math.sin(a) * (ringR - 9.2),
        beamY - 0.3,
        beamY - 22,
        -Math.cos(a) * (ringR - 9.2),
        0.09
      );
    }
  }

  // Far outer stratified cliff silhouettes (R = 58 m) with open sky/mist gaps between them
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.26;
    const r = 58 + (i % 2) * 4;
    stone.addBox(Math.sin(a) * r, -6 + (i % 3) * 8, -Math.cos(a) * r, 22, 60, 9, stoneDark, -a);
  }

  // =========================================================================
  // 2. SECTOR A (0° / -Z): AQUEDUCT CROSSING — Curved Arched Viaducts
  // =========================================================================
  stone.addBox(-4.4, -3.5, -4.8, 1.5, 22, 1.8, stoneWarm, 0.14);
  stone.addBox(5.0, -5.0, -6.4, 1.9, 26, 2.2, stoneCool, -0.18);
  stone.addHangingChain(-1.65, 10.5, -18.0, -3.2, 0.042);
  stone.addHangingChain(2.4, 13.0, -22.0, -5.1, 0.052);

  stone.addArchedBridge(0.5, -1.6, -15.2, 34, 2.6, 30, 0.16, 4, stoneWarm);
  addEmberLantern(-4.2, 0.35, -14.2, 0.22);
  addEmberLantern(7.8, 0.35, -16.1, 0.24);

  stone.addArchedBridge(-2.0, 10.5, -26.5, 48, 3.2, 42, -0.22, 5, stoneCool);
  addEmberLantern(2.6, 12.3, -25.4, 0.28);

  stone.addArchedBridge(1.5, -14.5, -21.0, 36, 2.4, 20, 0.34, 3, stoneDark);
  addEmberLantern(-6.5, -12.8, -18.8, 0.24);

  const emitWaterfall = (x: number, topY: number, bottomY: number, z: number, width: number, rotY: number) => {
    const h = topY - bottomY;
    const plane = new THREE.PlaneGeometry(width, h, 1, 1);
    plane.rotateY(rotY);
    plane.translate(x, (topY + bottomY) * 0.5, z);
    water.add(plane, 0.72, 0.82, 0.92, 0.95);
  };
  emitWaterfall(-11.2, 10.0, -32.0, -24.0, 2.4, 0.32);
  emitWaterfall(13.8, -1.8, -32.0, -17.5, 1.7, -0.28);

  // =========================================================================
  // 3. SECTOR B (+120°): CISTERN SHAFT — Stacked Well Galleries & Timber Hoists
  // =========================================================================
  const secB = new THREE.Matrix4().makeRotationY(-VISTA_MOTIF_YAW.cistern_shaft);
  const placeInSector = (m: THREE.Matrix4, lx: number, ly: number, lz: number) =>
    new THREE.Vector3(lx, ly, lz).applyMatrix4(m);

  {
    const pNear = placeInSector(secB, 3.8, -2, -4.6);
    stone.addBox(pNear.x, pNear.y, pNear.z, 1.7, 24, 1.9, stoneWarm, -VISTA_MOTIF_YAW.cistern_shaft + 0.2);
    const pChain = placeInSector(secB, -1.9, 0, -3.5);
    stone.addHangingChain(pChain.x, 12, -22, pChain.z, 0.046);

    const pBridge = placeInSector(secB, 0, -5.5, -16.5);
    stone.addArchedBridge(pBridge.x, pBridge.y, pBridge.z, 32, 2.8, 28, -VISTA_MOTIF_YAW.cistern_shaft - 0.14, 3, stoneCool);
    const pHigh = placeInSector(secB, 1.5, 7.5, -23.0);
    stone.addArchedBridge(pHigh.x, pHigh.y, pHigh.z, 40, 2.6, 38, -VISTA_MOTIF_YAW.cistern_shaft + 0.25, 4, stoneWarm);

    const pGantry = placeInSector(secB, -5.2, 4.2, -13.5);
    stone.addBox(pGantry.x, pGantry.y, pGantry.z, 1.1, 1.2, 11.0, oakBeam, -VISTA_MOTIF_YAW.cistern_shaft + 0.3);
    const pGChain = placeInSector(secB, -3.8, 0, -9.2);
    stone.addHangingChain(pGChain.x, 4.0, -26.0, pGChain.z, 0.075);

    const pE1 = placeInSector(secB, -3.2, -3.6, -15.6);
    addEmberLantern(pE1.x, pE1.y, pE1.z, 0.23);
    const pE2 = placeInSector(secB, 8.2, 9.3, -22.2);
    addEmberLantern(pE2.x, pE2.y, pE2.z, 0.26);

    const pWf = placeInSector(secB, 9.4, 0, -22.5);
    emitWaterfall(pWf.x, 18.0, -32.0, pWf.z, 2.6, -VISTA_MOTIF_YAW.cistern_shaft - 0.35);
  }

  // =========================================================================
  // 4. SECTOR C (+240°): STAIR CHASM — Piranesi / Escher Criss-Crossing Stairs
  // =========================================================================
  const secC = new THREE.Matrix4().makeRotationY(-VISTA_MOTIF_YAW.stair_chasm);
  {
    const tL = placeInSector(secC, -9.5, 0, -16.5);
    const tR = placeInSector(secC, 10.5, 2, -20.5);
    const tFar = placeInSector(secC, 0.5, 5, -30.0);
    stone.addBox(tL.x, tL.y, tL.z, 4.6, 64, 4.6, stoneWarm, -VISTA_MOTIF_YAW.stair_chasm + 0.12);
    stone.addBox(tR.x, tR.y, tR.z, 5.2, 68, 5.2, stoneCool, -VISTA_MOTIF_YAW.stair_chasm - 0.18);
    stone.addBox(tFar.x, tFar.y, tFar.z, 6.2, 72, 6.2, stoneDark, -VISTA_MOTIF_YAW.stair_chasm);

    const s1a = placeInSector(secC, -9.5, -10.0, -16.5);
    const s1b = placeInSector(secC, 10.5, 2.0, -20.5);
    stone.addStairFlight(s1a.x, s1a.y, s1a.z, s1b.x, s1b.y, s1b.z, 2.4, stoneWarm);

    const s2a = placeInSector(secC, 10.5, 2.5, -20.5);
    const s2b = placeInSector(secC, -9.5, 13.5, -16.5);
    stone.addStairFlight(s2a.x, s2a.y, s2a.z, s2b.x, s2b.y, s2b.z, 2.2, stoneCool);

    const s3a = placeInSector(secC, -9.5, -18.5, -16.5);
    const s3b = placeInSector(secC, 0.5, -6.5, -30.0);
    stone.addStairFlight(s3a.x, s3a.y, s3a.z, s3b.x, s3b.y, s3b.z, 2.5, stoneDark);

    const pChain = placeInSector(secC, 1.8, 0, -3.4);
    stone.addHangingChain(pChain.x, 11.0, -20.0, pChain.z, 0.044);

    const pE1 = placeInSector(secC, -7.2, -8.8, -15.5);
    addEmberLantern(pE1.x, pE1.y, pE1.z, 0.23);
    const pE2 = placeInSector(secC, 8.2, 3.5, -19.2);
    addEmberLantern(pE2.x, pE2.y, pE2.z, 0.24);
    const pE3 = placeInSector(secC, 0.5, -5.0, -27.2);
    addEmberLantern(pE3.x, pE3.y, pE3.z, 0.28);

    const pWf = placeInSector(secC, -13.0, 0, -24.5);
    emitWaterfall(pWf.x, 16.0, -32.0, pWf.z, 2.1, -VISTA_MOTIF_YAW.stair_chasm + 0.4);
  }

  // =========================================================================
  // 5. VERTICAL ABYSS SHAFT DIRECTLY BELOW (0, 0, 0) — for `abyss_grate` & Lift
  // =========================================================================
  const shaftTiers = [
    { y: -5.4, half: 1.55, thick: 0.45, h: 0.55 },
    { y: -8.4, half: 2.35, thick: 0.65, h: 0.72 },
    { y: -12.5, half: 3.9, thick: 0.95, h: 0.95 },
    { y: -17.8, half: 6.2, thick: 1.35, h: 1.3 },
    { y: -24.0, half: 9.8, thick: 1.85, h: 1.75 },
  ];
  for (const t of shaftTiers) {
    const span = t.half * 2 + t.thick;
    stone.addBox(0, t.y, -t.half, span, t.h, t.thick, stoneWarm);
    stone.addBox(0, t.y, t.half, span, t.h, t.thick, stoneWarm);
    stone.addBox(-t.half, t.y, 0, t.thick, t.h, t.half * 2, stoneCool);
    stone.addBox(t.half, t.y, 0, t.thick, t.h, t.half * 2, stoneCool);
  }
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      stone.addBox(sx * 4.4, -20.5, sz * 4.4, 1.35, 25, 1.35, stoneDark);
    }
  }
  stone.addBox(0, -7.1, 0.75, 3.6, 0.24, 0.26, oakBeam, 0.12);
  stone.addBox(-0.85, -10.8, -0.45, 0.34, 0.32, 6.2, oakBeam, -0.18);
  stone.addHangingChain(0.58, -4.6, -28.0, -0.62, 0.036);
  stone.addHangingChain(-0.92, -6.2, -31.0, 0.84, 0.045);

  stone.addArchedBridge(0, -24.5, -1.2, 24, 2.2, 10, 0.42, 3, stoneDark);
  addEmberLantern(3.8, -22.9, -2.6, 0.24);
  addEmberLantern(-5.2, -22.9, 1.8, 0.24);

  // =========================================================================
  // 6. FLOODED CISTERN BASIN FLOOR (y = -32 m) & FAR MIST DOME (R = 78 m)
  // =========================================================================
  const basinGeo = new THREE.CircleGeometry(78, 32);
  basinGeo.rotateX(-Math.PI / 2);
  basinGeo.translate(0, -32.0, 0);
  water.add(basinGeo, 0.22, 0.30, 0.38, 1.0);

  const mistDome = new THREE.SphereGeometry(78, 24, 16);
  mistDome.scale(1.0, 0.82, 1.0);

  const masonry = stone.build(emberPositions);
  const waterGeo = water.build();
  const embersGeo = embers.build();

  const countTris = (g: THREE.BufferGeometry) =>
    g.index ? g.index.count / 3 : (g.getAttribute("position")?.count ?? 0) / 3;

  const triangleCount = Math.round(
    countTris(masonry) + countTris(mistDome) + countTris(waterGeo) + countTris(embersGeo)
  );

  return {
    masonry,
    mistDome,
    water: waterGeo,
    embers: embersGeo,
    triangleCount,
    dispose() {
      masonry.dispose();
      mistDome.dispose();
      waterGeo.dispose();
      embersGeo.dispose();
    },
  };
}
