import { LANDING_CUE } from "./elevatorRig.js";
import { type Object3D } from "three";
import { GeometryWarmup } from "../graphics/geometryWarmup.js";
import type { GamePhaseController, GameServices } from "../core/phaseController.js";
import { liftLayout } from "./liftLayout.js";
import { gridToWorld, type FrameInput } from "../core/types.js";

/**
 * Unified VR-First Elevator Descent Phase Controller:
 * - NEVER teleports or moves the player's physical rig — assumes the player is already
 *   physically standing on the lift (enforced identically in VR & Desktop Emulator).
 * - Drives the slow-breakaway 7.6 s physical masonry shaft descent with live passthrough
 *   above the rising pit collar, subtle winch haptics, and blackout-only dungeon preparation.
 */
export class DescentController implements GamePhaseController {
  readonly phase = "descending" as const;
  private readonly services: GameServices;
  private hapticCooldown = 0;
  private revealed = false;
  private ignited = false;
  private uploads?: GeometryWarmup;
  private props?: Generator<Object3D[]>;
  private vistaWarmup?: Generator<Object3D[]>;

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

  enter(skipAnimation: boolean, entry = this.services.getDirector().startNodeId): boolean {
    const s = this.services;
    const runtime = s.getRuntime();
    const director = s.getDirector();
    if (director.capabilities.dominantSccSize === 0) return false;

    this.hapticCooldown = 0;
    s.lobby.root.visible = false;
    if (!skipAnimation) {
      s.lobby.menuPanel.mesh.visible = false;
      s.lobby.handles.setVisible(false);
    }
    s.debugPanel.setVisible(false);
    s.getCornerControls()?.setLobbyControlsVisible(false);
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
    void s.renderer.compileAsync(s.vista.root, s.camera, s.scene);
    return true;
  }

  private beginWarmup(entry: number, limit?: number) {
    const s = this.services;
    s.mats.prepareFloor(1);
    this.uploads = new GeometryWarmup(s.renderer);
    this.vistaWarmup = s.vista.warmup();
    this.props = s.worldProps.warmup();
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
        n => s.reconciler.getSuspension(n));
      s.worldProps.root.visible = true;
      const rest = liftLayout(director).lamp;
      s.carry.place(rest);
      s.lantern.syncVisual(false);
      s.lantern.group.visible = true;
      s.mats.setLanternFogPosition(rest);
      // Render the first shadowed frames behind the opaque veil.
      s.lighting.applyDungeonMode(director.transform.tileSize);
      s.vista.setOpenMode(false);
      s.sound.setVistaProximity(0, null);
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
      if (res.vistaVisibility > 0.005) {
        const layout = liftLayout(director);
        s.vista.setOpenMode(
          true,
          layout.center,
          (director.transform.rotationYaw ?? 0) + 0.35,
          res.vistaVisibility,
          res.vistaYOffset
        );
        s.vista.update(dt, [], s.mats.lanternXZUniform.value, director.transform.tileSize);
        s.sound.setVistaProximity(res.vistaVisibility, null);
      } else {
        s.vista.setOpenMode(false);
        s.sound.setVistaProximity(0, null);
      }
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

  exit(): void {
    const s = this.services;
    this.finishWarmup();
    s.elevator.stop();
    s.vista.setOpenMode(false);
    s.sound.setVistaProximity(0, null);
    s.quality.apply(s.lantern.light, false);
    s.renderer.shadowMap.enabled = false;
  }
}
