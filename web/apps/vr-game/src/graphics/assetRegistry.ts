import * as THREE from "three";

export type AssetKey =
  | "lantern"
  | "wall_niche_prop"
  | "room_pillar"
  | "elevator_console"
  | `wall_kit:${string}`;

/**
 * Pluggable asset registry supporting procedural-by-default geometry with zero-refactor
 * drop-in `.glb` / `glTF` overrides in future milestones.
 */
export class AssetRegistry {
  private readonly overrides = new Map<AssetKey, THREE.Object3D>();

  registerOverride(key: AssetKey, template: THREE.Object3D): void {
    this.overrides.set(key, template);
  }

  hasOverride(key: AssetKey): boolean {
    return this.overrides.has(key);
  }

  /** Return a fresh clone of a registered override, or null to fall back to procedural builder. */
  instantiateOverride(key: AssetKey): THREE.Object3D | null {
    const tpl = this.overrides.get(key);
    if (!tpl) return null;
    const clone = tpl.clone(true);
    // Mark cloned meshes so TileReconciler never disposes template geometries shared across tiles
    clone.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.userData.sharedGeometry = true;
      }
    });
    return clone;
  }

  /** Optional lazy GLTF loader hook (avoids bundling GLTFLoader until actually called). */
  async loadGltfOverride(key: AssetKey, url: string): Promise<void> {
    const { GLTFLoader } = await import("three/examples/jsm/loaders/GLTFLoader.js");
    const loader = new GLTFLoader();
    const gltf = await loader.loadAsync(url);
    this.registerOverride(key, gltf.scene);
  }
}
