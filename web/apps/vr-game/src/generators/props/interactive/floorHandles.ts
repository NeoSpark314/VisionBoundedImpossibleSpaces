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

/**
 * Pure procedural interactive-prop generator for the Lobby Adjust Mode Move Compass Medallion.
 * Batches stem, octagonal puck, top torus, base glow ring, and 4 cardinal arrows into 2 draw calls.
 */
export function buildMoveHandleProp(_mats: MaterialLibrary): PropBuildResult<FloorHandleSockets> {
  const root = new THREE.Group();
  root.name = "prop_move_handle";

  const brassMat = new THREE.MeshStandardMaterial({
    color: THEME.hex.handleIdle,
    metalness: 0.72,
    roughness: 0.34,
    emissive: new THREE.Color(THEME.hex.amberWarm),
    emissiveIntensity: 0.14,
    fog: false,
  });
  const glowMat = new THREE.MeshBasicMaterial({
    color: THEME.hex.brassBright,
    transparent: true,
    opacity: 0.65,
    side: THREE.DoubleSide,
    fog: false,
  });

  const batcher = new GeometryBatcher();
  const m = new THREE.Matrix4();

  m.makeTranslation(0, 0.065, 0);
  batcher.addBufferGeometry(brassMat, new THREE.CylinderGeometry(0.012, 0.016, 0.13, 8), { matrix: m });

  m.makeTranslation(0, 0.14, 0);
  batcher.addBufferGeometry(brassMat, new THREE.CylinderGeometry(0.11, 0.125, 0.036, 8), { matrix: m });

  const capRing = new THREE.TorusGeometry(0.088, 0.008, 8, 24);
  capRing.rotateX(Math.PI / 2);
  m.makeTranslation(0, 0.162, 0);
  batcher.addBufferGeometry(brassMat, capRing, { matrix: m });

  const baseRing = new THREE.RingGeometry(0.09, 0.115, 24);
  baseRing.rotateX(-Math.PI / 2);
  m.makeTranslation(0, 0.018, 0);
  batcher.addBufferGeometry(glowMat, baseRing, { matrix: m });

  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    const arrow = new THREE.ConeGeometry(0.018, 0.044, 4);
    arrow.rotateX(Math.PI / 2);
    arrow.rotateY(a);
    m.makeTranslation(Math.sin(a) * 0.062, 0.165, Math.cos(a) * 0.062);
    batcher.addBufferGeometry(glowMat, arrow, { matrix: m });
  }

  const stats = batcher.flushToGroup(root);

  const hitMat = new THREE.MeshBasicMaterial({ visible: false, side: THREE.DoubleSide, fog: false });
  const moveHit = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.26, 12), hitMat);
  moveHit.position.y = 0.13;
  root.add(moveHit);

  const bounds = new THREE.Box3().setFromObject(root);
  return {
    root,
    sockets: { brassMat, glowMat },
    bounds,
    colliderHint: { kind: "cylinder", center: [0, 0.1, 0], radius: 0.13, halfHeight: 0.1 },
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
 * Pure procedural interactive-prop generator for the Lobby Adjust Mode Rotation Compass Handle.
 * Batches stem, faceted orb, curved compass arc, and base glow ring into 2 draw calls.
 */
export function buildRotateHandleProp(_mats: MaterialLibrary): PropBuildResult<FloorHandleSockets> {
  const root = new THREE.Group();
  root.name = "prop_rotate_handle";

  const brassMat = new THREE.MeshStandardMaterial({
    color: THEME.hex.handleIdle,
    metalness: 0.72,
    roughness: 0.32,
    emissive: new THREE.Color(THEME.hex.amberWarm),
    emissiveIntensity: 0.16,
    fog: false,
  });
  const glowMat = new THREE.MeshBasicMaterial({
    color: THEME.hex.brassBright,
    transparent: true,
    opacity: 0.7,
    side: THREE.DoubleSide,
    fog: false,
  });

  const batcher = new GeometryBatcher();
  const m = new THREE.Matrix4();

  m.makeTranslation(0, 0.06, 0);
  batcher.addBufferGeometry(brassMat, new THREE.CylinderGeometry(0.01, 0.014, 0.12, 8), { matrix: m });

  m.makeTranslation(0, 0.14, 0);
  batcher.addBufferGeometry(brassMat, new THREE.OctahedronGeometry(0.075, 1), { matrix: m });

  const arcGeo = new THREE.TorusGeometry(0.22, 0.012, 8, 24, Math.PI * 0.62);
  arcGeo.rotateX(Math.PI / 2);
  arcGeo.rotateZ(-Math.PI * 0.31);
  m.makeTranslation(0, 0.14, -0.18);
  batcher.addBufferGeometry(brassMat, arcGeo, { matrix: m });

  const rotRing = new THREE.RingGeometry(0.085, 0.11, 20);
  rotRing.rotateX(-Math.PI / 2);
  m.makeTranslation(0, 0.02, 0);
  batcher.addBufferGeometry(glowMat, rotRing, { matrix: m });

  const stats = batcher.flushToGroup(root);

  const hitMat = new THREE.MeshBasicMaterial({ visible: false, side: THREE.DoubleSide, fog: false });
  const rotHit = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.28, 12), hitMat);
  rotHit.position.y = 0.14;
  root.add(rotHit);

  const bounds = new THREE.Box3().setFromObject(root);
  return {
    root,
    sockets: { brassMat, glowMat },
    bounds,
    colliderHint: { kind: "cylinder", center: [0, 0.1, 0], radius: 0.14, halfHeight: 0.1 },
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
