import * as THREE from "three";
import type { MaterialLibrary } from "../../../graphics/materialLibrary.js";
import { THEME } from "../../../ui/theme.js";
import { GeometryBatcher } from "../../core/geometryBatcher.js";
import type { PropGeneratorSpec } from "../../core/registry.js";
import type { PropBuildResult } from "../../core/types.js";
import { disposeOwnedGeometries } from "../../core/uvTools.js";

export interface PushButtonSockets extends Record<string, unknown> {
  /** Translating plunger group depressed vertically along `-Y` when pushed. */
  readonly plungerGroup: THREE.Group;
  readonly capMat: THREE.MeshStandardMaterial;
  readonly runeRingMat: THREE.MeshBasicMaterial;
}

export interface PushButtonParams {
  readonly radius?: number;
  readonly travelMeters?: number;
  readonly unFogged?: boolean;
}

/**
 * Pure procedural interactive-prop generator for a recessed brass & amber rune push button.
 * Reusable on the Lobby Lift Pedestal, wall switches, altar mechanisms, and puzzle locks.
 */
export function buildPushButtonProp(
  _mats: MaterialLibrary,
  params?: PushButtonParams
): PropBuildResult<PushButtonSockets> {
  const radius = params?.radius ?? 0.052;
  const travel = params?.travelMeters ?? 0.018;
  const fog = !(params?.unFogged ?? true);

  const root = new THREE.Group();
  root.name = "prop_push_button";

  const bezelMat = new THREE.MeshStandardMaterial({
    color: THEME.hex.brass,
    metalness: 0.78,
    roughness: 0.32,
    fog,
  });
  const wellMat = new THREE.MeshStandardMaterial({
    color: THEME.hex.ironDark,
    metalness: 0.5,
    roughness: 0.75,
    fog,
  });
  const capMat = new THREE.MeshStandardMaterial({
    color: THEME.hex.brassBright,
    metalness: 0.55,
    roughness: 0.28,
    emissive: new THREE.Color(THEME.hex.amberWarm),
    emissiveIntensity: 0.08,
    fog,
  });
  const runeRingMat = new THREE.MeshBasicMaterial({
    color: THEME.hex.amberGlow,
    transparent: true,
    opacity: 0.2,
    side: THREE.DoubleSide,
    fog: false,
  });

  // Static recessed octagonal bezel + dark well
  const staticBatch = new GeometryBatcher();
  const m = new THREE.Matrix4();
  m.makeTranslation(0, -0.012, 0);
  staticBatch.addBufferGeometry(
    bezelMat,
    new THREE.CylinderGeometry(radius * 1.24, radius * 1.32, 0.024, 8),
    { matrix: m, ao: 0.94 }
  );
  m.makeTranslation(0, -0.005, 0);
  staticBatch.addBufferGeometry(
    wellMat,
    new THREE.CylinderGeometry(radius * 1.06, radius * 1.06, 0.014, 16),
    { matrix: m, ao: 0.85 }
  );
  const staticStats = staticBatch.flushToGroup(root);

  // Moving plunger group (batched cap + batched inlaid rune ring & triangle glyph = 2 draw calls)
  const plungerGroup = new THREE.Group();
  plungerGroup.name = "socket_plunger";
  const plungerBatch = new GeometryBatcher();

  m.makeTranslation(0, (travel + 0.012) * 0.5 - 0.006, 0);
  plungerBatch.addBufferGeometry(
    capMat,
    new THREE.CylinderGeometry(radius * 0.94, radius, travel + 0.012, 16),
    { matrix: m, ao: 1.0 }
  );

  const ringGeo = new THREE.RingGeometry(radius * 0.56, radius * 0.74, 24);
  ringGeo.rotateX(-Math.PI / 2);
  m.makeTranslation(0, travel + 0.007, 0);
  plungerBatch.addBufferGeometry(runeRingMat, ringGeo, { matrix: m });

  const glyphGeo = new THREE.CircleGeometry(radius * 0.34, 3);
  glyphGeo.rotateX(-Math.PI / 2);
  glyphGeo.rotateY(Math.PI);
  m.makeTranslation(0, travel + 0.0075, 0);
  plungerBatch.addBufferGeometry(runeRingMat, glyphGeo, { matrix: m });

  const plungerStats = plungerBatch.flushToGroup(plungerGroup);
  root.add(plungerGroup);

  // Invisible raycast hit cylinder for comfortable VR laser & mouse aiming
  const hitMat = new THREE.MeshBasicMaterial({ visible: false, fog: false });
  const hitMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 1.65, radius * 1.65, 0.09, 12),
    hitMat
  );
  hitMesh.position.y = 0.02;
  root.add(hitMesh);

  const bounds = new THREE.Box3().setFromObject(root);
  return {
    root,
    sockets: { plungerGroup, capMat, runeRingMat },
    bounds,
    colliderHint: {
      kind: "cylinder",
      center: [0, 0, 0],
      radius: radius * 1.32,
      halfHeight: 0.024,
    },
    stats: {
      drawCalls: staticStats.drawCalls + plungerStats.drawCalls,
      triangles: staticStats.triangles + plungerStats.triangles,
    },
    dispose: () => {
      disposeOwnedGeometries(root);
      bezelMat.dispose();
      wellMat.dispose();
      capMat.dispose();
      runeRingMat.dispose();
      hitMat.dispose();
    },
  };
}

export const pushButtonPropSpec: PropGeneratorSpec<PushButtonSockets, PushButtonParams> = {
  id: "push_button",
  label: "Brass Rune Push Button",
  category: "interactive",
  artStatus: "polished",
  requiredSockets: ["plungerGroup", "capMat", "runeRingMat"],
  build: (mats, params) => buildPushButtonProp(mats, params),
};
