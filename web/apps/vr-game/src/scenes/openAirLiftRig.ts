import * as THREE from "three";
import { finish } from "../generators/core/steps.js";
import { GeometryBatcher } from "../generators/core/geometryBatcher.js";
import { emitDeckFloor } from "../generators/props/hero/liftDeck.js";
import type { MaterialLibrary } from "../graphics/materialLibrary.js";
import {
  CABLEWAY_DURATION_SEC,
  CABLEWAY_LOWER_FLOOR,
  CABLEWAY_LOWER_MOUTH,
  CABLEWAY_T_EXIT_UPPER,
  CABLEWAY_T_HOLD_WARMUP,
  CABLEWAY_UPPER_FLOOR,
  sampleCablewayPosition,
} from "../graphics/vista/liftCableway.js";
import { createChasmDockMaterial, type ChasmDockMaterial } from "../graphics/vista/vistaMaterials.js";
import { smootherstep } from "./elevatorRig.js";

export interface OpenAirLiftUpdate {
  readonly progress: number;
  /** Current 3D lift position in diorama-local space (`liftCableway.ts` spline). */
  readonly dioramaPos: THREE.Vector3;
  /** Vertical delta of Floor d's departing chamber (`0 -> +4.6 m` during Act 1 vertical drop). */
  readonly upperOffsetY: number;
  /** Vertical delta of Floor d+1's arriving chamber (`-3.6 m -> 0` during Act 3 vertical landing). */
  readonly lowerOffsetY: number;
  /** Remaining vertical distance (m) to Floor d+1 lock-in (`0` at finish). */
  readonly remainingM: number;
  /** True once Floor d has risen safely out of view behind the upper shaft collar. */
  readonly upperCleared: boolean;
  /** 0..1 visibility of the 360° Sunken Quarry Cistern (1 across open chasm & entry, 0 after hatch seals). */
  readonly vistaAlpha: number;
  /** 0..1 clip-space blackout veil inside the deep dark lower shaft (holds at 1.0 if warmup needs extra frames). */
  readonly blackout: number;
  /** 0..1 mechanical overhead shaft hatch opening (0 = closed, 1 = wide open 96°). */
  readonly hatchOpen: number;
  /** True on the single frame the overhead oak-and-iron hatch slams shut above Floor d+1. */
  readonly hatchClosedCue: boolean;
  /** True once Floor d+1's landing chamber is seated beneath the Lower Gatehouse dock apron. */
  readonly showLowerFloor: boolean;
  /** True once arrival deceleration finishes and the deck locks solidly at y = 0.000. */
  readonly finished: boolean;
  /** Mechanical rumble / winch + cable-trolley haptic intensity (0..0.38). */
  readonly rumbleStrength: number;
  /** True on the single frame the lower hydraulic brakes engage cleanly. */
  readonly arrivalCue: boolean;
}

/**
 * Physical 3-act Mid-Dungeon Quarry Cableway Vista Lift rig (zero artificial rotation, zero blackout).
 *
 * Rigidly synchronizes every visual piece in ONE unified 3D coordinate frame (defined in `liftCableway.ts`):
 * - `cageGroup` (stationary at `y = 0` under the player's physical feet): exact bolted oak
 *   `emitDeckFloor` deck, 4 corner oak guide stanchions, taut forged-iron suspension chains,
 *   and an overhead forged-iron cableway trolley yoke for rock-solid peripheral VR comfort.
 * - `upperCollarGroup` (tracks `CABLEWAY_UPPER_FLOOR - dioramaPos`): sculpted `1.58 m` quarry
 *   stone foundation throat + forged-iron rim cornice beneath Floor d's chamber. Because Act 1
 *   drops `4.6 m` purely vertically before forward glide starts, the collar rim sits at `+3.02 m`
 *   (well above both the player's eyes and the overhead trolley yoke) before any horizontal motion!
 * - `lowerDockGroup` (tracks `CABLEWAY_LOWER_FLOOR - dioramaPos`): dynamic span-fitted chasm-lit
 *   stone dock apron bridging the Gatehouse's 4 m pit seamlessly down to the exact `span × span`
 *   receiving hole, topped with 4 forged-iron guide rails and twin counterweighted oak-and-iron
 *   shaft hatch doors that swing wide open on approach (`0.48..0.66`) and clank shut overhead
 *   (`0.865..0.945`) once the lift clears the throat, physically sealing out the cavern sky!
 */
export class OpenAirLiftRig {
  readonly root = new THREE.Group();

  private readonly cageGroup = new THREE.Group();
  private readonly stanchionsGroup = new THREE.Group();
  private readonly trolleyGroup = new THREE.Group();
  private readonly upperCollarGroup = new THREE.Group();
  private readonly lowerDockGroup = new THREE.Group();
  private readonly hatchLeftPivot = new THREE.Group();
  private readonly hatchRightPivot = new THREE.Group();
  /** Stereo-safe clip-space blackout veil covering the deep lower shaft during Floor d+1 handoff/warmup. */
  private readonly veil = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({
      uniforms: { fade: { value: 0 } },
      vertexShader: "void main(){ gl_Position = vec4(position.xy, 0., 1.); }",
      fragmentShader: "uniform float fade; void main(){ gl_FragColor = vec4(0.,0.,0.,fade); }",
      transparent: true,
      depthTest: false,
      depthWrite: false,
    })
  );
  private readonly posScratch = new THREE.Vector3();
  private readonly prevPosScratch = new THREE.Vector3();
  private readonly toDioramaScratch = new THREE.Matrix4();
  private readonly rotInvScratch = new THREE.Matrix4();
  private readonly transInvScratch = new THREE.Matrix4();
  private readonly transDioramaScratch = new THREE.Matrix4();
  private readonly worldCenterScratch = new THREE.Vector3();

  private dockMat: ChasmDockMaterial | null = null;
  private occluderMat: THREE.MeshBasicMaterial | null = null;
  private matLib?: MaterialLibrary;
  private cablewayYaw = 0;
  private active = false;
  private elapsed = 0;
  private building?: { readonly key: string; readonly steps: Generator<void, void> };
  private arrivalFired = false;
  private hatchClosedFired = false;

  constructor() {
    this.root.name = "open_air_lift_rig_root";
    this.root.visible = false;
    this.cageGroup.add(this.stanchionsGroup);
    this.cageGroup.add(this.trolleyGroup);
    this.veil.frustumCulled = false;
    this.veil.renderOrder = 10000;
    this.veil.visible = false;
    this.root.add(this.cageGroup);
    this.root.add(this.upperCollarGroup);
    this.root.add(this.lowerDockGroup);
    this.root.add(this.veil);
  }

  get duration(): number {
    return CABLEWAY_DURATION_SEC;
  }

  get isActive(): boolean {
    return this.active;
  }

  /**
   * Build the exact-span lift cage + overhead trolley yoke + upper stone shaft collar +
   * span-fitted chasm-lit Lower Gatehouse dock apron, guide rails, and mechanical closing hatch.
   * Finishes what `prepare` has not built yet.
   */
  start(
    worldCenter: THREE.Vector3,
    cablewayYaw: number,
    span: number,
    wallHeight: number,
    mats: MaterialLibrary,
    deckRelYaw = 0
  ): void {
    this.plan(span, wallHeight, mats, deckRelYaw);
    finish(this.building!.steps);
    this.cablewayYaw = cablewayYaw;
    this.worldCenterScratch.set(worldCenter.x, 0, worldCenter.z);
    this.root.position.set(worldCenter.x, 0, worldCenter.z);
    this.root.rotation.y = cablewayYaw;
    this.cageGroup.position.set(0, 0, 0);
    this.veil.material.uniforms.fade!.value = 0;
    this.veil.visible = false;

    this.elapsed = 0;
    this.arrivalFired = false;
    this.hatchClosedFired = false;
    this.active = true;
    this.root.visible = true;
  }

  /** Builds one more part ahead of the ride, unseen, so that the pull of the brake does not hold up the picture. */
  prepare(span: number, wallHeight: number, mats: MaterialLibrary, deckRelYaw: number): void {
    if (this.active) return;
    this.plan(span, wallHeight, mats, deckRelYaw);
    this.building!.steps.next();
  }

  private plan(span: number, wallHeight: number, mats: MaterialLibrary, deckRelYaw: number) {
    const key = [span, wallHeight, deckRelYaw].join();
    if (this.building?.key === key && this.matLib === mats) return;
    this.clearAll();
    this.matLib = mats;
    this.building = { key, steps: this.build(span, wallHeight, mats, deckRelYaw) };
  }

  private *build(span: number, wallHeight: number, mats: MaterialLibrary, deckRelYaw: number): Generator<void, void> {
    // 1. Stationary Oak Floor Deck (`y = 0`): matches Floor d / Floor d+1 `emitDeckFloor`
    //    plank & strap orientation 1:1 via `deckRelYaw` so swapping decks at t = 0 / t = 1 has ZERO pop!
    const deckGroup = new THREE.Group();
    const deckBatch = new GeometryBatcher();
    emitDeckFloor(deckBatch, mats, span, { span, x: 0, z: 0 });
    deckBatch.flushToGroup(deckGroup);
    deckGroup.rotation.y = deckRelYaw;
    this.cageGroup.add(deckGroup);
    yield;

    // 1b. Corner Oak Guide Stanchions: smoothly extend UP out of the deck corners during breakaway
    //     (`0.00..0.06`) and retract flush on docking (`0.94..0.995`) so nothing pops at the floor rim!
    const stanchionBatch = new GeometryBatcher();
    const postInset = span * 0.5 - 0.036;
    const postH = 0.86;
    const shoeBase = 0.002;
    const shoeH = 0.034;
    const postShaftH = postH - shoeBase - shoeH;
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        stanchionBatch.addBox(mats.ironGrate, {
          cx: sx * postInset,
          cy: shoeBase + shoeH * 0.5,
          cz: sz * postInset,
          sx: 0.068,
          sy: shoeH,
          sz: 0.068,
        });
        stanchionBatch.addBox(mats.timberWood, {
          cx: sx * postInset,
          cy: shoeBase + shoeH + postShaftH * 0.5,
          cz: sz * postInset,
          sx: 0.056,
          sy: postShaftH,
          sz: 0.056,
          alignVToLongest: true,
        });
        stanchionBatch.addBox(mats.ironGrate, {
          cx: sx * postInset,
          cy: postH + 0.012,
          cz: sz * postInset,
          sx: 0.068,
          sy: 0.024,
          sz: 0.068,
        });
      }
    }
    stanchionBatch.flushToGroup(this.stanchionsGroup);
    this.stanchionsGroup.position.set(0, -0.92, 0);
    this.stanchionsGroup.visible = false;
    this.cageGroup.add(this.stanchionsGroup);
    yield;

    // 1c. Overhead Forged-Iron Cableway Trolley Yoke & Twin Suspension Chains:
    //     descend cleanly out of the dark upper shaft (`0.00..0.06`) to engage the deck right as
    //     the brake releases, and hoist back up cleanly (`0.94..0.995`) on Floor d+1!
    const trolleyBatch = new GeometryBatcher();
    const yokeY = Math.max(2.26, wallHeight + 0.16);
    const yokeHalfX = Math.max(0.42, span * 0.5 - 0.04);
    trolleyBatch.addBox(mats.ironGrate, {
      cx: 0,
      cy: yokeY,
      cz: 0,
      sx: yokeHalfX * 2 + 0.06,
      sy: 0.055,
      sz: 0.072,
    });
    for (const sx of [-1, 1]) {
      trolleyBatch.addBox(mats.ironGrate, {
        cx: sx * 0.42,
        cy: yokeY + 0.13,
        cz: 0,
        sx: 0.072,
        sy: 0.20,
        sz: 0.44,
      });
      const chainX = sx * (span * 0.5 - 0.056);
      trolleyBatch.addBox(mats.ironGrate, {
        cx: chainX,
        cy: 0.009,
        cz: 0,
        sx: 0.067,
        sy: 0.018,
        sz: 0.115,
      });
      for (let i = 0; i * 0.069 < yokeY + 0.12; i++) {
        const link = new THREE.TorusGeometry(0.025, 0.007, 5, 10);
        link.scale(1, 1.58, 1).rotateY((i % 2) * (Math.PI * 0.5)).translate(chainX, 0.032 + i * 0.069, 0);
        trolleyBatch.addBufferGeometry(mats.ironGrate, link);
      }
    }
    trolleyBatch.flushToGroup(this.trolleyGroup);
    this.trolleyGroup.position.set(0, 2.2, 0);
    this.trolleyGroup.visible = false;
    this.cageGroup.add(this.trolleyGroup);
    yield;

    // 2. Sculpted Upper Departure Under-Floor Stone Collar (`y = -1.58 .. -0.02 m`):
    //    `innerHalf` leaves 58 mm clearance beyond `span/2` (strictly outside Floor d's 48 mm
    //    deep quarry mortar setback!) and starts 2 cm below floor level so zero collar geometry
    //    ever pops inside Floor d's mortar crevices around the wooden deck rim at t = 0!
    const innerHalf = span * 0.5 + 0.058;
    const wallThick = 0.085;
    const emitCollarBand = (
      target: GeometryBatcher,
      yBottom: number,
      yTop: number,
      mat: THREE.Material,
      extraThick = 0,
      tone?: readonly [number, number, number]
    ) => {
      const h = yTop - yBottom;
      const cy = (yBottom + yTop) * 0.5;
      const t = wallThick + extraThick;
      for (let side = 0; side < 4; side++) {
        const capCorners = side % 2 === 0;
        target.withTransform((side * Math.PI) / 2, 0, 0, 0, () => {
          target.addBox(mat, {
            cx: 0,
            cy,
            cz: -innerHalf - t * 0.5,
            sx: capCorners ? 2 * (innerHalf + t) : 2 * innerHalf,
            sy: h,
            sz: t,
            uvPhaseX: side * 0.37,
            tone,
          });
        });
      }
    };

    const upperBatch = new GeometryBatcher();
    emitCollarBand(upperBatch, -0.46, -0.02, mats.stoneBlock, 0, [0.94, 0.91, 0.87]);
    emitCollarBand(upperBatch, -0.92, -0.46, mats.stoneBlock, 0.008, [0.84, 0.82, 0.79]);
    emitCollarBand(upperBatch, -1.34, -0.92, mats.stoneBlock, 0.016, [0.76, 0.75, 0.73]);
    emitCollarBand(upperBatch, -1.40, -1.34, mats.ironGrate, 0.028, [0.85, 0.83, 0.80]);
    emitCollarBand(upperBatch, -1.58, -1.40, mats.trimStone, 0.048, [0.82, 0.80, 0.76]);
    upperBatch.flushToGroup(this.upperCollarGroup);
    this.upperCollarGroup.position.set(0, 0, 0);
    this.upperCollarGroup.visible = true;
    yield;

    // Inward-facing pure-black depth occluder (`renderOrder = 1`) sealing Floor d and Floor d+1's
    // dark underground corridors against exterior chasm bleed while staying 100% backface-culled
    // from outside in the cavern and 100% open over the vertical lift shaft!
    const occMat = new THREE.MeshBasicMaterial({
      color: 0x000000,
      fog: false,
      depthTest: true,
      depthWrite: true,
    });
    this.occluderMat = occMat;
    const addSubterraneanOccluder = (
      parent: THREE.Group,
      holeHalf: number,
      xMin: number,
      xMax: number,
      zMin: number,
      zMax: number,
      yBot: number,
      yTop: number
    ) => {
      const ob = new GeometryBatcher();
      // 4 inward-facing perimeter walls (normals point strictly toward the corridor interior)
      ob.addFrontRect(occMat, xMin, xMax, yBot, yTop, zMin, 0, 0); // North (-Z) facing +Z
      ob.withTransform(Math.PI, 0, 0, 0, () => {
        ob.addFrontRect(occMat, -xMax, -xMin, yBot, yTop, -zMax, 0, 0); // South (+Z) facing -Z
      });
      ob.withTransform(Math.PI * 0.5, 0, 0, 0, () => {
        ob.addFrontRect(occMat, -zMax, -zMin, yBot, yTop, xMin, 0, 0); // West (-X) facing +X
      });
      ob.withTransform(-Math.PI * 0.5, 0, 0, 0, () => {
        ob.addFrontRect(occMat, zMin, zMax, yBot, yTop, -xMax, 0, 0); // East (+X) facing -X
      });
      // Inward-facing floor ring/cap (normal +Y) + ceiling ring around the open shaft hole (normal -Y)
      if (yBot < -0.1) {
        ob.addHorizontalRect(occMat, xMin, xMax, zMin, zMax, yBot, true, 0, 0);
      } else {
        ob.addHorizontalRect(occMat, xMin, xMax, zMin, -holeHalf, yBot, true, 0, 0);
        ob.addHorizontalRect(occMat, xMin, xMax, holeHalf, zMax, yBot, true, 0, 0);
        ob.addHorizontalRect(occMat, xMin, -holeHalf, -holeHalf, holeHalf, yBot, true, 0, 0);
        ob.addHorizontalRect(occMat, holeHalf, xMax, -holeHalf, holeHalf, yBot, true, 0, 0);
      }
      ob.addHorizontalRect(occMat, xMin, xMax, zMin, -holeHalf, yTop, false, 0, 0);
      ob.addHorizontalRect(occMat, xMin, xMax, holeHalf, zMax, yTop, false, 0, 0);
      ob.addHorizontalRect(occMat, xMin, -holeHalf, -holeHalf, holeHalf, yTop, false, 0, 0);
      ob.addHorizontalRect(occMat, holeHalf, xMax, -holeHalf, holeHalf, yTop, false, 0, 0);
      const prevLen = parent.children.length;
      ob.flushToGroup(parent);
      for (let i = prevLen; i < parent.children.length; i++) {
        parent.children[i]!.renderOrder = 1;
      }
    };

    const dockInnerHalf = span * 0.5 + 0.058;
    // Seal Floor d's corridor pocket strictly below corridor floor (`yBot = -0.04 m`) so zero black lip
    // ever pops at the doorway rim at t = 0 while blocking Act 1 Upper Bastion bleed cleanly!
    const f1Outer = span * 0.5 + 1.02;
    addSubterraneanOccluder(
      this.upperCollarGroup,
      dockInnerHalf,
      -f1Outer,
      f1Outer,
      -f1Outer,
      f1Outer,
      -0.04,
      wallHeight + 0.12
    );

    // 3. Dynamic Span-Fitted Chasm-Lit Lower Dock Apron, Deep Masonry Shaft, 4 Guide Rails & Overhead Hatch
    //    Local origin = `CABLEWAY_LOWER_FLOOR` (`y = 0` = Floor d+1 deck, `y = lowerShaftDrop` = `LOWER_MOUTH`).
    //    `dockInnerHalf` leaves 58 mm clearance beyond `span/2` (strictly outside Floor d+1's 48 mm
    //    deep quarry mortar setback!) so chasm-lit dock stone can NEVER poke through Floor d+1 mortar joints.
    this.dockMat = createChasmDockMaterial(mats);
    const dMat = this.dockMat.material;
    const stoneApron: readonly [number, number, number] = [0.50, 0.52, 0.54];
    const stoneCoping: readonly [number, number, number] = [0.60, 0.56, 0.50];
    const oakLeaf: readonly [number, number, number] = [0.46, 0.34, 0.22];
    const ironRail: readonly [number, number, number] = [0.22, 0.20, 0.19];

    const lowerShaftDrop = CABLEWAY_LOWER_MOUTH.y - CABLEWAY_LOWER_FLOOR.y; // 10.0 m deep shaft
    const outerX = 2.04;
    const outerZF = -1.74;
    const outerZR = 2.24;
    const deckTopY = lowerShaftDrop - 0.16; // 9.84 m -> y_diorama = 6.34 m (flush with Gatehouse curbs!)
    const deckBotY = deckTopY - 0.36; // 9.48 m -> y_diorama = 5.98 m
    const deckH = deckTopY - deckBotY;
    const deckCy = (deckTopY + deckBotY) * 0.5;

    const dockBatch = new GeometryBatcher();
    // 4 butt-jointed stone apron slabs closing the Gatehouse pit flush to the exact receiving shaft hole
    const frontD = Math.max(0.10, -dockInnerHalf - outerZF);
    const rearD = Math.max(0.10, outerZR - dockInnerHalf);
    const sideW = Math.max(0.10, outerX - dockInnerHalf);
    dockBatch.addBox(dMat, {
      cx: 0, cy: deckCy, cz: outerZF + frontD * 0.5,
      sx: outerX * 2, sy: deckH, sz: frontD, tone: stoneApron,
    });
    dockBatch.addBox(dMat, {
      cx: 0, cy: deckCy, cz: dockInnerHalf + rearD * 0.5,
      sx: outerX * 2, sy: deckH, sz: rearD, tone: stoneApron,
    });
    dockBatch.addBox(dMat, {
      cx: -dockInnerHalf - sideW * 0.5, cy: deckCy, cz: 0,
      sx: sideW, sy: deckH, sz: dockInnerHalf * 2, tone: stoneApron,
    });
    dockBatch.addBox(dMat, {
      cx: dockInnerHalf + sideW * 0.5, cy: deckCy, cz: 0,
      sx: sideW, sy: deckH, sz: dockInnerHalf * 2, tone: stoneApron,
    });

    // Raised chamfered limestone coping collar framing the shaft mouth (`deckTopY .. deckTopY + 0.09`)
    const copeW = 0.15;
    const copeH = 0.09;
    const copeCy = deckTopY + copeH * 0.5;
    dockBatch.addBox(dMat, {
      cx: 0, cy: copeCy, cz: -dockInnerHalf - copeW * 0.5,
      sx: (dockInnerHalf + copeW) * 2, sy: copeH, sz: copeW, tone: stoneCoping,
    });
    dockBatch.addBox(dMat, {
      cx: 0, cy: copeCy, cz: dockInnerHalf + copeW * 0.5,
      sx: (dockInnerHalf + copeW) * 2, sy: copeH, sz: copeW, tone: stoneCoping,
    });
    dockBatch.addBox(dMat, {
      cx: -dockInnerHalf - copeW * 0.5, cy: copeCy, cz: 0,
      sx: copeW, sy: copeH, sz: dockInnerHalf * 2, tone: stoneCoping,
    });
    dockBatch.addBox(dMat, {
      cx: dockInnerHalf + copeW * 0.5, cy: copeCy, cz: 0,
      sx: copeW, sy: copeH, sz: dockInnerHalf * 2, tone: stoneCoping,
    });

    // Deep lantern-lit dark masonry & oak-ring receiving shaft (`y = 3.42 .. deckBotY`) matching the
    // lobby shaft aesthetic: gives 6 m of rich downward parallax after the hatch slams shut overhead!
    const shaftBotY = 3.42;
    const shaftWallH = Math.max(0.5, deckBotY - shaftBotY);
    const shaftWallCy = (deckBotY + shaftBotY) * 0.5;
    const shaftThick = 0.085;
    const beamThick = 0.016;
    for (let side = 0; side < 4; side++) {
      const capCorners = side % 2 === 0;
      dockBatch.withTransform((side * Math.PI) / 2, 0, 0, 0, () => {
        dockBatch.addBox(mats.wallDamp, {
          cx: 0,
          cy: shaftWallCy,
          cz: -dockInnerHalf - shaftThick * 0.5,
          sx: capCorners ? 2 * (dockInnerHalf + shaftThick) : 2 * dockInnerHalf,
          sy: shaftWallH,
          sz: shaftThick,
          uvPhaseX: side * 0.37,
        });
        for (let by = deckBotY - 1.1; by > shaftBotY + 0.35; by -= 1.25) {
          dockBatch.addBox(mats.timberWood, {
            cx: 0,
            cy: by,
            cz: -dockInnerHalf + beamThick * 0.5,
            sx: capCorners ? 2 * dockInnerHalf : 2 * (dockInnerHalf - beamThick),
            sy: 0.082,
            sz: beamThick,
            alignVToLongest: true,
            uvPhaseX: by * 0.31,
          });
        }
      });
    }

    // 4 Forged-iron vertical guide posts & flared catcher horns waiting on the dock to receive the lift cage!
    const railOff = dockInnerHalf + 0.08;
    const railH = 0.72;
    const railBaseY = deckTopY + copeH;
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        dockBatch.addBox(dMat, {
          cx: sx * railOff, cy: railBaseY + railH * 0.5, cz: sz * railOff,
          sx: 0.075, sy: railH, sz: 0.075, tone: ironRail,
        });
        dockBatch.addBox(dMat, {
          cx: sx * railOff, cy: railBaseY + railH + 0.025, cz: sz * railOff,
          sx: 0.105, sy: 0.05, sz: 0.105, tone: ironRail,
        });
        dockBatch.addBox(dMat, {
          cx: sx * (railOff + 0.15), cy: railBaseY + 0.12, cz: sz * railOff,
          sx: 0.22, sy: 0.14, sz: 0.065, tone: ironRail,
        });
      }
    }
    // Forged-iron hinge knuckle barrels along left/right hatch edges
    const hingeY = deckTopY + copeH + 0.02;
    for (const sx of [-1, 1]) {
      for (const sz of [-0.62, 0.62]) {
        dockBatch.addBox(dMat, {
          cx: sx * (dockInnerHalf + 0.035), cy: hingeY, cz: sz * dockInnerHalf,
          sx: 0.08, sy: 0.065, sz: 0.12, tone: ironRail,
        });
      }
    }
    dockBatch.flushToGroup(this.lowerDockGroup);
    yield;

    // Seal Floor d+1's underground corridor volume strictly below the opaque stone dock apron
    // (`y = -0.35..3.05`) so looking out Floor d+1's open doorway NEVER reveals blue Gatehouse piers
    // while looking straight up through the open shaft remains 100% open to the closing hatch!
    const f2X = Math.max(1.96, span * 0.5 + 0.96);
    const f2ZF = Math.min(-1.66, -(span * 0.5 + 0.96));
    const f2ZR = Math.max(2.16, span * 0.5 + 0.96);
    addSubterraneanOccluder(
      this.lowerDockGroup,
      dockInnerHalf,
      -f2X,
      f2X,
      f2ZF,
      f2ZR,
      -0.35,
      deckBotY - 0.03
    );

    // 4. Twin Heavy Counterweighted Oak-and-Iron Shaft Hatch Doors (`hatchLeftPivot`, `hatchRightPivot`)
    //    Hinged at `x = ±(dockInnerHalf + 0.016)`, `y = hingeY`. Top/outer faces use chasm-lit `dMat`
    //    so they read clearly across the cavern; underside uses lantern-lit `mats.timberWood` + `mats.ironGrate`
    //    so looking up inside Floor d+1 reveals the oak-and-iron hatch slamming shut in lantern light!
    const hingeX = dockInnerHalf + 0.016;
    const leafW = hingeX - 0.004; // 8 mm clean center seam when closed
    const leafD = (dockInnerHalf + 0.014) * 2;
    const leafThick = 0.068;

    const buildHatchLeaf = (pivot: THREE.Group, sideSign: -1 | 1) => {
      pivot.position.set(sideSign * hingeX, hingeY, 0);
      pivot.rotation.set(0, 0, 0);
      const dirIn = -sideSign; // left (-1) extends +X; right (+1) extends -X
      const midX = dirIn * leafW * 0.5;
      const b = new GeometryBatcher();

      // Main chasm-lit oak slab (`y = 0.012..0.068` above hinge)
      b.addBox(dMat, {
        cx: midX, cy: 0.012 + (leafThick - 0.012) * 0.5, cz: 0,
        sx: leafW, sy: leafThick - 0.012, sz: leafD, tone: oakLeaf,
      });
      // Riveted forged-iron cross straps on top face (butt-jointed cleanly before center iron flange lip!)
      const flangeW = 0.048;
      const strapW = Math.max(0.08, leafW - flangeW - 0.016);
      const strapCx = dirIn * (0.012 + strapW * 0.5);
      for (const sz of [-0.62, 0, 0.62]) {
        b.addBox(dMat, {
          cx: strapCx, cy: leafThick + 0.008, cz: sz * dockInnerHalf,
          sx: strapW, sy: 0.016, sz: 0.055, tone: ironRail,
        });
      }
      // Center meeting iron flange lip
      b.addBox(dMat, {
        cx: dirIn * (leafW - flangeW * 0.5), cy: leafThick + 0.010, cz: 0,
        sx: flangeW, sy: 0.020, sz: leafD - 0.02, tone: ironRail,
      });
      // Lantern-lit dungeon underside oak plank & iron cross-bars (`y = 0.0..0.012`, visible from below!)
      b.addBox(mats.timberWood, {
        cx: midX, cy: 0.006, cz: 0,
        sx: leafW - 0.004, sy: 0.012, sz: leafD - 0.004,
      });
      for (const sz of [-0.58, 0.58]) {
        b.addBox(mats.ironGrate, {
          cx: midX, cy: -0.008, cz: sz * dockInnerHalf,
          sx: leafW - 0.04, sy: 0.016, sz: 0.052,
        });
      }
      b.flushToGroup(pivot);
      this.lowerDockGroup.add(pivot);
    };

    buildHatchLeaf(this.hatchLeftPivot, -1);
    yield;
    buildHatchLeaf(this.hatchRightPivot, 1);

    this.lowerDockGroup.position.subVectors(CABLEWAY_LOWER_FLOOR, CABLEWAY_UPPER_FLOOR);
    this.lowerDockGroup.visible = true;
  }

  /** Advance the 3-act vertical -> diagonal cableway -> deep shaft + blackout ride cleanly with zero rotation. */
  update(dt: number, readyToLand: boolean): OpenAirLiftUpdate {
    if (!this.active) {
      return {
        progress: 1,
        dioramaPos: CABLEWAY_LOWER_FLOOR.clone(),
        upperOffsetY: CABLEWAY_UPPER_FLOOR.y - CABLEWAY_LOWER_FLOOR.y,
        lowerOffsetY: 0,
        remainingM: 0,
        upperCleared: true,
        vistaAlpha: 0,
        blackout: 0,
        hatchOpen: 0,
        hatchClosedCue: false,
        showLowerFloor: true,
        finished: true,
        rumbleStrength: 0,
        arrivalCue: false,
      };
    }

    this.elapsed += dt;
    // If Floor d+1 precomputation / GPU warmup is still running, hold strictly under 100% blackout
    // inside the deep dark shaft (`CABLEWAY_T_HOLD_WARMUP = 0.875`) — zero open-air stall, zero hitch!
    if (!readyToLand) {
      this.elapsed = Math.min(this.elapsed, CABLEWAY_T_HOLD_WARMUP * CABLEWAY_DURATION_SEC);
    }

    const progress = Math.min(1, this.elapsed / CABLEWAY_DURATION_SEC);
    sampleCablewayPosition(progress, this.posScratch);
    sampleCablewayPosition(Math.max(0, progress - 0.01), this.prevPosScratch);

    // Smoothly deploy corner guide stanchions & overhead trolley/chains during breakaway (`0.00..0.06`)
    // and retract cleanly under 100% post-hatch blackout (`0.86..0.90`) so Floor d+1 arrives completely clean!
    const deployIn = smootherstep(progress / 0.06);
    const deployOut = 1 - smootherstep((progress - 0.86) / 0.035);
    const cageDeploy = Math.max(0, Math.min(1, deployIn * deployOut));
    this.stanchionsGroup.visible = cageDeploy > 0.005;
    this.stanchionsGroup.position.y = -0.92 * (1 - cageDeploy);
    this.trolleyGroup.visible = cageDeploy > 0.005;
    this.trolleyGroup.position.y = 2.2 * (1 - cageDeploy);

    // Rigidly position upper shaft collar & lower span-fitted dock + deep shaft in diorama lockstep!
    const ux = CABLEWAY_UPPER_FLOOR.x - this.posScratch.x;
    const uy = CABLEWAY_UPPER_FLOOR.y - this.posScratch.y;
    const uz = CABLEWAY_UPPER_FLOOR.z - this.posScratch.z;
    this.upperCollarGroup.position.set(ux, uy, uz);
    this.upperCollarGroup.visible = progress < 0.32;

    const lx = CABLEWAY_LOWER_FLOOR.x - this.posScratch.x;
    const ly = CABLEWAY_LOWER_FLOOR.y - this.posScratch.y;
    const lz = CABLEWAY_LOWER_FLOOR.z - this.posScratch.z;
    this.lowerDockGroup.position.set(lx, ly, lz);

    // Mechanical overhead shaft hatch choreography:
    // - `0.48..0.64`: swings wide open (0 -> 96 deg outward) as the lift approaches the Gatehouse!
    // - `0.64..0.765`: stays wide open while the lift centers over the well and descends 4.3 m into the shaft.
    // - `0.765..0.825`: slams shut overhead (96 -> 0 deg) strictly above the trolley yoke!
    const hatchOpenIn = smootherstep((progress - 0.48) / 0.16);
    const hatchCloseOut = 1 - smootherstep((progress - 0.765) / 0.06);
    const hatchOpen = Math.max(0, Math.min(1, hatchOpenIn * hatchCloseOut));
    const maxAngle = (96 * Math.PI) / 180;
    this.hatchLeftPivot.rotation.z = hatchOpen * maxAngle;
    this.hatchRightPivot.rotation.z = -hatchOpen * maxAngle;

    let hatchClosedCue = false;
    if (!this.hatchClosedFired && progress >= 0.825) {
      this.hatchClosedFired = true;
      hatchClosedCue = true;
    }

    // Reveal 360° Sunken Cistern behind upper collar (`0.13..0.165`), keep at 100% brightness through
    // Gatehouse entry & hatch closing, turning off (`0.815..0.840`) strictly behind the closed solid hatch!
    const openIn = smootherstep((progress - 0.13) / 0.035);
    const closeOut = 1 - smootherstep((progress - 0.815) / 0.025);
    const vistaAlpha = Math.max(0, Math.min(1, openIn * closeOut));

    // Deep-shaft blackout veil (`0.835..0.865` fade to 100% black -> warmup hold at `0.875` ->
    // Floor d+1 mounts under full black at `0.880` -> smooth fade back open `0.905..0.970` with chime!)
    const blackoutIn = smootherstep((progress - 0.835) / 0.030);
    const blackoutOut = 1 - smootherstep((progress - 0.905) / 0.065);
    const blackout = Math.max(0, Math.min(1, blackoutIn * blackoutOut));
    this.veil.material.uniforms.fade!.value = blackout;
    this.veil.visible = blackout > 0.001;

    // Mount Floor d+1 strictly under 100% blackout (zero pop, unlimited hitch-free precomputation window!)
    const showLowerFloor = readyToLand && progress >= 0.880;

    // Sync the dynamic dock apron's chasm shader; hide lowerDockGroup under blackout once Floor d+1 mounts
    if (this.dockMat) {
      this.lowerDockGroup.visible = !showLowerFloor && (vistaAlpha > 0.001 || progress >= 0.78);
      this.transDioramaScratch.makeTranslation(this.posScratch.x, this.posScratch.y, this.posScratch.z);
      this.rotInvScratch.makeRotationY(-this.cablewayYaw);
      this.transInvScratch.makeTranslation(-this.worldCenterScratch.x, 0, -this.worldCenterScratch.z);
      this.toDioramaScratch
        .copy(this.transDioramaScratch)
        .multiply(this.rotInvScratch)
        .multiply(this.transInvScratch);
      this.dockMat.sync(this.elapsed, vistaAlpha, this.worldCenterScratch, this.toDioramaScratch, this.matLib);
    }

    const upperCleared = progress >= CABLEWAY_T_EXIT_UPPER + 0.01;
    const remainingM = Math.max(0, this.posScratch.y - CABLEWAY_LOWER_FLOOR.y);

    // Tactile winch + overhead cableway trolley vibration & breakaway/hatch/docking haptics
    const speedM = this.posScratch.distanceTo(this.prevPosScratch) / Math.max(0.01 * CABLEWAY_DURATION_SEC, 1e-4);
    const speedNorm = Math.min(1, speedM / 3.2);
    const startClunk = progress >= 0.04 && progress <= 0.09 ? 0.34 : 0;
    const dockClunk = progress >= 0.69 && progress <= 0.74 ? 0.22 : 0;
    const hatchClunk = progress >= 0.81 && progress <= 0.84 ? 0.28 : 0;
    const endBrake = progress >= 0.93 && progress < 1.0 ? 0.24 : 0;
    const vib = speedNorm * 0.0012 + startClunk * 0.0022 + dockClunk * 0.0015 + hatchClunk * 0.0018 + endBrake * 0.0016;
    this.cageGroup.position.x = Math.sin(this.elapsed * 41) * vib;
    this.cageGroup.position.z = Math.cos(this.elapsed * 35) * vib;
    const rumbleStrength = Math.min(0.36, startClunk + dockClunk + hatchClunk + endBrake + speedNorm * 0.10);

    let arrivalCue = false;
    if (!this.arrivalFired && progress >= 0.915) {
      this.arrivalFired = true;
      arrivalCue = true;
    }

    const finished = progress >= 1;
    if (finished) {
      this.cageGroup.position.set(0, 0, 0);
      this.veil.material.uniforms.fade!.value = 0;
      this.veil.visible = false;
      this.active = false;
      this.root.visible = false;
    }

    return {
      progress,
      dioramaPos: this.posScratch.clone(),
      upperOffsetY: uy,
      lowerOffsetY: ly,
      remainingM,
      upperCleared,
      vistaAlpha,
      blackout,
      hatchOpen,
      hatchClosedCue,
      showLowerFloor,
      finished,
      rumbleStrength,
      arrivalCue,
    };
  }

  stop(): void {
    this.active = false;
    this.root.visible = false;
    this.veil.visible = false;
    this.veil.material.uniforms.fade!.value = 0;
    this.clearAll();
  }

  private clearAll(): void {
    this.building = undefined;
    this.dockMat?.dispose();
    this.dockMat = null;
    this.occluderMat?.dispose();
    this.occluderMat = null;
    for (const grp of [
      this.stanchionsGroup,
      this.trolleyGroup,
      this.cageGroup,
      this.upperCollarGroup,
      this.hatchLeftPivot,
      this.hatchRightPivot,
      this.lowerDockGroup,
    ]) {
      for (const child of [...grp.children]) {
        if (child === this.stanchionsGroup || child === this.trolleyGroup) continue;
        grp.remove(child);
        child.traverse((obj) => {
          if (obj instanceof THREE.Mesh) obj.geometry.dispose();
        });
      }
    }
  }
}
