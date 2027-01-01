import { saveTextures } from "../core/texturePreference.js";
import { LabTools } from "../development/labTools.js";
import { GeometryUpload } from "../graphics/geometryWarmup.js";
import type { LanternCarry } from "../world/lanternCarry.js";
import * as THREE from "three";
import { saveDebugConfig } from "../core/debugConfig.js";
import type { GamePhaseController, GameServices } from "../core/phaseController.js";
import { gridToWorld, type FrameInput } from "../core/types.js";
import { EXPEDITION_FLOORS } from "../world/dungeonDirector.js";
import { slideDesktopPosition } from "../world/progressionGuard.js";
import { prepareRide } from "./descentController.js";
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
  private readonly uploads: GeometryUpload;
  private debugNote = "";
  private active = false;
  private readonly balconyOpenState = new Map<string, { visitedBalcony: boolean; openZ: number; openAbsX: number }>();

  constructor(services: GameServices) {
    this.services = services;
    this.lab = new LabTools(services);
    this.uploads = new GeometryUpload(services.renderer);
    this.carry = services.carry;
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
    if (s.getDirector().fixture || this.lab.isRecording) this.lab.sampleInput(dt, input);
    const before = this.carry.hanging;
    this.carry.update(dt, input, side => s.worldProps.busy(side), (side,value) => this.pulse(side,value),
      s.worldProps.hooks());
    if (before !== this.carry.hanging) {
      s.sound.playChainClank(.55, 0, false, "hook", s.lantern.getGripPosition());
      this.lab.noteLanternHook(this.carry.hanging);
    }
  }

  addBookmark(): void {
    if (!this.active || this.isPauseOpen()) return;
    this.lab.bookmark();
  }

  private completed = false;

  enter(): void {
    const s = this.services;
    const director = s.getDirector();
    this.completed = false;
    this.balconyOpenState.clear();
    // It keeps turning through the floors of one expedition.
    if (director.depth <= 1) s.vista.wheel.reset();
    if (!director.fixture) director.onTreasure = kind => s.lobby.totals.add(kind);
    s.quality.apply(s.lantern.light);
    s.renderer.shadowMap.enabled = s.lantern.light.castShadow;
    s.meter.reset();
    this.active = true;
    this.debugNote = "";
    s.reconciler.root.visible = true;
    s.worldProps.root.visible = true;
    this.syncDungeonWorld(director, s.guard.getActiveNodeId());
    this.syncLanternFog(director, s.guard.getActiveNodeId(), s.lantern.getWorldPosition());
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
      panel.position.set(0, 0, -s.pauseMenu.distance).applyQuaternion(panel.quaternion).add(runtime.getHeadPose().pos);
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

    const emulatorSupported = runtime.supportsEmulatorTesting() && !s.getDirector().fixture;
    s.debugPanel.dockBeside(s.pauseMenu.panel);
    s.debugPanel.refreshDungeon(
      s.getDirector(),
      s.guard.getActiveNodeId(),
      s.debug,
      emulatorSupported,
      {
        onToggleShowcase: () => {
          s.sound.playUiClick();
          s.debug.showcaseKits = !s.debug.showcaseKits;
          saveDebugConfig(s.debug);
          this.syncDungeonWorld(s.getDirector(), s.guard.getActiveNodeId());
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
          if (s.getDirector().fixture) return;
          s.sound.playUiClick();
          const res = s.getDirector().steerToFinalRoom();
          if (res) {
            // VR-safe: link Final Chamber ahead on the frontier so the player walks there physically!
            this.syncDungeonWorld(s.getDirector(), s.guard.getActiveNodeId());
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
        onEmulatorJumpDepthLift: emulatorSupported
          ? () => {
              s.sound.playUiClick();
              const dir = s.getDirector();
              if (!dir.getDepthLiftFootprint()) dir.steerToFinalRoom();
              const brake = dir.getDepthLiftBrakePlacement();
              if (brake) {
                this.emulatorWarpToNode(brake.nodeId, brake.cardinal);
                this.togglePause(false);
              } else {
                this.debugNote = "Depth lift unavailable on this grid.";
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
      this.debugNote || s.meter.text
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
    this.syncLanternFog(director, s.guard.getActiveNodeId(), s.lantern.getWorldPosition());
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
      !!this.carry.owner,
      s.reconciler.alcoves,
      !pauseOpen
    );
    if (res.activeNodeChanged) {
      if (!director.fixture && !this.completed && director.isReturnLift(res.activeNodeId)) {
        this.completed = true;
        s.lobby.totals.add("dungeons");
        s.sound.playCoinPling(4);
      }
      this.syncDungeonWorld(director, res.activeNodeId);
      s.reconciler.queueNearby(director,res.activeNodeId,s.getDecoOverrides(),12);
    } else if (!pauseOpen) {
      if (!s.reconciler.stream(geometry => this.uploads.draw(geometry))) prepareRide(s, director);
    }
    this.syncLanternFog(director, res.activeNodeId, lanternPos);
    this.syncBalconyDoors(director, res.activeNodeId, input.headPos, lanternPos);
    if (!s.vista.wheel.running && s.reconciler.mechanisms.some(part => (part.wakesWheel || (part.lift && part.opens)) && director.mechanismProgress.get(part.key) === 1)) {
      s.vista.wheel.release();
      s.sound.playGreatWheel();
    }
    s.vista.update(
      dt,
      s.reconciler.vistaPortals,
      s.mats.lanternXZUniform.value,
      director.transform.tileSize,
      director.mechanismProgress
    );
    s.sound.setVistaProximity(s.vista.proximity, s.vista.audioPosition);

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

    if (!pauseOpen) {
      this.lab.sampleTelemetry(res);
      // Launch seamless Mid-Dungeon Open-Air Vista Lift when the Depth Lift brake latches while standing on the deck
      if (director.isDepthLift(res.activeNodeId)) {
        const brake = director.getDepthLiftBrakePlacement();
        const key = brake ? `depth_lift:${brake.nodeId}` : "";
        if (key && (director.mechanismProgress.get(key) ?? 0) >= 0.99) {
          director.mechanismProgress.delete(key);
          s.beginDepthDescent();
          return;
        }
      }
    }

    if (runtime.isEmulator) {
      if (s.debug.debugMode) {
        s.minimap.render(director, res.activeNodeId, res.lanternOffPath, res.headOutOfBounds);
      }
      s.desktopHud.setCrosshairVisible(Boolean(runtime.emulatorIsPointerLocked?.()) && !pauseOpen);

      const warn = res.headOutOfBounds
        ? "Step back into the corridor"
        : res.lanternOffPath
          ? "Return lantern to the glowing seal"
          : res.returnMarkerActive
            ? "Follow the golden seal to the lantern"
            : "";
      const coins = s.worldProps.getTotalCoins();
      const lampHint = !this.carry.reserved && director.isLanding(res.activeNodeId)
        ? "V Pick up lantern · "
        : director.isReturnLift(res.activeNodeId)
          ? "Final Vault · Pull iron brake to return to surface · "
          : director.isDepthLift(res.activeNodeId)
            ? "Pull iron brake to descend · "
            : "";
      const heldTag = s.worldProps.getHeldPropId() ? " · LMB Throw" : "";
      const floorTag = director.fixture
        ? ""
        : `Floor ${director.depth}/${EXPEDITION_FLOORS} · `;

      if (pauseOpen) {
        s.desktopHud.setText("M to resume");
      } else if (s.debug.debugMode || this.lab.isRecording) {
        const recTag = this.lab.isRecording ? ` · ${this.lab.recordingStatus}` : "";
        s.desktopHud.setText(
          `${floorTag}Node ${res.activeNodeId} · Coins ${coins} · Visited ${director.getVisitedCount()}${recTag} · ${lampHint}RMB/F Grab${heldTag} · M menu${warn ? ` · ${warn}` : ""}`,
          true
        );
      } else {
        s.desktopHud.setText(
          warn || `${floorTag}${lampHint}Coins ${coins} · WASD move · RMB/F grip · LMB tap${heldTag} · M menu`
        );
      }
    }
  }

  /** Hand off seamlessly to the Mid-Dungeon Open-Air Vista Lift while preserving the live held lantern and walls. */
  suspendForLift(): void {
    this.active = false;
    const s = this.services;
    const runtime = s.getRuntime();
    s.pauseMenu.setOpen(false, runtime.getHeadPose(), s.getDirector(), this.makePauseCallbacks());
    s.debugPanel.setVisible(false);
    s.minimap.setVisible(false);
  }

  exit(): void {
    this.active = false;
    const s = this.services;
    const runtime = s.getRuntime();
    const dir = s.getDirector();
    dir.onTreasure = undefined;
    this.carry.reset();
    this.lab.clear();
    s.guard.reset(dir.startNodeId, dir.transform.tileSize);
    s.quality.apply(s.lantern.light, false);
    s.renderer.shadowMap.enabled = false;
    s.worldProps.clear(true);
    s.worldProps.root.visible = false;
    s.vista.clear();
    s.sound.setVistaProximity(0, null);
    s.pauseMenu.setOpen(false, runtime.getHeadPose(), dir, this.makePauseCallbacks());
    s.debugPanel.setVisible(false);
    s.minimap.setVisible(false);
  }

  /** Strictly Emulator-only warp helper (guarded by `runtime.emulatorWarpTo` — no-op in real VR). */
  private emulatorWarpToNode(targetNodeId: number, lookDir?: "N" | "E" | "S" | "W"): void {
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

    if (lookDir) {
      const dx = lookDir === "E" ? 1 : lookDir === "W" ? -1 : 0;
      const dy = lookDir === "N" ? 1 : lookDir === "S" ? -1 : 0;
      const lookPos = gridToWorld([node.tile[0] + dx, node.tile[1] + dy], director.transform, 0);
      runtime.emulatorWarpTo(pos.x, pos.z, lookPos.x, lookPos.z);
    } else {
      const firstNbrId = director.session.getNeighbors(targetNodeId)[0];
      if (firstNbrId !== undefined && nodes[firstNbrId]) {
        const nbrPos = gridToWorld(nodes[firstNbrId]!.tile, director.transform, 0);
        runtime.emulatorWarpTo(pos.x, pos.z, nbrPos.x, nbrPos.z);
      } else {
        runtime.emulatorWarpTo(pos.x, pos.z);
      }
    }
    s.lantern.teleport(new THREE.Vector3(pos.x, 1.18, pos.z));
    s.mats.setLanternFogPosition(s.lantern.getWorldPosition());
  }

  /** Keep horizontal darkness fog aligned with the live lantern and post-guard active tile. */
  private syncLanternFog(
    director: ReturnType<GameServices["getDirector"]>,
    activeNodeId: number,
    lanternPos: THREE.Vector3
  ): void {
    const activeNode = director.session.getNodes()[activeNodeId];
    if (activeNode) {
      const anchor = gridToWorld(activeNode.tile, director.transform, 0);
      this.services.mats.setLanternFogPosition(lanternPos, anchor, director.transform.tileSize * 0.54);
    } else {
      this.services.mats.setLanternFogPosition(lanternPos);
    }
  }

  /**
   * Synchronize physical balcony doors with `DungeonDirector.setEdgeBlocked` & early V_box-safe auto-close:
   * - Closed door (`progress < 0.72`) physically blocks walking through the archway.
   * - Never auto-closes while the player is inside the balcony `B` or actively gripping the shutter.
   * - Once the player leaves `B` onto entry tile `E` (or steps back/sideways away from the doorway on `E`
   *   after peeking in), the counterweight releases with an iron latch click and smoothly slams the
   *   shutter shut BEFORE reaching `d_inf = 1.28 * tileSize` or stepping onto a diagonal/outer tile `C`!
   */
  private syncBalconyDoors(
    director: ReturnType<GameServices["getDirector"]>,
    activeNodeId: number,
    headPos: THREE.Vector3,
    lanternPos: THREE.Vector3
  ): void {
    const s = this.services;
    const activeNbrs = new Set(director.session.getNeighbors(activeNodeId));
    const mountedBalconies = new Map<string, (typeof s.reconciler.mechanisms)[number]>();
    for (const mech of s.reconciler.mechanisms) {
      if (mech.kind === "balcony_door") mountedBalconies.set(mech.key, mech);
    }

    const tileSize = director.transform.tileSize;
    const doorOffset = 0.034; // Distance from mech.root plane to the B <-> E tile seam
    const tmpLocalHead = new THREE.Vector3();
    const tmpLocalLamp = new THREE.Vector3();

    for (const [key, prog] of director.mechanismProgress.entries()) {
      if (!key.startsWith("balcony_door:")) continue;
      if (prog <= 0) {
        this.balconyOpenState.delete(key);
        continue;
      }
      const nid = Number(key.slice("balcony_door:".length));
      if (Number.isNaN(nid)) continue;
      const mech = mountedBalconies.get(key);

      // Unmounted balcony far outside V_box: snap closed silently
      if (!mech) {
        director.autoClosingDoors.delete(key);
        this.balconyOpenState.delete(key);
        director.mechanismProgress.set(key, 0);
        for (const nbr of director.session.getNeighbors(nid)) {
          director.setEdgeBlocked(nid, nbr, true);
        }
        continue;
      }

      mech.root.updateMatrixWorld(true);
      tmpLocalHead.copy(headPos);
      tmpLocalLamp.copy(lanternPos);
      mech.root.worldToLocal(tmpLocalHead);
      mech.root.worldToLocal(tmpLocalLamp);

      let state = this.balconyOpenState.get(key);
      if (!state) {
        state = {
          visitedBalcony: nid === activeNodeId,
          openZ: Math.min(tmpLocalHead.z, doorOffset + tileSize * 0.62),
          openAbsX: Math.min(Math.abs(tmpLocalHead.x), tileSize * 0.30),
        };
        this.balconyOpenState.set(key, state);
      }

      // While the player is actively gripping the shutter, refresh the open anchor and never auto-close
      if (s.worldProps.isMechanismHeld(key)) {
        state.openZ = Math.min(tmpLocalHead.z, doorOffset + tileSize * 0.62);
        state.openAbsX = Math.min(Math.abs(tmpLocalHead.x), tileSize * 0.30);
        if (nid === activeNodeId) state.visitedBalcony = true;
        continue;
      }

      if (nid === activeNodeId) {
        state.visitedBalcony = true;
        continue;
      }

      // Trigger smooth animated counterweight auto-close BEFORE reaching d_inf >= 1.28*s or diagonal tile C
      let shouldAutoClose = !activeNbrs.has(nid);
      if (!shouldAutoClose && activeNbrs.has(nid) && prog >= 0.72) {
        const absX = Math.abs(tmpLocalHead.x);
        if (tmpLocalHead.z < doorOffset + tileSize * 0.24) {
          state.visitedBalcony = true;
        } else if (state.visitedBalcony) {
          // Player stepped out of B onto E: release counterweight as soon as they pass the doorway zone
          const retreatingStraight =
            tmpLocalHead.z > doorOffset + tileSize * 0.42 && tmpLocalLamp.z > doorOffset + tileSize * 0.20;
          const turningSideways =
            absX > tileSize * 0.28 && tmpLocalHead.z > doorOffset + tileSize * 0.15;
          if (retreatingStraight || turningSideways) shouldAutoClose = true;
        } else {
          // Opened from E without entering B: stay open while looking in, close as soon as player retreats
          const backedAway =
            tmpLocalHead.z > Math.max(doorOffset + tileSize * 0.56, state.openZ + 0.07) ||
            tmpLocalHead.z > doorOffset + tileSize * 0.72;
          const steppedSideways =
            absX > Math.max(tileSize * 0.30, state.openAbsX + 0.07);
          if (backedAway || steppedSideways) shouldAutoClose = true;
        }
      }

      if (shouldAutoClose && !director.autoClosingDoors.has(key)) {
        director.autoClosingDoors.add(key);
        s.sound.playContact("iron", 0.42);
      }
    }

    // Keep passage blocking strictly synced with every mounted balcony door's live height
    for (const mech of mountedBalconies.values()) {
      const prog = director.mechanismProgress.get(mech.key) ?? 0;
      const blocked = prog < 0.72;
      for (const nbr of director.session.getNeighbors(mech.nodeId)) {
        director.setEdgeBlocked(mech.nodeId, nbr, blocked);
      }
    }
  }

  /** Sync static tile visuals/colliders first, then bind dynamic props to live WallMountAnchors. */
  private syncDungeonWorld(director: ReturnType<GameServices["getDirector"]>, activeNodeId: number): void {
    const s = this.services;
    s.reconciler.sync(director, activeNodeId, s.getDecoOverrides());
    s.worldProps.sync(director, activeNodeId, (nid) => s.reconciler.getTileMountAnchors(nid),
      nid => s.reconciler.getSuspension(nid), s.reconciler.alcoves);
  }

  private makePauseCallbacks(): PauseMenuCallbacks {
    const s = this.services;
    return {
      quality: s.quality,
      texturesWait: s.quality.textures !== s.mats.textureDetail,
      onQuality: key => {
        s.sound.playUiClick();
        s.quality.cycle(key);
        if (key === "textures") saveTextures(s.quality.textures);
        s.quality.apply(s.lantern.light);
        s.renderer.shadowMap.enabled = s.lantern.light.castShadow;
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
      recordRow: (s.getDirector().fixture || s.debug.debugMode || this.lab.isRecording)
        ? this.lab.recordRow(
            () => s.pauseMenu.refresh(s.getDirector(), this.makePauseCallbacks()),
            () => this.togglePause(false)
          )
        : undefined,
      recordStatus: this.lab.recordingStatus,
      lab: s.getDirector().fixture ? {
        status: this.lab.status,
        rows: this.lab.rows(
          () => s.pauseMenu.refresh(s.getDirector(),this.makePauseCallbacks()),
          () => this.togglePause(false),
          () => {
            const director = s.getDirector();
            const progress = new Map(director.mechanismProgress);
            s.worldProps.clear();
            director.resetFixture();
            for (const [key,value] of progress) director.mechanismProgress.set(key,value);
            this.syncDungeonWorld(director,s.guard.getActiveNodeId());
            this.togglePause(false);
          }),
      } : undefined,
      onResetLab: () => {
        const director = s.getDirector();
        if (!director.fixture) return;
        this.balconyOpenState.clear();
        s.worldProps.clear();
        s.reconciler.clear();
        director.resetFixture();
        s.guard.reset(director.startNodeId, director.transform.tileSize);
        this.syncDungeonWorld(director, s.guard.getActiveNodeId());
        this.syncLanternFog(director, s.guard.getActiveNodeId(), s.lantern.getWorldPosition());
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
