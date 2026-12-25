import "./styles.css";
import * as THREE from "three";
import { SoundEngine } from "./audio/soundEngine.js";
import {
  BIOME_LABELS,
  loadDebugConfig,
  nextBiomeOverride,
  saveDebugConfig,
} from "./core/debugConfig.js";
import {
  DESKTOP_ROOM_PRESETS,
  fitPlayAreaFromPolygon,
  fitPlayAreaFromPreset,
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
  const mats = new MaterialLibrary();
  const assets = new AssetRegistry();
  const lighting = new LightingRig(scene);

  const desktopInput = new DesktopInput(camera, renderer.domElement);
  scene.add(desktopInput.playerRig);
  const xrInput = new XrInput(renderer, desktopInput.playerRig);

  const lantern = new LanternRig(physics, sound, mats.brass, mats.lanternGlass, DEFAULT_TILE_SIZE);
  lantern.setHapticCallback((strength) => xrInput.pulseLeftHaptic(strength));
  scene.add(lantern.group);

  const reconciler = new TileReconciler(physics, mats, assets);
  scene.add(reconciler.root);

  const guard = new ProgressionGuard();
  scene.add(guard.beaconGroup);
  scene.add(guard.blackoutSphere);

  const lobby = new LobbyScene(mats);
  scene.add(lobby.root);

  const elevator = new ElevatorRig();
  scene.add(elevator.root);

  const pauseMenu = new PauseMenu();
  scene.add(pauseMenu.panel.mesh);

  const minimap = new DebugMinimap();
  hudOverlay.appendChild(minimap.element);
  const hudBar = document.createElement("div");
  hudBar.className = "hud-bar";
  hudBar.style.display = "none";
  hudOverlay.appendChild(hudBar);
  const crosshair = document.createElement("div");
  crosshair.className = "hud-crosshair";
  crosshair.style.display = "none";
  hudOverlay.appendChild(crosshair);

  // --- Persistent Debug / Sandbox Config + Mutable Game State ---
  const debug = loadDebugConfig();
  let phase: GamePhase = "lobby";
  let tileSize = DEFAULT_TILE_SIZE;
  let presetIndex = 1; // 3.2 x 3.2 m Living Room default for Desktop
  let xrPolygon: [number, number][] | null = null;
  let worldSeed = 42;
  let director!: DungeonDirector;
  let elevatorStepTimer = 0;
  let elevatorAutoArmed = false;
  let isDesktopActive = false;

  function decoOverrides(): DecorationOverrides {
    return {
      biomeOverride: debug.debugMode ? debug.biomeOverride : "auto",
      showcaseKits: debug.debugMode && debug.showcaseKits,
    };
  }

  function computeFit(): PlayAreaFit {
    if (xrPolygon && xrPolygon.length >= 3) {
      return fitPlayAreaFromPolygon(xrPolygon, tileSize);
    }
    return fitPlayAreaFromPreset(DESKTOP_ROOM_PRESETS[presetIndex]!, tileSize);
  }

  function teleportToNode(targetNodeId: number): void {
    const node = director.session.getNodes()[targetNodeId];
    if (!node) return;
    const pos = gridToWorld(node.tile, director.transform, 0);
    guard.reset(targetNodeId, director.transform.tileSize);
    reconciler.sync(director, targetNodeId, decoOverrides());
    if (!renderer.xr.isPresenting) {
      desktopInput.setPositionXZ(pos.x, pos.z);
    }
    lantern.teleport(new THREE.Vector3(pos.x - 0.14, 1.18, pos.z - 0.16));
  }

  function rebuildLobbyWorld(): void {
    const fit = computeFit();
    director = new DungeonDirector(fit, worldSeed);
    lantern.setTileSize(tileSize);
    reconciler.clear();
    elevator.stop();
    guard.reset(director.startNodeId, tileSize);
    lobby.root.visible = true;
    pauseMenu.setOpen(false, camera, director, debug, pauseCallbacks);
    elevatorStepTimer = 0;
    elevatorAutoArmed = false;
    phase = "lobby";

    const isAr = renderer.xr.isPresenting && xrInput.getIsArPassthrough();
    lighting.applyLobbyMode(isAr);
    sound.setDungeonAmbience(0);

    lobby.rebuild(director, mats, isAr, debug, {
      onAdjustTileSize: (delta) => {
        sound.playUiClick();
        tileSize = Math.round(Math.max(MIN_TILE_SIZE, Math.min(MAX_TILE_SIZE, tileSize + delta)) * 100) / 100;
        rebuildLobbyWorld();
      },
      onCycleRoomPreset: () => {
        sound.playUiClick();
        presetIndex = (presetIndex + 1) % DESKTOP_ROOM_PRESETS.length;
        rebuildLobbyWorld();
      },
      onNewSeed: () => {
        sound.playUiClick();
        worldSeed = ((worldSeed * 1103515245 + 12345) >>> 0) % 9973 + 1;
        rebuildLobbyWorld();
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
        rebuildLobbyWorld();
      },
      onCycleBiome: () => {
        sound.playUiClick();
        debug.biomeOverride = nextBiomeOverride(debug.biomeOverride);
        saveDebugConfig(debug);
        rebuildLobbyWorld();
      },
      onToggleShowcase: () => {
        sound.playUiClick();
        debug.showcaseKits = !debug.showcaseKits;
        saveDebugConfig(debug);
        rebuildLobbyWorld();
      },
    });

    if (!renderer.xr.isPresenting) {
      const elev = lobby.getElevatorWorldPosition();
      const panelPos = lobby.menuPanel.mesh.position;
      const dirX = elev.x - panelPos.x;
      const dirZ = elev.z - panelPos.z;
      const len = Math.hypot(dirX, dirZ) || 1;
      const spawnX = panelPos.x + (dirX / len) * Math.min(1.0, len * 0.72);
      const spawnZ = panelPos.z + (dirZ / len) * Math.min(1.0, len * 0.72);
      const dElev = Math.hypot(spawnX - elev.x, spawnZ - elev.z);
      const finalX = dElev < tileSize * 0.6 ? 0 : spawnX;
      const finalZ = dElev < tileSize * 0.6 ? 0 : spawnZ;
      desktopInput.setPositionAndLookAt(finalX, finalZ, panelPos.x, panelPos.z);
    }
  }

  function beginDescent(skipAnimation: boolean): void {
    if (director.capabilities.dominantSccSize === 0) return;
    lobby.root.visible = false;
    pauseMenu.setOpen(false, camera, director, debug, pauseCallbacks);

    const elevPos = gridToWorld(director.startTile, director.transform, 0);
    if (!renderer.xr.isPresenting) {
      desktopInput.setPositionXZ(elevPos.x, elevPos.z);
      desktopInput.requestPointerLock(renderer.domElement);
    }
    lantern.teleport(new THREE.Vector3(elevPos.x - 0.16, 1.15, elevPos.z - 0.2));

    guard.reset(director.startNodeId, director.transform.tileSize);
    reconciler.sync(director, director.startNodeId, decoOverrides());

    if (skipAnimation) {
      elevator.stop();
      finishDescent();
      return;
    }

    phase = "descending";
    reconciler.root.visible = false;
    elevator.start(elevPos, director.transform.tileSize, director.transform.ceilingHeight, mats);
    sound.playElevatorDescent(3.0);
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
    onCycleBiome: () => {
      sound.playUiClick();
      debug.biomeOverride = nextBiomeOverride(debug.biomeOverride);
      saveDebugConfig(debug);
      reconciler.sync(director, guard.getActiveNodeId(), decoOverrides());
      pauseMenu.refresh(director, debug, pauseCallbacks, `Biome set to ${BIOME_LABELS[debug.biomeOverride]}.`);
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
    }
  );
  xrInput.setPauseCallback(() => togglePause());

  // --- Thin HTML Boot Overlay ---
  const hasAr = Boolean(navigator.xr && (await navigator.xr.isSessionSupported("immersive-ar").catch(() => false)));
  const hasVr = Boolean(navigator.xr && (await navigator.xr.isSessionSupported("immersive-vr").catch(() => false)));
  const xrLabel = hasAr
    ? "Enter VR (Passthrough AR)"
    : hasVr
      ? "Enter VR Headset"
      : "Enter VR (No WebXR Headset Detected)";

  bootOverlay.innerHTML = `
    <div class="boot-card">
      <h1>Impossible Descent</h1>
      <p>
        Explore an infinite, solid subterranean labyrinth inside your physical tracking boundary
        using a unit-radius lantern (<span style="font-family:monospace">r = 1</span>).
        Calibrate your tile size in the lobby, step onto the brass Elevator Tile, and descend.
      </p>
      <div class="boot-actions">
        <button class="boot-btn boot-btn-primary" id="btn-enter-vr" ${hasAr || hasVr ? "" : "disabled"}>${xrLabel}</button>
        <button class="boot-btn" id="btn-desktop">Play on Desktop (WASD + Mouse)</button>
        <button class="boot-btn" id="btn-desktop-debug">Quick Debug Launch (Skip Lobby &amp; Elevator)</button>
      </div>
      <div class="boot-meta">
        <span>WASD walk · Q/E lantern · L inspector light · G map · M menu · ?debug=1</span>
        <a href="../">← Paper &amp; 2D Explorer</a>
      </div>
    </div>
  `;

  bootOverlay.querySelector("#btn-desktop")?.addEventListener("click", () => {
    sound.unlock();
    isDesktopActive = true;
    bootOverlay.style.display = "none";
    hudBar.style.display = "block";
    rebuildLobbyWorld();
    if (debug.debugMode && debug.skipElevator) beginDescent(true);
  });

  bootOverlay.querySelector("#btn-desktop-debug")?.addEventListener("click", () => {
    sound.unlock();
    debug.debugMode = true;
    saveDebugConfig(debug);
    isDesktopActive = true;
    bootOverlay.style.display = "none";
    hudBar.style.display = "block";
    minimap.setVisible(true);
    rebuildLobbyWorld();
    beginDescent(true);
  });

  bootOverlay.querySelector("#btn-enter-vr")?.addEventListener("click", async () => {
    sound.unlock();
    try {
      const res = await xrInput.startSession(true);
      xrPolygon = res.polygon;
      bootOverlay.style.display = "none";
      hudBar.style.display = "none";
      minimap.setVisible(false);
      rebuildLobbyWorld();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      alert(`Could not start WebXR session: ${msg}`);
    }
  });

  renderer.xr.addEventListener("sessionend", () => {
    xrPolygon = null;
    bootOverlay.style.display = "flex";
    rebuildLobbyWorld();
  });

  window.addEventListener("resize", () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  rebuildLobbyWorld();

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

    lantern.updateTarget(input.lanternTargetPos, dt);
    physics.step(dt);
    lantern.syncVisual();

    if (phase === "lobby") {
      lobby.menuPanel.handleRay(input.uiRaycaster, input.uiTriggerPressed);
      const { onElevatorTile } = lobby.update(dt, input.headPos);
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
        hudBar.textContent =
          elevatorStepTimer > 0.1
            ? `Standing on Elevator Tile — descending in ${(1.5 - elevatorStepTimer).toFixed(1)}s...`
            : `LOBBY · Click 3D panel buttons or walk onto Brass Elevator Tile (WASD / Right-Drag look)`;
      }
    } else if (phase === "descending") {
      const { progress, finished } = elevator.update(dt);
      lighting.applyDescentBlend(progress, director.transform.tileSize, inXr && xrInput.getIsArPassthrough());
      if (progress > 0.72) reconciler.root.visible = true;
      if (finished) finishDescent();
      if (!inXr) hudBar.textContent = `DESCENDING INTO DUNGEON (${Math.round(progress * 100)}%)...`;
    } else if (phase === "dungeon") {
      if (pauseOpen) {
        pauseMenu.panel.handleRay(input.uiRaycaster, input.uiTriggerPressed);
      }
      const res = guard.update(director, input.headPos, lantern.getWorldPosition(), dt);
      if (res.activeNodeChanged) {
        reconciler.sync(director, res.activeNodeId, decoOverrides());
      }
      if (!inXr) {
        minimap.render(director, res.activeNodeId, res.lanternOffPath, res.headOutOfBounds);
        crosshair.style.display = desktopInput.isPointerLocked() && !pauseOpen ? "block" : "none";
        const warn = res.headOutOfBounds
          ? " | HEAD IN WALL — STEP BACK"
          : res.lanternOffPath
            ? " | RETURN LANTERN TO GLOWING TILE"
            : "";
        const dbgTag = debug.debugMode
          ? ` · ${BIOME_LABELS[debug.biomeOverride]}${debug.inspectorLight ? " [LIGHT]" : ""}`
          : "";
        hudBar.textContent = `DUNGEON · Node #${res.activeNodeId} · Visited ${director.getVisitedCount()}${dbgTag} · Q/E lantern · L light · G map · M menu${warn}`;
      }
    }

    renderer.render(scene, camera);
  });
}

void bootstrap();
