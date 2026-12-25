import "./styles.css";
import * as THREE from "three";
import { SoundEngine } from "./audio/soundEngine.js";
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
import { DebugMinimap } from "./ui/debugMinimap.js";
import { SpatialPanel } from "./ui/spatialPanel.js";
import { DungeonDirector } from "./world/dungeonDirector.js";
import { ProgressionGuard, slideDesktopPosition } from "./world/progressionGuard.js";
import { TileReconciler } from "./world/tileReconciler.js";

async function bootstrap(): Promise<void> {
  const bootOverlay = document.querySelector<HTMLElement>("#boot-overlay")!;
  const hudOverlay = document.querySelector<HTMLElement>("#hud-overlay")!;

  // 1. Initialize Three.js WebGL + WebXR Renderer (alpha: true for AR passthrough!)
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.xr.enabled = true;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  document.body.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.05, 40);

  // 2. Initialize Core Subsystems (Physics, Audio, Procedural PBR, Assets, Lighting)
  const physics = await PhysicsWorld.create();
  const sound = new SoundEngine();
  const mats = new MaterialLibrary();
  const assets = new AssetRegistry();
  const lighting = new LightingRig(scene);

  // 3. Input Controllers (Desktop + WebXR)
  const desktopInput = new DesktopInput(camera, renderer.domElement);
  scene.add(desktopInput.playerRig);
  const xrInput = new XrInput(renderer, desktopInput.playerRig);

  // 4. World, Lantern, Lobby, Elevator & Pause UI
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

  const pausePanel = new SpatialPanel(0.76, 0.52);
  pausePanel.mesh.visible = false;
  scene.add(pausePanel.mesh);

  // Desktop HUD & optional 'G' God-View minimap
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

  // --- Mutable Game State ---
  let phase: GamePhase = "lobby";
  let tileSize = DEFAULT_TILE_SIZE;
  let presetIndex = 1; // 3.2 x 3.2 m Living Room default for Desktop
  let xrPolygon: [number, number][] | null = null;
  let worldSeed = 42;
  let director!: DungeonDirector;
  let pauseOpen = false;
  let elevatorStepTimer = 0;
  let elevatorAutoArmed = false;
  let isDesktopActive = false;

  function computeFit(): PlayAreaFit {
    if (xrPolygon && xrPolygon.length >= 3) {
      return fitPlayAreaFromPolygon(xrPolygon, tileSize);
    }
    return fitPlayAreaFromPreset(DESKTOP_ROOM_PRESETS[presetIndex]!, tileSize);
  }

  function rebuildLobbyWorld(): void {
    const fit = computeFit();
    director = new DungeonDirector(fit, worldSeed);
    lantern.setTileSize(tileSize);
    reconciler.clear();
    elevator.stop();
    guard.reset(director.startNodeId, tileSize);
    lobby.root.visible = true;
    pausePanel.mesh.visible = false;
    pauseOpen = false;
    elevatorStepTimer = 0;
    elevatorAutoArmed = false;
    phase = "lobby";

    const isAr = renderer.xr.isPresenting && xrInput.getIsArPassthrough();
    lighting.applyLobbyMode(isAr);
    sound.setDungeonAmbience(0);

    lobby.rebuild(director, mats, isAr, {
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
        beginDescent();
      },
    });

    // Place Desktop player inside the room facing the in-bounds 3D SpatialPanel
    if (!renderer.xr.isPresenting) {
      const elev = lobby.getElevatorWorldPosition();
      const panelPos = lobby.menuPanel.mesh.position;
      // Stand partway between elevator and room center (strictly inside bounds, off the elevator tile)
      const dirX = elev.x - panelPos.x;
      const dirZ = elev.z - panelPos.z;
      const len = Math.hypot(dirX, dirZ) || 1;
      const spawnX = panelPos.x + (dirX / len) * Math.min(1.0, len * 0.72);
      const spawnZ = panelPos.z + (dirZ / len) * Math.min(1.0, len * 0.72);
      // Ensure Desktop spawn does not land directly on top of the elevator tile
      const dElev = Math.hypot(spawnX - elev.x, spawnZ - elev.z);
      const finalX = dElev < tileSize * 0.6 ? 0 : spawnX;
      const finalZ = dElev < tileSize * 0.6 ? 0 : spawnZ;
      desktopInput.setPositionAndLookAt(finalX, finalZ, panelPos.x, panelPos.z);
    }
  }

  function beginDescent(): void {
    if (phase !== "lobby" || director.capabilities.dominantSccSize === 0) return;
    phase = "descending";
    pauseOpen = false;
    pausePanel.mesh.visible = false;
    lobby.root.visible = false;

    const elevPos = gridToWorld(director.startTile, director.transform, 0);
    if (!renderer.xr.isPresenting) {
      desktopInput.setPositionXZ(elevPos.x, elevPos.z);
      desktopInput.requestPointerLock(renderer.domElement);
    }
    lantern.teleport(new THREE.Vector3(elevPos.x - 0.16, 1.15, elevPos.z - 0.2));

    // Pre-mount the 1-exit Start Chamber tiles underneath so arrival is instantaneous
    guard.reset(director.startNodeId, director.transform.tileSize);
    reconciler.sync(director, director.startNodeId);
    reconciler.root.visible = false;

    elevator.start(elevPos, director.transform.tileSize, director.transform.ceilingHeight, mats);
    sound.playElevatorDescent(3.0);
  }

  function finishDescent(): void {
    phase = "dungeon";
    reconciler.root.visible = true;
    lighting.applyDungeonMode(director.transform.tileSize);
    sound.setDungeonAmbience(0.065);
    refreshPausePanel();
  }

  function refreshPausePanel(extraLine = ""): void {
    const visited = director.getVisitedCount();
    const rooms = director.session.getRooms().length;
    pausePanel.setContent({
      title: "Impossible Descent",
      subtitle: "Dungeon Menu (M / Tab or Left Menu Button)",
      lines: [
        `Visited: ${visited} virtual tiles · ${rooms} chamber(s)`,
        `Tile Size: ${Math.round(tileSize * 100)} cm · Seed: ${worldSeed}`,
        extraLine || "Hold lantern in left hand along open corridors.",
      ],
      buttons: [
        {
          id: "resume",
          label: "Resume Exploration",
          x: 0.05,
          y: 0.48,
          w: 0.9,
          h: 0.13,
          primary: true,
          onClick: () => {
            sound.playUiClick();
            togglePause(false);
          },
        },
        {
          id: "steer_final",
          label: "Steer to Final Chamber (≤ 5 steps)",
          x: 0.05,
          y: 0.65,
          w: 0.9,
          h: 0.12,
          onClick: () => {
            sound.playUiClick();
            const res = director.steerToFinalRoom();
            reconciler.sync(director, guard.getActiveNodeId());
            refreshPausePanel(
              res
                ? `Final chamber linked in ${res.stepsTaken} step(s) ahead!`
                : "Final chamber already linked or unsupported on this grid."
            );
          },
        },
        {
          id: "return_lobby",
          label: "Return to Passthrough Lobby",
          x: 0.05,
          y: 0.81,
          w: 0.9,
          h: 0.12,
          onClick: () => {
            sound.playUiClick();
            desktopInput.exitPointerLock();
            rebuildLobbyWorld();
          },
        },
      ],
    });
  }

  function togglePause(force?: boolean): void {
    if (phase !== "dungeon") return;
    pauseOpen = force !== undefined ? force : !pauseOpen;
    pausePanel.mesh.visible = pauseOpen;
    if (pauseOpen) {
      refreshPausePanel();
      // Place floating pause panel 0.85 m directly in front of player's gaze
      const cam = renderer.xr.isPresenting ? renderer.xr.getCamera() : camera;
      const pos = new THREE.Vector3();
      const quat = new THREE.Quaternion();
      cam.getWorldPosition(pos);
      cam.getWorldQuaternion(quat);
      const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(quat);
      fwd.y = 0;
      if (fwd.lengthSq() < 1e-4) fwd.set(0, 0, -1);
      fwd.normalize();
      pausePanel.mesh.position.copy(pos).addScaledVector(fwd, 0.82);
      pausePanel.mesh.position.y = Math.max(1.15, pos.y - 0.05);
      pausePanel.mesh.lookAt(pos.x, pausePanel.mesh.position.y, pos.z);
      if (!renderer.xr.isPresenting) desktopInput.exitPointerLock();
    } else if (!renderer.xr.isPresenting) {
      desktopInput.requestPointerLock(renderer.domElement);
    }
  }

  desktopInput.setCallbacks(
    () => togglePause(),
    () => {
      minimap.toggle();
      if (director) minimap.render(director, guard.getActiveNodeId(), false, false);
    }
  );
  xrInput.setPauseCallback(() => togglePause());

  // --- Boot Overlay (Browser requires a DOM user gesture for WebXR & Web Audio) ---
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
        <button class="boot-btn" id="btn-desktop">Play on Desktop (WASD + Mouse Debug Mode)</button>
      </div>
      <div class="boot-meta">
        <span>Desktop: WASD walk · Mouse look · Wheel/Q/E lantern · G minimap · M menu</span>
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

  // Initial lobby world ready behind overlay
  rebuildLobbyWorld();

  // --- Main Render + Physics Loop (90 Hz WebXR / 60+ Hz Desktop) ---
  let prevTime = performance.now();
  renderer.setAnimationLoop((now) => {
    const dt = Math.min(0.05, Math.max(0.001, (now - prevTime) / 1000));
    prevTime = now;

    const inXr = renderer.xr.isPresenting;
    const showUiPointer = phase === "lobby" || pauseOpen;
    const desktopWallSlide =
      phase === "dungeon"
        ? (fx: number, fz: number, tx: number, tz: number) =>
            slideDesktopPosition(director, guard.getActiveNodeId(), fx, fz, tx, tz)
        : undefined;
    const input = inXr
      ? xrInput.update(camera, showUiPointer)
      : desktopInput.update(dt, isDesktopActive && !pauseOpen && phase !== "descending", desktopWallSlide);

    // In Desktop dungeon, left-clicking locks pointer when pause menu is closed
    if (!inXr && isDesktopActive && phase === "dungeon" && !pauseOpen && input.uiTriggerPressed && !desktopInput.isPointerLocked()) {
      desktopInput.requestPointerLock(renderer.domElement);
    }

    // Drive spring-coupled physical lantern & step Rapier physics
    lantern.updateTarget(input.lanternTargetPos, dt);
    physics.step(dt);
    lantern.syncVisual();

    if (phase === "lobby") {
      lobby.menuPanel.handleRay(input.uiRaycaster, input.uiTriggerPressed);
      const { onElevatorTile } = lobby.update(dt, input.headPos);
      // Only arm auto-descent once the player is observed OFF the elevator tile first
      // (prevents accidental instant descent if spawning on top of the elevator tile in VR!)
      if (!onElevatorTile) {
        elevatorAutoArmed = true;
        elevatorStepTimer = 0;
      } else if (elevatorAutoArmed && (isDesktopActive || inXr)) {
        elevatorStepTimer += dt;
        if (elevatorStepTimer > 1.5 && director.capabilities.dominantSccSize > 0) {
          elevatorStepTimer = 0;
          beginDescent();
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
        pausePanel.handleRay(input.uiRaycaster, input.uiTriggerPressed);
      }
      const res = guard.update(director, input.headPos, lantern.getWorldPosition(), dt);
      if (res.activeNodeChanged) {
        reconciler.sync(director, res.activeNodeId);
      }
      if (!inXr) {
        minimap.render(director, res.activeNodeId, res.lanternOffPath, res.headOutOfBounds);
        crosshair.style.display = desktopInput.isPointerLocked() && !pauseOpen ? "block" : "none";
        const warn = res.headOutOfBounds
          ? " | HEAD IN WALL — STEP BACK"
          : res.lanternOffPath
            ? " | RETURN LANTERN TO GLOWING TILE"
            : "";
        hudBar.textContent = `DUNGEON · Node #${res.activeNodeId} · Visited ${director.getVisitedCount()} · Q/E lantern · Alt clip · G map · M menu${warn}`;
      }
    }

    renderer.render(scene, camera);
  });
}

void bootstrap();
