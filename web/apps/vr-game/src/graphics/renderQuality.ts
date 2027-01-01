import * as THREE from "three";
import { TEXTURE_DETAILS, type TextureDetail } from "./materialLibrary.js";

export const shadowSizes = [0, 256, 512, 1024] as const;
export const shadowNames = ["Performance", "Balanced", "Quality", "Ultra"] as const;
export const strengths = [0.6, 0.78, 1] as const;
export type QualityControl = "shadow" | "strength" | "textures";

export class RenderQuality {
  size: typeof shadowSizes[number];
  strength: typeof strengths[number];
  /** What the player chose. It takes effect on the next ride down from the lobby. */
  textures: TextureDetail;
  /** WORKAROUND: set during visionOS Safari XR sessions, where lantern shadows crash the dungeon. Not a desired long-term state. */
  suppressShadows = false;

  constructor(params: URLSearchParams, textures: TextureDetail = "normal") {
    const requested = params.get("shadow");
    this.size = shadowSizes.find(n => String(n) === requested) ?? 512;
    this.strength = strengths.find(n => n === Number(params.get("strength"))) ?? 0.78;
    this.textures = TEXTURE_DETAILS.find(name => name === params.get("textures")) ?? textures;
  }

  cycle(key: QualityControl) {
    switch (key) {
      case "shadow": this.size = shadowSizes[(shadowSizes.indexOf(this.size) + 1) % shadowSizes.length]!; break;
      case "strength": this.strength = strengths[(strengths.indexOf(this.strength) + 1) % strengths.length]!; break;
      case "textures": this.textures = TEXTURE_DETAILS[(TEXTURE_DETAILS.indexOf(this.textures) + 1) % TEXTURE_DETAILS.length]!; break;
    }
  }

  label(key: QualityControl): string {
    switch (key) {
      case "shadow": return this.size ? "Shadows · " + shadowNames[shadowSizes.indexOf(this.size)] : "Shadows off";
      case "strength": return "Strength " + Math.round(this.strength * 100) + "%";
      case "textures": return "Textures · " + (this.textures === "high" ? "High" : "Normal");
    }
  }

  /** Only the lantern casts dynamic shadows. Keep its lighting range unchanged. */
  apply(light: THREE.PointLight, enabled = true) {
    const shadow = light.shadow;
    const size = enabled && !this.suppressShadows ? this.size : 0;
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

