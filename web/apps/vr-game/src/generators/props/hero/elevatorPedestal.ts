import * as THREE from "three";
import type { MaterialLibrary } from "../../../graphics/materialLibrary.js";
import { THEME } from "../../../ui/theme.js";
import { GeometryBatcher } from "../../core/geometryBatcher.js";
import type { PropGeneratorSpec } from "../../core/registry.js";
import type { PropBuildResult } from "../../core/types.js";
import { disposeOwnedGeometries } from "../../core/uvTools.js";

export interface ElevatorPedestalSockets extends Record<string, unknown> {
  /** Angled top console mount where the push button (or latched descent cap) attaches. */
  readonly buttonMount: THREE.Object3D;
  /** Emissive brass console halo material whose opacity indicates armed state. */
  readonly haloMat: THREE.MeshBasicMaterial;
}

export interface ElevatorPedestalParams {
  /** If true, uses un-fogged Lobby lighting materials; if false, uses dungeon-fogged PBR materials. */
  readonly unFogged?: boolean;
  /** If true, bakes a glowing latched button cap directly onto the mount (used during shaft ride). */
  readonly latchedCap?: boolean;
}

// Shared un-fogged Lobby pedestal materials (created lazily once, never leaked across rebuilds)
let sharedLobbyPedestalMats: {
  stone: THREE.MeshStandardMaterial;
  iron: THREE.MeshStandardMaterial;
  brass: THREE.MeshStandardMaterial;
} | null = null;

function getPedestalMaterials(mats: MaterialLibrary, unFogged: boolean) {
  if (!unFogged) {
    return {
      stone: mats.trimStone,
      iron: mats.ironGrate,
      brass: mats.brass,
    };
  }
  if (!sharedLobbyPedestalMats) {
    sharedLobbyPedestalMats = {
      stone: new THREE.MeshStandardMaterial({
        color: 0x2c2621,
        roughness: 0.88,
        metalness: 0.08,
        fog: false,
      }),
      iron: new THREE.MeshStandardMaterial({
        color: THEME.hex.ironDark,
        roughness: 0.62,
        metalness: 0.7,
        fog: false,
      }),
      brass: new THREE.MeshStandardMaterial({
        color: THEME.hex.brass,
        roughness: 0.34,
        metalness: 0.8,
        fog: false,
      }),
    };
  }
  return sharedLobbyPedestalMats;
}

/**
 * Pure procedural hero-prop generator for the waist-high brass & carved-stone Lift Pedestal.
 * Shared by BOTH `ElevatorPedestal` (Lobby) and `ElevatorRig` (riding descent cage) so visuals
 * are 100% identical and batched into ~3–4 draw calls total.
 */
export function buildElevatorPedestalProp(
  mats: MaterialLibrary,
  params?: ElevatorPedestalParams
): PropBuildResult<ElevatorPedestalSockets> {
  const unFogged = params?.unFogged ?? true;
  const pal = getPedestalMaterials(mats, unFogged);

  const root = new THREE.Group();
  root.name = "prop_elevator_pedestal";

  const batcher = new GeometryBatcher();
  const m = new THREE.Matrix4();
  const headPos = new THREE.Vector3(0, 0.92, 0);
  const headQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.34, 0, 0));
  const headMat = new THREE.Matrix4().compose(headPos, headQuat, new THREE.Vector3(1, 1, 1));

  // Octagonal carved stone plinth
  m.makeTranslation(0, 0.07, 0);
  batcher.addBufferGeometry(pal.stone, new THREE.CylinderGeometry(0.082, 0.102, 0.14, 8), {
    matrix: m,
    ao: 0.86,
  });

  // Brass plinth collar
  m.makeTranslation(0, 0.145, 0);
  batcher.addBufferGeometry(pal.brass, new THREE.CylinderGeometry(0.088, 0.088, 0.022, 8), {
    matrix: m,
    ao: 0.94,
  });

  // Fluted dark iron shaft column
  m.makeTranslation(0, 0.49, 0);
  batcher.addBufferGeometry(pal.iron, new THREE.CylinderGeometry(0.044, 0.056, 0.68, 8), {
    matrix: m,
    ao: 0.92,
  });

  // Mid-column antique brass band
  m.makeTranslation(0, 0.48, 0);
  batcher.addBufferGeometry(pal.brass, new THREE.CylinderGeometry(0.056, 0.056, 0.028, 8), {
    matrix: m,
    ao: 0.96,
  });

  // Chamfered brass capital
  m.makeTranslation(0, 0.86, 0);
  batcher.addBufferGeometry(pal.brass, new THREE.CylinderGeometry(0.095, 0.052, 0.085, 8), {
    matrix: m,
    ao: 0.98,
  });

  // Angled stone lectern plate
  m.makeTranslation(0, -0.018, 0).premultiply(headMat);
  batcher.addBufferGeometry(pal.stone, new THREE.CylinderGeometry(0.106, 0.098, 0.036, 8), {
    matrix: m,
    ao: 0.94,
  });

  // Octagonal antique-brass rim around tilted head
  const rimGeo = new THREE.TorusGeometry(0.104, 0.009, 8, 8);
  rimGeo.rotateX(Math.PI / 2);
  rimGeo.rotateY(Math.PI / 8);
  m.makeTranslation(0, 0.002, 0).premultiply(headMat);
  batcher.addBufferGeometry(pal.brass, rimGeo, { matrix: m, ao: 1.0 });

  const batchStats = batcher.flushToGroup(root);

  // Angled button mount socket where DiegeticPushButton (or riding latched cap) attaches
  const buttonMount = new THREE.Group();
  buttonMount.name = "socket_button_mount";
  buttonMount.position.copy(headPos);
  buttonMount.quaternion.copy(headQuat);
  root.add(buttonMount);

  const haloMat = new THREE.MeshBasicMaterial({
    color: THEME.hex.amberGlow,
    transparent: true,
    opacity: params?.latchedCap ? 0.78 : 0.18,
    side: THREE.DoubleSide,
    fog: false,
  });
  const haloGeo = new THREE.RingGeometry(0.082, 0.096, 24);
  haloGeo.rotateX(-Math.PI / 2);
  const halo = new THREE.Mesh(haloGeo, haloMat);
  halo.position.y = 0.004;
  buttonMount.add(halo);

  let extraDrawCalls = 1;
  let extraTris = haloGeo.index ? haloGeo.index.count / 3 : 0;
  let latchedMat: THREE.MeshBasicMaterial | null = null;

  if (params?.latchedCap) {
    latchedMat = new THREE.MeshBasicMaterial({ color: THEME.hex.amberGlow, fog: false });
    const capGeo = new THREE.CylinderGeometry(0.052, 0.054, 0.01, 14);
    const capMesh = new THREE.Mesh(capGeo, latchedMat);
    capMesh.position.y = 0.005;
    buttonMount.add(capMesh);
    extraDrawCalls++;
    extraTris += capGeo.index ? capGeo.index.count / 3 : 0;
  }

  const bounds = new THREE.Box3().setFromObject(root);
  return {
    root,
    sockets: { buttonMount, haloMat },
    bounds,
    colliderHint: {
      kind: "cylinder",
      center: [0, 0.47, 0],
      radius: 0.106,
      halfHeight: 0.47,
    },
    stats: {
      drawCalls: batchStats.drawCalls + extraDrawCalls,
      triangles: batchStats.triangles + extraTris,
    },
    dispose: () => {
      disposeOwnedGeometries(root);
      haloMat.dispose();
      latchedMat?.dispose();
    },
  };
}

export const elevatorPedestalPropSpec: PropGeneratorSpec<
  ElevatorPedestalSockets,
  ElevatorPedestalParams
> = {
  id: "elevator_pedestal",
  label: "Brass Lift Pedestal",
  category: "hero",
  artStatus: "polished",
  requiredSockets: ["buttonMount", "haloMat"],
  build: (mats, params) => buildElevatorPedestalProp(mats, params),
};
