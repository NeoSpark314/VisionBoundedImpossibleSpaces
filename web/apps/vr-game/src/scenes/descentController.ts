import * as THREE from "three";
import { LANDING_CUE } from "./elevatorRig.js";
import { GeometryWarmup } from "../graphics/geometryWarmup.js";
import type { GamePhaseController, GameServices } from "../core/phaseController.js";
import { liftLayout } from "./liftLayout.js";
import { gridToWorld, type FrameInput } from "../core/types.js";
import { CABLEWAY_LOWER_FLOOR } from "../graphics/vista/liftCableway.js";
import type { DungeonDirector } from "../world/dungeonDirector.js";

function brakeYaw(director: DungeonDirector) {
  const cardinal = director.getDepthLiftBrakePlacement()?.cardinal;
  return cardinal === "N" ? Math.PI : cardinal === "S" ? 0 : cardinal === "E" ? Math.PI * 0.5 : -Math.PI * 0.5;
}

/** One small step towards the lift that ends this floor, once its place is known. */
export function prepareRide({ openAirLift, mats }: GameServices, director: DungeonDirector) {
  if (!director.getDepthLiftBrakePlacement()) return;
  const { span } = director.getDepthLiftFootprint()!;
  openAirLift.prepare(span, director.transform.ceilingHeight, mats, -brakeYaw(director));
}

/**
 * Unified VR-First Elevator Descent Phase Controller:
 * - Supports TWO distinct grounded lift rides (zero VR teleportation, zero artificial rotation):
 *   1. **Lobby Descent (`mode: "lobby"`)**: enclosed pitch-black 7.6 s masonry shaft ride from
 *      the player's passthrough living room down into Floor 1 (preserves the first vista surprise!).
 *   2. **Mid-Dungeon Open-Air Vista Lift (`mode: "mid_dungeon"`)**: seamless 3-act 11.2 s ride
 *      from Floor d's Depth Lift Chamber -> 360° Sunken Quarry Cistern chasm -> solid hydraulic
 *      landing straight into Floor d+1's anchored chamber with ZERO blackout and live lantern light!
 */
export class DescentController implements GamePhaseController {
  readonly phase = "descending" as const;
  private readonly services: GameServices;
  private mode: "lobby" | "mid_dungeon" | "surface_return" = "lobby";
  private hapticCooldown = 0;
  private revealed = false;
  private ignited = false;
  private uploads?: GeometryWarmup;
  private props?: Generator<THREE.Object3D[]>;
  private vistaWarmup?: Generator<THREE.Object3D[]>;

  // Mid-dungeon Quarry Cableway Vista Lift state
  private nextFloorDirector?: DungeonDirector;
  private upperDisposed = false;
  private lowerMounted = false;
  private liftCenter = new THREE.Vector3();
  private cablewayYaw = 0;
  private readonly vistaOffsetScratch = new THREE.Vector3();

  private stepProps() {
    if (this.vistaWarmup) {
      const vb = this.vistaWarmup.next();
      if (!vb.done) {
        this.uploads!.draw(vb.value);
        return true;
      }
      this.vistaWarmup = undefined;
    }
    const batch = this.props?.next();
    if (!batch || batch.done) {
      this.props = undefined;
      return false;
    }
    this.uploads!.draw(batch.value);
    return true;
  }

  private finishWarmup() {
    this.vistaWarmup = undefined;
    this.props = undefined;
    this.uploads?.dispose();
    this.uploads = undefined;
  }

  constructor(services: GameServices) {
    this.services = services;
  }

  /** True when riding the live-lantern Mid-Dungeon Open-Air Vista Lift (allows holding/waving lantern). */
  get isMidDungeonRide(): boolean {
    return this.mode === "mid_dungeon";
  }

  /** Enter enclosed living-room lobby descent into Floor 1. */
  enter(skipAnimation: boolean, entry = this.services.getDirector().startNodeId): boolean {
    const s = this.services;
    const runtime = s.getRuntime();
    const director = s.getDirector();
    if (director.capabilities.dominantSccSize === 0) return false;

    this.mode = "lobby";
    this.nextFloorDirector = undefined;
    this.upperDisposed = false;
    this.lowerMounted = false;
    this.hapticCooldown = 0;
    s.lobby.root.visible = false;
    if (!skipAnimation) {
      s.lobby.menuPanel.mesh.visible = false;
      s.lobby.handles.setVisible(false);
    }
    s.debugPanel.setVisible(false);
    runtime.emulatorSetUiOverlayOpen?.(false);

    const elevPos = gridToWorld(director.session.getNodes()[entry]!.tile, director.transform, 0);
    s.lantern.group.visible = skipAnimation;
    if (skipAnimation) {
      s.lantern.teleport(elevPos.clone().setY(1.15));
      s.carry.reset(elevPos);
    }
    s.mats.setLanternFogPosition(s.lantern.getWorldPosition());
    s.guard.reset(entry, director.transform.tileSize);
    this.revealed = this.ignited = false;
    if (skipAnimation) {
      this.beginWarmup(entry, 16);
      s.mats.ensureFloorReady();
      // Direct lab/course entry has no loading animation — prewarm props and nearby tiles
      // synchronously so the player's first tile step does not stall on geometry/GPU uploads.
      while (this.stepProps()) { /* drain the catalogue before play */ }
      while (s.reconciler.stepWarmup((group) => this.uploads!.draw([group]))) {
        /* prewarm fixed room / course tiles */
      }
      this.finishWarmup();
      s.elevator.stop();
      s.finishDescent();
      return true;
    }

    s.reconciler.root.visible = false;
    const layout = liftLayout(director);
    s.elevator.start(
      layout.center,
      director.transform.rotationYaw ?? 0,
      s.lobby.piers
    );
    s.sound.playElevatorDescent(s.elevator.duration);
    return true;
  }

  /**
   * Enter seamless 3-act Mid-Dungeon Open-Air Vista Lift from Floor d -> Floor d+1.
   * Keeps the player's live handheld lantern active and slides Floor d's real walls smoothly upward
   * before opening 360° into the Sunken Quarry Cistern and landing smoothly into Floor d+1!
   */
  enterMidDungeon(playerNodeId: number): boolean {
    const s = this.services;
    const runtime = s.getRuntime();
    const director = s.getDirector();
    const fp = director.getDepthLiftFootprint();
    if (!fp) return false;

    this.mode = "mid_dungeon";
    this.hapticCooldown = 0;
    this.revealed = false;
    this.ignited = false;
    this.upperDisposed = false;
    this.lowerMounted = false;
    this.finishWarmup();

    s.debugPanel.setVisible(false);
    runtime.emulatorSetUiOverlayOpen?.(false);

    // Pre-build Floor d+1 anchored to the exact physical lift footprint & player tile (zero VR teleport!)
    this.nextFloorDirector = director.createNextFloor(playerNodeId);
    this.liftCenter.copy(fp.center);
    // Orient the cableway forward (+Z in diorama space) directly along the direction the player
    // is ALREADY facing when pulling the iron brake lever so the Lower Gatehouse looms right ahead!
    const brakeLocalYaw = brakeYaw(director);
    this.cablewayYaw = brakeLocalYaw + (director.transform.rotationYaw ?? 0);

    // Keep live lantern & shadows running so the oak lift cage, trolley yoke & arriving walls stay lit!
    s.quality.apply(s.lantern.light);
    s.renderer.shadowMap.enabled = s.lantern.light.castShadow;
    s.lighting.applyDungeonMode(director.transform.tileSize);

    // Swap Floor d's oak deck planks seamlessly to the stationary lift cage deck at y = 0,
    // while keeping Floor d's real stone walls & doorway visible so they glide smoothly upward!
    s.reconciler.root.visible = true;
    s.reconciler.root.position.set(0, 0, 0);
    s.reconciler.setLiftDeckVisible(false);
    s.worldProps.clear(true);
    s.worldProps.root.visible = false;
    s.vista.clear();

    s.openAirLift.start(
      fp.center,
      this.cablewayYaw,
      fp.span,
      director.transform.ceilingHeight,
      s.mats,
      -brakeLocalYaw
    );
    s.sound.playElevatorDescent(s.openAirLift.duration);
    runtime.pulseLeftHaptic(0.28, 55);
    runtime.pulseRightHaptic(0.28, 55);
    return true;
  }

  /**
   * Enter Floor 3 Surface Return Ascent: rises cleanly through the stone shaft back into the
   * passthrough Lobby with a fresh dungeon seed ready and updated Runs/Gold/Gems tablet!
   */
  enterSurfaceReturn(): boolean {
    const s = this.services;
    const runtime = s.getRuntime();
    const director = s.getDirector();
    const fp = director.getDepthLiftFootprint();
    if (!fp) return false;

    this.mode = "surface_return";
    this.nextFloorDirector = undefined;
    this.upperDisposed = false;
    this.lowerMounted = false;
    this.revealed = false;
    this.ignited = false;
    this.hapticCooldown = 0;
    this.finishWarmup();

    s.debugPanel.setVisible(false);
    runtime.emulatorSetUiOverlayOpen?.(false);

    s.reconciler.root.visible = true;
    s.reconciler.root.position.set(0, 0, 0);
    s.worldProps.clear(true);
    s.worldProps.root.visible = false;
    s.vista.clear();

    s.elevator.startAscent(
      fp.center,
      director.transform.rotationYaw ?? 0,
      fp.span,
      director.transform.ceilingHeight,
      s.mats
    );
    s.sound.playElevatorDescent(s.elevator.duration);
    runtime.pulseLeftHaptic(0.28, 55);
    runtime.pulseRightHaptic(0.28, 55);
    return true;
  }

  private *warmupProps() {
    yield* this.services.worldProps.warmup();
    yield* this.services.carry.warmup();
  }

  private beginWarmup(entry: number, limit?: number) {
    const s = this.services;
    s.mats.prepareFloor(1);
    // The lift is black now, so nobody sees the textures change.
    s.mats.setTextureDetail(s.quality.textures);
    this.uploads = new GeometryWarmup(s.renderer, s.quality.size > 0);
    this.vistaWarmup = s.vista.warmup();
    this.props = this.warmupProps();
    s.reconciler.queueNearby(s.getDirector(), entry, s.getDecoOverrides(), limit);
  }

  private prepareLanding(): boolean {
    const s = this.services;
    if (!this.uploads) this.beginWarmup(s.guard.getActiveNodeId());
    if (!s.mats.stepFloorWarmup(1)) return false;
    // Bound submissions as well as CPU time. Cheap cached batches can share
    // a frame, but expensive geometry yields immediately to head tracking.
    const deadline = performance.now() + 3;
    for (let i = 0; i < 3; i++) {
      if (!this.stepProps() && !s.reconciler.stepWarmup(group => this.uploads!.draw([group]))) {
        this.finishWarmup();
        return true;
      }
      if (performance.now() >= deadline) break;
    }
    return false;
  }

  update(dt: number, _input: FrameInput): void {
    if (this.mode === "mid_dungeon") {
      this.updateMidDungeon(dt);
      return;
    }
    if (this.mode === "surface_return") {
      this.updateSurfaceReturn(dt);
      return;
    }

    const s = this.services;
    const runtime = s.getRuntime();
    const director = s.getDirector();

    const res = s.elevator.update(dt, this.revealed);
    // Blackout reaches 100% at .62. The swap gate at .65 ensures a black
    // frame has already been submitted, even with the 50 ms frame clamp.
    if (res.revealDungeon && !this.revealed && this.prepareLanding()) {
      this.revealed = true;
      const id = s.guard.getActiveNodeId();
      s.reconciler.sync(director, id, s.getDecoOverrides());
      s.worldProps.sync(director, id, n => s.reconciler.getTileMountAnchors(n),
        n => s.reconciler.getSuspension(n), s.reconciler.alcoves);
      s.worldProps.root.visible = true;
      const rest = liftLayout(director).lamp;
      s.carry.place(rest);
      s.lantern.syncVisual(false);
      s.lantern.group.visible = true;
      s.mats.setLanternFogPosition(rest);
      // Render the first shadowed frames behind the opaque veil.
      s.lighting.applyDungeonMode(director.transform.tileSize);
      s.quality.apply(s.lantern.light);
      s.renderer.shadowMap.enabled = s.lantern.light.castShadow;
      s.reconciler.root.visible = true;
    }
    if (this.revealed) {
      if (!this.ignited && res.progress >= LANDING_CUE) {
        this.ignited = true;
        s.sound.playLiftArrival();
        runtime.pulseLeftHaptic(.24, 65);
        runtime.pulseRightHaptic(.24, 65);
      }
    } else {
      s.lighting.applyDescentBlend(runtime.isPassthrough(), res.skylightFactor, res.passthroughFade);
    }

    // Subtle periodic mechanical winch haptic rumble during descent
    this.hapticCooldown -= dt;
    if (res.rumbleStrength > 0.04 && this.hapticCooldown <= 0) {
      this.hapticCooldown = 0.095;
      runtime.pulseLeftHaptic(res.rumbleStrength, 55);
      runtime.pulseRightHaptic(res.rumbleStrength, 55);
    }

    if (res.finished) {
      s.finishDescent();
      return;
    }
    if (runtime.isEmulator) {
      s.desktopHud.setCrosshairVisible(false);
      s.desktopHud.setText("");
    }
  }

  private updateMidDungeon(dt: number): void {
    const s = this.services;
    const runtime = s.getRuntime();

    // Advance the 3-act vertical ride (holds cleanly in the deep chasm if Floor d+1 warmup isn't ready yet)
    const res = s.openAirLift.update(dt, this.revealed);

    // Act 1: Slide Floor d's real stone walls & doorway strictly vertically upward behind the upper collar!
    if (!this.upperDisposed) {
      s.reconciler.root.position.y = res.upperOffsetY;
      if (res.upperCleared && this.nextFloorDirector) {
        this.upperDisposed = true;
        s.reconciler.clear();
        s.reconciler.root.visible = false;
        // Install Floor d+1 and begin bounded-time background GPU warmup while gliding across the chasm!
        const nextDir = this.nextFloorDirector;
        s.setDirector(nextDir);
        s.setWorldSeed(nextDir.worldSeed);
        s.guard.reset(nextDir.startNodeId, nextDir.transform.tileSize);
        this.uploads = new GeometryWarmup(s.renderer, s.quality.size > 0);
        s.reconciler.queueNearby(nextDir, nextDir.startNodeId, s.getDecoOverrides(), 12);
      }
    }

    // Act 2: Silently finish Floor d+1 GPU warmup during the open-air cableway glide (zero frame drops!)
    if (this.upperDisposed && !this.revealed) {
      const deadline = performance.now() + 2.5;
      let done = false;
      for (let i = 0; i < 3; i++) {
        if (!s.reconciler.stepWarmup((group) => this.uploads!.draw([group]))) {
          done = true;
          break;
        }
        if (performance.now() >= deadline) break;
      }
      if (done) {
        this.finishWarmup();
        this.revealed = true;
      }
    }

    // Drive the 360° Sunken Quarry Cistern in exact 3D lockstep opposite `res.dioramaPos`:
    // the Upper Bastion recedes behind you while the twin overhead cables carry you straight
    // into the glowing Lower Receiving Gatehouse across the chasm!
    if (res.vistaAlpha > 0.001) {
      const c = Math.cos(this.cablewayYaw);
      const sn = Math.sin(this.cablewayYaw);
      const dx = -res.dioramaPos.x;
      const dy = -res.dioramaPos.y;
      const dz = -res.dioramaPos.z;
      this.vistaOffsetScratch.set(dx * c + dz * sn, dy, -dx * sn + dz * c);
      s.vista.setOpenMode(true, this.liftCenter, this.cablewayYaw, res.vistaAlpha, this.vistaOffsetScratch);
      s.vista.update(dt, [], s.mats.lanternXZUniform.value, s.getDirector().transform.tileSize);
      s.sound.setVistaProximity(res.vistaAlpha, null);
    } else {
      s.vista.setOpenMode(false);
      s.sound.setVistaProximity(0, null);
    }

    // Act 3: Pre-mount Floor d+1 quietly beneath the span-fitted dock apron (zero pop!) and glide to y = 0.
    // Note: Keep `reconciler.root` strictly at `(0, lowerOffsetY, 0)` once the lift reaches `z = LOWER_MOUTH`,
    // and horizontally aligned with the Lower Gatehouse dock apron while approaching (`t = 0.68..0.76`)!
    if (res.showLowerFloor) {
      const nextDir = s.getDirector();
      if (!this.lowerMounted) {
        this.lowerMounted = true;
        s.reconciler.sync(nextDir, nextDir.startNodeId, s.getDecoOverrides());
        s.reconciler.setLiftDeckVisible(false);
        s.reconciler.root.visible = true;
      }
      const c = Math.cos(this.cablewayYaw);
      const sn = Math.sin(this.cablewayYaw);
      const lx = CABLEWAY_LOWER_FLOOR.x - res.dioramaPos.x;
      const lz = CABLEWAY_LOWER_FLOOR.z - res.dioramaPos.z;
      s.reconciler.root.position.set(lx * c + lz * sn, res.lowerOffsetY, -lx * sn + lz * c);
    }

    if (res.hatchClosedCue) {
      s.sound.playImpact("iron", "stone", 0.72);
      s.sound.playImpact("wood", "iron", 0.48);
      runtime.pulseLeftHaptic(0.24, 60);
      runtime.pulseRightHaptic(0.24, 60);
    }

    if (res.arrivalCue && !this.ignited) {
      this.ignited = true;
      s.sound.playLiftArrival();
      runtime.pulseLeftHaptic(0.28, 70);
      runtime.pulseRightHaptic(0.28, 70);
    }

    // Periodic mechanical winch & guide-rail haptic rumble
    this.hapticCooldown -= dt;
    if (res.rumbleStrength > 0.04 && this.hapticCooldown <= 0) {
      this.hapticCooldown = 0.095;
      runtime.pulseLeftHaptic(res.rumbleStrength, 52);
      runtime.pulseRightHaptic(res.rumbleStrength, 52);
    }

    if (res.finished) {
      s.reconciler.root.position.set(0, 0, 0);
      s.reconciler.setLiftDeckVisible(true);
      s.vista.setOpenMode(false);
      s.sound.setVistaProximity(0, null);
      this.nextFloorDirector = undefined;
      s.finishDescent();
      return;
    }

    if (runtime.isEmulator) {
      s.desktopHud.setCrosshairVisible(false);
      const nextDepth = (this.nextFloorDirector ?? s.getDirector()).depth;
      s.desktopHud.setText(`Descending to Floor ${nextDepth}…`);
    }
  }

  private updateSurfaceReturn(dt: number): void {
    const s = this.services;
    const runtime = s.getRuntime();

    const res = s.elevator.updateAscent(dt);
    if (!this.upperDisposed) {
      s.reconciler.root.position.y = res.vaultDropY;
      if (res.swappedToShaft) {
        this.upperDisposed = true;
        s.reconciler.clear();
        s.reconciler.root.visible = false;
        s.carry.reset();
        s.lantern.group.visible = false;
        s.quality.apply(s.lantern.light, false);
        s.renderer.shadowMap.enabled = false;
        s.sound.setDungeonAmbience(0);
      }
    }

    if (res.swappedToShaft) {
      s.lighting.applyDescentBlend(runtime.isPassthrough(), res.skylightFactor, res.passthroughFade);
    }

    if (res.arrivalCue && !this.ignited) {
      this.ignited = true;
      s.sound.playLiftArrival();
      runtime.pulseLeftHaptic(0.28, 70);
      runtime.pulseRightHaptic(0.28, 70);
    }

    this.hapticCooldown -= dt;
    if (res.rumbleStrength > 0.04 && this.hapticCooldown <= 0) {
      this.hapticCooldown = 0.095;
      runtime.pulseLeftHaptic(res.rumbleStrength, 50);
      runtime.pulseRightHaptic(res.rumbleStrength, 50);
    }

    if (res.finished) {
      s.reconciler.root.position.set(0, 0, 0);
      // Advance world seed so consecutive expeditions explore fresh corridors, puzzles, and slates!
      s.setWorldSeed(s.getWorldSeed() + 101);
      s.getRuntime().emulatorSetUiOverlayOpen?.(true);
      s.enterLobby("Expedition complete", false);
      return;
    }

    if (runtime.isEmulator) {
      s.desktopHud.setCrosshairVisible(false);
      s.desktopHud.setText("Ascending to surface…");
    }
  }

  exit(): void {
    const s = this.services;
    this.finishWarmup();
    this.nextFloorDirector = undefined;
    this.upperDisposed = false;
    this.lowerMounted = false;
    s.reconciler.root.position.set(0, 0, 0);
    s.reconciler.setLiftDeckVisible(true);
    s.vista.setOpenMode(false);
    s.sound.setVistaProximity(0, null);
    s.elevator.stop();
    s.openAirLift.stop();
    s.quality.apply(s.lantern.light, false);
    s.renderer.shadowMap.enabled = false;
  }
}
