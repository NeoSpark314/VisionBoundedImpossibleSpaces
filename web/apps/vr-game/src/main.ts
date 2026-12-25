import "./styles.css";
import * as THREE from "three";
import { SoundEngine } from "./audio/soundEngine.js";
import {
  DEPTH_TIER_LABELS,
  loadDebugConfig,
  nextDepthTierOverride,
  saveDebugConfig,
} from "./core/debugConfig.js";
import {
  DESKTOP_ROOM_PRESETS,
  fitPlayAreaFromPolygon,
  fitPlayAreaFromPreset,
  fitPlayAreaManualGrid,
} from "./core/playArea.js";
import {
  DEFAULT_TILE_SIZE,
  MAX_TILE_SIZE,
  MIN_TILE_SIZE,
  gridToWorld,
  type GamePhase,
  type PlayAreaFit,
} from "./core/types.js";
import { AssetRegistry } from "./graphics/assetRegistry.js";
import { LightingRig } from "./graphics/lighting.js";
import { MaterialLibrary } from "./graphics/materialLibrary.js";
import { DesktopInput } from "./input/desktopInput.js";
import { XrInput } from "./input/xrInput.js";
import { LanternRig } from "./physics/lanternRig.js";
import { PhysicsWorld } from "./physics/physicsWorld.js";
import { ElevatorRig } from "./scenes/elevatorRig.js";
import { LobbyScene } from "./scenes/lobbyScene.js";
import { PauseMenu, type PauseMenuCallbacks } from "./scenes/pauseMenu.js";
import { DesktopHud, mountCornerControls, type CornerControlsHandle } from "./ui/bootOverlay.js";
import { DebugMinimap } from "./ui/debugMinimap.js";
import { DungeonDirector } from "./world/dungeonDirector.js";
import type { DecorationOverrides } from "./world/nodeMetadata.js";
import { ProgressionGuard, slideDesktopPosition } from "./world/progressionGuard.js";
import { TileReconciler } from "./world/tileReconciler.js";

async function bootstrap(): Promise<void> {
  const bootOverlay = document.querySelector<HTMLElement>("#boot-overlay")!;
  const hudOverlay = document.querySelector<HTMLElement>("#hud-overlay")!;

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.xr.enabled = true;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  document.body.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.05, 40);

  const physics = await PhysicsWorld.create();
  const sound = new SoundEngine();
  const mats = new MaterialLibrary(renderer, 1024);
  const assets = new AssetRegistry();
  const lighting = new LightingRig(scene, renderer);

  const desktopInput = new DesktopInput(camera, renderer.domElement);
  scene.add(desktopInput.playerRig);
  const xrInput = new XrInput(renderer, desktopInput.playerRig);

  const lantern = new LanternRig(physics, sound, mats.brass, mats.lanternGlass, DEFAULT_TILE_SIZE);
  lantern.setHapticCallback((strength) => xrInput.pulseLeftHaptic(strength));
  scene.add(lantern.group);
  scene.add(lantern.handLagGroup);

  const reconciler = new TileReconciler(physics, mats, assets);
  scene.add(reconciler.root);

  const guard = new ProgressionGuard();
  scene.add(guard.beaconGroup);
  scene.add(guard.blackoutSphere);

  const lobby = new LobbyScene();
  scene.add(lobby.root);

  const elevator = new ElevatorRig();
  scene.add(elevator.root);

  const pauseMenu = new PauseMenu();
  scene.add(pauseMenu.panel.mesh);

  const minimap = new DebugMinimap();
  hudOverlay.appendChild(minimap.element);
  const desktopHud = new DesktopHud(hudOverlay);

  // --- Persistent Debug / Sandbox Config + Mutable Game State ---
  const debug = loadDebugConfig();
  let phase: GamePhase = "lobby";
  let tileSize = DEFAULT_TILE_SIZE;
  let presetIndex = 1; // 3.2 x 3.2 m Living Room default for Desktop
  let manualGrid: { width: number; height: number } | null = null;
  let xrPolygon: [number, number][] | null = null;
  let needsVrMenuAlign = false;
  let worldSeed = 42;
  let director!: DungeonDirector;
  let elevatorStepTimer = 0;
  let elevatorAutoArmed = false;
  let lastOnElevatorTile = false;
  let lobbyStatusNotice = "";
  let cornerControls: CornerControlsHandle | null = null;
  const isDesktopActive = true;

  // Unlock Web Audio seamlessly on the first user gesture (no blocking boot modal needed)
  const unlockOnce = (): void => {
    sound.unlock();
    window.removeEventListener("pointerdown", unlockOnce);
    window.removeEventListener("keydown", unlockOnce);
  };
  window.addEventListener("pointerdown", unlockOnce, { passive: true });
  window.addEventListener("keydown", unlockOnce, { passive: true });

  function decoOverrides(): DecorationOverrides {
    return {
      tierOverride: debug.debugMode ? debug.tierOverride : "auto",
      showcaseKits: debug.debugMode && debug.showcaseKits,
    };
  }

  function computeFit(): PlayAreaFit {
    if (manualGrid) {
      return fitPlayAreaManualGrid(manualGrid.width, manualGrid.height, tileSize);
    }
    if (xrPolygon && xrPolygon.length >= 3) {
      return fitPlayAreaFromPolygon(xrPolygon, tileSize);
    }
    return fitPlayAreaFromPreset(DESKTOP_ROOM_PRESETS[presetIndex]!, tileSize);
  }

  function teleportToNode(targetNodeId: number): void {
    const nodes = director.session.getNodes();
    const node = nodes[targetNodeId];
    if (!node) return;
    const pos = gridToWorld(node.tile, director.transform, 0);
    guard.reset(targetNodeId, director.transform.tileSize);
    reconciler.sync(director, targetNodeId, decoOverrides());
    if (!renderer.xr.isPresenting) {
      // Auto-orient Desktop view toward an open neighbor tile instead of facing a blank stone wall
      const firstNbrId = director.session.getNeighbors(targetNodeId)[0];
      if (firstNbrId !== undefined && nodes[firstNbrId]) {
        const nbrPos = gridToWorld(nodes[firstNbrId]!.tile, director.transform, 0);
        desktopInput.setPositionAndLookAt(pos.x, pos.z, nbrPos.x, nbrPos.z);
      } else {
        desktopInput.setPositionXZ(pos.x, pos.z);
      }
    }
    lantern.teleport(new THREE.Vector3(pos.x, 1.18, pos.z));
    mats.setLanternFogPosition(lantern.getWorldPosition());
  }

  function rebuildLobbyWorld(notice = "", preserveMenuTransform = false): void {
    lobbyStatusNotice = notice;
    let fit = computeFit();
    director = new DungeonDirector(fit, worldSeed);

    // On Meta Quest stationary/passthrough sessions where WebXR reports no bounds or a tiny
    // ~1.5 m circle (resulting in an unstartable 3x3 grid), automatically fall back to a
    // playable 5x5 manual grid so the user can immediately tune W/D/Tile and descend!
    if (fit.source === "xr_boundary" && director.capabilities.dominantSccSize === 0 && !manualGrid) {
      manualGrid = { width: 5, height: 5 };
      fit = computeFit();
      director = new DungeonDirector(fit, worldSeed);
      lobbyStatusNotice =
        "XR bounds too small (stationary?) — using 5×5 manual grid. Use W/D ± or OS Recenter to fit room.";
    }

    lantern.setTileSize(tileSize);
    desktopInput.setTileSize(tileSize);
    reconciler.clear();
    elevator.stop();
    guard.reset(director.startNodeId, tileSize);
    lobby.root.visible = true;
    lobby.menuPanel.mesh.visible = true;
    pauseMenu.setOpen(false, camera, director, debug, pauseCallbacks);
    elevatorStepTimer = 0;
    elevatorAutoArmed = false;
    lastOnElevatorTile = false;
    phase = "lobby";

    const isAr = renderer.xr.isPresenting && xrInput.getIsArPassthrough();
    lighting.applyLobbyMode(isAr);
    sound.setDungeonAmbience(0);
    cornerControls?.setLobbyControlsVisible(true);

    lobby.rebuild(
      director,
      mats,
      isAr,
      debug,
      {
        onAdjustTileSize: (delta) => {
          sound.playUiClick();
          tileSize = Math.round(Math.max(MIN_TILE_SIZE, Math.min(MAX_TILE_SIZE, tileSize + delta)) * 100) / 100;
          rebuildLobbyWorld("", true);
        },
        onAdjustGridSize: (dWidth, dHeight) => {
          sound.playUiClick();
          const nextW = Math.max(3, Math.min(10, director.transform.width + dWidth));
          const nextH = Math.max(3, Math.min(10, director.transform.height + dHeight));
          manualGrid = { width: nextW, height: nextH };
          rebuildLobbyWorld("", true);
        },
        onCycleRoomPreset: () => {
          sound.playUiClick();
          if (renderer.xr.isPresenting) {
            if (manualGrid && xrPolygon && xrPolygon.length >= 3) {
              manualGrid = null;
            } else {
              manualGrid = { width: 5, height: 5 };
            }
          } else {
            manualGrid = null;
            presetIndex = (presetIndex + 1) % DESKTOP_ROOM_PRESETS.length;
          }
          rebuildLobbyWorld("", true);
        },
        onNewSeed: () => {
          sound.playUiClick();
          worldSeed = ((worldSeed * 1103515245 + 12345) >>> 0) % 9973 + 1;
          rebuildLobbyWorld("", true);
        },
        onStartDescent: () => {
          sound.playUiClick();
          beginDescent(false);
        },
        onInstantEnter: () => {
          sound.playUiClick();
          beginDescent(true);
        },
        onToggleDebugMode: () => {
          sound.playUiClick();
          debug.debugMode = !debug.debugMode;
          saveDebugConfig(debug);
          rebuildLobbyWorld("", true);
        },
        onCycleTier: () => {
          sound.playUiClick();
          debug.tierOverride = nextDepthTierOverride(debug.tierOverride);
          saveDebugConfig(debug);
          rebuildLobbyWorld("", true);
        },
        onToggleShowcase: () => {
          sound.playUiClick();
          debug.showcaseKits = !debug.showcaseKits;
          saveDebugConfig(debug);
          rebuildLobbyWorld("", true);
        },
      },
      lobbyStatusNotice,
      preserveMenuTransform
    );

    if (!preserveMenuTransform) {
      if (renderer.xr.isPresenting) {
        const pose = xrInput.getHeadPose();
        if (pose.pos.y > 0.3) {
          lobby.placeMenuFacingViewer(pose.pos, pose.forwardXZ);
        } else {
          needsVrMenuAlign = true;
        }
      } else {
        // Spawn Desktop player in front of the menu looking straight at its front face
        const panelPos = lobby.menuPanel.mesh.position;
        const ox = director.transform.originOffsetX ?? 0;
        const oz = director.transform.originOffsetZ ?? 0;
        const halfRoomZ = Math.max(0.55, director.transform.height * tileSize * 0.5 - 0.25);
        const spawnZ = Math.max(panelPos.z + 0.95, oz + Math.min(0.65, halfRoomZ * 0.55));
        desktopInput.setPositionAndLookAt(ox, spawnZ, panelPos.x, panelPos.z);
      }
    }
  }

  function beginDescent(skipAnimation: boolean): void {
    if (director.capabilities.dominantSccSize === 0) return;
    // In real room-scale VR, prevent launching the elevator while standing across the room
    // (which would drop the player into instant blackout outside startNodeId's V_box).
    if (renderer.xr.isPresenting && !lastOnElevatorTile && !skipAnimation) {
      rebuildLobbyWorld("Step onto the Brass Elevator Tile first to descend!");
      return;
    }
    // Keep lobby visible briefly at the start of animated descent while the stone shaft rises
    // around the player from floor level (hidden automatically once shaft encloses eye level).
    if (skipAnimation) {
      lobby.root.visible = false;
    } else {
      lobby.menuPanel.mesh.visible = false;
    }
    cornerControls?.setLobbyControlsVisible(false);
    pauseMenu.setOpen(false, camera, director, debug, pauseCallbacks);

    const elevPos = gridToWorld(director.startTile, director.transform, 0);
    if (!renderer.xr.isPresenting) {
      const nodes = director.session.getNodes();
      const firstNbrId = director.session.getNeighbors(director.startNodeId)[0];
      if (firstNbrId !== undefined && nodes[firstNbrId]) {
        const nbrPos = gridToWorld(nodes[firstNbrId]!.tile, director.transform, 0);
        desktopInput.setPositionAndLookAt(elevPos.x, elevPos.z, nbrPos.x, nbrPos.z);
      } else {
        desktopInput.setPositionXZ(elevPos.x, elevPos.z);
      }
      desktopInput.requestPointerLock(renderer.domElement);
    }
    lantern.teleport(new THREE.Vector3(elevPos.x, 1.15, elevPos.z));
    mats.setLanternFogPosition(lantern.getWorldPosition());

    guard.reset(director.startNodeId, director.transform.tileSize);
    mats.prepareFloor(1);
    reconciler.sync(director, director.startNodeId, decoOverrides());

    if (skipAnimation) {
      mats.ensureFloorReady();
      elevator.stop();
      finishDescent();
      return;
    }

    phase = "descending";
    reconciler.root.visible = false;
    elevator.start(elevPos, director.transform.tileSize, director.transform.ceilingHeight, mats);
    sound.playElevatorDescent(elevator.duration);
  }

  function finishDescent(): void {
    phase = "dungeon";
    reconciler.root.visible = true;
    lighting.applyDungeonMode(director.transform.tileSize, debug.debugMode && debug.inspectorLight);
    sound.setDungeonAmbience(0.065);
  }

  function togglePause(force?: boolean, statusNote = ""): void {
    if (phase !== "dungeon") return;
    const nextOpen = force !== undefined ? force : !pauseMenu.isOpen();
    const cam = renderer.xr.isPresenting ? renderer.xr.getCamera() : camera;
    pauseMenu.setOpen(nextOpen, cam, director, debug, pauseCallbacks, statusNote);
    if (nextOpen) {
      if (!renderer.xr.isPresenting) desktopInput.exitPointerLock();
    } else if (!renderer.xr.isPresenting) {
      desktopInput.requestPointerLock(renderer.domElement);
    }
  }

  const pauseCallbacks: PauseMenuCallbacks = {
    onResume: () => {
      sound.playUiClick();
      togglePause(false);
    },
    onSteerFinal: () => {
      sound.playUiClick();
      const res = director.steerToFinalRoom();
      if (res) {
        if (debug.debugMode) {
          teleportToNode(res.roomNodeId);
          pauseMenu.refresh(director, debug, pauseCallbacks, `Jumped to Final Chamber (${res.stepsTaken} steer steps).`);
        } else {
          reconciler.sync(director, guard.getActiveNodeId(), decoOverrides());
          pauseMenu.refresh(director, debug, pauseCallbacks, `Final chamber linked ${res.stepsTaken} step(s) ahead!`);
        }
      } else {
        pauseMenu.refresh(director, debug, pauseCallbacks, "Final chamber already linked or unsupported on this grid.");
      }
    },
    onReturnLobby: () => {
      sound.playUiClick();
      desktopInput.exitPointerLock();
      rebuildLobbyWorld();
    },
    onToggleDebugMode: () => {
      sound.playUiClick();
      debug.debugMode = !debug.debugMode;
      saveDebugConfig(debug);
      lighting.applyDungeonMode(director.transform.tileSize, debug.debugMode && debug.inspectorLight);
      reconciler.sync(director, guard.getActiveNodeId(), decoOverrides());
      pauseMenu.refresh(director, debug, pauseCallbacks);
    },
    onCycleTier: () => {
      sound.playUiClick();
      debug.tierOverride = nextDepthTierOverride(debug.tierOverride);
      saveDebugConfig(debug);
      reconciler.sync(director, guard.getActiveNodeId(), decoOverrides());
      pauseMenu.refresh(director, debug, pauseCallbacks, `Wear tier set to ${DEPTH_TIER_LABELS[debug.tierOverride]}.`);
    },
    onToggleShowcase: () => {
      sound.playUiClick();
      debug.showcaseKits = !debug.showcaseKits;
      saveDebugConfig(debug);
      reconciler.sync(director, guard.getActiveNodeId(), decoOverrides());
      pauseMenu.refresh(director, debug, pauseCallbacks, `Kit Showcase ${debug.showcaseKits ? "ON" : "OFF"}.`);
    },
    onToggleInspectorLight: () => {
      sound.playUiClick();
      debug.inspectorLight = !debug.inspectorLight;
      saveDebugConfig(debug);
      lighting.applyDungeonMode(director.transform.tileSize, debug.debugMode && debug.inspectorLight);
      pauseMenu.refresh(director, debug, pauseCallbacks);
    },
    onJumpSteps: (delta) => {
      sound.playUiClick();
      const target = director.findForwardStepNode(guard.getActiveNodeId(), delta);
      teleportToNode(target);
      togglePause(false);
    },
    onJumpNextRoom: () => {
      sound.playUiClick();
      const target = director.findNextRoomNode(guard.getActiveNodeId());
      if (target !== null) {
        teleportToNode(target);
        togglePause(false);
      } else {
        pauseMenu.refresh(director, debug, pauseCallbacks, "No additional rigid room supported on this grid.");
      }
    },
    onJumpNearestSpur: () => {
      sound.playUiClick();
      const target = director.findNearestSpurNode(guard.getActiveNodeId());
      if (target !== null) {
        teleportToNode(target);
        togglePause(false);
      } else {
        pauseMenu.refresh(director, debug, pauseCallbacks, "No dead-end spur generated yet.");
      }
    },
    onReplayElevator: () => {
      sound.playUiClick();
      beginDescent(false);
    },
  };

  desktopInput.setCallbacks(
    () => togglePause(),
    () => {
      minimap.toggle();
      if (director) minimap.render(director, guard.getActiveNodeId(), false, false);
    },
    () => {
      if (phase === "dungeon") {
        debug.debugMode = true;
        debug.inspectorLight = !debug.inspectorLight;
        saveDebugConfig(debug);
        lighting.applyDungeonMode(director.transform.tileSize, debug.inspectorLight);
        if (pauseMenu.isOpen()) pauseMenu.refresh(director, debug, pauseCallbacks);
      }
    },
    () => {
      // Pressing Esc exits Pointer Lock in browsers -> open Pause Menu seamlessly
      if (phase === "dungeon" && !pauseMenu.isOpen() && !renderer.xr.isPresenting) {
        togglePause(true);
      }
    }
  );
  xrInput.setPauseCallback(() => togglePause());
  xrInput.setRecenterCallback(() => {
    if (phase === "lobby") {
      // Re-read XR bounds (if available) and snap Lobby menu cleanly in front of viewer after Quest recenter
      xrPolygon = xrInput.readBoundaryPolygon();
      needsVrMenuAlign = true;
    }
  });

  // --- Non-blocking Corner Controls (Bottom-right Enter VR when WebXR detected + Top-left back link) ---
  cornerControls = await mountCornerControls(bootOverlay, {
    onEnterVr: async () => {
      sound.unlock();
      try {
        const res = await xrInput.startSession(true);
        // Reset Desktop playerRig offset so WebXR tracking aligns 1:1 with the physical room origin
        desktopInput.resetForXr();
        xrPolygon = res.polygon;
        // If Quest reported no boundary polygon at all (e.g. Passthrough / local-floor), start with a playable 5x5 manual grid
        manualGrid = xrPolygon && xrPolygon.length >= 3 ? null : { width: 5, height: 5 };
        needsVrMenuAlign = true;
        cornerControls?.setInXr(true);
        desktopHud.setVisible(false);
        minimap.setVisible(false);
        rebuildLobbyWorld(
          manualGrid
            ? "No XR room bounds detected — using 5×5 manual grid (OS Recenter aligns, W/D ± resizes)."
            : ""
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        alert(`Could not start WebXR session: ${msg}`);
      }
    },
  });

  renderer.xr.addEventListener("sessionend", () => {
    xrPolygon = null;
    manualGrid = null;
    needsVrMenuAlign = false;
    cornerControls?.setInXr(false);
    desktopHud.setVisible(true);
    rebuildLobbyWorld();
  });

  window.addEventListener("resize", () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  // Start immediately playable inside the 3D Lobby (or skip straight into dungeon if ?debug=1&skip=1)
  desktopHud.setVisible(true);
  rebuildLobbyWorld();
  if (debug.debugMode && debug.skipElevator) {
    beginDescent(true);
  }

  // --- Main Render + Physics Loop ---
  let prevTime = performance.now();
  renderer.setAnimationLoop((now) => {
    const dt = Math.min(0.05, Math.max(0.001, (now - prevTime) / 1000));
    prevTime = now;

    const inXr = renderer.xr.isPresenting;
    const pauseOpen = pauseMenu.isOpen();
    const showUiPointer = phase === "lobby" || pauseOpen;
    const desktopWallSlide =
      phase === "dungeon"
        ? (fx: number, fz: number, tx: number, tz: number) =>
            slideDesktopPosition(director, guard.getActiveNodeId(), fx, fz, tx, tz)
        : undefined;
    const input = inXr
      ? xrInput.update(camera, showUiPointer)
      : desktopInput.update(dt, isDesktopActive && !pauseOpen && phase !== "descending", desktopWallSlide);

    if (!inXr && isDesktopActive && phase === "dungeon" && !pauseOpen && input.uiTriggerPressed && !desktopInput.isPointerLocked()) {
      desktopInput.requestPointerLock(renderer.domElement);
    }

    lantern.updateTarget(input.lanternTargetPos, dt, phase === "lobby");
    physics.step(dt);
    lantern.syncVisual(phase !== "lobby");
    const lanternPos = lantern.getWorldPosition();
    if (phase === "dungeon") {
      // Clamp fog center within 0.54 * tileSize of activeNodeId's center so even off-path
      // arm stretching can never reveal an unmounted tile edge outside V_box.
      const activeNode = director.session.getNodes()[guard.getActiveNodeId()];
      if (activeNode) {
        const anchor = gridToWorld(activeNode.tile, director.transform, 0);
        mats.setLanternFogPosition(lanternPos, anchor, director.transform.tileSize * 0.54);
      } else {
        mats.setLanternFogPosition(lanternPos);
      }
    } else {
      mats.setLanternFogPosition(lanternPos);
    }

    if (phase === "lobby") {
      if (inXr && needsVrMenuAlign && input.headPos.y > 0.3) {
        const pose = xrInput.getHeadPose();
        lobby.placeMenuFacingViewer(pose.pos, pose.forwardXZ);
        needsVrMenuAlign = false;
      }
      lobby.menuPanel.handleRay(input.uiRaycaster, input.uiTriggerPressed);
      const { onElevatorTile } = lobby.update(
        dt,
        input.headPos,
        inXr,
        elevatorAutoArmed ? Math.min(1, elevatorStepTimer / 1.5) : 0
      );
      lastOnElevatorTile = onElevatorTile;
      if (!onElevatorTile) {
        elevatorAutoArmed = true;
        elevatorStepTimer = 0;
      } else if (elevatorAutoArmed && (isDesktopActive || inXr)) {
        elevatorStepTimer += dt;
        if (elevatorStepTimer > 1.5 && director.capabilities.dominantSccSize > 0) {
          elevatorStepTimer = 0;
          beginDescent(false);
        }
      }
      if (!inXr) {
        desktopHud.setCrosshairVisible(false);
        desktopHud.setText(
          elevatorStepTimer > 0.1
            ? `Standing on Elevator Tile — descending in ${(1.5 - elevatorStepTimer).toFixed(1)}s...`
            : `LOBBY · Click 3D panel buttons or walk onto Brass Elevator Tile (WASD / Right-Drag look)`
        );
      }
    } else if (phase === "descending") {
      // Pre-bake 1 GPU 1024x1024 floor material (or depth plaque) per frame during the 5.4 s ride
      // so 100% of floor textures are resident in VRAM well before the dungeon reveals (zero play jitter!).
      mats.stepFloorWarmup(1);
      const res = elevator.update(dt);
      if (res.shaftEnclosed) lobby.root.visible = false;
      if (res.revealDungeon) {
        mats.ensureFloorReady();
        reconciler.root.visible = true;
      }
      lighting.applyDescentBlend(
        res.progress,
        director.transform.tileSize,
        inXr && xrInput.getIsArPassthrough(),
        res.skylightFactor
      );
      if (res.finished) finishDescent();
      if (!inXr) {
        desktopHud.setCrosshairVisible(false);
        desktopHud.setText(`DESCENDING INTO DUNGEON (${Math.round(res.progress * 100)}%)...`);
      }
    } else if (phase === "dungeon") {
      if (pauseOpen) {
        pauseMenu.panel.handleRay(input.uiRaycaster, input.uiTriggerPressed);
      }
      const res = guard.update(director, input.headPos, lanternPos, dt);
      if (res.activeNodeChanged) {
        reconciler.sync(director, res.activeNodeId, decoOverrides());
      }
      if (!inXr) {
        minimap.render(director, res.activeNodeId, res.lanternOffPath, res.headOutOfBounds);
        desktopHud.setCrosshairVisible(desktopInput.isPointerLocked() && !pauseOpen);
        const warn = res.headOutOfBounds
          ? " | HEAD IN WALL — STEP BACK"
          : res.lanternOffPath
            ? " | RETURN LANTERN TO GLOWING TILE"
            : "";
        const dbgTag = debug.debugMode
          ? ` · ${DEPTH_TIER_LABELS[debug.tierOverride]}${debug.inspectorLight ? " [LIGHT]" : ""}`
          : "";
        desktopHud.setText(
          `DUNGEON · Node #${res.activeNodeId} · Visited ${director.getVisitedCount()}${dbgTag} · Q/E lantern · L light · G map · M menu${warn}`
        );
      }
    }

    renderer.render(scene, camera);
  });
}

void bootstrap();
