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
    s.reconciler.sync(director, entry, s.getDecoOverrides());

    if (skipAnimation) {
      s.mats.ensureFloorReady();
      s.elevator.stop();
      s.finishDescent();
      return true;
    }

    s.reconciler.root.visible = false;
    const layout = liftLayout(director);
    s.elevator.start(
      layout.center,
      layout.span,
      director.transform.ceilingHeight,
      s.mats,
      director.transform.rotationYaw ?? 0,
      s.lobby.pedestal.root
    );
    s.sound.playElevatorDescent(s.elevator.duration);
    return true;
  }

  update(dt: number, _input: FrameInput): void {
    const s = this.services;
    const runtime = s.getRuntime();
    const director = s.getDirector();

    // Pre-bake 1 GPU 1024x1024 floor material (or depth plaque) per frame during the ride
    s.mats.stepFloorWarmup(1);
    const res = s.elevator.update(dt);
    if (res.shaftEnclosed) s.lobby.root.visible = false;
    if (res.revealDungeon) {
      s.physics.removeTileColliders('lift');
      s.mats.ensureFloorReady();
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
    this.services.elevator.stop();
  }
}
