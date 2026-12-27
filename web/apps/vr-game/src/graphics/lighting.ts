import * as THREE from "three";
import { THEME } from "../ui/theme.js";

/**
 * Strict pop-free horizontal fog bounds relative to `tileSize`:
 * With SEAM_HYSTERESIS = 0.47 (tile switch at 0.53 * s from old center) and fog center
 * clamped within 0.54 * s of activeNodeId's center, the closest face of any mounting or
 * unmounting tile outside V_box lies at >= 0.96 * s (>= 0.92 * s with inward trim).
 * Reaching 100% pure black at 0.90 * s guarantees mathematically zero visible popping.
 */
export const FOG_NEAR_RATIO = 0.36;
export const FOG_FAR_RATIO = 0.90;

/**
 * Configures scene lighting and r = 1 darkness fog tightly coupled to `tileSize`.
 * In the passthrough lobby, gentle neutral illumination makes the 3D elevator & menu crisp;
 * inside the dungeon, ambient light drops near zero so the left-hand lantern is the sole light.
 */
export class LightingRig {
  readonly lobbyHemi: THREE.HemisphereLight;
  readonly dungeonAmbient: THREE.AmbientLight;
  readonly dungeonBackdrop: THREE.Mesh;
  private readonly voidMat: THREE.MeshBasicMaterial;
  private readonly scene: THREE.Scene;
  private readonly renderer?: THREE.WebGLRenderer;

  constructor(scene: THREE.Scene, renderer?: THREE.WebGLRenderer) {
    this.scene = scene;
    this.renderer = renderer;
    this.lobbyHemi = new THREE.HemisphereLight(0xf6f0e4, 0x3b3834, 1.35);
    this.dungeonAmbient = new THREE.AmbientLight(0x201c18, 0.08);
    scene.add(this.lobbyHemi);
    scene.add(this.dungeonAmbient);

    // 12-triangle inverted skybox rendered AFTER opaque walls (renderOrder = 500, depthTest: true)
    // so hardware early-Z skips covered pixels while guaranteeing alpha = 1.0 in WebXR immersive-ar
    // (where Three.js WebGLBackground forces clearAlpha = 0 every frame).
    this.voidMat = new THREE.MeshBasicMaterial({
      color: 0x000000,
      side: THREE.BackSide,
      fog: false,
      transparent: true,
      opacity: 0.0,
      depthTest: true,
      depthWrite: false,
    });
    this.dungeonBackdrop = new THREE.Mesh(new THREE.BoxGeometry(36, 36, 36), this.voidMat);
    this.dungeonBackdrop.renderOrder = 500;
    this.dungeonBackdrop.frustumCulled = false;
    this.dungeonBackdrop.visible = false;
    scene.add(this.dungeonBackdrop);
  }

  applyLobbyMode(isArPassthrough: boolean): void {
    this.lobbyHemi.intensity = 1.35;
    this.dungeonAmbient.intensity = 0.05;
    this.scene.fog = null;
    this.scene.background = isArPassthrough ? null : new THREE.Color(THEME.hex.bgFallback);
    this.renderer?.setClearAlpha(isArPassthrough ? 0.0 : 1.0);
    this.voidMat.transparent = true;
    this.voidMat.opacity = 0.0;
    this.dungeonBackdrop.visible = false;
  }

  /**
   * Dark subterranean mode: horizontal XZ fog (centered on the lantern via MaterialLibrary)
   * falls smoothly to 100% pure black at `FOG_FAR_RATIO * tileSize` (0.90 * tileSize) so
   * tiles entering/leaving V_box are strictly invisible while floors & ceilings nearby stay crisp.
   * Locks framebuffer alpha = 1.0 + early-Z opaque backdrop so AR passthrough never bleeds through.
   * When `inspectorLight` is true (Debug Mode), switches to studio lighting with no fog.
   */
  applyDungeonMode(tileSize: number, inspectorLight = false): void {
    this.renderer?.setClearAlpha(1.0);
    if (inspectorLight) {
      this.lobbyHemi.intensity = 1.45;
      this.dungeonAmbient.intensity = 0.45;
      this.scene.background = new THREE.Color(0x111318);
      this.scene.fog = null;
      this.voidMat.transparent = true;
      this.voidMat.opacity = 0.0;
      this.dungeonBackdrop.visible = false;
      return;
    }
    this.lobbyHemi.intensity = 0.0;
    this.dungeonAmbient.intensity = 0.1;
    this.scene.background = new THREE.Color(0x000000);
    this.voidMat.transparent = false;
    this.voidMat.opacity = 1.0;
    this.dungeonBackdrop.visible = true;
    const fogNear = tileSize * FOG_NEAR_RATIO;
    const fogFar = tileSize * FOG_FAR_RATIO;
    this.scene.fog = new THREE.Fog(0x000000, fogNear, fogFar);
  }

  /**
   * Smoothly blend lobby lighting & AR passthrough into pure lantern-lit dungeon darkness
   * synchronized to the physical rising pit rim (`passthroughFade`: 0 while real room stays
   * 100% live above the rising stone rim -> 1 deep in the shaft) and `skylightFactor` (1 -> 0).
   */
  applyDescentBlend(
    t: number,
    tileSize: number,
    isArPassthrough: boolean,
    skylightFactor = Math.max(0, 1 - t * 1.8),
    passthroughFade = Math.max(0, Math.min(1, (t - 0.36) / 0.24))
  ): void {
    const k = Math.max(0, Math.min(1, t));
    const sky = Math.max(0, Math.min(1, skylightFactor));
    const bgFade = Math.max(0, Math.min(1, passthroughFade));
    this.lobbyHemi.intensity = 1.35 * sky * sky;
    this.dungeonAmbient.intensity = 0.05 + 0.05 * (1 - sky);

    // Keep AR passthrough 100% open above the rising stone shaft until the rim climbs well overhead!
    if (isArPassthrough) {
      this.renderer?.setClearAlpha(bgFade);
      this.voidMat.transparent = bgFade < 0.99;
      this.voidMat.opacity = bgFade;
      this.dungeonBackdrop.visible = bgFade > 0.01;
    } else {
      const shade = Math.round(19 * (1 - bgFade));
      this.scene.background = new THREE.Color((shade << 16) | (Math.round(shade * 0.85) << 8) | Math.round(shade * 0.74));
      this.renderer?.setClearAlpha(1.0);
      this.voidMat.transparent = true;
      this.voidMat.opacity = 0.0;
      this.dungeonBackdrop.visible = false;
    }

    // Tighten horizontal lantern XZ fog smoothly once deep in the shaft (after overhead skylight dims)
    if (bgFade > 0.15) {
      const fogK = Math.max(0, Math.min(1, (bgFade - 0.15) / 0.85));
      const fogNear = tileSize * FOG_NEAR_RATIO;
      const fogFar = tileSize * (2.8 - (2.8 - FOG_FAR_RATIO) * fogK);
      this.scene.fog = new THREE.Fog(0x000000, fogNear, fogFar);
    } else {
      this.scene.fog = null;
    }
  }
}
