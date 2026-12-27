import * as THREE from "three";
import { nextDepthTierOverride, saveDebugConfig } from "../core/debugConfig.js";
import type { GamePhaseController, GameServices } from "../core/phaseController.js";
import { gridToWorld, type FrameInput } from "../core/types.js";
import { PointerInteractionRouter } from "../input/interactionRouter.js";
import { DungeonDirector } from "../world/dungeonDirector.js";
import type { LobbyCallbacks, LobbyMode } from "./lobbyScene.js";

const ELEVATOR_CHARGE_SECONDS = 1.5;

/**
 * Unified VR-First Lobby Phase Controller:
 * - Runs the EXACT same gameplay path for real WebXR headsets and Desktop VR Emulator
 * - NEVER teleports or moves the player's physical rig
 * - Always opens in serene **Ready Mode** (`Step onto Brass Seal` -> `DESCEND NOW` + `Adjust Play Space`)
 * - Manages **Adjust Mode** (`W × D`, `Tile Size`, 3D Move/Rotate handles, thumbstick fine-nudge,
 *   and 3-tier persistence on `Save & Done`)
 * - Docks the isolated `DebugPanel` Dev Drawer strictly when `debugMode === true`
 */
export class LobbyController implements GamePhaseController {
  readonly phase = "lobby" as const;

  private readonly services: GameServices;
  private readonly router = new PointerInteractionRouter();

  private mode: LobbyMode = "ready";
  private needsMenuAlign = false;
  private elevatorStepTimer = 0;
  private elevatorAutoArmed = false;
  private lastOnElevatorTile = false;
  private statusNotice = "";
  private debugNotice = "";
  private thumbstickDirty = false;
  private thumbstickIdleTimer = 0;

  constructor(services: GameServices) {
    this.services = services;

    for (const handle of this.services.lobby.handles.getInteractables()) {
      this.router.register(handle);
    }

    this.services.lobby.handles.setCallbacks({
      onHoverTick: () => {
        this.services.sound.playUiHover();
        this.services.getRuntime().pulseRightHaptic(0.14, 16);
      },
      onSnapTick: () => {
        this.services.sound.playHandleSnap();
        this.services.getRuntime().pulseRightHaptic(0.32, 26);
      },
      onPosePreview: (ox, oz, yaw) => {
        this.services.playSpace.setPose(ox, oz, yaw);
        this.services.lobby.updateLivePose(ox, oz, yaw);
      },
      onPoseCommit: (ox, oz, yaw) => {
        this.services.sound.playHandleSnap();
        this.services.playSpace.setPose(ox, oz, yaw);
        this.rebuild("", true);
      },
    });
  }

  getMode(): LobbyMode {
    return this.mode;
  }

  isOnElevatorTile(): boolean {
    return this.lastOnElevatorTile;
  }

  isDraggingHandle(): boolean {
    return this.router.isDragging() || this.services.lobby.handles.isDragging();
  }

  requestMenuAlign(): void {
    this.needsMenuAlign = true;
  }

  /** Enter Lobby (always starting cleanly in Ready Mode, never moving the player). */
  enter(notice = "", preserveMenuTransform = false): void {
    this.mode = "ready";
    this.debugNotice = "";
    this.elevatorStepTimer = 0;
    this.elevatorAutoArmed = false;
    this.lastOnElevatorTile = false;
    this.thumbstickDirty = false;
    this.router.cancelDrag();
    this.rebuild(notice, preserveMenuTransform);
  }

  /** Rebuild Lobby floor blueprint, plaques, and DungeonDirector from PlaySpaceManager state. */
  rebuild(notice = "", preserveMenuTransform = false): void {
    const s = this.services;
    const runtime = s.getRuntime();
    this.statusNotice = notice;
    let fit = s.playSpace.buildCurrentFit();
    let director = new DungeonDirector(fit, s.getWorldSeed());

    // On stationary/passthrough sessions where WebXR reports a tiny boundary (unstartable 3x3),
    // automatically fall back to a playable 5x5 grid so the player can adjust or descend cleanly.
    if (
      fit.source === "xr_boundary" &&
      director.capabilities.dominantSccSize === 0 &&
      !s.playSpace.getState().isManual
    ) {
      fit = s.playSpace.fallbackToPlayableManualGrid(5, 5);
      director = new DungeonDirector(fit, s.getWorldSeed());
      this.statusNotice = "Using default 5×5 space — open Adjust Play Space to align to your room.";
    }

    s.setDirector(director);
    s.lantern.setTileSize(fit.tileSize);
    runtime.setTileSize(fit.tileSize);
    s.reconciler.clear();
    s.elevator.stop();
    s.guard.reset(director.startNodeId, fit.tileSize);
    s.lobby.root.visible = true;
    s.lobby.menuPanel.mesh.visible = true;
    s.pauseMenu.setOpen(false, runtime.getHeadPose(), director, {
      onResume: () => {},
      onReturnLobby: () => {},
      onVersionStampTripleTap: () => {},
    });

    const isAr = runtime.isPassthrough();
    s.lighting.applyLobbyMode(isAr);
    s.sound.setDungeonAmbience(0);
    s.sound.updateChargeCue(0);
    s.getCornerControls()?.setLobbyControlsVisible(true);

    // Check current physical head pose relative to the Brass Lift Seal (never moving the player!)
    const headPose = runtime.getHeadPose();
    const elevPos = gridToWorld(director.startTile, director.transform, 0);
    this.lastOnElevatorTile =
      Math.hypot(headPose.pos.x - elevPos.x, headPose.pos.z - elevPos.z) < fit.tileSize * 0.44;

    s.lobby.rebuild(
      director,
      s.mats,
      isAr,
      this.mode,
      this.lastOnElevatorTile,
      this.makeLobbyCallbacks(),
      this.statusNotice,
      preserveMenuTransform
    );

    if (!preserveMenuTransform) {
      if (headPose.pos.y > 0.3) {
        s.lobby.placeMenuFacingViewer(headPose.pos, headPose.forwardXZ);
        this.needsMenuAlign = false;
      } else {
        this.needsMenuAlign = true;
      }
    }

    this.refreshDebugDrawer();
  }

  /** Refresh only the isolated Dev Drawer (strictly separating VR-safe vs Emulator-only actions). */
  refreshDebugDrawer(): void {
    const s = this.services;
    const runtime = s.getRuntime();
    const showDebug = s.debug.debugMode && s.lobby.root.visible;
    s.debugPanel.setVisible(showDebug);
    if (!showDebug) return;

    s.debugPanel.dockBeside(s.lobby.menuPanel.mesh, 0.86);
    const emulatorSupported = runtime.supportsEmulatorTesting();
    const simRoomLabel = runtime.emulatorGetRoomPreset?.().label;

    s.debugPanel.refreshLobby(
      s.getDirector(),
      s.debug,
      s.playSpace.getStorageTierLabel(),
      emulatorSupported,
      this.lastOnElevatorTile,
      simRoomLabel,
      {
        onInstantEnter: () => {
          s.sound.playUiClick();
          // Strictly emulator-only convenience: position the simulated avatar on the lift before instant enter
          if (runtime.emulatorWarpTo) {
            const dir = s.getDirector();
            const elevPos = gridToWorld(dir.startTile, dir.transform, 0);
            const nodes = dir.session.getNodes();
            const firstNbr = dir.session.getNeighbors(dir.startNodeId)[0];
            if (firstNbr !== undefined && nodes[firstNbr]) {
              const nbrPos = gridToWorld(nodes[firstNbr]!.tile, dir.transform, 0);
              runtime.emulatorWarpTo(elevPos.x, elevPos.z, nbrPos.x, nbrPos.z);
            } else {
              runtime.emulatorWarpTo(elevPos.x, elevPos.z);
            }
            this.lastOnElevatorTile = true;
          }
          s.beginDescent(true);
        },
        onNewSeed: () => {
          s.sound.playUiClick();
          const next = (((s.getWorldSeed() * 1103515245 + 12345) >>> 0) % 9973) + 1;
          s.setWorldSeed(next);
          this.debugNotice = `Seed set to ${next}`;
          this.rebuild("", true);
        },
        onCycleTier: () => {
          s.sound.playUiClick();
          s.debug.tierOverride = nextDepthTierOverride(s.debug.tierOverride);
          saveDebugConfig(s.debug);
          this.refreshDebugDrawer();
        },
        onToggleShowcase: () => {
          s.sound.playUiClick();
          s.debug.showcaseKits = !s.debug.showcaseKits;
          saveDebugConfig(s.debug);
          this.refreshDebugDrawer();
        },
        onResetSavedSpace: () => {
          s.sound.playUiClick();
          void s.playSpace.resetAllSaved().then(() => {
            this.debugNotice = "Cleared saved calibration & anchor";
            this.rebuild("", true);
          });
        },
        onEmulatorWarpToSeal: emulatorSupported
          ? () => {
              s.sound.playUiClick();
              const dir = s.getDirector();
              const elevPos = gridToWorld(dir.startTile, dir.transform, 0);
              const panelPos = s.lobby.menuPanel.mesh.position;
              runtime.emulatorWarpTo?.(elevPos.x, elevPos.z, panelPos.x, panelPos.z);
            }
          : undefined,
        onEmulatorCycleRoom: emulatorSupported
          ? () => {
              s.sound.playUiClick();
              const preset = runtime.emulatorCycleRoomPreset?.();
              const nextPoly = runtime.readBoundaryPolygon();
              void s.playSpace.initializeFromBoundary(nextPoly).then(() => {
                this.debugNotice = preset ? `Sim Room: ${preset.id}` : "";
                this.rebuild("", true);
              });
            }
          : undefined,
        onCloseDebug: () => {
          s.toggleDebugMode();
        },
      },
      this.debugNotice
    );
  }

  update(dt: number, input: FrameInput): void {
    const s = this.services;
    const runtime = s.getRuntime();
    const director = s.getDirector();

    if (this.needsMenuAlign && input.headPos.y > 0.3) {
      const pose = runtime.getHeadPose();
      s.lobby.placeMenuFacingViewer(pose.pos, pose.forwardXZ);
      this.needsMenuAlign = false;
      this.refreshDebugDrawer();
    }

    // 1. Route raycasts cleanly: floating plaques first (unless actively dragging a floor handle)
    let closestUiDist = Infinity;
    if (!this.router.isDragging()) {
      const mainHit = s.lobby.menuPanel.handleRay(input.uiRaycaster, input.uiTriggerPressed);
      if (mainHit.hit) closestUiDist = Math.min(closestUiDist, mainHit.distance);

      if (s.debug.debugMode && s.debugPanel.panel.mesh.visible) {
        const dbgHit = s.debugPanel.panel.handleRay(input.uiRaycaster, input.uiTriggerPressed);
        if (dbgHit.hit) closestUiDist = Math.min(closestUiDist, dbgHit.distance);
      }
    } else {
      s.lobby.menuPanel.clearHover();
      s.debugPanel.panel.clearHover();
    }

    // 2. Route 3D floor Move/Rotate handle hover & continuous drag in Adjust Mode
    if (this.mode === "adjust") {
      this.router.update(input, closestUiDist);

      // Optional controller right-thumbstick fine-tune (X rotates smoothly, Y nudges along head forward)
      if (!this.router.isDragging() && (input.stickX !== 0 || input.stickY !== 0)) {
        const st = s.playSpace.getState();
        const pose = runtime.getHeadPose();
        const nextYaw = st.rotationYaw - input.stickX * 0.9 * dt;
        const nudgeDist = -input.stickY * 0.55 * dt;
        const nextX = st.originOffsetX + pose.forwardXZ.x * nudgeDist;
        const nextZ = st.originOffsetZ + pose.forwardXZ.z * nudgeDist;
        s.playSpace.setPose(nextX, nextZ, nextYaw);
        s.lobby.updateLivePose(nextX, nextZ, nextYaw);
        s.lobby.handles.syncLayout(st.width, st.height, st.tileSize, nextX, nextZ, nextYaw);
        this.thumbstickDirty = true;
        this.thumbstickIdleTimer = 0;
      } else if (this.thumbstickDirty) {
        this.thumbstickIdleTimer += dt;
        if (this.thumbstickIdleTimer > 0.28) {
          this.thumbstickDirty = false;
          this.rebuild("", true);
        }
      }
    }

    // 3. Animate Brass Lift Seal, always show floor guide when off-seal in Ready Mode,
    //    and charge up 1.5 s radial auto-descent identically in VR & Desktop Emulator!
    const allowAutoCharge = this.mode === "ready" && director.capabilities.dominantSccSize > 0;
    const chargeProgress =
      allowAutoCharge && this.elevatorAutoArmed
        ? Math.min(1, this.elevatorStepTimer / ELEVATOR_CHARGE_SECONDS)
        : 0;

    const { onElevatorTile } = s.lobby.update(
      dt,
      input.headPos,
      this.mode === "ready",
      chargeProgress
    );

    if (onElevatorTile !== this.lastOnElevatorTile) {
      this.lastOnElevatorTile = onElevatorTile;
      s.lobby.refreshPlaque(
        director,
        this.mode,
        onElevatorTile,
        this.makeLobbyCallbacks(),
        this.statusNotice
      );
      if (s.debug.debugMode) this.refreshDebugDrawer();
    }

    if (!allowAutoCharge || !onElevatorTile) {
      if (!onElevatorTile) this.elevatorAutoArmed = true;
      this.elevatorStepTimer = 0;
      s.sound.updateChargeCue(0);
    } else if (this.elevatorAutoArmed) {
      this.elevatorStepTimer += dt;
      s.sound.updateChargeCue(this.elevatorStepTimer / ELEVATOR_CHARGE_SECONDS);
      if (this.elevatorStepTimer > ELEVATOR_CHARGE_SECONDS) {
        this.elevatorStepTimer = 0;
        s.sound.updateChargeCue(0);
        s.beginDescent(false);
        return;
      }
    }

    // 4. Emulator-only bottom control bar (hidden automatically during real WebXR sessions)
    if (runtime.isEmulator) {
      s.desktopHud.setCrosshairVisible(false);
      if (this.elevatorStepTimer > 0.1) {
        s.desktopHud.setText(
          `Standing on Brass Seal — descending in ${(ELEVATOR_CHARGE_SECONDS - this.elevatorStepTimer).toFixed(1)}s...`
        );
      } else if (this.mode === "adjust") {
        s.desktopHud.setText(
          "Adjust Play Space · Drag center brass compass to move, front orb to rotate · Right-Drag to look"
        );
      } else if (s.debug.debugMode) {
        const tf = director.transform;
        s.desktopHud.setText(
          `EMULATOR DEV · ${tf.width}×${tf.height} @ ${Math.round(tf.tileSize * 100)}cm · Yaw ${Math.round(((tf.rotationYaw ?? 0) * 180) / Math.PI)}° · ${s.playSpace.getStorageTierLabel()} · F2 hide dev`,
          true
        );
      } else {
        s.desktopHud.setText(
          onElevatorTile
            ? "On Brass Seal — hold steady or click DESCEND NOW · WASD Move · Right-Drag Look"
            : "Walk onto the glowing Brass Seal with WASD to descend · Right-Drag Look · F2 Dev Drawer"
        );
      }
    }
  }

  exit(): void {
    this.router.cancelDrag();
    this.services.lobby.menuPanel.clearHover();
    this.services.debugPanel.setVisible(false);
    this.services.sound.updateChargeCue(0);
  }

  private makeLobbyCallbacks(): LobbyCallbacks {
    const s = this.services;
    return {
      onStartDescent: () => {
        s.sound.playUiClick();
        s.beginDescent(false);
      },
      onEnterAdjustMode: () => {
        s.sound.playUiClick();
        this.mode = "adjust";
        this.elevatorStepTimer = 0;
        this.rebuild("", true);
      },
      onSaveAndDoneAdjust: () => {
        s.sound.playHandleSnap();
        this.mode = "ready";
        this.router.cancelDrag();
        void s.playSpace.persistCurrent().then((tier) => {
          this.debugNotice = `Saved (${tier})`;
          this.rebuild("", true);
        });
      },
      onAdjustTileSize: (delta) => {
        s.sound.playHandleSnap();
        s.playSpace.adjustTileSize(delta);
        this.rebuild("", true);
      },
      onAdjustGridSize: (dW, dH) => {
        s.sound.playHandleSnap();
        s.playSpace.adjustGridSize(dW, dH);
        this.rebuild("", true);
      },
      onRotateQuarterTurn: () => {
        s.sound.playHandleSnap();
        s.playSpace.rotateQuarterTurn();
        this.rebuild("", true);
      },
      onAutoFit: () => {
        s.sound.playUiClick();
        const poly = s.getRuntime().readBoundaryPolygon();
        s.playSpace.autoFit(poly);
        this.rebuild("", true);
      },
      onVersionStampTripleTap: () => {
        s.toggleDebugMode();
      },
    };
  }
}
