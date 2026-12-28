import * as THREE from "three";
import type { MaterialLibrary } from "./materialLibrary.js";

export const shadowSizes = [0, 256, 512, 1024] as const;
export const shadowNames = ["Performance", "Balanced", "Quality", "Ultra"] as const;
export const strengths = [0.6, 0.78, 1] as const;
export type QualityControl = "shadow" | "strength" | "depth" | "batch";

/** Geometry controls are independent of shadow resolution for one-variable comparisons. */
export class RenderQuality {
  size: typeof shadowSizes[number] = 0;
  strength: typeof strengths[number] = 0.78;

  constructor(readonly mats: MaterialLibrary, params: URLSearchParams) {
    this.size = shadowSizes.find(n => n === Number(params.get("shadow"))) ?? 0;
    this.strength = strengths.find(n => n === Number(params.get("strength"))) ?? 0.78;
    mats.deepStone = params.get("depth") !== "0";
    mats.batchStone = params.get("batch") !== "0";
  }

  cycle(key: QualityControl) {
    switch (key) {
      case "shadow": this.size = shadowSizes[(shadowSizes.indexOf(this.size) + 1) % shadowSizes.length]!; break;
      case "strength": this.strength = strengths[(strengths.indexOf(this.strength) + 1) % strengths.length]!; break;
      case "depth": this.mats.deepStone = !this.mats.deepStone; break;
      case "batch": this.mats.batchStone = !this.mats.batchStone; break;
    }
  }

  label(key: QualityControl): string {
    switch (key) {
      case "shadow": return shadowNames[shadowSizes.indexOf(this.size)] + (this.size ? " · " + this.size : " · Off");
      case "strength": return "Shadow " + Math.round(this.strength * 100) + "%";
      case "depth": return this.mats.deepStone ? "Deep stone" : "Shallow stone";
      case "batch": return this.mats.batchStone ? "Merged stone" : "Split draws";
    }
  }

  /** Only the lantern casts dynamic shadows. Keep its lighting range unchanged. */
  apply(light: THREE.PointLight, enabled = true) {
    const shadow = light.shadow;
    const size = enabled ? this.size : 0;
    if (shadow.map && (!size || shadow.mapSize.x !== size)) {
      shadow.map.dispose();
      shadow.map = null;
    }
    light.castShadow = size > 0;
    if (!size) return;
    shadow.mapSize.set(size, size);
    shadow.intensity = this.strength;
    shadow.bias = -0.00045;
    shadow.normalBias = 0.0015;
    shadow.camera.near = 0.02;
    shadow.camera.updateProjectionMatrix();
    shadow.autoUpdate = true;
    shadow.needsUpdate = true;
  }
}

/** Only traverse dungeon roots. Never let the lantern housing shadow its own source. */
export function prepareCasters(root: THREE.Object3D) {
  root.traverse(obj => {
    if (!(obj instanceof THREE.Mesh) || obj.userData.isScaleRef) return;
    const mat = obj.material;
    if (!mat.isMeshStandardMaterial || mat.transparent) return;
    obj.receiveShadow = true;
    // Many walls are front-facing shells. Back-face-only shadow passes miss these.
    mat.shadowSide = THREE.DoubleSide;
    obj.castShadow = !mat.emissive.getHex() && obj.name !== "prop_gold_coin";
  });
}

