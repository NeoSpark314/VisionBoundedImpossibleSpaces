import { RenderQuality } from "../graphics/renderQuality.js";
import { FrameMeter } from "../graphics/frameMeter.js";
import * as THREE from "three";
import { SoundEngine } from "../audio/soundEngine.js";
import { loadDebugConfig, saveDebugConfig, type DebugConfig } from "./debugConfig.js";
import type { GameServices } from "./phaseController.js";
import { PlaySpaceManager } from "./playSpaceStorage.js";
import { DEFAULT_TILE_SIZE, gridToWorld, worldToTile, type GamePhase } from "./types.js";
import type { DecorationOverrides } from "../graphics/biomeGrammar.js";
import { LightingRig } from "../graphics/lighting.js";
import { AmbientDust, AmbientWaterDrips } from "../graphics/atmosphere.js";
import { MaterialLibrary } from "../graphics/materialLibrary.js";
import { VistaSystem } from "../graphics/vista/vistaSystem.js";
import { DesktopInput } from "../input/desktopInput.js";
import { XrInput } from "../input/xrInput.js";
import { DesktopXrEmulator, WebXrRuntime, type IXrRuntime } from "../input/xrRuntime.js";
import { LanternCarry } from "../world/lanternCarry.js";
import { LanternRig } from "../physics/lanternRig.js";
import { PhysicsWorld } from "../physics/physicsWorld.js";
import { DescentController } from "../scenes/descentController.js";
import { DungeonController } from "../scenes/dungeonController.js";
import { ElevatorRig } from "../scenes/elevatorRig.js";
import { OpenAirLiftRig } from "../scenes/openAirLiftRig.js";
import { LobbyController } from "../scenes/lobbyController.js";
import { LobbyScene } from "../scenes/lobbyScene.js";
import { PauseMenu } from "../scenes/pauseMenu.js";
import { WelcomeLift } from "../scenes/welcomeLift.js";
import { DesktopHud, desktopShortcut, detectMode, presentEntry, showBootFailure, type EntryMode } from "../ui/bootOverlay.js";
import { DebugMinimap } from "../ui/debugMinimap.js";
import { DebugPanel } from "../ui/debugPanel.js";
import type { DungeonDirector } from "../world/dungeonDirector.js";
import { ProgressionGuard } from "../world/progressionGuard.js";
import { TileReconciler } from "../world/tileReconciler.js";
import { WorldPropManager } from "../world/worldPropManager.js";

/** Lets a test page play the whole game with its own renderer and scripted input. */
export interface GameHost {
  readonly renderer?: THREE.WebGLRenderer;
  readonly runtime?: IXrRuntime;
  readonly mode?: Promise<EntryMode>;
}

/**
 * Top-level VR-First game application container & phase state machine.
 *
 * Swaps cleanly between `WebXrRuntime` (real WebXR headset) and `DesktopXrEmulator`
 * (Desktop testing emulator) behind a single `IXrRuntime` interface so all gameplay
 * controllers execute one identical, zero-teleport VR codepath.
 */
export class GameApp {
  readonly services: GameServices;
  private readonly desktopInput: DesktopInput;
  private readonly xrInput: XrInput;
  private readonly emulatorRuntime: DesktopXrEmulator;
  private readonly webXrRuntime: WebXrRuntime;
  private readonly lobbyCtrl: LobbyController;
  private readonly descentCtrl: DescentController;
  private readonly dungeonCtrl: DungeonController;
  private readonly ambientDust: AmbientDust;
  private readonly ambientWaterDrips: AmbientWaterDrips;

  private activeRuntime: IXrRuntime;
  private phase: GamePhase = "lobby";
  private director!: DungeonDirector;
  private worldSeed = 42;
  private welcome?: WelcomeLift;
  private sessionGeneration = 0;
  private prevTime = performance.now();
  private elapsedSec = 0;

  private constructor(
    services: GameServices,
    desktopInput: DesktopInput,
    xrInput: XrInput,
    emulatorRuntime: DesktopXrEmulator,
    webXrRuntime: WebXrRuntime,
    ambientDust: AmbientDust,
    ambientWaterDrips: AmbientWaterDrips,
    host: GameHost
  ) {
    this.services = services;
    this.desktopInput = desktopInput;
    this.xrInput = xrInput;
    this.emulatorRuntime = emulatorRuntime;
    this.webXrRuntime = webXrRuntime;
    this.ambientDust = ambientDust;
    this.ambientWaterDrips = ambientWaterDrips;
    this.activeRuntime = host.runtime ?? emulatorRuntime;

    this.lobbyCtrl = new LobbyController(services);
    this.descentCtrl = new DescentController(services);
    this.dungeonCtrl = new DungeonController(services);

    // Wire tactile hover audio + XR micro-haptics onto all SpatialPanels
    const onPanelHover = (): void => {
      this.services.sound.playUiHover();
      this.activeRuntime.pulseRightHaptic(0.12, 14);
    };
    this.services.lobby.menuPanel.setHoverCallback(onPanelHover);
    this.services.pauseMenu.panel.setHoverCallback(onPanelHover);
    this.services.debugPanel.panel.setHoverCallback(onPanelHover);
  }

  static async create(bootOverlay: HTMLElement, hudOverlay: HTMLElement, host: GameHost = {}): Promise<GameApp> {
    const renderer = host.renderer ?? new THREE.WebGLRenderer({ antialias: true, alpha: true, stencil: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.xr.enabled = true;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    document.body.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.05, 180);

    const physics = await PhysicsWorld.create();
    const sound = new SoundEngine();
    const mats = new MaterialLibrary(renderer, 1024);
    const quality = new RenderQuality(new URLSearchParams(location.search));
    const meter = new FrameMeter(renderer);
    renderer.shadowMap.type = THREE.PCFShadowMap;
    const lighting = new LightingRig(scene, renderer);

    const desktopInput = new DesktopInput(camera, renderer.domElement);
    scene.add(desktopInput.playerRig);
    const xrInput = new XrInput(renderer, desktopInput.playerRig);

    const emulatorRuntime = new DesktopXrEmulator(desktopInput, renderer.domElement);
    const webXrRuntime = new WebXrRuntime(xrInput, camera);

    const lantern = new LanternRig(physics, sound, mats.brass, mats.lanternGlass, DEFAULT_TILE_SIZE);
    scene.add(lantern.group);
    scene.add(lantern.handLagGroup);

    const reconciler = new TileReconciler(physics, mats);
    scene.add(reconciler.root);

    const vista = new VistaSystem(mats);
    scene.add(vista.root);

    const worldProps = new WorldPropManager(physics, mats, sound, reconciler.root);
    worldProps.root.visible = false;
    scene.add(worldProps.root);

    const ambientDust = new AmbientDust(mats);
    scene.add(ambientDust.mesh);

    const ambientWaterDrips = new AmbientWaterDrips(mats);
    scene.add(ambientWaterDrips.mesh);

    const guard = new ProgressionGuard();
    scene.add(guard.beaconGroup);
    scene.add(guard.blackoutSphere);

    const lobby = new LobbyScene();
    scene.add(lobby.root);

    const elevator = new ElevatorRig();
    scene.add(elevator.root, elevator.skylight);

    const openAirLift = new OpenAirLiftRig();
    scene.add(openAirLift.root);

    const pauseMenu = new PauseMenu();
    scene.add(pauseMenu.panel.mesh);

    const debugPanel = new DebugPanel();
    scene.add(debugPanel.panel.mesh);

    const minimap = new DebugMinimap();
    hudOverlay.appendChild(minimap.element);
    const desktopHud = new DesktopHud(hudOverlay);

    const debug: DebugConfig = loadDebugConfig();
    const playSpace = new PlaySpaceManager(emulatorRuntime.anchorService);

    let appRef!: GameApp;


    const services: GameServices = {
      meter, quality,
      renderer,
      scene,
      camera,
      physics,
      sound,
      mats,
      lighting,
      vista,
      lantern,
      carry: new LanternCarry(lantern,physics),
      reconciler,
      worldProps,
      guard,
      lobby,
      elevator,
      openAirLift,
      pauseMenu,
      debugPanel,
      minimap,
      desktopHud,
      playSpace,
      debug,
      getRuntime: () => appRef.activeRuntime,
      getDirector: () => appRef.director,
      setDirector: (d) => {
        appRef.director = d;
      },
      getWorldSeed: () => appRef.worldSeed,
      setWorldSeed: (seed) => {
        appRef.worldSeed = seed;
      },
      getDecoOverrides: (): DecorationOverrides => ({
        showcaseKits: debug.debugMode && debug.showcaseKits,
      }),
      toggleDebugMode: () => appRef.toggleDebugMode(),
      enterLobby: (notice = "", preserve = false) => appRef.enterLobby(notice, preserve),
      beginDescent: (skip) => appRef.beginDescent(skip),
      beginDepthDescent: () => appRef.beginDepthDescent(),
      finishDescent: () => appRef.finishDescent(),
    };

    appRef = new GameApp(services, desktopInput, xrInput, emulatorRuntime, webXrRuntime, ambientDust, ambientWaterDrips, host);
    await appRef.initBindings(bootOverlay, hudOverlay, host);
    return appRef;
  }

  private async initBindings(boot: HTMLElement, hud: HTMLElement, host: GameHost): Promise<void> {
    const s = this.services;

    const unlockOnce = (): void => {
      s.sound.unlock();
      window.removeEventListener("pointerdown", unlockOnce);
      window.removeEventListener("keydown", unlockOnce);
    };
    window.addEventListener("pointerdown", unlockOnce, { passive: true });
    window.addEventListener("keydown", unlockOnce, { passive: true });

    this.desktopInput.setCallbacks(
      () => {
        if (this.phase === "dungeon") this.dungeonCtrl.togglePause();
      },
      () => {
        if (this.phase === "dungeon" && s.debug.debugMode) {
          s.minimap.toggle();
          s.minimap.render(this.director, s.guard.getActiveNodeId(), false, false);
        }
      },
      () => {
        if (this.phase === "dungeon") {
          this.dungeonCtrl.toggleInspectorLightShortcut();
        }
      },
      () => {
        if (this.phase === "dungeon" && !this.dungeonCtrl.isPauseOpen() && this.activeRuntime.isEmulator) {
          this.dungeonCtrl.togglePause(true);
        }
      },
      () => this.toggleDebugMode(),
      () => {
        if (this.phase === "dungeon") this.dungeonCtrl.addBookmark();
      }
    );

    this.xrInput.setPauseCallback(() => {
      if (this.phase === "dungeon") this.dungeonCtrl.togglePause();
    });

    this.xrInput.setBookmarkCallback(() => {
      if (this.phase === "dungeon") this.dungeonCtrl.addBookmark();
    });

    this.xrInput.setRecenterCallback(() => {
      if (this.phase === "lobby") {
        const poly = this.activeRuntime.readBoundaryPolygon();
        if (poly && poly.length >= 3 && !s.playSpace.getState().isManual) {
          s.playSpace.autoFit(poly);
          this.lobbyCtrl.rebuild("", false);
        }
        this.lobbyCtrl.requestMenuAlign();
      }
    });

    const welcome = async (mode: Promise<EntryMode>) => {
      this.desktopInput.enabled = false;
      hud.hidden = true;
      boot.hidden = false;
      this.welcome = new WelcomeLift(s.mats, s.lobby.totals);
      presentEntry(boot, await mode, async choice => {
        s.sound.unlock();
        s.sound.playPedestalPress();
        if (choice !== "desktop") {
          const generation = this.sessionGeneration;
          try {
            const res = await this.xrInput.startSession(choice);
            if (generation !== this.sessionGeneration) return;
            // Avoid lantern shadow crashes on visionOS Safari.
            const ua = navigator.userAgent;
            s.quality.suppressShadows = /Safari/.test(ua) && !/Chrome|Chromium|Edg|OculusBrowser/.test(ua);
            this.desktopInput.resetForXr();
            this.activeRuntime = this.webXrRuntime;
            s.playSpace.setAnchorService(this.activeRuntime.anchorService);
            await s.playSpace.initializeFromBoundary(res.polygon);
            if (generation !== this.sessionGeneration) return;
            this.lobbyCtrl.requestMenuAlign();
            s.desktopHud.setVisible(false);
            s.minimap.setVisible(false);
            this.enterLobby();
          } catch (error) {
            if (generation !== this.sessionGeneration) return;
            await s.renderer.xr.getSession()?.end().catch(() => {});
            throw error;
          }
        } else {
          this.desktopInput.enabled = true;
          hud.hidden = false;
          s.desktopHud.setVisible(true);
        }
        this.welcome?.dispose();
        this.welcome = undefined;
        boot.hidden = true;
        boot.classList.remove("ready");
      });
    };

    if (!host.runtime) s.renderer.xr.addEventListener("sessionend", () => {
      this.sessionGeneration++;
      this.xrInput.onSessionEnded();
      s.quality.suppressShadows = false;
      this.activeRuntime = this.emulatorRuntime;
      this.desktopInput.setPositionAndLookAt(0, 1.05, 0, -.8);
      s.playSpace.setAnchorService(this.activeRuntime.anchorService);
      void s.playSpace.initializeFromBoundary(this.activeRuntime.readBoundaryPolygon()).then(() => {
        this.enterLobby();
        this.welcome?.dispose();
        return welcome(detectMode(navigator.xr));
      }).catch(error => showBootFailure(boot, error));
    });

    window.addEventListener("resize", () => {
      s.camera.aspect = window.innerWidth / window.innerHeight;
      s.camera.updateProjectionMatrix();
      s.renderer.setSize(window.innerWidth, window.innerHeight);
      this.welcome?.resize();
    });

    // Boot cleanly via the exact same boundary initialization flow as WebXR
    await s.playSpace.initializeFromBoundary(this.activeRuntime.readBoundaryPolygon());
    this.enterLobby();
    const params = new URLSearchParams(location.search);
    const mode = host.runtime ? Promise.resolve<EntryMode>("desktop") : host.mode ?? detectMode(navigator.xr);
    const shortcut = await desktopShortcut(params, mode);
    if (!host.runtime && !shortcut) {
      void welcome(mode).catch(error => showBootFailure(boot, error));
    } else {
      boot.hidden = true;
      hud.hidden = false;
      s.desktopHud.setVisible(true);
    }

    // URL convenience `?debug=1&skip=1`, `?lab=1&skip=1`, `?course=1&skip=1` in Desktop Emulator Mode only
    if (shortcut && ((s.debug.debugMode && s.debug.skipElevator) || (this.director.fixture && params.get("skip") === "1")) && this.activeRuntime.emulatorWarpTo) {
      const elevPos = gridToWorld(this.director.startTile, this.director.transform, 0);
      const nodes = this.director.session.getNodes();
      const firstNbr = this.director.session.getNeighbors(this.director.startNodeId)[0];
      if (this.director.lab) {
        const yaw = this.director.transform.rotationYaw ?? 0;
        this.desktopInput.setPositionAndLookAt(elevPos.x, elevPos.z, elevPos.x - Math.sin(yaw), elevPos.z - Math.cos(yaw), -.69);
      } else if (firstNbr !== undefined && nodes[firstNbr]) {
        const nbrPos = gridToWorld(nodes[firstNbr]!.tile, this.director.transform, 0);
        this.activeRuntime.emulatorWarpTo(elevPos.x, elevPos.z, nbrPos.x, nbrPos.z);
      } else {
        this.activeRuntime.emulatorWarpTo(elevPos.x, elevPos.z);
      }
      this.beginDescent(true);
    }

    this.prevTime = performance.now();
    s.renderer.setAnimationLoop((now, xrFrame) => this.tick(now, xrFrame ?? null));
  }

  private toggleDebugMode(): void {
    const s = this.services;
    s.debug.debugMode = !s.debug.debugMode;
    saveDebugConfig(s.debug);
    s.sound.playDebugToggle(s.debug.debugMode);
    this.activeRuntime.pulseRightHaptic(0.28, 30);

    if (this.phase === "lobby") {
      this.lobbyCtrl.refreshDebugDrawer();
    } else if (this.phase === "dungeon") {
      this.dungeonCtrl.onDebugModeChanged();
    }
  }

  private enterLobby(notice = "", preserveMenuTransform = false): void {
    if (this.phase === "dungeon") this.dungeonCtrl.exit();
    if (this.phase === "descending") this.descentCtrl.exit();
    this.phase = "lobby";
    this.desktopInput.resetLampGrip();
    this.lobbyCtrl.enter(notice, preserveMenuTransform);
  }

  /**
   * Strict VR-first physical descent rule:
   * Players MUST be standing on the lift (both in VR and in Desktop Emulator)
   * unless an explicit Emulator-only dev shortcut already positioned the simulated avatar there.
   */
  private beginDescent(skipAnimation: boolean): void {
    if (this.director.capabilities.dominantSccSize === 0) return;

    const elevPos = gridToWorld(this.director.startTile, this.director.transform, 0);
    const headPos = this.activeRuntime.getHeadPose().pos;
    const onLift =
      Math.hypot(headPos.x - elevPos.x, headPos.z - elevPos.z) <
      Math.max(0.46, this.director.transform.tileSize * 0.78);

    let entry = this.director.startNodeId;
    if (skipAnimation && this.director.fixture) {
      const tile = worldToTile(headPos, this.director.transform)?.tile;
      if (this.director.lab) {
        entry = this.director.session.getNodes().findIndex(n => n.tile[0] === tile?.[0] && n.tile[1] === tile?.[1]);
        if (entry < 0) {
          this.lobbyCtrl.rebuild("Stand inside the lab footprint and try again.", true);
          return;
        }
      } else if (!onLift) {
        this.lobbyCtrl.rebuild("Stand on the test course start tile", true);
        return;
      }
    } else if (!onLift) {
      this.lobbyCtrl.rebuild("Walk onto the lift first to descend.", true);
      return;
    }

    if (this.phase === "dungeon") this.dungeonCtrl.exit();
    this.lobbyCtrl.exit();
    this.phase = "descending";
    this.descentCtrl.enter(skipAnimation, entry);
  }

  private beginDepthDescent(): void {
    if (this.phase !== "dungeon") return;
    const activeNodeId = this.services.guard.getActiveNodeId();
    if (!this.director.isDepthLift(activeNodeId)) return;
    this.dungeonCtrl.suspendForLift();
    this.phase = "descending";
    const started = this.director.isFinalFloor
      ? this.descentCtrl.enterSurfaceReturn()
      : this.descentCtrl.enterMidDungeon(activeNodeId);
    if (!started) {
      this.phase = "dungeon";
      this.dungeonCtrl.enter();
    }
  }

  private finishDescent(): void {
    this.phase = "dungeon";
    this.dungeonCtrl.enter();
  }

  get currentPhase(): GamePhase { return this.phase; }

  /** Simulate and draw one frame. */
  tick(now: number, xrFrame: XRFrame | null): void {
    const dt = Math.min(0.05, Math.max(0.001, (now - this.prevTime) / 1000));
    this.prevTime = now;
    this.elapsedSec += dt;

    const s = this.services;
    const runtime = this.activeRuntime;
    s.mats.setFogTime(this.elapsedSec);

    if (this.welcome) {
      // The XR session can already be presenting while its boundary is still being restored.
      if (!xrFrame && !s.renderer.xr.isPresenting) {
        this.lobbyCtrl.warmup();
        this.welcome.render(s.renderer, dt);
      }
      return;
    }

    // Poll Tier 1 WebXR Persistent Anchor pose while in Lobby (never shifts dungeon mid-run)
    if (xrFrame) {
      const anchorPose = runtime.tickAnchor(xrFrame);
      if (anchorPose && this.phase === "lobby" && !s.carry.reserved && !this.lobbyCtrl.isDraggingHandle()) {
        if (s.playSpace.applyTrackedAnchorPose(anchorPose)) {
          this.lobbyCtrl.rebuild("", true);
        }
      }
    }

    const pauseOpen = this.phase === "dungeon" && this.dungeonCtrl.isPauseOpen();
    const showUiPointer = this.phase === "lobby" || pauseOpen;
    const headPose = runtime.getHeadPose();
    s.sound.setListener(headPose.pos, headPose.forwardXZ);
    const input = runtime.update(dt, {
      showUiPointer,
      allowEmulatorLocomotion:
        !pauseOpen && this.phase !== "descending" && !this.lobbyCtrl.isDraggingHandle(),
      dungeonExploreActive: this.phase === "dungeon" && !pauseOpen,
      emulatorWallSlide:
        this.phase === "dungeon"
          ? (fx, fz, tx, tz) => this.dungeonCtrl.slideEmulator(fx, fz, tx, tz)
          : undefined,
    });

    const midDungeonRide = this.phase === "descending" && this.descentCtrl.isMidDungeonRide;
    if (!pauseOpen) {
      if (this.phase === "dungeon" || midDungeonRide) this.dungeonCtrl.driveLantern(dt, input);
      s.physics.step(dt);
    }
    s.lantern.syncVisual(!!s.carry.owner);
    if (this.phase !== "dungeon") {
      const brake = this.phase === "lobby" ? s.lobby.pedestal.driver : undefined;
      s.worldProps.presentLiftHands(dt,input,s.carry.owner,s.lantern.getGripPosition(),brake,
        brake ? s.lobby.pedestal.grip() : undefined);
    }

    const lanternPos = s.lantern.getWorldPosition();
    if (this.phase !== "dungeon") {
      s.mats.setLanternFogPosition(lanternPos);
    }

    if (this.phase === "lobby") {
      this.lobbyCtrl.update(dt, input);
    } else if (this.phase === "descending") {
      this.descentCtrl.update(dt, input);
    } else if (this.phase === "dungeon") {
      this.dungeonCtrl.update(dt, input);
    }

    if (!pauseOpen) {
      const inDungeon = this.phase === "dungeon" || midDungeonRide;
      this.ambientDust.update(
        dt,
        inDungeon ? lanternPos : headPose.pos,
        inDungeon ? "dungeon" : "lobby",
        this.director.transform.tileSize,
        lanternPos
      );
      this.ambientWaterDrips.update(
        dt,
        s.reconciler.dripSites,
        inDungeon,
        lanternPos,
        this.director.transform.tileSize,
        (pos, intoWater) => s.sound.playWaterDrip(pos, intoWater)
      );
      if (inDungeon && s.reconciler.waterPositions.length > 0) {
        let nearest = s.reconciler.waterPositions[0]!;
        let bestSq = nearest.distanceToSquared(headPose.pos);
        for (let i = 1; i < s.reconciler.waterPositions.length; i++) {
          const wp = s.reconciler.waterPositions[i]!;
          const sq = wp.distanceToSquared(headPose.pos);
          if (sq < bestSq) {
            bestSq = sq;
            nearest = wp;
          }
        }
        s.sound.setWaterProximity(nearest);
      } else {
        s.sound.setWaterProximity(null);
      }
    }

    const sample = this.phase === "dungeon" && !s.pauseMenu.isOpen();
    if (sample) s.meter.begin();
    else s.renderer.info.reset();
    s.renderer.render(s.scene, s.camera);
    if (sample) s.meter.end(now);
  }
}
