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
  /** Normalized 0..1 open-air Sunken Cistern vista visibility during mid-shaft chasm descent. */
  readonly vistaVisibility: number;
  /** Vertical world-space scroll offset (m) synchronizing the 360° chasm to physical lift motion. */
  readonly vistaYOffset: number;
  /** Subtle mechanical winch haptic rumble strength (0..0.35). */
  readonly rumbleStrength: number;
  readonly finished: boolean;
}

const DESCENT_DURATION_SEC = 9.0;
export const LANDING_CUE = .87;
const UPPER_COLLAR_DEPTH = 2.9;
const OPEN_GALLERY_SPAN = 7.9;
const LOWER_COLLAR_DEPTH = 3.4;
const SHAFT_TOTAL_HEIGHT = UPPER_COLLAR_DEPTH + OPEN_GALLERY_SPAN + LOWER_COLLAR_DEPTH; // 14.2 m vista shaft

function smootherstep(x: number): number {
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
  private readonly skylightLight: THREE.PointLight;
  private skylightCapMesh: THREE.Mesh | null = null;

  private deck?: THREE.Group;
  private active = false;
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

    // Receding cool room/daylight pouring down from the shrinking overhead pit opening
    this.skylightLight = new THREE.PointLight(0xdce8ff, 0, 9.5, 1.45);
    this.shaftGroup.add(this.skylightLight);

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
    return DESCENT_DURATION_SEC;
  }

  /** Build while setting up the lobby. The parked deck is also the ride deck. */
  prepare(s: number, height: number, mats: MaterialLibrary): THREE.Group {
    this.clearAll();
    this.totalTravel = SHAFT_TOTAL_HEIGHT + height;
    this.deck = buildLiftDeck(mats, s, height);
    this.shaftGroup.visible = true;

    // Upper solid stone pit collar (0..-2.9 m) -> open 270° chasm gallery (-2.9..-10.8 m, rear guide
    // column + corner oak rails only) -> lower solid masonry collar (-10.8..-14.2 m).
    // Butt-joint N/S (even sides) and E/W (odd sides) cleanly so zero corner faces or top rims are coplanar.
    const innerHalf = s / 2 + 0.006;
    const curbTop = 0.004;
    const curbH = 0.096;
    const curbBottom = curbTop - curbH; // -0.092 m
    const curbThick = 0.085;
    const wallThick = 0.06;
    const lipThick = 0.005;
    const beamThick = 0.014;
    const upperWallH = UPPER_COLLAR_DEPTH + curbBottom;
    const upperWallCy = curbBottom - upperWallH * 0.5;
    const lowerStartY = -(UPPER_COLLAR_DEPTH + OPEN_GALLERY_SPAN);
    const lowerWallCy = lowerStartY - LOWER_COLLAR_DEPTH * 0.5;
    const batch = new GeometryBatcher();
    for (let side = 0; side < 4; side++) {
      const capCorners = side % 2 === 0;
      const sxFull = capCorners ? 2 * (innerHalf + wallThick) : 2 * innerHalf;
      const isRearGuideWall = side === 0;
      batch.withTransform(side * Math.PI / 2, 0, 0, 0, () => {
        // Upper living-room pit rim collar (solid on all 4 sides)
        batch.addBox(mats.wallDamp, {
          cx: 0, cy: upperWallCy, cz: -innerHalf - wallThick * 0.5,
          sx: sxFull, sy: upperWallH, sz: wallThick, uvPhaseX: side * 0.37,
        });
        batch.addBox(mats.trimStone, {
          cx: 0, cy: curbTop - curbH * 0.5, cz: -innerHalf - curbThick * 0.5,
          sx: capCorners ? 2 * (innerHalf + curbThick) : 2 * innerHalf,
          sy: curbH, sz: curbThick,
        });
        batch.addBox(mats.brass, {
          cx: 0, cy: -0.012, cz: -innerHalf + lipThick * 0.5,
          sx: capCorners ? 2 * innerHalf : 2 * (innerHalf - lipThick),
          sy: 0.02, sz: lipThick,
        });
        // Chamfered oak lintel beam framing the breakaway out into the open Sunken Cistern
        batch.addBox(mats.timberWood, {
          cx: 0, cy: -UPPER_COLLAR_DEPTH + 0.05, cz: -innerHalf + beamThick * 0.5,
          sx: capCorners ? 2 * innerHalf : 2 * (innerHalf - beamThick),
          sy: 0.095, sz: wallThick + beamThick, alignVToLongest: true, uvPhaseX: side * 0.23,
        });

        if (isRearGuideWall) {
          // Solid rear stone guide column running continuously down the open chasm span
          batch.addBox(mats.wallDamp, {
            cx: 0, cy: -UPPER_COLLAR_DEPTH - OPEN_GALLERY_SPAN * 0.5, cz: -innerHalf - wallThick * 0.5,
            sx: sxFull, sy: OPEN_GALLERY_SPAN, sz: wallThick, uvPhaseX: side * 0.37,
          });
          for (let y = -UPPER_COLLAR_DEPTH - 1.2; y > lowerStartY + 0.4; y -= 1.35) {
            batch.addBox(mats.timberWood, {
              cx: 0, cy: y, cz: -innerHalf + beamThick * 0.5,
              sx: 2 * innerHalf, sy: 0.078, sz: beamThick, alignVToLongest: true, uvPhaseX: Math.abs(y) * 0.23,
            });
          }
        } else {
          // Open chasm sides: slender vertical corner oak guide-posts & periodic iron tie brackets
          const postSize = 0.046;
          for (const sx of [-1, 1]) {
            batch.addBox(mats.timberWood, {
              cx: sx * (innerHalf - postSize * 0.45),
              cy: -UPPER_COLLAR_DEPTH - OPEN_GALLERY_SPAN * 0.5,
              cz: -innerHalf - postSize * 0.15,
              sx: postSize, sy: OPEN_GALLERY_SPAN, sz: postSize,
            });
          }
          // Upper & lower timber rings inside the upper collar for speed cues
          batch.addBox(mats.timberWood, {
            cx: 0, cy: -1.45, cz: -innerHalf + beamThick * 0.5,
            sx: capCorners ? 2 * innerHalf : 2 * (innerHalf - beamThick),
            sy: 0.078, sz: beamThick, alignVToLongest: true, uvPhaseX: 0.41,
          });
        }

        // Lower solid stone entry collar closing back around the lift into the dungeon landing
        batch.addBox(mats.trimStone, {
          cx: 0, cy: lowerStartY - 0.06, cz: -innerHalf - wallThick * 0.5,
          sx: sxFull, sy: 0.12, sz: wallThick + 0.02,
        });
        batch.addBox(mats.wallDamp, {
          cx: 0, cy: lowerWallCy, cz: -innerHalf - wallThick * 0.5,
          sx: sxFull, sy: LOWER_COLLAR_DEPTH, sz: wallThick, uvPhaseX: side * 0.51,
        });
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

    this.skylightLight.position.set(0, 1.2, 0);
    this.skylightLight.intensity = 0;
    return this.deck;
  }

  /** Compile with the shaft point light and the lobby lights before the handle is pulled. */
  precompile(renderer: THREE.WebGLRenderer, camera: THREE.Camera, scene: THREE.Scene) {
    void renderer.compileAsync(this.shaftGroup, camera, scene);
  }

  start(worldCenter: THREE.Vector3, rotationYaw = 0, upperLanding?: THREE.Group): void {
    if (!this.deck) throw new Error("Prepare the lift before starting descent");
    this.veil.material.uniforms.fade!.value = 0;
    this.cageGroup.position.set(0,0,0);
    this.cageGroup.visible = this.shaftGroup.visible = true;
    this.root.position.set(worldCenter.x, 0, worldCenter.z);
    this.root.rotation.y = rotationYaw;
    this.elapsed = 0;
    this.active = true;
    this.root.visible = true;
    this.deck.position.set(0,0,0);
    this.cageGroup.add(this.deck);
    this.root.updateWorldMatrix(true,true);
    if (upperLanding) this.landingGroup.attach(upperLanding);
  }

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
        vistaVisibility: 0,
        vistaYOffset: 0,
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
    // past knees, waist, and eyes up to 2.2 m, then seal opaque before the open chasm gallery
    // breaks away at UPPER_COLLAR_DEPTH (2.9 m) so AR passthrough never leaks through the vista.
    const passthroughFade = smootherstep((shaftTopY - 2.15) / 1.45);
    const skylightFactor = 1.0 - smootherstep((shaftTopY - 2.0) / 2.8);
    this.skylightLight.intensity = 1.6 * smootherstep(shaftTopY / 1.6) * skylightFactor * skylightFactor;
    if (this.skylightCapMesh) {
      const capOp = passthroughFade * skylightFactor * 0.75;
      this.skylightCapMesh.visible = shaftTopY > 2.2 && capOp > 0.015;
      this.skylightGlowMat.opacity = capOp;
    }

    // Open-air Sunken Cistern vista ramps smoothly once the upper collar nears eye level and
    // stays active across the entire 7.9 m open gallery until blackout hides the dungeon swap.
    const vistaOpen = smootherstep((shaftTopY - 2.1) / 1.35);
    const vistaClose = 1 - smootherstep((t - 0.56) / 0.09);
    const vistaVisibility = vistaOpen * vistaClose;
    const vistaYOffset = shaftTopY - (UPPER_COLLAR_DEPTH + 3.2);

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
    this.shaftGroup.visible = this.cageGroup.visible = !revealDungeon;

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
        vistaVisibility: 0,
        vistaYOffset: 0,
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
      vistaVisibility,
      vistaYOffset,
      rumbleStrength,
      finished: false,
    };
  }

  stop(): void {
    this.active = false;
    this.root.visible = false;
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
      if (child === this.skylightLight || child === this.landingGroup) continue;
      this.shaftGroup.remove(child);
      child.traverse((obj) => {
        if (obj instanceof THREE.Mesh) obj.geometry.dispose();
      });
    }
    this.skylightCapMesh = null;
  }
}
