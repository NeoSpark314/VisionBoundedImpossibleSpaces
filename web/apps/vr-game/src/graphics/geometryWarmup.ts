import * as THREE from "three";

/**
 * Uploads one geometry during play, whose shaders are known already. A plain material without lights leaves the
 * programs of the real scene alone.
 */
export class GeometryUpload {
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.OrthographicCamera();
  private readonly target = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false });
  private readonly mesh = new THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>(undefined, new THREE.MeshBasicMaterial({ colorWrite: false }));

  constructor(private readonly renderer: THREE.WebGLRenderer) {
    this.mesh.frustumCulled = false;
    this.scene.add(this.mesh);
    // Compiles its own shader now and not with the first tile.
    this.draw(new THREE.PlaneGeometry());
  }

  draw(geometry: THREE.BufferGeometry) {
    const r = this.renderer, target = r.getRenderTarget(), face = r.getActiveCubeFace(), level = r.getActiveMipmapLevel(), xr = r.xr.enabled;
    this.mesh.geometry = geometry;
    try {
      r.xr.enabled = false;
      r.setRenderTarget(this.target);
      r.render(this.scene, this.camera);
    } finally {
      r.xr.enabled = xr;
      r.setRenderTarget(target, face, level);
    }
  }
}

/** A real draw submits vertex, index, instance and texture uploads. Compiling
 * programs alone leaves geometry buffers cold. Use only detached objects. */
export class GeometryWarmup {
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.OrthographicCamera(-1,1,1,-1,.01,40);
  private readonly target = new THREE.WebGLRenderTarget(1,1,{depthBuffer:false});

  private readonly warmedShadowVariants = new Set<string>();
  private renderedOnce = false;
  private readonly lantern = new THREE.PointLight(0xffcc88, 1, 3);

  constructor(private renderer: THREE.WebGLRenderer, shadows = false) {
    // Three selects display shaders (tone mapping + output encoding) only for
    // the default framebuffer and XR targets. Keep the actual draw offscreen.
    Object.assign(this.target, { isXRRenderTarget: true });
    this.target.texture.colorSpace = renderer.outputColorSpace;
    // Match LightingRig, including the zero-intensity hemisphere light, and place the
    // point light off-origin with near=0.02 so probes at (0,0,0) are never shadow-clipped.
    this.lantern.position.set(0, 1.2, 1.2);
    this.lantern.castShadow = shadows;
    this.lantern.shadow.mapSize.set(8, 8);
    this.lantern.shadow.camera.near = 0.02;
    this.lantern.shadow.autoUpdate = false;
    this.lantern.shadow.needsUpdate = false;
    this.scene.fog = new THREE.Fog(0, .3, .5);
    this.scene.add(this.lantern, new THREE.HemisphereLight(0, 0, 0));
    this.camera.position.z = 10;
  }

  draw(roots: readonly THREE.Object3D[]) {
    if (!roots.length) return;
    if (roots.some(root => root.parent)) throw new Error("Cannot warm a live scene object");
    const r = this.renderer;
    const target = r.getRenderTarget();
    const face = r.getActiveCubeFace();
    const level = r.getActiveMipmapLevel();
    const xr = r.xr.enabled;
    const shadows = r.shadowMap.enabled;
    const hidden: THREE.Object3D[] = [];
    const culled: THREE.Object3D[] = [];
    try {
      // Preserve the headset's framebuffer and camera. Never draw the
      // catalogue to the user's view, even between XR eyes.
      r.xr.enabled = false;
      r.shadowMap.enabled = this.lantern.castShadow;
      r.setRenderTarget(this.target);
      const lightPhase = this.renderedOnce ? 1 : 0;
      for (const root of roots) {
        this.scene.add(root);
        root.traverse(o => {
          // Compile each distinct point-light distanceRGBA shadow program once per light-state
          // phase (frame-1 empty lights vs steady lights, regular vs InstancedMesh, FrontSide vs
          // DoubleSide), without paying six shadow passes per warmed tile.
          if (this.lantern.castShadow && o.castShadow && o instanceof THREE.Mesh) {
            const mats = Array.isArray(o.material) ? o.material : [o.material];
            for (const m of mats) {
              if (!m) continue;
              const side = m.shadowSide ?? m.side;
              const hasMap = "map" in m && m.map ? 1 : 0;
              const alpha = m.alphaTest > 0 && hasMap ? 1 : 0;
              const key = `${lightPhase}:${o instanceof THREE.InstancedMesh ? 1 : 0}:${side}:${hasMap}:${alpha}`;
              if (!this.warmedShadowVariants.has(key)) {
                this.warmedShadowVariants.add(key);
                this.lantern.shadow.needsUpdate = true;
              }
            }
          }
          if (!o.visible) { hidden.push(o); o.visible = true; }
          if (o.frustumCulled) { culled.push(o); o.frustumCulled = false; }
        });
      }
      r.render(this.scene,this.camera);
      this.renderedOnce = true;
    } finally {
      for (const o of hidden) o.visible = false;
      for (const o of culled) o.frustumCulled = true;
      for (const root of roots) this.scene.remove(root);
      r.shadowMap.enabled = shadows;
      r.xr.enabled = xr;
      r.setRenderTarget(target,face,level);
    }
  }

  dispose() {
    this.lantern.shadow.dispose();
    this.target.dispose();
  }
}
