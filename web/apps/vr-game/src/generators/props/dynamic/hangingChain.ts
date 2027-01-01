import * as THREE from "three";
import type { MaterialLibrary } from "../../../graphics/materialLibrary.js";
import { GeometryBatcher } from "../../core/geometryBatcher.js";
import type { PropGeneratorSpec } from "../../core/registry.js";
import type { PropBuildResult } from "../../core/types.js";
import { disposeOwnedGeometries } from "../../core/uvTools.js";

export interface HangingChainSockets extends Record<string, unknown> {
  readonly anchorTop: THREE.Object3D;
  readonly tipSocket: THREE.Object3D;
  /** Individual link pivots so `PendulumChain` can attach Rapier spherical joints per link. */
  readonly links: readonly THREE.Group[];
}

export const LINK_SCALE = 1.55;

interface ChainParams {
  readonly linkCount?: number;
}

/** Parts grow before they are batched, because the batcher measures them for the texture. */
const fullSize = (part: THREE.BufferGeometry) => part.scale(LINK_SCALE, LINK_SCALE, LINK_SCALE);

// Two semicircles joined by long straight shanks. Stretching a torus would
// also stretch the stock at the bends and make adjacent links intersect.
function forgedLink(mats: MaterialLibrary): THREE.BufferGeometry {
  const ring = new THREE.TorusGeometry(0.019, 0.006, 8, 10);
  const position = ring.getAttribute("position");
  const normal = ring.getAttribute("normal");
  for (let i = 0; i < position.count; i++) {
    const section = (i % 11) % 10;
    const angle = (section % 5) * Math.PI / 4 + (section < 5 ? 0 : Math.PI);
    const roll = Math.floor(i / 11) * Math.PI / 4;
    const x = Math.cos(angle), y = Math.sin(angle);
    const radius = 0.019 + 0.006 * Math.cos(roll);
    position.setXYZ(i, radius * x, radius * y + (section < 5 ? 0.021 : -0.021), 0.006 * Math.sin(roll));
    normal.setXYZ(i, x * Math.cos(roll), y * Math.cos(roll), Math.sin(roll));
  }
  const batch = new GeometryBatcher();
  const iron = [1.35, 1.24, 1.14] as const;
  batch.addBufferGeometry(mats.ironGrate, fullSize(ring), { tone: iron });
  // The ends of the upset weld taper into the bar.
  const weld = new THREE.CylinderGeometry(0.0056, 0.0056, 0.009, 6, 2, true);
  const vertices = weld.getAttribute("position");
  for (let i = 7; i < 14; i++) {
    vertices.setXYZ(i, vertices.getX(i) * 1.4, 0, vertices.getZ(i) * 1.4);
  }
  weld.computeVertexNormals();
  batch.addBufferGeometry(mats.ironGrate, fullSize(weld.translate(0.019, 0, 0)), { tone: iron, ao: 0.62 });
  const group = new THREE.Group();
  batch.flushToGroup(group);
  return (group.children[0] as THREE.Mesh).geometry;
}

/** Keep physics-facing local pivots independent of the single instanced draw. */
class ChainRoot extends THREE.Group {
  private readonly previous: THREE.Matrix4[];
  private readonly quarterTurn = new THREE.Matrix4().makeRotationY(Math.PI / 2);
  private readonly transform = new THREE.Matrix4();
  constructor(private readonly pivots: THREE.Group[], private readonly mesh: THREE.InstancedMesh) {
    super();
    this.previous = pivots.map(() => new THREE.Matrix4());
    this.add(...pivots, mesh);
  }

  override updateMatrixWorld(force?: boolean): void {
    super.updateMatrixWorld(force);
    let dirty = false;
    for (let i = 0; i < this.pivots.length; i++) {
      const current = this.pivots[i]!.matrix;
      if (current.equals(this.previous[i]!)) continue;
      this.previous[i]!.copy(current);
      // The alternating rest orientation belongs to the visual link.
      // Physics can replace each pivot quaternion without losing that offset.
      this.transform.copy(current);
      if (i % 2) this.transform.multiply(this.quarterTurn);
      this.mesh.setMatrixAt(i, this.transform);
      dirty = true;
    }
    if (dirty) {
      this.mesh.instanceMatrix.needsUpdate = true;
      this.mesh.computeBoundingSphere();
      this.mesh.computeBoundingBox();
    }
  }
}

/** Link stock and ceiling bracket are independent of chain length.
 * A live chain exclusively leases one transform buffer until unmount. */
export function createChainStock(mats: MaterialLibrary) {
  const geometry = forgedLink(mats);
  const mount = new GeometryBatcher();
  const iron = [0.98, 0.86, 0.76] as const;
  mount.addBufferGeometry(mats.ironGrate,
    fullSize(new THREE.CylinderGeometry(0.043, 0.036, 0.013, 8).translate(0, -0.0065, 0)), { tone: iron });
  // Embed the upper ends of the staple inside the plate.
  const staple = new THREE.TorusGeometry(0.023, 0.006, 6, 8, Math.PI);
  const ends = staple.getAttribute("position");
  for (let i = 0; i < ends.count; i++) {
    if (i % 9 === 0 || i % 9 === 8) ends.setY(i, -0.015);
  }
  mount.addBufferGeometry(mats.ironGrate,
    fullSize(staple.rotateZ(Math.PI).rotateY(Math.PI / 2).translate(0, -0.024, 0)), { tone: iron });
  for (const x of [-0.023, 0.023]) {
    for (const z of [-0.018, 0.018]) {
      mount.addBufferGeometry(mats.ironGrate,
        fullSize(new THREE.OctahedronGeometry(0.008).translate(x, -0.013, z)), { tone: iron, ao: 0.65 });
    }
  }
  const bracket = new THREE.Group();
  const mountStats = mount.flushToGroup(bracket);
  const available: THREE.InstancedMesh[] = [];
  const create = () => {
    const mesh = new THREE.InstancedMesh(geometry, mats.ironGrate, 10);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    return mesh;
  };
  return {
    bracket, mountStats,
    warmup() {
      // One chain per cell in the 3 x 3 visible neighbourhood, and one of those a full curtain.
      while (available.length < 11) available.push(create());
      return [bracket, ...available];
    },
    acquire(count:number) {
      const mesh = available.pop() ?? create();
      mesh.count = count;
      return mesh;
    },
    release(mesh:THREE.InstancedMesh) {
      mesh.removeFromParent();
      available.push(mesh);
    },
    dispose() {
      for (const mesh of available) mesh.dispose();
      available.length = 0;
      geometry.dispose();
      disposeOwnedGeometries(bracket);
    },
  };
}

export function buildHangingChainProp(
  mats: MaterialLibrary,
  params?: ChainParams,
  shared?: ReturnType<typeof createChainStock>
): PropBuildResult<HangingChainSockets> {
  const requested = Math.trunc(params?.linkCount ?? 6);
  const count = THREE.MathUtils.clamp(Number.isFinite(requested) ? requested : 6, 3, 10);
  // Scale the stock, bend pitch and mount together to preserve contact.
  const links = Array.from({ length: count }, (_, i) => {
    const pivot = new THREE.Group();
    pivot.name = `socket_link_${i}`;
    pivot.position.y = -(0.087 + i * 0.068) * LINK_SCALE;
    return pivot;
  });
  const stock = shared ?? createChainStock(mats);
  const mesh = stock.acquire(count);
  const root = new ChainRoot(links, mesh);
  root.name = "prop_hanging_chain";
  const anchorTop = new THREE.Object3D();
  anchorTop.name = "socket_anchorTop";
  root.add(anchorTop);

  root.add(stock.bracket.clone());
  const {mountStats} = stock;
  const tipSocket = new THREE.Object3D();
  tipSocket.name = "socket_tipSocket";
  tipSocket.position.y = -0.046 * LINK_SCALE;
  links[count - 1]!.add(tipSocket);
  root.updateMatrixWorld(true);
  const totalLen = -links[count - 1]!.position.y + 0.046 * LINK_SCALE;
  return {
    root,
    sockets: { anchorTop, tipSocket, links },
    bounds: new THREE.Box3().setFromObject(root),
    colliderHint: { kind: "cylinder", center: [0, -totalLen / 2, 0], radius: 0.043 * LINK_SCALE, halfHeight: totalLen / 2 },
    stats: { drawCalls: mountStats.drawCalls + 1, triangles: mountStats.triangles + count * mesh.geometry.getIndex()!.count / 3 },
    dispose: () => {
      stock.release(mesh);
      if (!shared) {
        stock.dispose();
        disposeOwnedGeometries(tipSocket);
      }
    },
  };
}

export const hangingChainPropSpec: PropGeneratorSpec<HangingChainSockets, ChainParams> = {
  id: "hanging_chain",
  label: "Hanging Forged Iron Chain",
  category: "dynamic",
  artStatus: "polished",
  requiredSockets: ["anchorTop", "tipSocket", "links"],
  build: (mats, params) => buildHangingChainProp(mats, params),
};
