import * as THREE from "three";
import { GeometryBatcher } from "../generators/core/geometryBatcher.js";
import { buildLiftDeck } from "../generators/props/hero/liftDeck.js";
import type { MaterialLibrary } from "../graphics/materialLibrary.js";

export interface ElevatorUpdateResult {
  readonly progress: number;
  /** Current world height (m) of the top real-world pit rim rising around the player. */
  readonly shaftTopY: number;
  /** Normalized 0..1 passthrough/aperture darkening (strictly 0 while real room stays visible above rim). */
  readonly passthroughFade: number;
  readonly blackout: number;
  /** True once fully black (safe to mount real dungeon chamber behind shaft). */
  readonly revealDungeon: boolean;
  /** Normalized remaining top skylight brightness (1 at start -> 0 deep in shaft). */
  readonly skylightFactor: number;
  /** Subtle mechanical winch haptic rumble strength (0..0.35). */
  readonly rumbleStrength: number;
  readonly finished: boolean;
}

const DESCENT_DURATION_SEC = 7.6;
const ASCENT_DURATION_SEC = 5.4;
export const LANDING_CUE = .87;
const RING_COUNT = 13;
const RING_HEIGHT = 0.7;
const SHAFT_TOTAL_HEIGHT = RING_COUNT * RING_HEIGHT; // 9.1 m rich parallax shaft

export function smootherstep(x: number): number {
  const t = Math.max(0, Math.min(1, x));
  return t * t * t * (t * (t * 6 - 15) + 10);
}

/**
 * Deliberate slow-breakaway vertical travel curve (`0..1 -> 0..1`):
 * Starts noticeably slower than symmetric smootherstep so the real-world floor pit collar
 * creeps past knees -> waist -> eye level over ~2.3 seconds before smoothly building into
 * exhilarating mid-shaft vection and a heavy mechanical brake stop.
 */
export function computeElevatorTravelFraction(moveU: number): number {
  const u = Math.max(0, Math.min(1, moveU));
  return smootherstep(Math.pow(u, 1.24));
}

/** Only the shaft travels. The deck and tracked player stay in room coordinates. */
export class ElevatorRig {
  readonly root = new THREE.Group();

  private readonly cageGroup = new THREE.Group();
  // Clip-space veil covers both XR eyes, including hands and transparent particles.
  private readonly veil = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    uniforms: { fade: { value: 0 } },
    vertexShader: "void main(){ gl_Position = vec4(position.xy, 0., 1.); }",
    fragmentShader: "uniform float fade; void main(){ gl_FragColor = vec4(0.,0.,0.,fade); }",
    transparent: true, depthTest: false, depthWrite: false
  }));
  private readonly shaftGroup = new THREE.Group();
  private readonly landingGroup = new THREE.Group();
  private readonly skylightGlowMat: THREE.MeshBasicMaterial;
  /** Receding cool room light above the pit. It stays outside `root` and lit at zero intensity in the
   * lobby because Three.js recompiles every lit material when the number of visible lights changes. */
  readonly skylight = new THREE.PointLight(0xdce8ff, 0, 9.5, 1.45);
  private skylightCapMesh: THREE.Mesh | null = null;

  private deck?: THREE.Group;
  private active = false;
  private ascending = false;
  private elapsed = 0;
  private totalTravel = SHAFT_TOTAL_HEIGHT + 2.85;

  constructor() {
    this.root.name = "elevator_rig_root";
    this.root.visible = false;
    this.root.add(this.cageGroup);
    this.veil.frustumCulled = false;
    this.veil.renderOrder = 10000;
    this.root.add(this.veil);
    this.root.add(this.shaftGroup);
    this.shaftGroup.add(this.landingGroup);

    this.skylight.visible = false;
    this.skylightGlowMat = new THREE.MeshBasicMaterial({
      color: 0xdbe6f5,
      transparent: true,
      opacity: 0.0,
      side: THREE.DoubleSide,
      fog: false,
      depthWrite: false,
    });

  }

  get duration(): number {
    return this.ascending ? ASCENT_DURATION_SEC : DESCENT_DURATION_SEC;
  }

  /** Build while setting up the lobby. The parked deck is also the ride deck. */
  prepare(s: number, height: number, mats: MaterialLibrary): THREE.Group {
    this.clearAll();
    this.totalTravel = SHAFT_TOTAL_HEIGHT + height;
    this.deck = buildLiftDeck(mats, s, height);
    this.shaftGroup.visible = true;

    // Continuous dark masonry shaft walls starting cleanly at y = 0 directly beneath the
    // raised upper-landing curb (`buildLiftCurb` on `lobby.piers`) so zero seams pop on launch.
    // Butt-joint N/S (even sides) and E/W (odd sides) cleanly so zero corner faces are coplanar.
    const innerHalf = s / 2 + 0.006;
    const wallThick = 0.06;
    const wallH = SHAFT_TOTAL_HEIGHT;
    const wallCy = -wallH * 0.5;
    const beamThick = 0.014;
    const batch = new GeometryBatcher();
    for (let side = 0; side < 4; side++) {
      const capCorners = side % 2 === 0;
      batch.withTransform(side * Math.PI / 2, 0, 0, 0, () => {
        batch.addBox(mats.wallDamp, {
          cx: 0, cy: wallCy, cz: -innerHalf - wallThick * 0.5,
          sx: capCorners ? 2 * (innerHalf + wallThick) : 2 * innerHalf,
          sy: wallH, sz: wallThick, uvPhaseX: side * 0.37,
        });
        for (let i = 1; i < RING_COUNT; i += 2) {
          batch.addBox(mats.timberWood, {
            cx: 0, cy: -i * RING_HEIGHT, cz: -innerHalf + beamThick * 0.5,
            sx: capCorners ? 2 * innerHalf : 2 * (innerHalf - beamThick),
            sy: 0.078, sz: beamThick, alignVToLongest: true, uvPhaseX: i * 0.23,
          });
        }
      });
    }
    batch.flushToGroup(this.shaftGroup);

    // Subtle soft sky-cap plane ONLY fading in high overhead once AR passthrough closes out
    this.skylightGlowMat.opacity = 0.0;
    this.skylightCapMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(innerHalf * 2.02, innerHalf * 2.02),
      this.skylightGlowMat
    );
    this.skylightCapMesh.rotation.x = Math.PI / 2;
    this.skylightCapMesh.position.y = 0.01;
    this.skylightCapMesh.visible = false;
    this.shaftGroup.add(this.skylightCapMesh);

    this.skylight.intensity = 0;
    return this.deck;
  }

  /** Match the ride's light count in the lobby, so pulling the handle changes no shaders. */
  holdSkylight(): void {
    this.skylight.intensity = 0;
    this.skylight.visible = true;
  }

  private placeSkylight(shaftTopY: number): void {
    this.skylight.position.set(this.root.position.x, shaftTopY + 1.2, this.root.position.z);
  }

  /** Compile everything the ride can show before the handle is pulled, including the veil and
   * parts of the landing the player has not looked at yet. */
  precompile(renderer: THREE.WebGLRenderer, camera: THREE.Camera, scene: THREE.Scene, upperLanding: THREE.Group) {
    for (const group of [this.root, this.deck, upperLanding]) {
      if (group) void renderer.compileAsync(group, camera, scene);
    }
  }

  start(worldCenter: THREE.Vector3, rotationYaw = 0, upperLanding?: THREE.Group): void {
    if (!this.deck) throw new Error("Prepare the lift before starting descent");
    this.ascending = false;
    this.veil.material.uniforms.fade!.value = 0;
    this.cageGroup.position.set(0,0,0);
    this.cageGroup.visible = this.shaftGroup.visible = true;
    this.root.position.set(worldCenter.x, 0, worldCenter.z);
    this.root.rotation.y = rotationYaw;
    this.elapsed = 0;
    this.active = true;
    this.root.visible = true;
    this.skylight.visible = true;
    this.placeSkylight(0);
    this.deck.position.set(0,0,0);
    this.cageGroup.add(this.deck);
    this.root.updateWorldMatrix(true,true);
    if (upperLanding) this.landingGroup.attach(upperLanding);
  }

  /** Begin upward Surface Return Ascent from Floor 3's Final Vault back into the Lobby. */
  startAscent(worldCenter: THREE.Vector3, rotationYaw: number, span: number, height: number, mats: MaterialLibrary): void {
    this.prepare(span, height, mats);
    this.ascending = true;
    this.veil.material.uniforms.fade!.value = 0;
    this.cageGroup.position.set(0, 0, 0);
    this.cageGroup.visible = false;
    this.shaftGroup.visible = this.skylight.visible = false;
    this.shaftGroup.position.y = this.totalTravel;
    this.root.position.set(worldCenter.x, 0, worldCenter.z);
    this.root.rotation.y = rotationYaw;
    this.elapsed = 0;
    this.active = true;
    this.root.visible = true;
    if (this.deck) {
      this.deck.position.set(0, 0, 0);
      this.cageGroup.add(this.deck);
    }
    this.root.updateWorldMatrix(true, true);
  }

  /** Advance Surface Return Ascent: blackout departs vault -> rising shaft opens overhead to daylight -> Lobby! */
  updateAscent(dt: number): {
    readonly progress: number;
    readonly vaultDropY: number;
    readonly swappedToShaft: boolean;
    readonly passthroughFade: number;
    readonly skylightFactor: number;
    readonly rumbleStrength: number;
    readonly arrivalCue: boolean;
    readonly finished: boolean;
  } {
    if (!this.active) {
      return {
        progress: 1,
        vaultDropY: -1.4,
        swappedToShaft: true,
        passthroughFade: 0,
        skylightFactor: 1,
        rumbleStrength: 0,
        arrivalCue: false,
        finished: true,
      };
    }

    const prevT = this.elapsed / ASCENT_DURATION_SEC;
    this.elapsed += dt;
    const t = Math.min(1, this.elapsed / ASCENT_DURATION_SEC);

    // Phase 1 (0..0.28): Vault walls glide gently downward while blackout closes; swap to shaft at 0.30
    const vaultDropY = -1.4 * smootherstep(t / 0.30);
    const swappedToShaft = t >= 0.30;
    this.cageGroup.visible = this.shaftGroup.visible = this.skylight.visible = swappedToShaft;

    // Phase 2 (0.30..0.94): Shaft slides downward from `totalTravel -> 0` as daylight widens overhead!
    const riseU = Math.max(0, Math.min(1, (t - 0.30) / 0.64));
    const easedRise = smootherstep(riseU);
    const shaftTopY = this.totalTravel * (1 - easedRise);
    this.shaftGroup.position.y = shaftTopY;

    const passthroughFade = swappedToShaft ? smootherstep((shaftTopY - 2.2) / 2.8) : 1;
    const skylightFactor = swappedToShaft ? 1.0 - smootherstep((shaftTopY - 2.0) / 3.8) : 0;
    this.placeSkylight(shaftTopY);
    this.skylight.intensity = 1.6 * smootherstep(shaftTopY / 1.4) * skylightFactor * skylightFactor;
    if (this.skylightCapMesh) {
      const capOp = passthroughFade * skylightFactor * 0.7;
      this.skylightCapMesh.visible = swappedToShaft && shaftTopY > 2.2 && capOp > 0.015;
      this.skylightGlowMat.opacity = capOp;
    }

    // Blackout veil bridges vault -> rising shaft cleanly (0.14..0.29 fade in, 0.33..0.46 fade out)
    const blackout =
      t < 0.31
        ? smootherstep((t - 0.14) / 0.15)
        : 1 - smootherstep((t - 0.33) / 0.13);
    this.veil.material.uniforms.fade!.value = blackout;

    const vib = swappedToShaft && riseU < 0.96 ? 0.0016 : 0.0012;
    this.cageGroup.position.x = Math.sin(this.elapsed * 41) * vib;
    this.cageGroup.position.z = Math.cos(this.elapsed * 35) * vib;
    const rumbleStrength = riseU < 0.95 ? 0.16 : 0.04;
    const arrivalCue = prevT < 0.92 && t >= 0.92;

    if (t >= 1) {
      this.active = false;
      this.ascending = false;
      this.root.visible = false;
      return {
        progress: 1,
        vaultDropY,
        swappedToShaft: true,
        passthroughFade: 0,
        skylightFactor: 1,
        rumbleStrength: 0,
        arrivalCue,
        finished: true,
      };
    }

    return {
      progress: t,
      vaultDropY,
      swappedToShaft,
      passthroughFade,
      skylightFactor,
      rumbleStrength,
      arrivalCue,
      finished: false,
    };
  }

  /** Nothing but black is visible, so slow frames do not matter. */
  get dark() { return this.veil.material.uniforms.fade!.value >= 1; }

  /** Advance seamless descent animation and return synchronized lighting/vection milestones. */
  update(dt: number, readyToLand = true): ElevatorUpdateResult {
    if (!this.active) {
      return {
        progress: 1,
        shaftTopY: this.totalTravel,
        passthroughFade: 1,
        blackout: 0,
        revealDungeon: true,
        skylightFactor: 0,
        rumbleStrength: 0,
        finished: true,
      };
    }

    // Slow devices can take extra frames to upload the landing. Keep the veil
    // opaque and leave several actual shadowed frames before the arrival cue.
    this.elapsed += dt;
    if (!readyToLand) this.elapsed = Math.min(this.elapsed, 0.81 * this.duration);
    const t = Math.min(1, this.elapsed / DESCENT_DURATION_SEC);

    // 2. Deliberate Slow-Breakaway Shaft Travel (t = 0.13 .. 0.88)
    const moveU = Math.max(0, Math.min(1, (t - 0.13) / 0.75));
    const easedU = computeElevatorTravelFraction(moveU);
    const shaftTopY = easedU * this.totalTravel;
    this.shaftGroup.position.y = shaftTopY;

    // 3. True Passthrough Floor-Pit Occlusion:
    // Keep AR passthrough 100% live (passthroughFade = 0) while the rising pit collar climbs
    // past knees, waist, and eyes up to 2.5 m so the player literally sees their real room rise
    // out through the shrinking square shaft above them! Only darken the distant top aperture
    // once shaftTopY climbs between 2.5 m and 5.2 m.
    const passthroughFade = smootherstep((shaftTopY - 2.5) / 2.7);
    const skylightFactor = 1.0 - smootherstep((shaftTopY - 2.2) / 3.8);
    this.placeSkylight(shaftTopY);
    this.skylight.intensity = 1.6 * smootherstep(shaftTopY / 1.6) * skylightFactor * skylightFactor;
    if (this.skylightCapMesh) {
      const capOp = passthroughFade * skylightFactor * 0.75;
      this.skylightCapMesh.visible = shaftTopY > 2.35 && capOp > 0.015;
      this.skylightGlowMat.opacity = capOp;
    }

    // 4. Subtle mechanical cage vibration & haptic rumble scaled to winch engagement + velocity
    const prevU = Math.max(0, moveU - 0.01);
    const velProxy = Math.min(1, (easedU - computeElevatorTravelFraction(prevU)) * 45);
    const startClunk = t >= 0.11 && t <= 0.17 ? 0.32 : 0;
    const vib = (velProxy * 0.0019 + startClunk * 0.0025);
    this.cageGroup.position.x = Math.sin(this.elapsed * 43) * vib;
    this.cageGroup.position.z = Math.cos(this.elapsed * 37) * vib;
    const rumbleStrength = Math.min(0.35, startClunk + velProxy * 0.14);

    // Finish closing before swapping geometry. The hidden dungeon gets several
    // real render frames (including shadows) before the brake settles.
    const blackout = smootherstep((t - .50) / .12) * (1 - smootherstep((t - LANDING_CUE) / (1 - LANDING_CUE)));
    this.veil.material.uniforms.fade!.value = blackout;
    const revealDungeon = t >= .65;
    this.shaftGroup.visible = this.cageGroup.visible = this.skylight.visible = !revealDungeon;

    if (t >= 1) {
      this.active = false;
      this.root.visible = false;
      return {
        progress: 1,
        shaftTopY: this.totalTravel,
        passthroughFade: 1,
        blackout: 0,
        revealDungeon: true,
        skylightFactor: 0,
        rumbleStrength: 0,
        finished: true,
      };
    }

    return {
      progress: t,
      shaftTopY,
      passthroughFade,
      blackout,
      revealDungeon,
      skylightFactor,
      rumbleStrength,
      finished: false,
    };
  }

  stop(): void {
    this.active = false;
    this.root.visible = this.skylight.visible = false;
  }

  private clearAll(): void {
    this.landingGroup.clear();
    this.shaftGroup.position.y = 0;
    for (const child of [...this.cageGroup.children]) {
      this.cageGroup.remove(child);
      child.traverse((obj) => {
        if (obj instanceof THREE.Mesh) obj.geometry.dispose();
      });
    }
    for (const child of [...this.shaftGroup.children]) {
      if (child === this.landingGroup) continue;
      this.shaftGroup.remove(child);
      child.traverse((obj) => {
        if (obj instanceof THREE.Mesh) obj.geometry.dispose();
      });
    }
    this.skylightCapMesh = null;
  }
}
