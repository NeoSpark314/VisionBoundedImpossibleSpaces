import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { VistaMotif } from "../../generators/core/types.js";
import {
  CABLEWAY_LOWER_FLOOR,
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
  // 5. VERTICAL ABYSS SHAFT DIRECTLY BELOW (0, 0, 0) — Matching `vista_abyss_grate.png`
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
  // 5b. QUARRY CABLEWAY — Upper Departure Bastion, Twin Haulage Cables & Lower Receiving Gatehouse
  //     Strictly aligned to `liftCableway.ts` waypoints with a guaranteed collision-free flight corridor!
  // =========================================================================
  {
    const ux = CABLEWAY_UPPER_MOUTH.x;
    const uy = CABLEWAY_UPPER_MOUTH.y; // 17.0
    const uz = CABLEWAY_UPPER_MOUTH.z; // 3.0

    // Upper Departure Cliff Hoist-House Bastion (hollow 4.4 m bay above y = 17.4 so lift drops cleanly out!)
    stone.addBox(ux - 3.3, uy + 4.4, uz - 0.3, 2.2, 8.4, 6.2, stoneWarm);
    stone.addBox(ux + 3.3, uy + 4.4, uz - 0.3, 2.2, 8.4, 6.2, stoneWarm);
    stone.addBox(ux, uy + 4.4, uz - 3.2, 8.8, 8.4, 2.0, stoneCool);
    stone.addBox(ux, uy + 7.6, uz + 1.8, 8.8, 2.2, 2.4, stoneWarm); // Front cantilevered lintel facing +Z
    // Supporting stone corbel brackets under the front bastion overhang
    for (const sx of [-1, 1]) {
      stone.addBox(ux + sx * 3.3, uy + 1.6, uz + 3.2, 1.8, 3.2, 1.6, stoneDark);
      // Warm departure lantern alcoves on the front face (visible looking back as you glide across!)
      addEmberAlcove(ux + sx * 2.9, uy + 3.8, uz + 3.1, 0, 1.15, true);
    }
    // Overhead forged-iron winch sheave crossbeam strictly in front of the vertical drop shaft (`z = 5.5`)
    stone.addBox(ux, uy + 5.0, uz + 2.5, 5.2, 0.42, 0.48, ironDark);

    // Twin taut straight forged-iron overhead haulage cables spanning from the Upper Bastion winch
    // beam (`z = 5.5, y = 22.0`) straight across the chasm to the Lower Gatehouse portal beam (`z = 18.0, y = 12.8`).
    const cStartPt = new THREE.Vector3(0, uy + 5.0, uz + 2.5);
    const cEndPt = new THREE.Vector3(0, CABLEWAY_LOWER_MOUTH.y + 6.3, CABLEWAY_LOWER_MOUTH.z - 3.0);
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

    // Lower Receiving Gatehouse Bastion carved into the South cliff face around `CABLEWAY_LOWER_MOUTH`
    const lx = CABLEWAY_LOWER_MOUTH.x;
    const ly = CABLEWAY_LOWER_MOUTH.y; // 6.5
    const lz = CABLEWAY_LOWER_MOUTH.z; // 21.0
    const lfY = CABLEWAY_LOWER_FLOOR.y; // 2.9

    // Massive flanking gatehouse towers descending all the way into the flooded basin (`|x| >= 2.8` clear!)
    for (const sx of [-1, 1]) {
      stone.addBox(lx + sx * 4.7, -8.5, lz + 0.8, 3.8, 48, 8.6, stoneWarm);
      stone.addCliffCrag(lx + sx * 8.2, -32, 22, lz + 2.8, 6.2, 6.4, sx * -0.25, 510 + sx, stoneRock, false);
      // Warm welcoming beacon lantern alcoves flanking the vaulted portal (facing -Z toward approaching lift!)
      addEmberAlcove(lx + sx * 3.7, ly + 2.4, lz - 3.6, Math.PI, 1.45, true);
    }
    // Tall vaulted entry header lintel spanning across the front gatehouse portal (`y = 13.4..18.0`, high headroom!)
    stone.addBox(lx, ly + 9.2, lz - 1.6, 13.2, 4.6, 3.6, stoneWarm);
    stone.addBox(lx, ly + 11.2, lz + 1.8, 13.2, 3.2, 7.6, stoneCool); // Gatehouse roof mass
    // Overhead forged-iron cableway receiving beam inside the front portal arch
    stone.addBox(lx, ly + 6.3, lz - 3.0, 5.8, 0.44, 0.50, ironDark);

    // Rear gatehouse cliff wall behind the vertical receiving shaft (`z >= 23.6`, `>= 2.6 m` clear of shaft center!)
    stone.addBox(lx, -7.5, lz + 5.6, 13.4, 49, 4.0, stoneDark);
    // Solid lower pedestal walls framing the hollow 4.4 × 4.4 m receiving shaft below `y = 5.4` down to basin
    stone.addBox(lx, -13.6, lz - 3.4, 5.8, 36.8, 2.0, stoneCool);
    // Stone entry threshold ledge right below the front portal arch (`y = lfY - 0.8`)
    stone.addBox(lx, lfY - 1.4, lz - 3.4, 13.2, 1.2, 2.6, stoneWarm);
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
