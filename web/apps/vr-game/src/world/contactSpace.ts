import * as THREE from "three";
import { gridToWorld } from "../core/types.js";
import type { DungeonDirector } from "./dungeonDirector.js";
import { FOG_FAR_RATIO } from "../graphics/lighting.js";
import type { TileAlcoveVolume } from "../physics/tileColliders.js";

export interface WallPlane {
  center: THREE.Vector3;
  normal: THREE.Vector3;
  half: number;
}

/** How far a hand may overlap the stone around an opening, and how much of the back wall still counts as inside. */
const AROUND = 0.05, BACK = 0.02;
/** How far an alcove volume stands out of its wall. */
const PROUD = 0.04;

/** Physical faces of this mounted visit. Never trace into another copy of a tile. */
export class ContactSpace {
  walls: WallPlane[] = [];
  /** Every open recess in those walls. Whatever lies in one is reached through its mouth. */
  private alcoves: TileAlcoveVolume[] = [];
  private visits = new Set<number>();
  private range = 0;
  private active?: number;
  private fog = new THREE.Vector2();

  sync(director: DungeonDirector, active: number, alcoves: readonly TileAlcoveVolume[] = []) {
    this.walls = [];
    this.alcoves = [...alcoves];
    const tf = director.transform;
    const half = tf.tileSize / 2;
    for (const cell of director.getVisibleWorld(active).cells) {
      if (!cell.isFloor) continue;
      for (const [index, dir] of (["N", "E", "S", "W"] as const).entries()) {
        if (!cell.walls[dir]) continue;
        const yaw = (tf.rotationYaw ?? 0) - index * Math.PI / 2;
        const normal = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
        const center = gridToWorld(cell.tile, tf, 0).addScaledVector(normal, -half);
        this.walls.push({ center, normal, half });
      }
    }
    this.active = undefined;
  }

  focus(director: DungeonDirector, active: number | undefined, fog: THREE.Vector2) {
    this.fog.copy(fog);
    this.range = director.transform.tileSize * FOG_FAR_RATIO;
    if (this.active === active) return;
    this.active = active;
    this.visits = new Set(active === undefined ? [] : [active]);
    if (active === undefined) return;
    // Two connected steps also cover the far tile of a room when standing near its middle.
    const mounted = new Set(director.getVisibleWorld(active).cells.map(c => c.virtualNodeId));
    for (let step = 0; step < 2; step++) for (const id of [...this.visits])
      for (const next of director.session.getNeighbors(id)) if (mounted.has(next)) this.visits.add(next);
  }

  /** Whether `id` is a visit that the player can touch. Hands find things in the dark as well. */
  connected(id: number) {
    return this.active === undefined || this.visits.has(id);
  }

  /** Whether the player can also see `p`. Only what is chosen from afar needs this. */
  visible(id: number, p: THREE.Vector3) {
    return this.active === undefined || (this.visits.has(id) &&
      Math.hypot(p.x - this.fog.x, p.z - this.fog.y) < this.range);
  }

  /** The open recess that holds `p`, which has to be behind the face of its wall. */
  private recess(p: THREE.Vector3, front = -PROUD) {
    return this.alcoves.find(({ center, halfExtents: h, rotationYaw }) => {
      const x = p.x - center.x, z = p.z - center.z, sin = Math.sin(rotationYaw), cos = Math.cos(rotationYaw);
      const out = x * sin + z * cos;
      return Math.abs(x * cos - z * sin) < h.x + AROUND && Math.abs(p.y - center.y) < h.y + AROUND &&
        out > -h.z - BACK && out < h.z + front;
    });
  }

  private wayOut({ rotationYaw }: TileAlcoveVolume) {
    return new THREE.Vector3(Math.sin(rotationYaw), 0, Math.cos(rotationYaw));
  }

  /** Direction out of the recess that holds `p`, and the visit it belongs to. */
  mouth(p: THREE.Vector3) {
    const found = this.recess(p);
    return found && { nodeId: found.nodeId, normal: this.wayOut(found) };
  }

  readonly eye = new THREE.Vector3();
  private readonly crossing = new THREE.Vector3();

  lip(point: THREE.Vector3, normal = this.mouth(point)?.normal) {
    if (!normal) return point;
    // Out of a chest, everything has to clear the rim first.
    let dist = normal.y > .5 ? .22 : .16;
    for (const w of this.walls) {
      if (w.normal.dot(normal) < .9) continue;
      const behind = w.normal.dot(w.center) - w.normal.dot(point);
      if (behind <= 0 || behind > .6) continue;
      const dx = point.x - w.center.x;
      const dz = point.z - w.center.z;
      if (Math.abs(dx * w.normal.z - dz * w.normal.x) <= w.half + .05) {
        dist = Math.max(dist, behind + .08);
      }
    }
    return point.clone().addScaledVector(normal, dist);
  }

  canReach(p: THREE.Vector3, normal: THREE.Vector3 | undefined, hand: THREE.Vector3) {
    const inside = this.recess(p);
    normal ??= inside && this.wayOut(inside);
    // In a deep recess a hand can also come from behind.
    if (normal && (normal.dot(this.eye) < normal.dot(p) - .025 ||
        (normal.dot(hand) < normal.dot(p) - .025 && !(inside && this.recess(hand) === inside)))) return false;
    const lip = this.lip(p, normal);
    if (!this.clear(this.eye, lip)) return false;
    // Fingers can already be inside the mouth. The shelf seal is intentional.
    if (normal && p.distanceToSquared(hand) < .125 ** 2 &&
        normal.dot(hand) >= normal.dot(p) - .025) return true;
    return this.clear(lip, hand);
  }

  /** Whether nothing but air and open recesses lies on the straight way. */
  clear(from: THREE.Vector3, to: THREE.Vector3) {
    for (const { center, normal, half } of this.walls) {
      const a = normal.dot(from) - normal.dot(center);
      const b = normal.dot(to) - normal.dot(center);
      if (a * b >= 0) continue;
      const t = a / (a - b);
      const x = from.x + t * (to.x - from.x) - center.x;
      const z = from.z + t * (to.z - from.z) - center.z;
      if (Math.abs(x * normal.z - z * normal.x) <= half + 0.001 &&
          !(this.recess(a < 0 ? from : to) && this.recess(this.crossing.lerpVectors(from, to, t), PROUD))) return false;
    }
    return true;
  }
}

/** Clone a standard material with grazing-angle rim tint while preserving its fog shader and depth test. */
export function createFocusMaterial(source: THREE.Material): THREE.Material {
  const lit = source.clone();
  lit.customProgramCacheKey = () => source.customProgramCacheKey() + "-focus";
  lit.onBeforeCompile = (shader, renderer) => {
    source.onBeforeCompile(shader, renderer);
    shader.fragmentShader = shader.fragmentShader.replace("#include <lights_physical_fragment>", `
            float rim = pow(1.0 - clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0), 2.0);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1., .72, .29), .08 + .58 * rim);
            #include <lights_physical_fragment>`);
  };
  return lit;
}

/** Tint the lit albedo at grazing angles. Preserve the source fog shader and depth test. */
export class PickupFocus {
  private materials = new Map<THREE.Material, THREE.Material>();
  private selected = new Map<THREE.Mesh, THREE.Material>();

  private highlight(source: THREE.Material) {
    let lit = this.materials.get(source);
    if (!lit) {
      lit = createFocusMaterial(source);
      this.materials.set(source, lit);
    }
    return lit;
  }

  /** Draw each shared pickup material once without changing the source templates. */
  *warmup(roots: Iterable<THREE.Object3D>) {
    const seen = new Set<THREE.Material>();
    for (const root of roots) {
      const probes: THREE.Mesh[] = [];
      root.traverse(obj => {
        if (!(obj instanceof THREE.Mesh) || !obj.material.isMeshStandardMaterial || seen.has(obj.material)) return;
        seen.add(obj.material);
        probes.push(new THREE.Mesh(obj.geometry, this.highlight(obj.material)));
      });
      // Keep first-use compilation split across elevator warmup steps.
      for (const probe of probes) yield [probe];
    }
  }

  show(roots: THREE.Object3D[]) {
    for (const [mesh, source] of this.selected) mesh.material = source;
    this.selected.clear();
    for (const root of roots) root.traverse(obj => {
      if (!(obj instanceof THREE.Mesh) || !obj.material.isMeshStandardMaterial) return;
      const source: THREE.Material = obj.material;
      const lit = this.highlight(source);
      // LiveItems prepares shadow casters after the template warmup.
      lit.shadowSide = source.shadowSide;
      this.selected.set(obj, source);
      obj.material = lit;
    });
  }

  dispose() {
    this.show([]);
    for (const mat of this.materials.values()) mat.dispose();
    this.materials.clear();
  }
}
