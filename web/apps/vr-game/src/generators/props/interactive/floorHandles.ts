import * as THREE from "three";
import type { MaterialLibrary } from "../../../graphics/materialLibrary.js";
import { THEME } from "../../../ui/theme.js";
import { GeometryBatcher } from "../../core/geometryBatcher.js";
import type { PropGeneratorSpec } from "../../core/registry.js";
import type { PropBuildResult } from "../../core/types.js";
import { disposeOwnedGeometries } from "../../core/uvTools.js";

export interface FloorHandleSockets extends Record<string, unknown> {
  readonly brassMat: THREE.MeshStandardMaterial;
  readonly glowMat: THREE.MeshBasicMaterial;
}

function makeSetupMaterials(): {
  bodyMat: THREE.MeshStandardMaterial;
  glyphMat: THREE.MeshBasicMaterial;
} {
  const bodyMat = new THREE.MeshStandardMaterial({
    color: THEME.hex.handleIdle,
    metalness: 0.08,
    roughness: 0.76,
    emissive: new THREE.Color(THEME.hex.amberWarm),
    emissiveIntensity: 0.04,
    fog: false,
  });
  const glyphMat = new THREE.MeshBasicMaterial({
    color: THEME.hex.handleGlyphIdle,
    transparent: true,
    opacity: 0.92,
    side: THREE.DoubleSide,
    fog: false,
  });
  return { bodyMat, glyphMat };
}

/** Flat arrow chevron lying in XZ pointing along +Z (for clean floor setup icons). */
function makeFlatArrowGeo(width: number, length: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  const hw = width * 0.5;
  shape.moveTo(0, length);
  shape.lineTo(hw, 0);
  shape.lineTo(hw * 0.42, 0);
  shape.lineTo(0, length * 0.54);
  shape.lineTo(-hw * 0.42, 0);
  shape.lineTo(-hw, 0);
  shape.closePath();
  const geo = new THREE.ShapeGeometry(shape);
  geo.rotateX(-Math.PI / 2);
  return geo;
}

/**
 * Clean, readable matte-slate & cream blueprint Move Handle for Lobby Adjust Mode.
 * Low-profile circular puck with crisp 4-way directional chevrons and outer ring (2 draw calls).
 */
export function buildMoveHandleProp(_mats: MaterialLibrary): PropBuildResult<FloorHandleSockets> {
  const root = new THREE.Group();
  root.name = "prop_move_handle";

  const { bodyMat: brassMat, glyphMat: glowMat } = makeSetupMaterials();
  const batcher = new GeometryBatcher();
  const m = new THREE.Matrix4();

  // Clean low-profile slate puck resting just above the floor blueprint
  m.makeTranslation(0, 0.015, 0);
  batcher.addBufferGeometry(brassMat, new THREE.CylinderGeometry(0.118, 0.126, 0.018, 32), { matrix: m });

  // Crisp outer precision ring & center dot
  const outerRing = new THREE.RingGeometry(0.104, 0.118, 36);
  outerRing.rotateX(-Math.PI / 2);
  m.makeTranslation(0, 0.025, 0);
  batcher.addBufferGeometry(glowMat, outerRing, { matrix: m });

  const centerDot = new THREE.CircleGeometry(0.016, 18);
  centerDot.rotateX(-Math.PI / 2);
  m.makeTranslation(0, 0.0255, 0);
  batcher.addBufferGeometry(glowMat, centerDot, { matrix: m });

  // 4 clean cardinal directional chevrons
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    const arrow = makeFlatArrowGeo(0.044, 0.036);
    arrow.rotateY(a);
    m.makeTranslation(Math.sin(a) * 0.048, 0.0255, Math.cos(a) * 0.048);
    batcher.addBufferGeometry(glowMat, arrow, { matrix: m });
  }

  const stats = batcher.flushToGroup(root);

  const hitMat = new THREE.MeshBasicMaterial({ visible: false, side: THREE.DoubleSide, fog: false });
  const moveHit = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.24, 12), hitMat);
  moveHit.position.y = 0.12;
  root.add(moveHit);

  const bounds = new THREE.Box3().setFromObject(root);
  return {
    root,
    sockets: { brassMat, glowMat },
    bounds,
    colliderHint: { kind: "cylinder", center: [0, 0.05, 0], radius: 0.13, halfHeight: 0.05 },
    stats,
    dispose: () => {
      disposeOwnedGeometries(root);
      brassMat.dispose();
      glowMat.dispose();
      hitMat.dispose();
    },
  };
}

/**
 * Clean, readable matte-slate & cream blueprint Rotate Handle for Lobby Adjust Mode.
 * Curved arc bar with centered grip pill and twin opposing rotation arrowheads (2 draw calls).
 */
export function buildRotateHandleProp(_mats: MaterialLibrary): PropBuildResult<FloorHandleSockets> {
  const root = new THREE.Group();
  root.name = "prop_rotate_handle";

  const { bodyMat: brassMat, glyphMat: glowMat } = makeSetupMaterials();
  const batcher = new GeometryBatcher();
  const m = new THREE.Matrix4();

  // Slim curved slate backing arc + centered grip pill
  const arcR = 0.24;
  const halfSpan = Math.PI * 0.28;
  const arcShape = new THREE.Shape();
  arcShape.absarc(0, 0, arcR + 0.026, -halfSpan, halfSpan, false);
  arcShape.absarc(0, 0, arcR - 0.026, halfSpan, -halfSpan, true);
  arcShape.closePath();
  const arcGeo = new THREE.ExtrudeGeometry(arcShape, { depth: 0.016, bevelEnabled: false });
  arcGeo.rotateX(Math.PI / 2);
  arcGeo.rotateY(-Math.PI / 2);
  m.makeTranslation(0, 0.024, -arcR);
  batcher.addBufferGeometry(brassMat, arcGeo, { matrix: m });

  // Crisp glowing centerline arc
  const lineArc = new THREE.RingGeometry(arcR - 0.006, arcR + 0.006, 28, 1, -halfSpan * 0.85, halfSpan * 1.7);
  lineArc.rotateX(-Math.PI / 2);
  lineArc.rotateY(-Math.PI / 2);
  m.makeTranslation(0, 0.0255, -arcR);
  batcher.addBufferGeometry(glowMat, lineArc, { matrix: m });

  // Twin opposing directional arrowheads at the arc tips
  for (const sign of [-1, 1]) {
    const theta = sign * halfSpan * 0.85;
    const ax = Math.sin(theta) * arcR;
    const az = Math.cos(theta) * arcR - arcR;
    const arrow = makeFlatArrowGeo(0.036, 0.034);
    // Point tangent to the circle in the +sign direction
    arrow.rotateY(theta + sign * (Math.PI / 2));
    m.makeTranslation(ax, 0.026, az);
    batcher.addBufferGeometry(glowMat, arrow, { matrix: m });
  }

  // Center pill indicator
  const centerDot = new THREE.CircleGeometry(0.015, 16);
  centerDot.rotateX(-Math.PI / 2);
  m.makeTranslation(0, 0.026, 0);
  batcher.addBufferGeometry(glowMat, centerDot, { matrix: m });

  const stats = batcher.flushToGroup(root);

  const hitMat = new THREE.MeshBasicMaterial({ visible: false, side: THREE.DoubleSide, fog: false });
  const rotHit = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.26, 12), hitMat);
  rotHit.position.y = 0.13;
  root.add(rotHit);

  const bounds = new THREE.Box3().setFromObject(root);
  return {
    root,
    sockets: { brassMat, glowMat },
    bounds,
    colliderHint: { kind: "cylinder", center: [0, 0.05, 0], radius: 0.14, halfHeight: 0.05 },
    stats,
    dispose: () => {
      disposeOwnedGeometries(root);
      brassMat.dispose();
      glowMat.dispose();
      hitMat.dispose();
    },
  };
}

/**
 * Clean overhead Ceiling Height Handle for Lobby Adjust Mode.
 * Minimal slate bar & ring at ceiling elevation with crisp up/down chevrons (2 draw calls).
 */
export function buildCeilingHandleProp(_mats: MaterialLibrary): PropBuildResult<FloorHandleSockets> {
  const root = new THREE.Group();
  root.name = "prop_ceiling_handle";

  const { bodyMat: brassMat, glyphMat: glowMat } = makeSetupMaterials();
  const batcher = new GeometryBatcher();
  const m = new THREE.Matrix4();

  // Horizontal overhead slate ring + clean central cross-bar
  const ring = new THREE.TorusGeometry(0.115, 0.011, 10, 32);
  ring.rotateX(Math.PI / 2);
  batcher.addBufferGeometry(brassMat, ring, { matrix: m });

  batcher.addBufferGeometry(brassMat, new THREE.CylinderGeometry(0.068, 0.068, 0.016, 24), { matrix: m });

  // Crisp luminous rim visible from below and side angles
  const halo = new THREE.TorusGeometry(0.122, 0.004, 8, 32);
  halo.rotateX(Math.PI / 2);
  batcher.addBufferGeometry(glowMat, halo, { matrix: m });

  // Vertical up/down chevrons mounted on a slim stem below the ceiling plane so they read clearly
  for (const dir of [-1, 1]) {
    const cone = new THREE.ConeGeometry(0.022, 0.036, 4);
    if (dir < 0) cone.rotateX(Math.PI);
    m.makeTranslation(0, dir * 0.044, 0);
    batcher.addBufferGeometry(glowMat, cone, { matrix: m });
  }

  const stats = batcher.flushToGroup(root);

  const hitMat = new THREE.MeshBasicMaterial({ visible: false, side: THREE.DoubleSide, fog: false });
  const ceilHit = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.24, 12), hitMat);
  root.add(ceilHit);

  const bounds = new THREE.Box3().setFromObject(root);
  return {
    root,
    sockets: { brassMat, glowMat },
    bounds,
    colliderHint: { kind: "cylinder", center: [0, 0, 0], radius: 0.13, halfHeight: 0.06 },
    stats,
    dispose: () => {
      disposeOwnedGeometries(root);
      brassMat.dispose();
      glowMat.dispose();
      hitMat.dispose();
    },
  };
}

export const moveHandlePropSpec: PropGeneratorSpec<FloorHandleSockets> = {
  id: "move_handle",
  label: "Play Space Move Compass",
  category: "interactive",
  artStatus: "polished",
  requiredSockets: ["brassMat", "glowMat"],
  build: (mats) => buildMoveHandleProp(mats),
};

export const rotateHandlePropSpec: PropGeneratorSpec<FloorHandleSockets> = {
  id: "rotate_handle",
  label: "Play Space Rotate Handle",
  category: "interactive",
  artStatus: "polished",
  requiredSockets: ["brassMat", "glowMat"],
  build: (mats) => buildRotateHandleProp(mats),
};

export const ceilingHandlePropSpec: PropGeneratorSpec<FloorHandleSockets> = {
  id: "ceiling_handle",
  label: "Play Space Ceiling Handle",
  category: "interactive",
  artStatus: "polished",
  requiredSockets: ["brassMat", "glowMat"],
  build: (mats) => buildCeilingHandleProp(mats),
};
