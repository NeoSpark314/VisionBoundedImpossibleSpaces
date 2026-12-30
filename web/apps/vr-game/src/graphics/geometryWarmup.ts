import * as THREE from "three";

/** A real draw submits vertex, index, instance and texture uploads. Compiling
 * programs alone leaves geometry buffers cold. Use only detached objects. */
export class GeometryWarmup {
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.OrthographicCamera(-1,1,1,-1,.01,40);
  private readonly target = new THREE.WebGLRenderTarget(1,1,{depthBuffer:false});

  private warmedInstancedCaster = false;
  private readonly lantern = new THREE.PointLight(0xffcc88, 1, 3);

  constructor(private renderer: THREE.WebGLRenderer, shadows = false) {
    // Three selects display shaders (tone mapping + output encoding) only for
    // the default framebuffer and XR targets. Keep the actual draw offscreen.
    Object.assign(this.target, { isXRRenderTarget: true });
    this.target.texture.colorSpace = renderer.outputColorSpace;
    // Match LightingRig, including the zero-intensity hemisphere light.
    this.lantern.castShadow = shadows;
    this.lantern.shadow.mapSize.set(8, 8);
    this.lantern.shadow.autoUpdate = false;
    this.lantern.shadow.needsUpdate = shadows;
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
      for (const root of roots) {
        this.scene.add(root);
        root.traverse(o => {
          // Instancing changes Three's point-light distance program.
          // Render that shadow pass once, not six shadow views per tile.
          if (!this.warmedInstancedCaster && this.lantern.castShadow && o.castShadow &&
              o instanceof THREE.InstancedMesh) {
            this.lantern.shadow.needsUpdate = true;
            this.warmedInstancedCaster = true;
          }
          if (!o.visible) { hidden.push(o); o.visible = true; }
          if (o.frustumCulled) { culled.push(o); o.frustumCulled = false; }
        });
      }
      r.render(this.scene,this.camera);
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
