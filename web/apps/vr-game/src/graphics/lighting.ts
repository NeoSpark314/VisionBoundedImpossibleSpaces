import * as THREE from "three";

/**
 * Configures scene lighting and r = 1 darkness fog tightly coupled to `tileSize`.
 * In the passthrough lobby, gentle neutral illumination makes the 3D elevator & menu crisp;
 * inside the dungeon, ambient light drops near zero so the left-hand lantern is the sole light.
 */
export class LightingRig {
  readonly lobbyHemi: THREE.HemisphereLight;
  readonly dungeonAmbient: THREE.AmbientLight;
  private readonly scene: THREE.Scene;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.lobbyHemi = new THREE.HemisphereLight(0xf6f0e4, 0x3b3834, 1.35);
    this.dungeonAmbient = new THREE.AmbientLight(0x201c18, 0.08);
    scene.add(this.lobbyHemi);
    scene.add(this.dungeonAmbient);
  }

  applyLobbyMode(isArPassthrough: boolean): void {
    this.lobbyHemi.intensity = 1.35;
    this.dungeonAmbient.intensity = 0.05;
    this.scene.fog = null;
    this.scene.background = isArPassthrough ? null : new THREE.Color(0x14171c);
  }

  /**
   * Dark subterranean mode: linear fog falls to pure black at ~1.68 * tileSize
   * so tiles beyond r = 1 remain completely shrouded. When `inspectorLight` is true
   * (Debug Mode), switches to soft studio lighting for inspecting normal maps & seams.
   */
  applyDungeonMode(tileSize: number, inspectorLight = false): void {
    if (inspectorLight) {
      this.lobbyHemi.intensity = 1.45;
      this.dungeonAmbient.intensity = 0.45;
      this.scene.background = new THREE.Color(0x111318);
      this.scene.fog = null;
      return;
    }
    this.lobbyHemi.intensity = 0.0;
    this.dungeonAmbient.intensity = 0.06;
    this.scene.background = new THREE.Color(0x000000);
    // Linear fog starting at 0.65*tileSize and reaching 100% pure black at 1.65*tileSize
    const fogNear = Math.max(0.32, tileSize * 0.65);
    const fogFar = Math.max(0.9, tileSize * 1.68);
    this.scene.fog = new THREE.Fog(0x000000, fogNear, fogFar);
  }

  /** Smoothly blend lobby lighting to dungeon darkness during elevator descent (t in 0..1). */
  applyDescentBlend(t: number, tileSize: number, isArPassthrough: boolean): void {
    const k = Math.max(0, Math.min(1, t));
    this.lobbyHemi.intensity = 1.35 * (1 - k);
    this.dungeonAmbient.intensity = 0.06;
    if (k > 0.35 || !isArPassthrough) {
      const shade = Math.round(20 * (1 - k));
      this.scene.background = new THREE.Color((shade << 16) | (shade << 8) | shade);
    }
    if (k > 0.5) {
      const fogNear = Math.max(0.32, tileSize * 0.65);
      const fogFar = Math.max(0.9, tileSize * (3.2 - 1.52 * k));
      this.scene.fog = new THREE.Fog(0x000000, fogNear, fogFar);
    }
  }
}
