import * as THREE from "three";
import { GeometryBatcher } from "../generators/core/geometryBatcher.js";
import { disposeOwnedGeometries } from "../generators/core/uvTools.js";
import { buildElevatorPedestalProp } from "../generators/props/hero/elevatorPedestal.js";
import { buildLanternProp } from "../generators/props/hero/lantern.js";
import { buildLiftCurb, buildLiftDeck } from "../generators/props/hero/liftDeck.js";
import { buildTabletPier } from "../generators/props/hero/liftPier.js";
import { AmbientDust } from "../graphics/atmosphere.js";
import type { MaterialLibrary } from "../graphics/materialLibrary.js";
import type { ExpeditionTotals } from "../core/expeditionTotals.js";
import { TabletInscription } from "../ui/tabletInscription.js";

/** Stepped courses disappear into the dark below the landing. */
function shaft(mats: MaterialLibrary) {
  const batch = new GeometryBatcher();
  for (let side = 0; side < 4; side++) {
    batch.withTransform(side * Math.PI / 2, 0, 0, 0, () => {
      for (let course = 0; course < 5; course++) {
        const half = course === 0 ? 0.58 : 0.55;
        const count = course % 2 ? 3 : 4;
        const value = 0.55 / (course + 1);
        for (let i = 0; i < count; i++) {
          batch.addBeveledStone(mats.stoneBlock, {
            x0: -half + i * 2 * half / count + .002, x1: -half + (i + 1) * 2 * half / count - .002,
            y0: -(course + 1) * .19, y1: -course * .19 - .002, zBase: .44, depth: half - .44,
            bevel: .012, uvPhaseX: i * .38, uvPhaseY: course * .22, tone: [value, value, value],
          });
        }
      }
    });
  }
  for (const x of [-.39, .35]) {
    batch.addBox(mats.stoneBlock, { cx: x, cy: -.18, cz: -.753, sx: .4, sy: .36, sz: .406,
      tone: [.37, .33, .3] });
  }
  const root = new THREE.Group();
  batch.flushToGroup(root);
  return root;
}

/** One shared falloff for the lamp halo and soft contact shadows. */
function falloff() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const c = canvas.getContext("2d")!;
  const gradient = c.createRadialGradient(64, 64, 0, 64, 64, 64);
  gradient.addColorStop(0, "#fff");
  gradient.addColorStop(.28, "#ffffff80");
  gradient.addColorStop(1, "#ffffff00");
  c.fillStyle = gradient;
  c.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(canvas);
}

/** Browser-only composition. No physics bodies, tracked poses or live lobby transforms are touched. */
export class WelcomeLift {
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(42, 1, .05, 12);
  private readonly lamp;
  private readonly light = new THREE.PointLight(0xffae4a, 1.4, 2.45, 1.6);
  private readonly dust: AmbientDust;
  private readonly inscription = new TabletInscription();
  private readonly texture = falloff();
  private readonly shadow = new THREE.MeshBasicMaterial({
    map: this.texture, color: 0x080301, transparent: true, opacity: .94, depthWrite: false,
  });
  private readonly glow = new THREE.SpriteMaterial({
    map: this.texture, color: 0xff972b, transparent: true, opacity: .28, depthTest: false,
    depthWrite: false, blending: THREE.AdditiveBlending,
  });
  private readonly reduced = matchMedia("(prefers-reduced-motion: reduce)");
  private elapsed = 0;
  private lastDraw = -Infinity;
  private wasReduced = false;
  private wasReady = false;

  constructor(mats: MaterialLibrary, totals: ExpeditionTotals) {
    const scene = this.scene;
    scene.background = new THREE.Color(0x171411);
    scene.add(shaft(mats), buildLiftDeck(mats, 1, 2.2), buildLiftCurb(mats, 1));
    const brake = buildElevatorPedestalProp(mats);
    brake.root.position.set(.35, 0, -.75);
    brake.sockets.lock.visible = false;
    const tablet = buildTabletPier(mats);
    tablet.root.position.set(-.39, 0, -.75);
    tablet.root.rotation.y = .32;
    this.inscription.draw(totals);
    tablet.face.add(this.inscription.mesh);
    scene.add(brake.root, tablet.root);

    this.lamp = buildLanternProp(mats);
    this.lamp.root.position.set(.055, .108, .14);
    this.lamp.root.rotation.y = .22;
    const halo = new THREE.Sprite(this.glow);
    halo.scale.setScalar(.78);
    halo.renderOrder = 10;
    this.lamp.sockets.flameOrigin.add(this.light, halo);
    scene.add(this.lamp.root);
    for (const [x, z, size] of [[.055, .14, .28], [-.444, 0, .19], [.444, 0, .19]] as const) {
      const spot = new THREE.Mesh(new THREE.PlaneGeometry(size, size), this.shadow);
      spot.rotation.x = -Math.PI / 2;
      spot.position.set(x, .001, z);
      scene.add(spot);
    }
    const key = new THREE.DirectionalLight(0xffe7ca, 3.75);
    key.position.set(-2, 4, 4);
    const rim = new THREE.DirectionalLight(0x99bfff, 4.35);
    rim.position.set(1, 3, -4);
    scene.add(key, rim, new THREE.HemisphereLight(0xfff0d7, 0x514035, 1.35));
    this.dust = new AmbientDust(mats);
    scene.add(this.dust.mesh);
    this.resize();
  }

  resize() {
    this.lastDraw = -Infinity;
    const w = window.innerWidth, h = window.innerHeight;
    const portrait = w <= h;
    this.camera.zoom = portrait ? Math.min(.365, .76 * w / h) : Math.min(.82, .56 * w / h);
    this.camera.setViewOffset(w, h, portrait ? .062 * w : -.19 * w, portrait ? -.04 * h : -.008 * h, w, h);
  }

  render(renderer: THREE.WebGLRenderer, now: number, ready: boolean) {
    // Warmup runs independently. Slow the idle title without throttling gameplay or XR.
    const reduced = this.reduced.matches;
    const delta = now - this.lastDraw;
    if (reduced && this.wasReduced && ready && this.wasReady && Number.isFinite(delta)) return;
    if (delta < 1000 / (this.elapsed < 10 ? 30 : 15) && ready === this.wasReady) return;
    const dt = reduced ? 0 : Math.min(.1, delta / 1000);
    this.lastDraw = now;
    this.wasReduced = reduced;
    this.wasReady = ready;
    this.elapsed += dt;
    const t = this.elapsed;
    const angle = .705 + .023 * Math.sin(t * .22);
    this.camera.position.set(Math.sin(angle) * 2.18, 1.93, Math.cos(angle) * 2.18);
    this.camera.lookAt(0, .48, -.12);
    const pulse = 1 + .045 * Math.sin(6.7 * t) + .022 * Math.sin(14.1 * t);
    this.light.intensity = 1.61 * pulse;
    this.glow.opacity = .28 * pulse;
    this.lamp.sockets.flameMesh.scale.y = 1.45 * pulse;
    this.dust.update(dt, this.lamp.root.position, "lobby", .5);
    renderer.render(this.scene, this.camera);
  }

  dispose() {
    this.dust.dispose();
    this.lamp.root.removeFromParent();
    this.lamp.dispose();
    disposeOwnedGeometries(this.scene);
    this.inscription.mesh.material.map?.dispose();
    this.inscription.mesh.material.dispose();
    this.shadow.dispose();
    this.glow.dispose();
    this.texture.dispose();
  }
}
