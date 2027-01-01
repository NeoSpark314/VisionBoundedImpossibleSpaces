import type { RenderQuality } from "../graphics/renderQuality.js";
import type { FrameMeter } from "../graphics/frameMeter.js";
import type * as THREE from "three";
import type { SoundEngine } from "../audio/soundEngine.js";
import type { DebugConfig } from "./debugConfig.js";
import type { PlaySpaceManager } from "./playSpaceStorage.js";
import type { FrameInput, GamePhase } from "./types.js";
import type { LightingRig } from "../graphics/lighting.js";
import type { MaterialLibrary } from "../graphics/materialLibrary.js";
import type { VistaSystem } from "../graphics/vista/vistaSystem.js";
import type { DecorationOverrides } from "../graphics/biomeGrammar.js";
import type { IXrRuntime } from "../input/xrRuntime.js";
import type { LanternCarry } from "../world/lanternCarry.js";
import type { LanternRig } from "../physics/lanternRig.js";
import type { PhysicsWorld } from "../physics/physicsWorld.js";
import type { ElevatorRig } from "../scenes/elevatorRig.js";
import type { OpenAirLiftRig } from "../scenes/openAirLiftRig.js";
import type { LobbyScene } from "../scenes/lobbyScene.js";
import type { PauseMenu } from "../scenes/pauseMenu.js";
import type { DesktopHud } from "../ui/bootOverlay.js";
import type { DebugMinimap } from "../ui/debugMinimap.js";
import type { DebugPanel } from "../ui/debugPanel.js";
import type { DungeonDirector } from "../world/dungeonDirector.js";
import type { ProgressionGuard } from "../world/progressionGuard.js";
import type { TileReconciler } from "../world/tileReconciler.js";
import type { WorldPropManager } from "../world/worldPropManager.js";

/**
 * Shared VR-first engine services injected into phase controllers.
 * Controllers interact ONLY with `getRuntime(): IXrRuntime` — never with raw Desktop vs XR drivers.
 */
export interface GameServices {
  readonly quality: RenderQuality;
  readonly meter: FrameMeter;
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly physics: PhysicsWorld;
  readonly sound: SoundEngine;
  readonly mats: MaterialLibrary;
  readonly lighting: LightingRig;
  readonly vista: VistaSystem;
  readonly carry: LanternCarry;
  readonly lantern: LanternRig;
  readonly reconciler: TileReconciler;
  readonly worldProps: WorldPropManager;
  readonly guard: ProgressionGuard;
  readonly lobby: LobbyScene;
  readonly elevator: ElevatorRig;
  readonly openAirLift: OpenAirLiftRig;
  readonly pauseMenu: PauseMenu;
  readonly debugPanel: DebugPanel;
  readonly minimap: DebugMinimap;
  readonly desktopHud: DesktopHud;
  readonly playSpace: PlaySpaceManager;
  readonly debug: DebugConfig;
  getRuntime(): IXrRuntime;
  /** Switches between passthrough and VR. Undefined where the headset or emulator cannot. */
  getViewSwitch(): (() => void) | undefined;
  getDirector(): DungeonDirector;
  setDirector(director: DungeonDirector): void;
  getWorldSeed(): number;
  setWorldSeed(seed: number): void;
  getDecoOverrides(): DecorationOverrides;
  toggleDebugMode(): void;
  enterLobby(notice?: string, preserveMenuTransform?: boolean): void;
  /** Begin physical descent from lobby (strictly requires standing on the lift). */
  beginDescent(skipAnimation: boolean): void;
  /** Begin seamless Mid-Dungeon Open-Air Vista Lift ride from Floor d to Floor d+1. */
  beginDepthDescent(): void;
  finishDescent(): void;
}

/** Uniform VR-first lifecycle contract implemented by each phase controller. */
export interface GamePhaseController {
  readonly phase: GamePhase;
  update(dt: number, input: FrameInput): void;
  exit(): void;
}
