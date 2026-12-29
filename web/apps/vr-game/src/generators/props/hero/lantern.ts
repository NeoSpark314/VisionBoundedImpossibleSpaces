import * as THREE from "three";
import type { MaterialLibrary } from "../../../graphics/materialLibrary.js";
import { GeometryBatcher } from "../../core/geometryBatcher.js";
import type { PropGeneratorSpec } from "../../core/registry.js";
import type { PropBuildResult } from "../../core/types.js";
import { disposeOwnedGeometries } from "../../core/uvTools.js";

/** Vertical offset from lantern center of mass to the top bail ring pivot (meters). */
export const LANTERN_PIVOT_Y = 0.145;

export interface LanternPropSockets extends Record<string, unknown> {
  readonly flameOrigin: THREE.Object3D;
  readonly flameMesh: THREE.Mesh;
  readonly gripPivot: THREE.Object3D;
  readonly bailPivot: THREE.Object3D;
}

export interface LanternPropParams {
  readonly brassMat?: THREE.Material;
  readonly glassMat?: THREE.Material;
}

/**
 * Pure procedural hero-prop generator for the player's medieval brass lantern.
 * Batches base, cap, bail ring, and 4 cage struts into a single brass draw call (+ glass + flame = 3 draw calls).
 */
export function buildLanternProp(
  mats: MaterialLibrary,
  params?: LanternPropParams
): PropBuildResult<LanternPropSockets> {
  const brassMat = params?.brassMat ?? mats.brass;
  const glassMat = params?.glassMat ?? mats.lanternGlass;

  const root = new THREE.Group();
  root.name = "prop_lantern";

  const batcher = new GeometryBatcher();
  const m = new THREE.Matrix4();

  // Base pedestal cup
  m.makeTranslation(0, -0.09, 0);
  batcher.addBufferGeometry(brassMat, new THREE.CylinderGeometry(0.055, 0.065, 0.034, 8), {
    matrix: m,
    ao: 0.92,
  });

  // Conical brass chimney cap
  m.makeTranslation(0, 0.09, 0);
  batcher.addBufferGeometry(brassMat, new THREE.ConeGeometry(0.068, 0.055, 8), {
    matrix: m,
    ao: 0.96,
  });

  // Eight narrow chimney vents catch the eye when looking down at a resting lamp.
  // Align each slit to a flat facet of the octagonal cap and reuse the glass batch.
  const apothem = .068 * Math.cos(Math.PI / 8);
  const slope = Math.atan2(apothem, .055);
  for (let i = 0; i < 8; i++) {
    const vent = new THREE.PlaneGeometry(.014, .009)
      .rotateX(-slope)
      .translate(0, .09, apothem / 2 + .0007)
      .rotateY((i + .5) * Math.PI / 4);
    batcher.addBufferGeometry(glassMat, vent);
  }

  // Small fixed brass eyelet atop the chimney cap where the hinged bail ring pivots
  m.makeTranslation(0, 0.119, 0);
  batcher.addBufferGeometry(brassMat, new THREE.TorusGeometry(0.013, 0.0042, 6, 12), {
    matrix: m,
    ao: 0.98,
  });

  // Four vertical brass cage struts
  for (let i = 0; i < 4; i++) {
    const ang = (i * Math.PI) / 2 + Math.PI / 4;
    m.makeTranslation(Math.cos(ang) * 0.049, 0, Math.sin(ang) * 0.049);
    batcher.addBufferGeometry(brassMat, new THREE.CylinderGeometry(0.007, 0.007, 0.16, 6), {
      matrix: m,
      ao: 0.9,
    });
  }

  // Translucent warm lantern glass cylinder
  batcher.addBufferGeometry(glassMat, new THREE.CylinderGeometry(0.044, 0.044, 0.145, 8));

  const batchStats = batcher.flushToGroup(root);

  // Dynamic inner flame core (kept as separate mesh so LanternRig keeps it upright during swing)
  const flameOrigin = new THREE.Object3D();
  flameOrigin.name = "socket_flame_origin";
  flameOrigin.position.set(0, 0, 0);
  root.add(flameOrigin);

  const flameMat = new THREE.MeshBasicMaterial({ color: 0xffd27a, fog: false });
  const flameGeo = new THREE.OctahedronGeometry(0.022, 1);
  const flameMesh = new THREE.Mesh(flameGeo, flameMat);
  flameMesh.scale.set(0.85, 1.45, 0.85);
  flameOrigin.add(flameMesh);

  const gripPivot = new THREE.Object3D();
  gripPivot.name = "socket_grip_pivot";
  gripPivot.position.set(0, LANTERN_PIVOT_Y, 0);
  root.add(gripPivot);

  // Separate hinged top bail ring pivoting cleanly at the eyelet collar so the
  // player's tilted fist seats naturally on the ring while the lantern hangs straight down.
  const bailPivot = new THREE.Object3D();
  bailPivot.name = "socket_bail_pivot";
  bailPivot.position.set(0, 0.119, 0);
  const bailGeo = new THREE.TorusGeometry(0.036, 0.0085, 8, 16);
  const bailMesh = new THREE.Mesh(bailGeo, brassMat);
  bailMesh.name = "lantern_bail_ring";
  bailMesh.position.set(0, 0.028, 0);
  bailPivot.add(bailMesh);
  root.add(bailPivot);

  const flameTris = flameGeo.index
    ? flameGeo.index.count / 3
    : (flameGeo.getAttribute("position")?.count ?? 0) / 3;
  const bailTris = bailGeo.index
    ? bailGeo.index.count / 3
    : (bailGeo.getAttribute("position")?.count ?? 0) / 3;

  const bounds = new THREE.Box3().setFromObject(root);
  return {
    root,
    sockets: { flameOrigin, flameMesh, gripPivot, bailPivot },
    bounds,
    colliderHint: {
      kind: "cylinder",
      center: [0, 0, 0],
      radius: 0.058,
      halfHeight: 0.092,
    },
    stats: {
      drawCalls: batchStats.drawCalls + 2,
      triangles: batchStats.triangles + flameTris + bailTris,
    },
    dispose: () => {
      disposeOwnedGeometries(root);
      flameMat.dispose();
    },
  };
}

export const lanternPropSpec: PropGeneratorSpec<LanternPropSockets, LanternPropParams> = {
  id: "lantern",
  label: "Medieval Brass Lantern",
  category: "hero",
  artStatus: "polished",
  requiredSockets: ["flameOrigin", "flameMesh", "gripPivot", "bailPivot"],
  build: (mats, params) => buildLanternProp(mats, params),
};
