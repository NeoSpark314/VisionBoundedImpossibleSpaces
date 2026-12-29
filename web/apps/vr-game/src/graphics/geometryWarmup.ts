import * as THREE from "three";

/** A real draw submits vertex, index, instance and texture uploads. Compiling
 * programs alone leaves geometry buffers cold. Use only detached objects. */
export class GeometryWarmup {
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.OrthographicCamera(-1,1,1,-1,.01,40);
  private readonly target = new THREE.WebGLRenderTarget(1,1,{depthBuffer:false});

  constructor(private renderer: THREE.WebGLRenderer) {
    this.scene.fog = new THREE.Fog(0, .3, .5);
    this.scene.add(new THREE.PointLight(0xffcc88,1,3));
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
    const hidden: THREE.Object3D[] = [];
    const culled: THREE.Object3D[] = [];
    try {
      // Preserve the headset's framebuffer and camera. Never draw the
      // catalogue to the user's view, even between XR eyes.
      r.xr.enabled = false;
      r.setRenderTarget(this.target);
      for (const root of roots) {
        this.scene.add(root);
        root.traverse(o => {
          if (!o.visible) { hidden.push(o); o.visible = true; }
          if (o.frustumCulled) { culled.push(o); o.frustumCulled = false; }
        });
      }
      r.render(this.scene,this.camera);
    } finally {
      for (const o of hidden) o.visible = false;
      for (const o of culled) o.frustumCulled = true;
      for (const root of roots) this.scene.remove(root);
      r.xr.enabled = xr;
      r.setRenderTarget(target,face,level);
    }
  }

  dispose() {
    this.target.dispose();
  }
}
