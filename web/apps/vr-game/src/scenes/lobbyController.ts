import { saveDebugConfig } from "../core/debugConfig.js";
import type { GamePhaseController, GameServices } from "../core/phaseController.js";
import { Vector3 } from "three";
import { gridToWorld, type FrameInput } from "../core/types.js";
import { PointerInteractionRouter } from "../input/interactionRouter.js";
import { DungeonDirector } from "../world/dungeonDirector.js";
import type { LobbyCallbacks, LobbyMode } from "./lobbyScene.js";

/**
 * Unified VR-First Lobby Phase Controller:
 * - Runs the EXACT same gameplay path for real WebXR headsets and Desktop VR Emulator
 * - NEVER teleports or moves the player's physical rig
 * - Always opens in serene **Ready Mode**; descending is an intentional physical action
 *   with a held lantern and a free hand on the lift brake
 * - Manages **Adjust Mode** (`W × D`, `Tile Size`, 3D Move/Rotate handles, thumbstick fine-nudge,
 *   and 3-tier persistence on `Save & Done`)
 * - Docks the isolated `DebugPanel` Dev Drawer strictly when `debugMode === true`
 */
export class LobbyController implements GamePhaseController {
  readonly phase = "lobby" as const;

  private readonly services: GameServices;
  private readonly router = new PointerInteractionRouter();

  private mode: LobbyMode = "ready";
  private active = false;
  private needsMenuAlign = false;
  private lastOnElevatorTile = false;
  private statusNotice = "";
  private lab: boolean | "open" = false;
  private debugNotice = "";
  private thumbstickDirty = false;
  private thumbstickIdleTimer = 0;


  constructor(services: GameServices) {
    this.services = services;
    const lab = new URLSearchParams(location.search).get("lab");
    this.lab = lab === "open" ? "open" : lab === "1";

    // The pointer router owns calibration handles. The brake reads physical grip input.
    // (PointerInteractionRouter only hits visible objects, so Ready & Adjust never collide)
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
    this.active = true;
    this.mode = "ready";
    this.debugNotice = "";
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
    let director = new DungeonDirector(fit, this.lab ? 42 : s.getWorldSeed(), this.lab);

    if (
      fit.source === "xr_boundary" &&
      director.capabilities.dominantSccSize === 0 &&
      !s.playSpace.getState().isManual
    ) {
      fit = s.playSpace.fallbackToPlayableManualGrid(5, 5);
      director = new DungeonDirector(fit, this.lab ? 42 : s.getWorldSeed(), this.lab);
      this.statusNotice = "Using default 5×5 space — open Adjust Play Space to align to your room.";
    }

    if (this.lab && !director.lab) {
      this.statusNotice = "Test room needs clear 5×3 or 4×4 tiles. Dungeon selected.";
      this.lab = false;
    }
    s.setDirector(director);
    s.lantern.setTileSize(fit.tileSize);
    runtime.setTileSize(fit.tileSize);
    s.reconciler.clear();
    s.elevator.stop();
    s.guard.reset(director.startNodeId, fit.tileSize);
    s.lobby.root.visible = true;
    s.lobby.menuPanel.mesh.visible = true;
    s.pauseMenu.close();

    const isAr = runtime.isPassthrough();
    s.lighting.applyLobbyMode(isAr);
    s.sound.setDungeonAmbience(0);
    s.getCornerControls()?.setLobbyControlsVisible(true);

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

    const stand = s.lobby.pedestal;
    s.lantern.group.visible = stand.root.visible;
    s.physics.removeTileColliders("lift");
    s.carry.reset();
    if (stand.root.visible) {
      s.physics.setTileColliders("lift",[
        {center:new Vector3(elevPos.x,-.03,elevPos.z),halfExtents:new Vector3(12,.05,12)},
        ...stand.colliders(),
      ]);
      s.carry.place(stand.rest());
    } else {
      s.lantern.teleport(elevPos.clone().setY(-2));
    }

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
        onLab: open => {
          this.lab = open ? "open" : true;
          this.rebuild("", true);
          const dir = s.getDirector();
          this.lab = false;
          if (!dir.lab) return;
          const pos = gridToWorld(dir.startTile, dir.transform);
          const yaw = dir.transform.rotationYaw ?? 0;
          runtime.emulatorWarpTo?.(pos.x,pos.z,pos.x-Math.sin(yaw),pos.z-Math.cos(yaw));
          s.beginDescent(true);
        },
        onInstantEnter: () => {
          s.sound.playUiClick();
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
              const pedPos = s.lobby.pedestal.root.getWorldPosition(elevPos.clone());
              runtime.emulatorWarpTo?.(elevPos.x, elevPos.z, pedPos.x, pedPos.z);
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
    if (!this.active) return;
    const s = this.services;
    const runtime = s.getRuntime();
    const director = s.getDirector();
    // The parked lift already uses the dungeon's oak and iron materials.
    if (!s.mats.getWarmupStatus().ready) s.mats.stepFloorWarmup(1);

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
      if (!this.active) return;
      if (mainHit.hit) closestUiDist = Math.min(closestUiDist, mainHit.distance);

      if (s.debug.debugMode && s.debugPanel.panel.mesh.visible) {
        const dbgHit = s.debugPanel.panel.handleRay(input.uiRaycaster, input.uiTriggerPressed);
        if (!this.active) return;
        if (dbgHit.hit) closestUiDist = Math.min(closestUiDist, dbgHit.distance);
      }
    } else {
      s.lobby.menuPanel.clearHover();
      s.debugPanel.panel.clearHover();
    }

    // 2. Route 3D interactables (Move/Rotate handles in Adjust Mode)
    this.router.update(input, closestUiDist);
    if (!this.active) return;

    // Optional controller right-thumbstick fine-tune in Adjust Mode
    if (this.mode === "adjust") {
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

    // 3. Animate Brass Lift Seal, check the brake interlock,
    //    and update armed state & plaque smoothly when stepping onto/off the Seal.
    const { onElevatorTile } = s.lobby.update(
      dt,
      input.headPos,
      this.mode === "ready"
    );
    if (!this.active) return;

    if (onElevatorTile !== this.lastOnElevatorTile) {
      this.lastOnElevatorTile = onElevatorTile;
      if (onElevatorTile && this.mode === "ready" && director.capabilities.dominantSccSize > 0) {
        s.sound.playHandleSnap();
        runtime.pulseRightHaptic(0.18, 22);
      }
      s.lobby.refreshPlaque(
        director,
        this.mode,
        onElevatorTile,
        this.makeLobbyCallbacks(),
        this.statusNotice
      );
      if (s.debug.debugMode) this.refreshDebugDrawer();
    }

    const brake = s.lobby.pedestal;
    const pulseSide = (side: "left" | "right", strength: number, ms: number) => {
      if (side === "left") runtime.pulseLeftHaptic(strength, ms);
      else runtime.pulseRightHaptic(strength, ms);
    };
    if (this.mode === "ready" && brake.root.visible && brake.update(dt, input, s.carry.owner, closestUiDist, {
      onGrab: (side) => {
        s.sound.playGrabPop(true);
        s.sound.playImpact("glove", "wood", 0.35, { pos: brake.grip() });
        pulseSide(side, 0.25, 18);
      },
      onTick: (side) => {
        s.sound.playImpact("iron", "wood", 0.32, { pos: brake.grip() });
        pulseSide(side, 0.2, 14);
      },
      onLocked: (side) => {
        s.sound.playImpact("iron", "wood", 0.45, { pos: brake.grip() });
        pulseSide(side, 0.38, 28);
      },
    })) {
      s.sound.playPedestalPress();
      pulseSide(brake.driver === "left" ? "left" : "right", 0.65, 45);
      s.beginDescent(!!director.lab);
      return;
    }

    // 4. Emulator-only bottom control bar (auto-hidden during real WebXR sessions)
    if (runtime.isEmulator) {
      s.desktopHud.setCrosshairVisible(false);
      if (this.mode === "adjust") {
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
            ? "V to take lantern, then hold click on wooden brake to descend"
            : "Walk onto the brass ring with WASD · Right-drag to look"
        );
      }
    }
  }

  exit(): void {
    this.lab = false;
    this.active = false;
    this.router.cancelDrag();
    this.services.lobby.menuPanel.clearHover();
    this.services.debugPanel.setVisible(false);
  }

  private makeLobbyCallbacks(): LobbyCallbacks {
    const s = this.services;
    return {
      onEnterAdjustMode: () => {
        s.sound.playUiClick();
        this.mode = "adjust";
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
