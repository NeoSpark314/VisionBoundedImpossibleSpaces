import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { VistaMotif } from "../../generators/core/types.js";
import {
  CABLEWAY_LOWER_MOUTH,
  CABLEWAY_UPPER_MOUTH,
} from "./liftCableway.js";

export interface SunkenCisternGeometries {
  readonly masonry: THREE.BufferGeometry;
  readonly mistDome: THREE.BufferGeometry;
  readonly water: THREE.BufferGeometry;
  readonly shafts: THREE.BufferGeometry;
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

/** Deterministic pseudo-random helper for jagged quarry cliff stratification. */
function qRand(a: number, b: number): number {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

/** Deterministic vertex-colored non-indexed BufferGeometry collector for ultra-low-draw-call vistas. */
export class VistaCollector {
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

  /**
   * Stepped, craggy stratified limestone cliff column built from displaced faceted rock prisms
   * so cavern walls read as angular living quarry bedrock rather than rectangular boxes.
   */
  addCliffCrag(
    cx: number,
    bottomY: number,
    topY: number,
    cz: number,
    baseW: number,
    baseD: number,
    rotY: number,
    seed: number,
    tone: readonly [number, number, number],
    overhangTop = false
  ): void {
    const tiers = 4;
    const totalH = topY - bottomY;
    const tierH = totalH / tiers;
    const dirX = Math.sin(-rotY);
    const dirZ = Math.cos(-rotY);
    for (let t = 0; t < tiers; t++) {
      const frac = t / (tiers - 1);
      // Lower cliff widens into rocky talus ledges; optional upper overhang leans inward toward sinkhole
      const stepIn = overhangTop && frac > 0.62 ? (frac - 0.62) * 7.2 : (1 - frac) * 2.1;
      const jitter = (qRand(seed, t * 7 + 1) - 0.5) * 1.6;
      const rBot = 0.58 * (0.86 + 0.28 * qRand(seed, t * 11 + 3));
      const rTop = rBot * (overhangTop && frac > 0.62 ? 1.12 : 0.84 + 0.16 * qRand(seed, t * 13 + 5));
      const h = tierH * 1.16;
      const shade = 0.78 + 0.26 * qRand(seed, t * 19 + 4) + (t === tiers - 1 ? 0.08 : 0);

      // Displaced 7-sided flat-faceted quarry boulder prism
      const prism = new THREE.CylinderGeometry(rTop, rBot, h, 7, 2);
      const nonIdx = prism.toNonIndexed();
      prism.dispose();
      const pos = nonIdx.getAttribute("position");
      for (let i = 0; i < pos.count; i++) {
        const vx = pos.getX(i);
        const vy = pos.getY(i);
        const vz = pos.getZ(i);
        const ang = Math.atan2(vz, vx);
        const qAng = Math.round((ang / (Math.PI * 2)) * 7);
        const qY = Math.round((vy / h) * 2);
        const radScale = 0.74 + 0.50 * qRand(seed + t * 37, qAng * 13 + qY * 29);
        const yOff = (qRand(seed + t * 41, qAng * 7 + qY * 19) - 0.5) * (h * 0.14);
        pos.setXYZ(i, vx * baseW * radScale, vy + yOff, vz * baseD * radScale);
      }
      nonIdx.rotateZ((qRand(seed, t * 23 + 9) - 0.5) * 0.08);
      nonIdx.rotateY(rotY + (qRand(seed, t * 29 + 6) - 0.5) * 0.45);
      nonIdx.translate(
        cx + dirX * (stepIn + jitter * 0.4),
        bottomY + (t + 0.5) * tierH,
        cz + dirZ * (stepIn + jitter * 0.4)
      );
      nonIdx.computeVertexNormals();
      this.add(nonIdx, tone[0] * shade, tone[1] * shade, tone[2] * shade, 0.64);
    }
  }

  /**
   * Monumental Piranesi arched stone viaduct (battered piers + curved voussoir arch rings + parapet).
   * Pass `brokenBay` to omit one central bay and sculpt jagged broken-arch abutments (as in `vista_balcony_lift.png`).
   */
  addArchedBridge(
    cx: number,
    cy: number,
    cz: number,
    spanLen: number,
    width: number,
    pierDrop: number,
    rotY: number,
    arches: number,
    tone: readonly [number, number, number],
    brokenBay = -1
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

    const bayW = spanLen / arches;
    const pierW = Math.min(1.85, bayW * 0.27);
    const clear = bayW - pierW;
    const archR = clear * 0.5;
    const springY = -archR - 0.55;

    // Roadway / aqueduct deck + chunky stone parapets (split cleanly when a central bay has collapsed)
    if (brokenBay < 0) {
      emitLocal(0, 0.38, 0, spanLen, 0.76, width, 1.05);
      emitLocal(0, 1.06, -width * 0.44, spanLen, 0.68, width * 0.16, 1.12);
      emitLocal(0, 1.06, width * 0.44, spanLen, 0.68, width * 0.16, 1.12);
    } else {
      const gapL = -spanLen * 0.5 + brokenBay * bayW + bayW * 0.22;
      const gapR = -spanLen * 0.5 + (brokenBay + 1) * bayW - bayW * 0.22;
      const leftLen = gapL - -spanLen * 0.5;
      const rightLen = spanLen * 0.5 - gapR;
      if (leftLen > 0.6) {
        const lcx = -spanLen * 0.5 + leftLen * 0.5;
        emitLocal(lcx, 0.38, 0, leftLen, 0.76, width, 1.05);
        emitLocal(lcx - 0.3, 1.06, -width * 0.44, leftLen - 0.6, 0.68, width * 0.16, 1.12);
        emitLocal(lcx - 0.3, 1.06, width * 0.44, leftLen - 0.6, 0.68, width * 0.16, 1.12);
      }
      if (rightLen > 0.6) {
        const rcx = gapR + rightLen * 0.5;
        emitLocal(rcx, 0.38, 0, rightLen, 0.76, width, 1.05);
        emitLocal(rcx + 0.3, 1.06, -width * 0.44, rightLen - 0.6, 0.68, width * 0.16, 1.12);
        emitLocal(rcx + 0.3, 1.06, width * 0.44, rightLen - 0.6, 0.68, width * 0.16, 1.12);
      }
    }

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
    const segChord = ((Math.PI * rMid) / segs) * 1.06;
    for (let i = 0; i < arches; i++) {
      const bx = -spanLen * 0.5 + (i + 0.5) * bayW;
      for (let k = 0; k < segs; k++) {
        // Leave the crown missing on a collapsed bay while keeping jagged lower arch stubs!
        if (i === brokenBay && k >= 2 && k <= segs - 3) continue;
        const ang = ((k + 0.5) / segs) * Math.PI;
        const vx = bx - Math.cos(ang) * rMid;
        const vy = springY + Math.sin(ang) * rMid;
        emitLocal(vx, vy, 0, segChord, voussoirThick, width * 1.02, 0.93 + 0.07 * Math.sin(ang), Math.PI * 0.5 - ang);
        const topY = vy + voussoirThick * 0.48;
        const topGap = 0.02 - topY;
        if (topGap > 0.08) {
          emitLocal(vx, topY + topGap * 0.5, 0, segChord * 0.92, topGap, width * 0.88, 0.84);
        }
      }
    }
  }

  /** Hanging forged-iron hoist chain column (low-poly faceted vertical cable + bulky alternating links). */
  addHangingChain(x: number, topY: number, bottomY: number, z: number, radius = 0.045): void {
    const len = topY - bottomY;
    if (len <= 0.5) return;
    const core = new THREE.CylinderGeometry(radius * 0.52, radius * 0.52, len, 5, 1);
    core.translate(x, (topY + bottomY) * 0.5, z);
    this.add(core, 0.21, 0.20, 0.19, 0.65);

    const step = Math.max(0.45, radius * 11);
    const count = Math.min(30, Math.floor(len / step));
    for (let i = 0; i < count; i++) {
      const y = topY - (i + 0.5) * step;
      const link = new THREE.BoxGeometry(
        i % 2 === 0 ? radius * 2.4 : radius * 1.15,
        step * 0.70,
        i % 2 === 0 ? radius * 1.15 : radius * 2.4
      );
      link.translate(x, y, z);
      this.add(link, 0.27, 0.24, 0.21, 0.68);
    }
  }

  /** Weathered cantilevered oak hoist jib crane with diagonal knee-brace & iron bracket. */
  addOakHoistCrane(x: number, y: number, z: number, reach: number, rotY: number): void {
    const oak: readonly [number, number, number] = [0.46, 0.35, 0.23];
    const iron: readonly [number, number, number] = [0.24, 0.22, 0.21];
    const m = new THREE.Matrix4().makeTranslation(x, y, z).multiply(new THREE.Matrix4().makeRotationY(rotY));
    const part = (lx: number, ly: number, lz: number, sx: number, sy: number, sz: number, tone: readonly [number, number, number], rx = 0) => {
      const g = new THREE.BoxGeometry(sx, sy, sz);
      if (rx !== 0) g.rotateX(rx);
      g.translate(lx, ly, lz);
      g.applyMatrix4(m);
      this.add(g, tone[0], tone[1], tone[2]);
    };
    // Wall post + horizontal jib beam + angled knee strut + iron pulley collar
    part(0, -reach * 0.35, 0, 0.55, reach * 1.1, 0.55, oak);
    part(0, 0.2, reach * 0.5, 0.48, 0.54, reach * 1.08, oak);
    part(0, -reach * 0.36, reach * 0.42, 0.38, 0.40, reach * 0.88, oak, -0.78);
    part(0, 0.2, reach * 0.92, 0.60, 0.64, 0.28, iron);
    const tip = new THREE.Vector3(0, -0.05, reach * 0.92).applyMatrix4(m);
    this.addHangingChain(tip.x, tip.y, tip.y - 16.0, tip.z, 0.058);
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
      const rail = new THREE.BoxGeometry(0.32, 1.02, totalLen);
      rail.translate(side * (width * 0.48), 0.66, 0);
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

    // Bake soft warm amber pools directly into vertex attribute `aGlow` (zero real-time lights!)
    if (emberLights) {
      const pos = merged.getAttribute("position");
      const glow = new Float32Array(pos.count);
      const glowRadius = 6.2;
      const radiusSq = glowRadius * glowRadius;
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
            const t = 1 - Math.sqrt(dSq) / glowRadius;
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
 * Designed for Quest 3 VR stereo (5 draw calls total, ~18–22k tris):
 * - Fuses rough stratified cliff-rock ledges and sinkhole overhangs with stacked Piranesi blind
 *   arches, intact & broken stone aqueducts, crooked Escher staircases, oak hoist cranes, frothy
 *   waterfalls + splash mist plumes, overhead sinkhole light shafts, and warm recessed lantern alcoves.
 * - Three distinct architectural sectors at 0°, 120°, and 240° (`aqueduct`, `cistern_shaft`, `stair_chasm`)
 *   plus a continuous 34 m vertical timber-braced flooded shaft directly beneath `(0, 0, 0)`.
 */
export function buildSunkenCisternGeometries(): SunkenCisternGeometries {
  const stone = new VistaCollector();
  const water = new VistaCollector();
  const shafts = new VistaCollector();
  const embers = new VistaCollector();
  const emberPositions: THREE.Vector3[] = [];

  const stoneWarm: readonly [number, number, number] = [0.60, 0.56, 0.50];
  const stoneCool: readonly [number, number, number] = [0.49, 0.52, 0.55];
  const stoneRock: readonly [number, number, number] = [0.44, 0.45, 0.46];
  const stoneDark: readonly [number, number, number] = [0.35, 0.37, 0.40];
  const oakBeam: readonly [number, number, number] = [0.45, 0.34, 0.23];
  const ironDark: readonly [number, number, number] = [0.24, 0.22, 0.21];
  const emberGold: readonly [number, number, number] = [1.0, 0.64, 0.22];

  /**
   * Place a soft 3-plane crossed radial warm-amber glow sprite (visible smoothly from all VR angles)
   * optionally framed inside a dark recessed stone arch alcove for grounded Piranesi storytelling.
   */
  const addEmberAlcove = (x: number, y: number, z: number, facingYaw: number, scale = 1.15, withArch = true) => {
    emberPositions.push(new THREE.Vector3(x, y, z));
    // 3 crossed soft glow cards (no hard polygon edges, reads like warm oil-lamp bounce from every angle)
    for (let p = 0; p < 3; p++) {
      const card = new THREE.PlaneGeometry(scale * 1.45, scale * 1.45);
      card.rotateY((p * Math.PI) / 3);
      card.translate(x, y, z);
      embers.add(card, emberGold[0], emberGold[1], emberGold[2], 1.0);
    }
    if (withArch) {
      const m = new THREE.Matrix4().makeTranslation(x, y, z).multiply(new THREE.Matrix4().makeRotationY(facingYaw));
      const frame = (lx: number, ly: number, lz: number, sx: number, sy: number, sz: number, tone: readonly [number, number, number]) => {
        const g = new THREE.BoxGeometry(sx, sy, sz);
        g.translate(lx, ly, lz);
        g.applyMatrix4(m);
        stone.add(g, tone[0], tone[1], tone[2]);
      };
      // Recessed stone jambs, sill, lintel & dark interior back behind the warm glow
      frame(-1.05, 0.1, 0, 0.55, 2.7, 1.2, stoneWarm);
      frame(1.05, 0.1, 0, 0.55, 2.7, 1.2, stoneWarm);
      frame(0, 1.55, 0, 2.75, 0.65, 1.25, stoneWarm);
      frame(0, -1.25, 0.15, 2.8, 0.45, 1.4, stoneDark);
      frame(0, 0.1, -0.65, 2.2, 2.6, 0.35, stoneDark);
    } else {
      // Compact bridge parapet lantern post
      stone.addBox(x, y - 0.42, z, 0.16, 0.72, 0.16, ironDark);
    }
  };

  /** Emit a frothy translucent waterfall curtain (encoded in `shafts` with b = 1) + splash mist. */
  const emitWaterfall = (
    x: number,
    topY: number,
    bottomY: number,
    z: number,
    width: number,
    rotY: number,
    withSpillLip = false
  ) => {
    const h = topY - bottomY;
    if (withSpillLip) {
      stone.addBox(x, topY + 0.18, z, width * 1.18, 0.55, 1.35, stoneDark, rotY);
    }

    const plane = new THREE.PlaneGeometry(width, h, 1, 1);
    plane.rotateY(rotY);
    plane.translate(x, (topY + bottomY) * 0.5, z);
    // vColor = (0, 0, 1) -> frothy translucent waterfall branch in `shafts` shader
    shafts.add(plane, 0.0, 0.0, 1.0, 1.0);

    // Crossed billowing splash-mist cards at the foot of the waterfall (vColor = (0, 1, 0))
    const mistW = width * 3.8;
    const mistH = Math.min(12.0, h * 0.34);
    for (const ang of [rotY, rotY + Math.PI * 0.5]) {
      const mCard = new THREE.PlaneGeometry(mistW, mistH);
      mCard.rotateY(ang);
      mCard.translate(x, bottomY + mistH * 0.42, z);
      shafts.add(mCard, 0.0, 1.0, 0.0, 1.0);
    }
  };

  /** Emit a diagonal overhead sinkhole volumetric light shaft (encoded by vColor.r = 1.0). */
  const emitLightShaft = (
    topX: number,
    topZ: number,
    bottomX: number,
    bottomZ: number,
    topY: number,
    bottomY: number,
    width: number
  ) => {
    const dx = bottomX - topX;
    const dy = topY - bottomY;
    const dz = bottomZ - topZ;
    const len = Math.hypot(dx, dy, dz);
    const cx = (topX + bottomX) * 0.5;
    const cy = (topY + bottomY) * 0.5;
    const cz = (topZ + bottomZ) * 0.5;
    const dir = new THREE.Vector3(dx, -dy, dz).normalize();
    const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir);

    for (const spin of [0, Math.PI * 0.5]) {
      const beam = new THREE.PlaneGeometry(width, len);
      beam.rotateY(spin);
      beam.applyQuaternion(quat);
      beam.translate(cx, cy, cz);
      shafts.add(beam, 1.0, 1.0, 1.0, 1.0);
    }
  };

  // =========================================================================
  // 1. LIVING STRATIFIED CLIFF RING & PIRANESI GALLERIES (R = 34..42 m)
  // =========================================================================
  const ringPiers = 12;
  const ringR = 35.5;
  for (let i = 0; i < ringPiers; i++) {
    const a = (i / ringPiers) * Math.PI * 2;
    const x = Math.sin(a) * ringR;
    const z = -Math.cos(a) * ringR;
    const rotY = -a;
    const pierTone = i % 2 === 0 ? stoneWarm : stoneCool;

    // Monumental quarry pier fused with a stepped craggy cliff buttress & sinkhole ceiling overhang
    stone.addBox(x, 0, z, 4.8, 70, 5.2, pierTone, rotY);
    stone.addCliffCrag(
      Math.sin(a) * (ringR + 3.2),
      -34,
      42,
      -Math.cos(a) * (ringR + 3.2),
      11.5,
      8.5,
      rotY,
      i * 17 + 5,
      stoneRock,
      true
    );

    // Connecting curved-feel open gallery arcades between piers (leaving misty rock bays open)
    const nextA = ((i + 0.5) / ringPiers) * Math.PI * 2;
    const mx = Math.sin(nextA) * (ringR + 0.8);
    const mz = -Math.cos(nextA) * (ringR + 0.8);
    const chord = 2 * ringR * Math.sin(Math.PI / ringPiers);
    for (const tierY of [-19, -5.5, 9.5, 23]) {
      stone.addBox(mx, tierY, mz, chord, 2.2, 3.6, stoneCool, -nextA);
    }
    // Mid-bay gallery dividing mullion pier for authentic Piranesi rhythm
    stone.addBox(mx, 2.0, mz, 1.9, 28, 3.2, stoneDark, -nextA);

    if (i % 3 === 1) {
      // Recessed warm gallery alcove tucked high inside the outer rock arcade
      const ax = Math.sin(nextA) * (ringR - 1.2);
      const az = -Math.cos(nextA) * (ringR - 1.2);
      addEmberAlcove(ax, i % 2 === 0 ? 11.4 : -3.4, az, -nextA, 1.45, true);
    }
  }

  // Far jagged outer cliff silhouettes (R = 54 m) framing the misty upper sinkhole chasm
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.22;
    const r = 53 + (i % 2) * 5;
    stone.addCliffCrag(
      Math.sin(a) * r,
      -34,
      46,
      -Math.cos(a) * r,
      20,
      11,
      -a,
      i * 31 + 13,
      stoneDark,
      true
    );
  }

  // Overhead volumetric sinkhole light shafts streaming diagonally across all 3 sectors
  emitLightShaft(-4, -14, 3, -21, 44, -18, 13.0);
  emitLightShaft(10, -10, 16, -16, 44, -16, 11.5);
  emitLightShaft(-13, 9, -19, 15, 44, -16, 12.0);
  emitLightShaft(4, 14, 9, 21, 44, -18, 12.0);
  emitLightShaft(-2, 16, 2, 22, 44, -16, 11.0);
  emitLightShaft(0, -1, 1, -2, 38, -28, 9.5);

  // =========================================================================
  // 2. SECTOR A (0° / -Z): AQUEDUCT CROSSING — Matching `vista_window.png`
  // =========================================================================
  // Near-field craggy stereo rock flanks + thick hanging hoist chains (2.8..6.5 m)
  stone.addCliffCrag(-5.2, -24, 12, -5.4, 2.7, 2.4, 0.24, 101, stoneWarm, false);
  stone.addCliffCrag(5.8, -26, 14, -7.0, 3.0, 2.8, -0.22, 102, stoneCool, false);
  stone.addHangingChain(-1.45, 11.5, -18.0, -3.1, 0.044);
  stone.addHangingChain(2.55, 13.5, -22.0, -5.3, 0.052);

  // Foreground crooked stone arch bridge & oak hoist jib crane on right cliff
  stone.addArchedBridge(0.4, -2.2, -13.8, 30, 2.4, 28, 0.22, 3, stoneWarm);
  stone.addOakHoistCrane(6.4, 2.8, -11.4, 4.2, -1.85);
  addEmberAlcove(-4.4, -0.5, -12.7, 0.22, 0.95, false);

  // Mid-distance sweeping multi-bay aqueduct + diagonal cliffside staircase ascending between tiers
  stone.addArchedBridge(-1.8, 8.8, -24.8, 46, 3.1, 40, -0.18, 5, stoneCool);
  stone.addStairFlight(-9.8, -1.6, -15.4, -1.5, 8.6, -24.4, 2.2, stoneWarm);
  addEmberAlcove(8.8, 1.4, -22.5, -0.35, 1.35, true);
  addEmberAlcove(2.2, 10.6, -23.6, -0.18, 1.05, false);

  // Deep lower span + backlit waterfalls pouring cleanly off the cliff ledges & aqueduct deck
  stone.addArchedBridge(1.5, -14.8, -21.0, 34, 2.4, 19, 0.32, 3, stoneDark);
  addEmberAlcove(-6.4, -13.1, -19.2, 0.32, 1.0, false);

  emitWaterfall(7.4, -1.8, -32.0, -14.8, 2.0, -0.34);
  emitWaterfall(-11.8, 8.4, -32.0, -24.5, 2.6, 0.30);

  // =========================================================================
  // 3. SECTOR B (+120°): BROKEN BRIDGE & CLIFF CHASM — Matching `vista_balcony_lift.png` (left)
  // =========================================================================
  const secB = new THREE.Matrix4().makeRotationY(-VISTA_MOTIF_YAW.cistern_shaft);
  const placeInSector = (m: THREE.Matrix4, lx: number, ly: number, lz: number) =>
    new THREE.Vector3(lx, ly, lz).applyMatrix4(m);
  const yawB = -VISTA_MOTIF_YAW.cistern_shaft;

  {
    // Dramatic flanking jagged cliff walls framing a deep central canyon
    const cL = placeInSector(secB, -7.8, 0, -9.5);
    const cR = placeInSector(secB, 8.2, 0, -10.2);
    stone.addCliffCrag(cL.x, -30, 18, cL.z, 5.6, 5.0, yawB + 0.35, 201, stoneRock, false);
    stone.addCliffCrag(cR.x, -30, 20, cR.z, 5.8, 5.2, yawB - 0.32, 202, stoneRock, false);

    // Near-field stereo chains right outside the balcony arch
    const pChain1 = placeInSector(secB, -0.9, 0, -3.3);
    const pChain2 = placeInSector(secB, 3.1, 0, -6.2);
    stone.addHangingChain(pChain1.x, 12.0, -20.0, pChain1.z, 0.048);
    stone.addHangingChain(pChain2.x, 14.0, -24.0, pChain2.z, 0.042);

    // Iconic COLLAPSED stone arch bridge (`brokenBay = 1`) with waterfall plunging right through the break!
    const pBroken = placeInSector(secB, 0, -4.4, -14.8);
    stone.addArchedBridge(pBroken.x, pBroken.y, pBroken.z, 26, 2.7, 26, yawB + 0.05, 3, stoneWarm, 1);

    // Rock-cut cliff staircase climbing up the right crag to a warm recessed cave doorway
    const st0 = placeInSector(secB, 5.6, -4.0, -14.5);
    const st1 = placeInSector(secB, 9.6, 2.4, -19.2);
    stone.addStairFlight(st0.x, st0.y, st0.z, st1.x, st1.y, st1.z, 2.3, stoneWarm);
    const pAlcR = placeInSector(secB, 10.6, 3.8, -20.2);
    addEmberAlcove(pAlcR.x, pAlcR.y, pAlcR.z, yawB - 0.55, 1.3, true);
    const pAlcL = placeInSector(secB, -10.8, 1.2, -16.2);
    addEmberAlcove(pAlcL.x, pAlcL.y, pAlcL.z, yawB + 0.55, 1.35, true);

    // Stacked twin Piranesi aqueducts rising deep behind the broken bridge
    const pMidAq = placeInSector(secB, 0, -2.5, -24.5);
    stone.addArchedBridge(pMidAq.x, pMidAq.y, pMidAq.z, 36, 2.5, 29, yawB - 0.06, 4, stoneCool);
    const pHighAq = placeInSector(secB, 0.6, 9.2, -26.0);
    stone.addArchedBridge(pHighAq.x, pHighAq.y, pHighAq.z, 40, 2.8, 38, yawB + 0.04, 4, stoneWarm);

    // Waterfall pouring continuously from the high aqueduct right down through the broken bridge gap!
    const pWfCenter = placeInSector(secB, 0.2, 0, -23.8);
    emitWaterfall(pWfCenter.x, 8.8, -32.0, pWfCenter.z, 2.8, yawB, false);
    const pWfLower = placeInSector(secB, 0.2, 0, -16.8);
    emitWaterfall(pWfLower.x, -4.6, -32.0, pWfLower.z, 2.2, yawB, false);
  }

  // =========================================================================
  // 4. SECTOR C (+240°): PIRANESI GALLERIES & STAIR CHASM — Matching `vista_balcony_lift.png` (right)
  // =========================================================================
  const secC = new THREE.Matrix4().makeRotationY(-VISTA_MOTIF_YAW.stair_chasm);
  const yawC = -VISTA_MOTIF_YAW.stair_chasm;
  {
    const tL = placeInSector(secC, -9.8, 0, -16.2);
    const tR = placeInSector(secC, 10.2, 0, -19.8);
    const tFar = placeInSector(secC, 0.4, 0, -29.5);
    stone.addCliffCrag(tL.x, -32, 30, tL.z, 6.2, 5.8, yawC + 0.18, 301, stoneRock, false);
    stone.addCliffCrag(tR.x, -32, 32, tR.z, 6.6, 6.0, yawC - 0.22, 302, stoneCool, false);
    stone.addBox(tFar.x, 4, tFar.z, 6.4, 70, 6.4, stoneDark, yawC);

    // Low dark stone arch framing the emerald water basin + upper Piranesi viaduct
    const pLowArch = placeInSector(secC, 0, -7.8, -14.8);
    stone.addArchedBridge(pLowArch.x, pLowArch.y, pLowArch.z, 22, 2.5, 24, yawC - 0.08, 2, stoneDark);
    const pTopAq = placeInSector(secC, -1.0, 9.8, -25.5);
    stone.addArchedBridge(pTopAq.x, pTopAq.y, pTopAq.z, 42, 2.9, 39, yawC + 0.12, 4, stoneCool);

    // Criss-crossing Escher staircases anchored cleanly inside the flanking rock towers + landing platform
    const s1a = placeInSector(secC, -8.8, -9.5, -16.2);
    const s1b = placeInSector(secC, 8.8, 2.2, -19.4);
    stone.addStairFlight(s1a.x, s1a.y, s1a.z, s1b.x, s1b.y, s1b.z, 2.4, stoneWarm);
    const pLand = placeInSector(secC, 9.4, 2.2, -19.5);
    stone.addBox(pLand.x, pLand.y, pLand.z, 3.6, 1.4, 3.6, stoneWarm, yawC - 0.15);

    const s2a = placeInSector(secC, 8.8, 2.8, -19.4);
    const s2b = placeInSector(secC, -8.8, 13.8, -16.2);
    stone.addStairFlight(s2a.x, s2a.y, s2a.z, s2b.x, s2b.y, s2b.z, 2.2, stoneCool);

    const pChain = placeInSector(secC, 1.8, 0, -3.4);
    stone.addHangingChain(pChain.x, 12.0, -21.0, pChain.z, 0.044);

    // Warm glowing recessed gallery alcoves on opposite cliff faces
    const pE1 = placeInSector(secC, -7.8, -7.8, -15.0);
    addEmberAlcove(pE1.x, pE1.y, pE1.z, yawC + 0.4, 1.2, true);
    const pE2 = placeInSector(secC, 8.8, 3.6, -18.2);
    addEmberAlcove(pE2.x, pE2.y, pE2.z, yawC - 0.45, 1.25, true);
    const pE3 = placeInSector(secC, 0.4, -4.6, -26.4);
    addEmberAlcove(pE3.x, pE3.y, pE3.z, yawC, 1.4, true);

    const pWfL = placeInSector(secC, -11.4, 0, -22.2);
    emitWaterfall(pWfL.x, 9.4, -32.0, pWfL.z, 2.5, yawC + 0.36);
    const pWfMid = placeInSector(secC, 1.8, 0, -18.2);
    emitWaterfall(pWfMid.x, -7.8, -32.0, pWfMid.z, 2.0, yawC - 0.10);
  }

  // =========================================================================
  // 5. LOWER CISTERN PIT DIRECTLY BELOW (0, 0, 0) (visible looking down from balconies & cableway)
  // =========================================================================
  const shaftTiers = [
    { y: -5.4, half: 1.50, thick: 0.46, h: 0.58 },
    { y: -8.4, half: 2.30, thick: 0.65, h: 0.76 },
    { y: -12.4, half: 3.75, thick: 0.95, h: 0.98 },
    { y: -17.6, half: 5.95, thick: 1.35, h: 1.35 },
    { y: -23.8, half: 9.40, thick: 1.85, h: 1.80 },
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
      stone.addCliffCrag(sx * 4.4, -32, -6.5, sz * 4.4, 2.1, 2.1, sx * sz * 0.25, 400 + sx * 3 + sz, stoneDark, false);
    }
  }

  // Staggered weathered oak timber cross-braces with forged-iron strap collars spanning the vertical shaft!
  const addShaftBrace = (y: number, span: number, rotY: number, offsetZ: number) => {
    const m = new THREE.Matrix4().makeTranslation(0, y, offsetZ).multiply(new THREE.Matrix4().makeRotationY(rotY));
    const emit = (lx: number, ly: number, lz: number, sx: number, sy: number, sz: number, tone: readonly [number, number, number]) => {
      const g = new THREE.BoxGeometry(sx, sy, sz);
      g.translate(lx, ly, lz);
      g.applyMatrix4(m);
      stone.add(g, tone[0], tone[1], tone[2]);
    };
    emit(0, 0, 0, span, 0.26, 0.28, oakBeam);
    // Forged-iron reinforcement collars near both ends & center
    for (const frac of [-0.36, 0, 0.36]) {
      emit(span * frac, 0, 0, 0.14, 0.30, 0.32, ironDark);
    }
  };
  addShaftBrace(-6.4, 3.4, 0.14, 0.38);
  addShaftBrace(-9.6, 5.2, Math.PI * 0.5 - 0.16, -0.45);
  addShaftBrace(-13.8, 8.2, -0.22, 0.65);

  // Heavy forged hoist chain plunging straight down near the center of the grate for instant vertigo!
  stone.addHangingChain(0.28, -4.4, -31.0, -0.24, 0.042);
  stone.addHangingChain(-0.92, -6.2, -31.0, 0.84, 0.048);

  // Lower arched viaduct + two warm glowing recessed archways visible down inside the vertical shaft
  stone.addArchedBridge(0, -24.2, -1.0, 22, 2.2, 10, 0.42, 3, stoneDark);
  addEmberAlcove(1.3, -10.6, -2.0, 0.0, 1.05, true);
  addEmberAlcove(-2.2, -17.6, 3.2, Math.PI, 1.25, true);
  addEmberAlcove(3.2, -22.5, -2.2, 0.42, 1.0, false);

  // Thin vertical shaft waterfalls pouring down opposite sides of the pit
  emitWaterfall(-2.6, -8.5, -32.0, -1.8, 1.15, 0.78);
  emitWaterfall(3.4, -12.0, -32.0, 2.6, 1.35, -2.35);

  // =========================================================================
  // 5b. QUARRY CABLEWAY — Sculpted Upper Departure Bastion, Twin Haulage Cables,
  //     and Vaulted Cliffside Lower Receiving Gatehouse
  //     Strictly aligned to `liftCableway.ts` waypoints with guaranteed flight-corridor clearance!
  // =========================================================================
  {
    /** Emit a true segmented curved limestone arch ring spanning across X at `(cx, springY, cz)`. */
    const emitStoneArchRing = (
      cx: number,
      springY: number,
      cz: number,
      innerRadius: number,
      ringThick: number,
      depthZ: number,
      segments: number,
      tone: readonly [number, number, number],
      withKeystone = true
    ) => {
      const rMid = innerRadius + ringThick * 0.5;
      const segArc = (Math.PI * rMid) / segments;
      for (let i = 0; i < segments; i++) {
        const a = ((i + 0.5) / segments) * Math.PI;
        const bx = cx + Math.cos(a) * rMid;
        const by = springY + Math.sin(a) * rMid;
        const isKey = withKeystone && i === Math.floor(segments / 2);
        // Alternating voussoir depths prevent any coplanar Z-fighting between neighboring stones
        const w = segArc * (isKey ? 1.14 : 1.04);
        const h = ringThick * (isKey ? 1.32 : i % 2 === 0 ? 1.02 : 0.96);
        const d = depthZ * (isKey ? 1.14 : i % 2 === 0 ? 1.0 : 0.94);
        const vTone = isKey ? stoneWarm : i % 2 === 0 ? tone : stoneCool;
        stone.addBox(bx, by, cz, w, h, d, vTone, 0, a - Math.PI * 0.5);
      }
    };

    /** Emit a forged-iron hanging beacon cage (compact silhouette + warm radial glow; near bounce is per-pixel!). */
    const emitHangingBeacon = (x: number, y: number, z: number, bracketDirX: number, scale = 0.85) => {
      // Wall iron bracket arm + drop chain + forged lantern cage (strictly disjoint vertical bands)
      stone.addBox(x + bracketDirX * 0.42, y + 0.58, z, 0.88, 0.12, 0.14, ironDark);
      stone.addBox(x, y + 0.37, z, 0.08, 0.28, 0.08, ironDark);
      stone.addBox(x, y + 0.18, z, 0.36, 0.08, 0.36, ironDark);
      stone.addBox(x, y - 0.24, z, 0.32, 0.08, 0.32, ironDark);
      for (let p = 0; p < 3; p++) {
        const card = new THREE.PlaneGeometry(scale * 1.18, scale * 1.18);
        card.rotateY((p * Math.PI) / 3);
        card.translate(x, y, z);
        embers.add(card, emberGold[0], emberGold[1], emberGold[2], 1.0);
      }
    };

    /** Emit a cylindrical forged-iron cableway sheave pulley wheel mounted along X. */
    const emitSheaveWheel = (cx: number, cy: number, cz: number, radius = 0.34) => {
      const wheel = new THREE.CylinderGeometry(radius, radius, 0.14, 14);
      wheel.rotateZ(Math.PI * 0.5);
      wheel.translate(cx, cy, cz);
      stone.add(wheel, ironDark[0], ironDark[1], ironDark[2], 0.72);
    };

    const ux = CABLEWAY_UPPER_MOUTH.x;
    const uy = CABLEWAY_UPPER_MOUTH.y; // 17.0
    const uz = CABLEWAY_UPPER_MOUTH.z; // 3.0

    // --- UPPER DEPARTURE CLIFF HOIST-HOUSE BASTION (hollow |x| <= 2.5 m clear of vertical shaft!) ---
    for (const sx of [-1, 1]) {
      // Heavy stepped limestone bastion piers (`|x| = 2.50..4.90`, `z = -0.40..6.00`, `y = 17.40..27.00`)
      stone.addBox(ux + sx * 3.7, uy + 5.2, uz - 0.2, 2.4, 9.6, 6.4, stoneWarm);
      stone.addBox(ux + sx * 3.55, uy + 1.2, uz + 2.45, 1.9, 2.4, 1.9, stoneDark); // Stepped stone corbel
      stone.addCliffCrag(ux + sx * 6.8, uy - 12, uy + 16, uz - 1.2, 4.6, 4.8, sx * 0.28, 490 + sx, stoneRock, false);
      emitHangingBeacon(ux + sx * 2.55, uy + 3.4, uz + 2.95, sx, 0.78);
    }
    // Rear cliff bulkhead strictly behind piers (`z = -2.65..-0.45`) & overhanging parapet cap (`|x| = 5.10`)
    stone.addBox(ux, uy + 5.2, uz - 4.55, 10.2, 9.6, 2.2, stoneCool);
    emitStoneArchRing(ux, uy + 4.4, uz + 2.2, 2.7, 1.15, 1.8, 9, stoneWarm, true);
    stone.addBox(ux, uy + 8.3, uz + 0.25, 10.2, 2.2, 6.3, stoneDark);
    // Overhead forged-iron departure winch beam + twin sheave wheels (`z = 5.5, y = 21.8`)
    stone.addBox(ux, uy + 4.8, uz + 2.5, 4.96, 0.36, 0.42, ironDark);
    emitSheaveWheel(-0.42, uy + 4.8, uz + 2.5, 0.34);
    emitSheaveWheel(0.42, uy + 4.8, uz + 2.5, 0.34);

    // --- TWIN TAUT FORGED-IRON OVERHEAD HAULAGE CABLES ---
    const lx = CABLEWAY_LOWER_MOUTH.x;
    const ly = CABLEWAY_LOWER_MOUTH.y; // 6.5
    const lz = CABLEWAY_LOWER_MOUTH.z; // 21.0
    const lfY = ly - 3.6; // 2.9 — Gatehouse dock curb reference level (shaft descends below to CABLEWAY_LOWER_FLOOR)

    const archSpringY = ly + 5.0; // 11.5 m -> crown at 14.35 m (> 2.2 m clear above incoming lift hull!)
    const winchY = ly + 7.2; // 13.7 m -> sheaves tucked cleanly inside the lofty vaulted arch crown

    const cStartPt = new THREE.Vector3(0, uy + 4.8, uz + 2.5);
    const cEndPt = new THREE.Vector3(0, winchY, lz - 3.2);
    const cMid = new THREE.Vector3().addVectors(cStartPt, cEndPt).multiplyScalar(0.5);
    const cDir = new THREE.Vector3().subVectors(cEndPt, cStartPt);
    const cLen = cDir.length();
    cDir.divideScalar(cLen);
    const cQuat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), cDir);
    for (const cx of [-0.42, 0.42]) {
      const cyl = new THREE.CylinderGeometry(0.052, 0.052, cLen, 6, 1);
      cyl.applyQuaternion(cQuat);
      cyl.translate(cx, cMid.y, cMid.z);
      stone.add(cyl, ironDark[0], ironDark[1], ironDark[2], 0.72);
    }

    // --- MONUMENTAL VAULTED LOWER RECEIVING GATEHOUSE (`|x| >= 2.2 m` & `z <= 19.1` / `z >= 23.2` clear!) ---
    // 1. Flanking stepped buttress piers + organic cliff rock framing the chasm approach
    for (const sx of [-1, 1]) {
      // Main inner portal pier (`|x| = 2.75..4.95 m`, `z = 17.50..25.70`) descending deep into flooded basin
      stone.addBox(lx + sx * 3.85, -9.5, lz + 0.6, 2.2, 46.0, 8.2, stoneCool);
      // Protruding front chamfered buttress nose (`|x| = 2.84..4.84`, `z = 15.88..17.48`) — zero coplanar overlap!
      stone.addBox(lx + sx * 3.84, -8.0, lz - 4.32, 2.0, 42.5, 1.6, stoneRock);
      // Stepped stone pier plinths & arch springer capitals (`y = archSpringY`, cleanly butt-jointed at z = 18.6)
      stone.addBox(lx + sx * 3.45, archSpringY - 0.15, lz - 3.6, 2.5, 0.68, 2.38, stoneWarm);
      stone.addBox(lx + sx * 3.45, archSpringY - 0.15, lz + 0.52, 2.4, 0.62, 5.8, stoneCool);
      // Sculpted side dock curb ledge cleanly spanning between front threshold (`z=19.28`) and rear curb (`z=23.22`)
      stone.addBox(lx + sx * 2.40, lfY + 2.94, lz + 0.25, 0.68, 0.80, 3.92, stoneCool);
      // Heavy oak bumper timber & iron mooring bollard on each side of the receiving well
      stone.addBox(lx + sx * 1.98, lfY + 3.16, lz + 0.25, 0.16, 0.24, 3.88, oakBeam);
      stone.addBox(lx + sx * 2.34, lfY + 3.64, lz - 2.35, 0.26, 0.56, 0.26, ironDark);
      // Sculpted inner wall pilasters & stone corbel stringcourse adding architectural depth inside the vault
      for (const pz of [-2.1, 0.5]) {
        stone.addBox(lx + sx * 2.63, ly + 2.4, lz + pz, 0.20, 4.9, 0.52, stoneWarm);
      }
      stone.addBox(lx + sx * 2.69, ly + 1.35, lz - 0.65, 0.10, 0.28, 6.2, stoneWarm);
      // Diagonal oak knee-braces supporting the overhead winch gantry from the upper springer piers
      stone.addBox(lx + sx * 2.05, winchY - 0.72, lz - 3.2, 1.18, 0.22, 0.26, oakBeam, 0, sx * 0.62);
      stone.addBox(lx + sx * 2.05, winchY - 0.72, lz + 0.2, 1.18, 0.22, 0.24, oakBeam, 0, sx * 0.62);
      // Craggy stratified limestone cliff towers wrapping the gatehouse into the canyon wall
      stone.addCliffCrag(lx + sx * 7.8, -32, 28, lz + 2.4, 6.8, 6.6, sx * -0.24, 510 + sx, stoneRock, true);
      stone.addCliffCrag(lx + sx * 5.8, -32, 18, lz - 2.8, 3.8, 3.6, sx * -0.45, 520 + sx, stoneDark, false);
      // Compact warm iron hanging beacon lanterns flanking the outer arch & deep inside the vault
      emitHangingBeacon(lx + sx * 2.85, ly + 2.8, lz - 4.45, sx, 0.72);
      emitHangingBeacon(lx + sx * 2.58, ly + 2.4, lz + 2.05, sx, 0.64);
    }

    // 2. Three curved limestone arch ribs forming a deep vaulted Piranesi tunnel (`springY = 11.5, r = 2.95 m`)
    emitStoneArchRing(lx, archSpringY, lz - 3.6, 2.95, 1.25, 1.55, 11, stoneWarm, true);
    emitStoneArchRing(lx, archSpringY, lz - 0.6, 2.95, 1.05, 1.15, 11, stoneCool, true);
    emitStoneArchRing(lx, archSpringY, lz + 2.2, 2.95, 1.05, 1.15, 11, stoneWarm, false);

    // Curved barrel vault stone spandrels & craggy cliff brow rising over the arch crown (`y >= 15.6 m`)
    for (const sx of [-1, 1]) {
      stone.addBox(lx + sx * 3.9, archSpringY + 4.9, lz - 0.2, 4.2, 3.6, 8.6, stoneCool);
    }
    stone.addBox(lx, archSpringY + 5.7, lz + 0.0, 11.8, 2.6, 8.8, stoneWarm);
    // Decorative crenellated parapet coping stones & cliff overhang above the portal crown
    for (let m = -2; m <= 2; m++) {
      stone.addBox(lx + m * 2.2, archSpringY + 7.55, lz - 3.9, 1.25, 1.15, 0.95, stoneWarm);
    }
    stone.addCliffCrag(lx, archSpringY + 7.5, archSpringY + 20.0, lz + 3.6, 13.4, 7.5, 0.06, 531, stoneRock, true);

    // 3. Overhead forged-iron cableway winch gantry, twin sheave pulleys & iron arch portcullis teeth
    stone.addBox(lx, winchY, lz - 3.2, 5.46, 0.34, 0.38, ironDark);
    stone.addBox(lx, winchY, lz + 0.2, 5.46, 0.30, 0.34, ironDark);
    for (const sx of [-1, 1]) {
      // Fore-and-aft oak truss beams carrying the iron receiving sheaves
      stone.addBox(lx + sx * 0.42, winchY + 0.35, lz - 1.5, 0.24, 0.28, 4.2, oakBeam);
      emitSheaveWheel(lx + sx * 0.42, winchY, lz - 3.2, 0.38);
      emitSheaveWheel(lx + sx * 0.42, winchY, lz + 0.2, 0.32);
    }
    // Forged-iron defensive portcullis teeth tucked cleanly along the high front arch rim (`y >= 13.6 m`)
    for (let k = -2; k <= 2; k++) {
      const px = k * 0.72;
      const archY = archSpringY + Math.sqrt(Math.max(0.2, 2.95 * 2.95 - px * px));
      stone.addBox(lx + px, archY - 0.24, lz - 3.6, 0.10, 0.56, 0.10, ironDark);
    }

    // 4. Sculpted recessed blind-arch gallery in the rear Gatehouse wall (`z >= 23.4 m`, >= 2.4 m clear!)
    //    Replaces the flat blue rear wall with rich layered arches, flanking pilasters & a hanging iron brazier!
    stone.addBox(lx, -7.5, lz + 5.95, 12.8, 48.0, 2.4, stoneDark); // Strictly behind piers (`z = 25.75..28.15`)
    for (const sx of [-1, 1]) {
      // Tall stone pilasters framing the rear blind archway (`|x| = 1.72..2.66`, `z = 23.84..25.72`)
      stone.addBox(lx + sx * 2.19, ly + 1.4, lz + 3.78, 0.94, 12.2, 1.88, stoneCool);
      stone.addBox(lx + sx * 2.19, archSpringY - 0.2, lz + 3.66, 1.16, 0.45, 2.02, stoneWarm);
    }
    emitStoneArchRing(lx, archSpringY - 0.2, lz + 3.55, 1.80, 0.85, 1.05, 9, stoneWarm, true);
    // Grounded forged-iron chandelier chain & brazier cage suspended from the rear blind arch keystone
    // (per-pixel normal-mapped warm bounce handled directly by `vistaMaterials.ts`!)
    stone.addHangingChain(lx, archSpringY + 1.55, ly + 3.25, lz + 3.42, 0.042);
    stone.addBox(lx, ly + 3.12, lz + 3.42, 0.62, 0.10, 0.62, ironDark);
    stone.addBox(lx, ly + 2.52, lz + 3.42, 0.46, 0.14, 0.46, ironDark);
    for (let p = 0; p < 3; p++) {
      const card = new THREE.PlaneGeometry(1.05, 1.05);
      card.rotateY((p * Math.PI) / 3);
      card.translate(lx, ly + 2.82, lz + 3.42);
      embers.add(card, emberGold[0], emberGold[1], emberGold[2], 1.0);
    }
    // Continuous rear dock curb belt protruding cleanly in front of the pilasters (`z = 23.23..24.43`,
    // `|x| <= 2.74`, `y = 5.76..6.34`) so it wraps continuously into both side curbs with ZERO Z-fighting!
    stone.addBox(lx, lfY + 3.15, lz + 2.83, 5.48, 0.58, 1.20, stoneCool);
    stone.addBox(lx, lfY + 3.16, lz + 2.15, 3.78, 0.24, 0.16, oakBeam); // Rear oak bumper (butt-jointed inside side bumpers)

    // 5. Solid stepped front dock threshold & lower pedestal beneath the receiving well (`z <= 19.26 m`)
    stone.addBox(lx, -13.1, lz - 3.0, 5.46, 38.4, 2.0, stoneCool); // Solid cliff pedestal (`|x| <= 2.73`, `y <= 6.1 m`)
    stone.addBox(lx, lfY + 3.15, lz - 2.92, 5.48, 0.58, 2.36, stoneCool); // Front dock threshold (`z = 16.90..19.26`)
    stone.addBox(lx, lfY + 3.16, lz - 1.66, 3.78, 0.24, 0.16, oakBeam); // Front oak bumper (butt-jointed inside side bumpers)
    // Supporting stepped stone arch corbel under the front dock overhang
    emitStoneArchRing(lx, lfY - 1.4, lz - 4.3, 2.3, 1.1, 1.6, 7, stoneDark, false);
  }

  // =========================================================================
  // 6. FLOODED CISTERN BASIN FLOOR (y = -32 m) & FAR MIST DOME (R = 78 m)
  // =========================================================================
  const basinGeo = new THREE.CircleGeometry(78, 32);
  basinGeo.rotateX(-Math.PI / 2);
  basinGeo.translate(0, -32.0, 0);
  water.add(basinGeo, 0.14, 0.25, 0.30, 1.0);

  const mistDome = new THREE.SphereGeometry(78, 24, 16);
  mistDome.scale(1.0, 0.84, 1.0);

  const masonry = stone.build(emberPositions);
  const waterGeo = water.build();
  const shaftsGeo = shafts.build();
  const embersGeo = embers.build();

  const countTris = (g: THREE.BufferGeometry) =>
    g.index ? g.index.count / 3 : (g.getAttribute("position")?.count ?? 0) / 3;

  const triangleCount = Math.round(
    countTris(masonry) +
      countTris(mistDome) +
      countTris(waterGeo) +
      countTris(shaftsGeo) +
      countTris(embersGeo)
  );

  return {
    masonry,
    mistDome,
    water: waterGeo,
    shafts: shaftsGeo,
    embers: embersGeo,
    triangleCount,
    dispose() {
      masonry.dispose();
      mistDome.dispose();
      waterGeo.dispose();
      shaftsGeo.dispose();
      embersGeo.dispose();
    },
  };
}
