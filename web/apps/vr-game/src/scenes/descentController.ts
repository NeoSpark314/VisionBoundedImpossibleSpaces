import { Vector3, type Object3D } from "three";
import { GeometryWarmup } from "../graphics/geometryWarmup.js";
import type { GamePhaseController, GameServices } from "../core/phaseController.js";
import { liftLayout } from "./liftLayout.js";
import { gridToWorld, type FrameInput } from "../core/types.js";

/**
 * Unified VR-First Elevator Descent Phase Controller:
 * - NEVER teleports or moves the player's physical rig — assumes the player is already
 *   physically standing on the Brass Lift Seal (enforced identically in VR & Desktop Emulator).
 * - Drives the slow-breakaway 7.6 s physical masonry shaft descent with live passthrough
 *   above the rising pit collar, subtle winch haptics, and 1-task/frame GPU floor pre-baking.
 */
export class DescentController implements GamePhaseController {
  readonly phase = "descending" as const;
  private readonly services: GameServices;
  private hapticCooldown = 0;
  private revealed = false;
  private uploads?: GeometryWarmup;
  private props?: Generator<Object3D[]>;

  private stepProps() {
    const batch = this.props?.next();
    if (!batch || batch.done) {
      this.props = undefined;
      return false;
    }
    this.uploads!.draw(batch.value);
    return true;
  }

  private finishWarmup() {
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
    if (skipAnimation) {
      s.lobby.root.visible = false;
    } else {
      s.lobby.menuPanel.mesh.visible = false;
      s.lobby.handles.setVisible(false);
      s.lobby.root.visible = false;
    }
    s.debugPanel.setVisible(false);
    s.getCornerControls()?.setLobbyControlsVisible(false);
    runtime.emulatorSetUiOverlayOpen?.(false);

    const elevPos = gridToWorld(director.session.getNodes()[entry]!.tile, director.transform, 0);
    s.lantern.group.visible = true;
    if (skipAnimation) {
      s.physics.removeTileColliders("lift");
      s.lantern.teleport(elevPos.clone().setY(1.15));
      s.carry.reset(elevPos);
    }
    s.mats.setLanternFogPosition(s.lantern.getWorldPosition());
    s.guard.reset(entry, director.transform.tileSize);
    s.mats.prepareFloor(1);
    this.revealed = false;
    this.uploads = new GeometryWarmup(s.renderer);
    this.props = s.worldProps.warmup();

    if (skipAnimation) {
      s.mats.ensureFloorReady();
      // Direct lab/course entry has no loading animation — prewarm props and nearby tiles
      // synchronously so the player's first tile step does not stall on geometry/GPU uploads.
      while (this.stepProps()) { /* drain the catalogue before play */ }
      s.reconciler.queueNearby(director, entry, s.getDecoOverrides(), 16);
      while (s.reconciler.stepWarmup((group) => this.uploads!.draw([group]))) {
        /* prewarm fixed room / course tiles */
      }
      this.finishWarmup();
      s.elevator.stop();
      s.finishDescent();
      return true;
    }

    s.reconciler.root.visible = false;
    s.reconciler.queueNearby(director,entry,s.getDecoOverrides());
    const layout = liftLayout(director);
    if (s.lobby.pedestal.docked) {
      // The posts stay at the landing. Keep only the moving cage floor.
      s.physics.setTileColliders("lift",[{center:elevPos.clone().setY(-.03),
        halfExtents:new Vector3(layout.span/2,.05,layout.span/2),rotationYaw:director.transform.rotationYaw}]);
    }
    s.elevator.start(
      layout.center,
      layout.span,
      director.transform.ceilingHeight,
      s.mats,
      director.transform.rotationYaw ?? 0,
      s.lobby.pedestal.root,
      s.lobby.pedestal.docked
    );
    s.sound.playElevatorDescent(s.elevator.duration);
    return true;
  }

  update(dt: number, _input: FrameInput): void {
    const s = this.services;
    const runtime = s.getRuntime();
    const director = s.getDirector();

    // Pre-bake 1 GPU 1024x1024 floor material (or depth plaque) per frame during the ride
    const texturesReady = s.mats.stepFloorWarmup(1);
    const res = s.elevator.update(dt);
    if (res.shaftEnclosed) s.lobby.root.visible = false;
    // One catalogue batch or one detached tile per frame. Start as soon
    // as all material maps exist, before the enclosed part of the ride.
    if (texturesReady && !this.revealed && !this.stepProps()) {
      s.reconciler.stepWarmup(group => this.uploads!.draw([group]));
    }
    if (res.revealDungeon && !this.revealed) {
      this.revealed = true;
      this.finishWarmup();
      s.reconciler.sync(director,s.guard.getActiveNodeId(),s.getDecoOverrides());
      s.physics.removeTileColliders('lift');
      s.mats.ensureFloorReady();
      // Allocate the point-light map and render the first stone batches
      // while the player is still inside the closed cage.
      s.quality.apply(s.lantern.light);
      s.renderer.shadowMap.enabled = s.lantern.light.castShadow;
      s.reconciler.root.visible = true;
    }
    s.lighting.applyDescentBlend(
      res.progress,
      director.transform.tileSize,
      runtime.isPassthrough(),
      res.skylightFactor,
      res.passthroughFade
    );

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
      s.desktopHud.setText(`Descending into the crypt (${Math.round(res.progress * 100)}%)...`);
    }
  }

  exit(): void {
    const s = this.services;
    this.finishWarmup();
    s.elevator.stop();
    s.quality.apply(s.lantern.light, false);
    s.renderer.shadowMap.enabled = false;
  }
}
