import { LabTools } from "../development/labTools.js";
import { LanternCarry } from "../world/lanternCarry.js";
import * as THREE from "three";
import { DEPTH_TIER_LABELS, nextDepthTierOverride, saveDebugConfig } from "../core/debugConfig.js";
import type { GamePhaseController, GameServices } from "../core/phaseController.js";
import { gridToWorld, type FrameInput } from "../core/types.js";
import { slideDesktopPosition } from "../world/progressionGuard.js";
import type { PauseMenuCallbacks } from "./pauseMenu.js";

/**
 * Unified VR-First Dungeon Exploration Phase Controller:
 * - Drives `ProgressionGuard` & `TileReconciler` identically across real WebXR and Desktop Emulator
 * - NEVER teleports the player in VR; `Steer Final` steers the frontier <= 5 real steps ahead
 * - Docks the isolated `DebugPanel` Dev Drawer beside `PauseMenu` when `debugMode === true`,
 *   exposing warp shortcuts ONLY when `runtime.supportsEmulatorTesting()` is true
 */
export class DungeonController implements GamePhaseController {
  readonly phase = "dungeon" as const;

  private readonly services: GameServices;
  private readonly carry: LanternCarry;
  private readonly lab: LabTools;
  private debugNote = "";
  private active = false;

  constructor(services: GameServices) {
    this.services = services;
    this.lab = new LabTools(services);
    this.carry = new LanternCarry(services.lantern, services.physics);
    services.lantern.setHapticCallback(strength => {
      if (this.carry.owner) this.pulse(this.carry.owner, strength);
    });
  }

  private pulse(side: "left" | "right", strength: number) {
    const runtime = this.services.getRuntime();
    if (side === "left") runtime.pulseLeftHaptic(strength, 26);
    else runtime.pulseRightHaptic(strength, 26);
  }

  driveLantern(dt: number, input: FrameInput) {
    const s = this.services;
    const before = this.carry.hanging;
    this.carry.update(dt, input, side => s.worldProps.busy(side), (side,value) => this.pulse(side,value),
      s.worldProps.hooks());
    if (before !== this.carry.hanging) s.sound.playChainClank(.48);
  }

  enter(): void {
    const s = this.services;
    const director = s.getDirector();
    const node = director.session.getNodes()[s.guard.getActiveNodeId()]!;
    this.carry.reset(gridToWorld(node.tile,director.transform));
    s.quality.apply(s.lantern.light);
    s.renderer.shadowMap.enabled = s.lantern.light.castShadow;
    s.meter.reset();
    this.active = true;
    this.debugNote = "";
    s.reconciler.root.visible = true;
    s.worldProps.root.visible = true;
    this.syncDungeonWorld(director, s.guard.getActiveNodeId());
    s.lobby.root.visible = false;
    s.lighting.applyDungeonMode(
      director.transform.tileSize,
      s.pauseMenu.isOpen() && s.debug.debugMode && s.debug.inspectorLight
    );
    s.sound.setDungeonAmbience(0.065);
    s.debugPanel.setVisible(false);
  }

  isPauseOpen(): boolean {
    return this.services.pauseMenu.isOpen();
  }

  togglePause(force?: boolean, debugNote = ""): void {
    const s = this.services;
    const runtime = s.getRuntime();
    const nextOpen = force !== undefined ? force : !s.pauseMenu.isOpen();
    if (!nextOpen) s.meter.reset();
    if (debugNote) this.debugNote = debugNote;

    s.pauseMenu.setOpen(nextOpen, runtime.getHeadPose(), s.getDirector(), this.makePauseCallbacks());
    // Desktop look freezes when the pointer unlocks. Keep the menu in view
    // even if the player was looking directly down at a pickup.
    if (nextOpen && runtime.isEmulator) {
      const panel = s.pauseMenu.panel.mesh;
      s.camera.getWorldQuaternion(panel.quaternion);
      panel.position.set(0, 0, -.66).applyQuaternion(panel.quaternion).add(runtime.getHeadPose().pos);
    }
    this.refreshDebugDrawer();
    s.lighting.applyDungeonMode(s.getDirector().transform.tileSize, this.lab.lighting || (nextOpen && s.debug.debugMode && s.debug.inspectorLight));
    runtime.emulatorSetUiOverlayOpen?.(nextOpen);
  }

  refreshDebugDrawer(): void {
    const s = this.services;
    const runtime = s.getRuntime();
    const showDebug = s.debug.debugMode && s.pauseMenu.isOpen();
    s.debugPanel.setVisible(showDebug);
    if (!showDebug) return;

    const emulatorSupported = runtime.supportsEmulatorTesting() && !s.getDirector().lab;
    s.debugPanel.dockBeside(s.pauseMenu.panel.mesh, 0.64);
    s.debugPanel.refreshDungeon(
      s.getDirector(),
      s.guard.getActiveNodeId(),
      s.debug,
      emulatorSupported,
      {
        onCycleTier: () => {
          s.sound.playUiClick();
          s.debug.tierOverride = nextDepthTierOverride(s.debug.tierOverride);
          saveDebugConfig(s.debug);
          s.reconciler.sync(s.getDirector(), s.guard.getActiveNodeId(), s.getDecoOverrides());
          this.debugNote = `Wear: ${DEPTH_TIER_LABELS[s.debug.tierOverride]}`;
          this.refreshDebugDrawer();
        },
        onToggleShowcase: () => {
          s.sound.playUiClick();
          s.debug.showcaseKits = !s.debug.showcaseKits;
          saveDebugConfig(s.debug);
          s.reconciler.sync(s.getDirector(), s.guard.getActiveNodeId(), s.getDecoOverrides());
          this.debugNote = `Showcase ${s.debug.showcaseKits ? "ON" : "OFF"}`;
          this.refreshDebugDrawer();
        },
        onToggleInspectorLight: () => {
          s.sound.playUiClick();
          s.debug.inspectorLight = !s.debug.inspectorLight;
          saveDebugConfig(s.debug);
          s.lighting.applyDungeonMode(
            s.getDirector().transform.tileSize,
            s.pauseMenu.isOpen() && s.debug.debugMode && s.debug.inspectorLight
          );
          this.refreshDebugDrawer();
        },
        onSteerFinal: () => {
          if (s.getDirector().lab) return;
          s.sound.playUiClick();
          const res = s.getDirector().steerToFinalRoom();
          if (res) {
            // VR-safe: link Final Chamber ahead on the frontier so the player walks there physically!
            s.reconciler.sync(s.getDirector(), s.guard.getActiveNodeId(), s.getDecoOverrides());
            this.debugNote = `Final Chamber linked ${res.stepsTaken} step(s) ahead.`;
          } else {
            this.debugNote = "Final chamber already linked or unsupported.";
          }
          this.refreshDebugDrawer();
        },
        onCloseDebug: () => {
          s.toggleDebugMode();
        },
        onEmulatorJumpSteps: emulatorSupported
          ? (delta) => {
              s.sound.playUiClick();
              const target = s.getDirector().findForwardStepNode(s.guard.getActiveNodeId(), delta);
              this.emulatorWarpToNode(target);
              this.togglePause(false);
            }
          : undefined,
        onEmulatorJumpNextRoom: emulatorSupported
          ? () => {
              s.sound.playUiClick();
              const target = s.getDirector().findNextRoomNode(s.guard.getActiveNodeId());
              if (target !== null) {
                this.emulatorWarpToNode(target);
                this.togglePause(false);
              } else {
                this.debugNote = "No extra rigid room supported on this grid.";
                this.refreshDebugDrawer();
              }
            }
          : undefined,
        onEmulatorJumpNearestSpur: emulatorSupported
          ? () => {
              s.sound.playUiClick();
              const target = s.getDirector().findNearestSpurNode(s.guard.getActiveNodeId());
              if (target !== null) {
                this.emulatorWarpToNode(target);
                this.togglePause(false);
              } else {
                this.debugNote = "No dead-end spur generated yet.";
                this.refreshDebugDrawer();
              }
            }
          : undefined,
        onEmulatorReplayElevator: emulatorSupported
          ? () => {
              s.sound.playUiClick();
              const dir = s.getDirector();
              const elevPos = gridToWorld(dir.startTile, dir.transform, 0);
              runtime.emulatorWarpTo?.(elevPos.x, elevPos.z);
              this.togglePause(false);
              s.beginDescent(false);
            }
          : undefined,
      },
      this.debugNote
    );
  }

  /** Called when Debug Mode toggles on/off while inside the dungeon. */
  onDebugModeChanged(): void {
    const s = this.services;
    const director = s.getDirector();
    s.lighting.applyDungeonMode(
      director.transform.tileSize,
      s.pauseMenu.isOpen() && s.debug.debugMode && s.debug.inspectorLight
    );
    this.syncDungeonWorld(director, s.guard.getActiveNodeId());
    if (!s.debug.debugMode) {
      s.minimap.setVisible(false);
    }
    this.refreshDebugDrawer();
  }

  toggleInspectorLightShortcut(): void {
    const s = this.services;
    if (!s.debug.debugMode || !s.pauseMenu.isOpen()) return;
    s.debug.inspectorLight = !s.debug.inspectorLight;
    saveDebugConfig(s.debug);
    s.lighting.applyDungeonMode(s.getDirector().transform.tileSize, s.debug.inspectorLight);
    if (s.pauseMenu.isOpen()) this.refreshDebugDrawer();
  }

  slideEmulator(fromX: number, fromZ: number, toX: number, toZ: number): { x: number; z: number } {
    const s = this.services;
    return slideDesktopPosition(s.getDirector(), s.guard.getActiveNodeId(), fromX, fromZ, toX, toZ);
  }

  update(dt: number, input: FrameInput): void {
    if (!this.active) return;
    const s = this.services;
    const runtime = s.getRuntime();
    const director = s.getDirector();
    const pauseOpen = s.pauseMenu.isOpen();
    if (director.lab && !pauseOpen) this.lab.sample(input);

    if (pauseOpen) {
      s.pauseMenu.panel.handleRay(input.uiRaycaster, input.uiTriggerPressed);
      if (!this.active) return;
      if (s.debug.debugMode && s.debugPanel.panel.mesh.visible) {
        s.debugPanel.panel.handleRay(input.uiRaycaster, input.uiTriggerPressed);
        if (!this.active) return;
      }
    }

    const lanternPos = s.lantern.getWorldPosition();
    const res = s.guard.update(
      director,
      input.headPos,
      lanternPos,
      dt,
      this.carry.owner === "left" ? input.leftHandPos : this.carry.owner === "right" ? input.rightHandPos : null,
      !!this.carry.owner && !pauseOpen
    );
    if (res.activeNodeChanged) {
      this.syncDungeonWorld(director, res.activeNodeId);
    }

    s.worldProps.update(
      dt,
      input,
      lanternPos,
      director,
      {
        pulseLeftHaptic: (str, ms) => runtime.pulseLeftHaptic(str, ms),
        pulseRightHaptic: (str, ms) => runtime.pulseRightHaptic(str, ms),
      },
      pauseOpen,
      res.activeNodeId,
      s.reconciler.mechanisms,
      runtime.getHeadPose().forwardXZ,
      this.carry.reserved, this.carry.owner ? s.lantern.getGripPosition() : undefined
    );

    if (runtime.isEmulator) {
      if (s.debug.debugMode) {
        s.minimap.render(director, res.activeNodeId, res.lanternOffPath, res.headOutOfBounds);
      }
      s.desktopHud.setCrosshairVisible(Boolean(runtime.emulatorIsPointerLocked?.()) && !pauseOpen);

      const warn = res.headOutOfBounds
        ? "Step back into the corridor"
        : res.lanternOffPath
          ? "Return lantern to the glowing seal"
          : "";
      const coins = s.worldProps.getTotalCoins();
      const heldTag = s.worldProps.getHeldPropId() ? " · LMB Throw" : "";

      if (s.debug.debugMode) {
        const dbgTag = `${DEPTH_TIER_LABELS[s.debug.tierOverride]}${pauseOpen && s.debug.inspectorLight ? " [LIGHT]" : ""}`;
        s.desktopHud.setText(
          `EMULATOR DEV · Node #${res.activeNodeId} · Coins ${coins} · Visited ${director.getVisitedCount()} · ${dbgTag} · RMB/F Grab & Force-Pull${heldTag} · M menu${warn ? ` · ${warn}` : ""}`,
          true
        );
      } else {
        s.desktopHud.setText(
          warn ||
            (pauseOpen
              ? "Paused · Press M or Resume"
              : `Coins: ${coins} · WASD Move · RMB/F Grip · LMB Tap${heldTag} · M Menu`)
        );
      }
    }
  }

  exit(): void {
    this.active = false;
    const s = this.services;
    const runtime = s.getRuntime();
    const dir = s.getDirector();
    this.carry.reset();
    this.lab.clear();
    s.guard.reset(dir.startNodeId, dir.transform.tileSize);
    s.quality.apply(s.lantern.light, false);
    s.renderer.shadowMap.enabled = false;
    s.worldProps.clear(true);
    s.worldProps.root.visible = false;
    s.pauseMenu.setOpen(false, runtime.getHeadPose(), dir, this.makePauseCallbacks());
    s.debugPanel.setVisible(false);
    s.minimap.setVisible(false);
  }

  /** Strictly Emulator-only warp helper (guarded by `runtime.emulatorWarpTo` — no-op in real VR). */
  private emulatorWarpToNode(targetNodeId: number): void {
    const s = this.services;
    const runtime = s.getRuntime();
    if (!runtime.emulatorWarpTo) return;

    const director = s.getDirector();
    const nodes = director.session.getNodes();
    const node = nodes[targetNodeId];
    if (!node) return;
    const pos = gridToWorld(node.tile, director.transform, 0);
    s.guard.reset(targetNodeId, director.transform.tileSize);
    this.syncDungeonWorld(director, targetNodeId);

    const firstNbrId = director.session.getNeighbors(targetNodeId)[0];
    if (firstNbrId !== undefined && nodes[firstNbrId]) {
      const nbrPos = gridToWorld(nodes[firstNbrId]!.tile, director.transform, 0);
      runtime.emulatorWarpTo(pos.x, pos.z, nbrPos.x, nbrPos.z);
    } else {
      runtime.emulatorWarpTo(pos.x, pos.z);
    }
    s.lantern.teleport(new THREE.Vector3(pos.x, 1.18, pos.z));
    s.mats.setLanternFogPosition(s.lantern.getWorldPosition());
  }

  /** Sync static tile visuals/colliders first (with planned WallSlots), then bind dynamic props to live WallMountAnchors. */
  private syncDungeonWorld(director: ReturnType<GameServices["getDirector"]>, activeNodeId: number): void {
    const s = this.services;
    const nodes = director.session.getNodes();
    s.reconciler.sync(director, activeNodeId, s.getDecoOverrides(), (nid) => {
      const visCell = director
        .getVisibleWorld(activeNodeId)
        .cells.find((c) => c.virtualNodeId === nid);
      const node = nodes[nid];
      if (!visCell || !node) return undefined;
      return s.worldProps.planner.getTilePlan(director, nid, node.kind, visCell.walls).wallSlots;
    });
    s.worldProps.sync(director, activeNodeId, (nid) => s.reconciler.getTileMountAnchors(nid));
  }

  private makePauseCallbacks(): PauseMenuCallbacks {
    const s = this.services;
    return {
      quality: s.quality,
      stats: s.meter.text,
      onQuality: key => {
        s.sound.playUiClick();
        s.quality.cycle(key);
        if (key === "shadow" || key === "strength") {
          s.quality.apply(s.lantern.light);
          s.renderer.shadowMap.enabled = s.lantern.light.castShadow;
        } else {
          this.syncDungeonWorld(s.getDirector(), s.guard.getActiveNodeId());
        }
        s.meter.reset();
        s.pauseMenu.refresh(s.getDirector(), this.makePauseCallbacks());
      },
      pullStats: s.worldProps.pullStats,
      feel: s.worldProps.feel,
      onTune: key => {
        const choices = key === "speed" ? [.7, 1, 1.4] : [0, .5, 1, 1.4];
        const feel = s.worldProps.feel;
        feel[key] = choices[(choices.indexOf(feel[key]) + 1) % choices.length]!;
        if (key === "haptics" && feel.haptics) s.getRuntime().pulseRightHaptic(.4 * feel.haptics, 28);
        s.pauseMenu.refresh(s.getDirector(), this.makePauseCallbacks());
      },
      onRecover: () => {
        const dir = s.getDirector();
        const node = dir.session.getNodes()[s.guard.getActiveNodeId()]!;
        this.carry.recover(gridToWorld(node.tile, dir.transform));
        this.togglePause(false);
      },
      lab: s.getDirector().lab ? {
        status: this.lab.status,
        rows: this.lab.rows(
          () => s.pauseMenu.refresh(s.getDirector(),this.makePauseCallbacks()),
          () => this.togglePause(false),
          () => {
            const director = s.getDirector();
            const progress = new Map(director.wallProgress);
            s.worldProps.clear();
            director.resetLab();
            for (const [key,value] of progress) director.wallProgress.set(key,value);
            this.syncDungeonWorld(director,s.guard.getActiveNodeId());
            this.togglePause(false);
          }),
      } : undefined,
      onResetLab: () => {
        const director = s.getDirector();
        if (!director.lab) return;
        s.worldProps.clear();
        s.reconciler.clear();
        director.resetLab();
        this.syncDungeonWorld(director, s.guard.getActiveNodeId());
        this.togglePause(false);
      },
      onResume: () => {
        s.sound.playUiClick();
        this.togglePause(false);
      },
      onReturnLobby: () => {
        s.sound.playUiClick();
        s.getRuntime().emulatorSetUiOverlayOpen?.(true);
        s.enterLobby();
      },
      onVersionStampTripleTap: () => {
        s.toggleDebugMode();
      },
    };
  }
}
