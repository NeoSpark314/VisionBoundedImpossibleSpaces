import { liftLayout } from "./liftLayout.js";
import { saveDebugConfig } from "../core/debugConfig.js";
import type { GamePhaseController, GameServices } from "../core/phaseController.js";
import { gridToWorld, type DungeonMode, type FrameInput } from "../core/types.js";
import { PointerInteractionRouter } from "../input/interactionRouter.js";
import { DungeonDirector } from "../world/dungeonDirector.js";
import type { LobbyCallbacks, LobbyMode } from "./lobbyScene.js";

/**
 * Unified VR-First Lobby Phase Controller:
 * - Runs the EXACT same gameplay path for real WebXR headsets and Desktop VR Emulator
 * - NEVER teleports or moves the player's physical rig
 * - Always opens in serene **Ready Mode**; descending is an intentional physical action
 *   with either hand on the lift brake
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
  private compileLift = false;
  private statusNotice = "";
  private requestedMode: DungeonMode = "dungeon";
  private debugNotice = "";
  private thumbstickDirty = false;
  private thumbstickIdleTimer = 0;


  constructor(services: GameServices) {
    this.services = services;
    const params = new URLSearchParams(location.search);
    const modeParam = params.get("mode");
    if (modeParam === "course" || params.get("course") === "1") this.requestedMode = "course";
    else if (modeParam === "works") this.requestedMode = "works";
    else if (modeParam === "lab" || params.get("lab") === "1") this.requestedMode = "lab";
    else this.requestedMode = "dungeon";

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
      onCeilingPreview: (ceilingH) => {
        const minSafeY = this.services.getRuntime().getHeadPose().pos.y + 0.14;
        const clamped = this.services.playSpace.setCeilingHeight(ceilingH, minSafeY);
        const dir = this.services.getDirector();
        // Refresh the floating Adjust plaque live so the numeric readout updates smoothly as your hand moves
        const liveDir = {
          ...dir,
          transform: { ...dir.transform, ceilingHeight: clamped },
          capabilities: dir.capabilities,
          mode: dir.mode,
        } as unknown as DungeonDirector;
        this.services.lobby.refreshPlaque(
          liveDir,
          this.mode,
          this.lastOnElevatorTile,
          this.makeLobbyCallbacks(),
          this.statusNotice
        );
      },
      onCeilingCommit: (ceilingH) => {
        const minSafeY = this.services.getRuntime().getHeadPose().pos.y + 0.14;
        this.services.sound.playHandleSnap();
        this.services.playSpace.setCeilingHeight(ceilingH, minSafeY);
        this.rebuild("", true);
      },
    });
  }

  get isActive(): boolean { return this.active; }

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
    let director = new DungeonDirector(
      fit,
      this.requestedMode === "dungeon" ? s.getWorldSeed() : 42,
      this.requestedMode
    );

    if (
      fit.source === "xr_boundary" &&
      director.capabilities.dominantSccSize === 0 &&
      !s.playSpace.getState().isManual
    ) {
      fit = s.playSpace.fallbackToPlayableManualGrid(5, 5);
      director = new DungeonDirector(
        fit,
        this.requestedMode === "dungeon" ? s.getWorldSeed() : 42,
        this.requestedMode
      );
      this.statusNotice = "Default area · Check the fit in your room";
    }

    if (this.requestedMode !== "dungeon" && !director.fixture) {
      this.statusNotice =
        this.requestedMode !== "lab"
          ? `${this.requestedMode === "works" ? "Machine walk" : "Test course"} needs a clear 4×4 area. Dungeon selected.`
          : "Lab needs a clear 4×4 or 5×3 area. Dungeon selected.";
      this.requestedMode = "dungeon";
    }
    s.setDirector(director);
    s.lantern.setTileSize(fit.tileSize);
    runtime.setTileSize(fit.tileSize);
    s.reconciler.clear();
    s.elevator.stop();
    s.elevator.holdSkylight();
    s.guard.reset(director.startNodeId, fit.tileSize);
    s.lobby.root.visible = true;
    s.lobby.menuPanel.mesh.visible = true;
    s.pauseMenu.close();

    const isAr = runtime.isPassthrough();
    s.lighting.applyLobbyMode(isAr);
    s.sound.setDungeonAmbience(0);

    const headPose = runtime.getHeadPose();
    const elevPos = gridToWorld(director.startTile, director.transform, 0);
    this.lastOnElevatorTile =
      Math.hypot(headPose.pos.x - elevPos.x, headPose.pos.z - elevPos.z) < fit.tileSize * 0.44;

    s.lobby.rebuild(
      director,
      s.mats,
      s.elevator,
      isAr,
      this.mode,
      this.lastOnElevatorTile,
      this.makeLobbyCallbacks(),
      this.statusNotice,
      preserveMenuTransform
    );

    this.compileLift = this.mode === "ready" && director.capabilities.dominantSccSize > 0;
    s.carry.reset();
    s.lantern.group.visible = false;
    s.lantern.teleport(elevPos.clone().setY(-2));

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

    s.debugPanel.dockBeside(s.lobby.menuPanel);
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
        onEnterMode: (targetMode) => {
          s.sound.playUiClick();
          this.requestedMode = targetMode;
          this.rebuild("", true);
          const dir = s.getDirector();
          this.requestedMode = "dungeon";
          if (!dir.fixture) return;
          const pos = gridToWorld(dir.startTile, dir.transform);
          if (!dir.lab) {
            const nextNbr = dir.session.getNeighbors(dir.startNodeId)[0];
            const nextPos = nextNbr !== undefined
              ? gridToWorld(dir.session.getNodes()[nextNbr]!.tile, dir.transform)
              : null;
            if (nextPos) runtime.emulatorWarpTo?.(pos.x, pos.z, nextPos.x, nextPos.z);
            else runtime.emulatorWarpTo?.(pos.x, pos.z);
          } else {
            const yaw = dir.transform.rotationYaw ?? 0;
            runtime.emulatorWarpTo?.(pos.x, pos.z, pos.x - Math.sin(yaw), pos.z - Math.cos(yaw));
          }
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
        onEmulatorWarpToLift: emulatorSupported
          ? () => {
              s.sound.playUiClick();
              const dir = s.getDirector();
              const elevPos = gridToWorld(dir.startTile, dir.transform, 0);
              const deck = liftLayout(dir);
              const eye = elevPos.lerp(deck.center, .36);
              const handle = s.lobby.pedestal.grip();
              // Stand slightly inboard and frame the tablet alongside the handle.
              const target = s.lobby.piers.visible ? handle.clone().lerp(s.lobby.tabletPosition(), .42) : handle;
              const pitch = Math.atan2(handle.y - runtime.getHeadPose().pos.y,
                Math.hypot(target.x - eye.x, target.z - eye.z));
              runtime.emulatorWarpTo?.(eye.x, eye.z, target.x, target.z, pitch - .1);
            }
          : undefined,
        onEmulatorCycleRoom: emulatorSupported
          ? () => {
              s.sound.playUiClick();
              const preset = runtime.emulatorCycleRoomPreset?.();
              const nextPoly = runtime.readBoundaryPolygon();
              void s.playSpace.initializeFromBoundary(nextPoly).then(() => {
                this.debugNotice = preset ? `Room ${preset.id}` : "";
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

  /** Keep preparing the dungeon while the visitor looks at the title. */
  warmup(): boolean {
    const s = this.services;
    if (!s.mats.getWarmupStatus().ready) {
      s.mats.stepFloorWarmup(1);
      return false;
    }
    if (this.compileLift) {
      this.compileLift = false;
      s.elevator.precompile(s.renderer, s.camera, s.scene, s.lobby.piers);
    }
    return true;
  }

  update(dt: number, input: FrameInput): void {
    if (!this.active) return;
    const s = this.services;
    const runtime = s.getRuntime();
    const director = s.getDirector();
    this.warmup();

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

    // 2. Route 3D interactables (Move/Rotate/Ceiling handles in Adjust Mode) + overhead hand touch
    this.router.update(input, closestUiDist);
    if (!this.active) return;

    if (this.mode === "adjust") {
      s.lobby.handles.updateOverheadTouch(input);
      if (!this.active) return;
      if (!this.router.isDragging() && (input.stickX !== 0 || input.stickY !== 0)) {
        const st = s.playSpace.getState();
        const pose = runtime.getHeadPose();
        const nextYaw = st.rotationYaw - input.stickX * 0.9 * dt;
        const nudgeDist = -input.stickY * 0.55 * dt;
        const nextX = st.originOffsetX + pose.forwardXZ.x * nudgeDist;
        const nextZ = st.originOffsetZ + pose.forwardXZ.z * nudgeDist;
        s.playSpace.setPose(nextX, nextZ, nextYaw);
        s.lobby.updateLivePose(nextX, nextZ, nextYaw);
        s.lobby.handles.syncLayout(st.width, st.height, st.tileSize, nextX, nextZ, nextYaw, st.ceilingHeight);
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

    // 3. Check the brake interlock,
    //    and update armed state & plaque smoothly when stepping onto/off the lift.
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
    const waiting = brake.awaitingRelease;
    const pulseSide = (side: "left" | "right", strength: number, ms: number) => {
      if (side === "left") runtime.pulseLeftHaptic(strength, ms);
      else runtime.pulseRightHaptic(strength, ms);
    };
    if (this.mode === "ready" && brake.root.visible && brake.update(dt, input, closestUiDist, {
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
      s.lobby.refreshPlaque(director,this.mode,true,this.makeLobbyCallbacks(),"Release the handle to descend.");
    } else if (waiting && !brake.driver && this.mode === "ready") {
      if (!brake.released || !onElevatorTile) {
        this.rebuild("", true);
        return;
      }
      s.beginDescent(!!director.fixture);
      return;
    }

    // 4. Emulator-only bottom control bar (auto-hidden during real WebXR sessions)
    if (runtime.isEmulator) {
      s.desktopHud.setCrosshairVisible(false);
      if (this.mode === "adjust") {
        s.desktopHud.setText(
          "Drag center to move · Drag front handle to rotate · Right-drag to look"
        );
      } else if (s.debug.debugMode) {
        s.desktopHud.setText("WASD to move · Right-drag to look · F2 to hide tools", true);
      } else {
        s.desktopHud.setText(
          onElevatorTile
            ? brake.awaitingRelease ? "Release to descend" : "Hold click on the wooden handle, then release"
            : "Walk onto the lift with WASD · Right-drag to look"
        );
      }
    }
  }

  exit(): void {
    this.requestedMode = "dungeon";
    this.active = false;
    this.router.cancelDrag();
    this.services.lobby.menuPanel.clearHover();
    this.services.debugPanel.setVisible(false);
  }

  private makeLobbyCallbacks(): LobbyCallbacks {
    const s = this.services, switchView = s.getViewSwitch();
    return {
      passthrough: s.getRuntime().isPassthrough(),
      onSwitchView: switchView && (() => {
        s.sound.playUiClick();
        switchView();
      }),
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
      onAdjustCeilingHeight: (delta) => {
        s.sound.playHandleSnap();
        const minSafeY = s.getRuntime().getHeadPose().pos.y + 0.14;
        s.playSpace.adjustCeilingHeight(delta, minSafeY);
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
