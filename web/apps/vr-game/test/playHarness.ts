import * as THREE from "three";
import type { SoundEngine } from "../src/audio/soundEngine.js";
import { DESKTOP_ROOM_PRESETS, fitPlayAreaFromPreset, fitPlayAreaManualGrid } from "../src/core/playArea.js";
import { gridToWorld, type FrameInput, type HandSide, type HandState } from "../src/core/types.js";
import type { MechanismPart, WallKitId } from "../src/generators/core/types.js";
import { ensureGeneratorsRegistered } from "../src/generators/index.js";
import { gateKey } from "../src/generators/walls/passageGate.js";
import type { MaterialLibrary } from "../src/graphics/materialLibrary.js";
import { PhysicsWorld } from "../src/physics/physicsWorld.js";
import { DungeonDirector } from "../src/world/dungeonDirector.js";
import type { LiveItems } from "../src/world/liveItems.js";
import { TileReconciler } from "../src/world/tileReconciler.js";
import { WorldPropManager } from "../src/world/worldPropManager.js";

ensureGeneratorsRegistered();
const DARK = new THREE.Vector3(9, 0, 9), OPEN = new THREE.Quaternion();
export const WALKS = ["lab", "course", "works"] as const;

interface Inner {
  items: LiveItems;
  fixtureParts: MechanismPart[];
  hands: Record<HandSide, { visual: { glove: { mesh: THREE.Object3D } } }>;
  controls: { gripping(side: HandSide): boolean; gripPoint(side: HandSide): THREE.Vector3 | undefined };
}
/** Places of the closed hands. A hand in `open` only touches. */
type Hands = Partial<Record<HandSide, THREE.Vector3>>;

/**
 * One authored place with the player at `node`. The machines stand in the smallest room they fit in, where the walls on the
 * edge have nothing behind them. It has two simulated hands and everything they hear and feel. `kit` replaces
 * what stands on the east wall there.
 */
export async function place(mats: MaterialLibrary, mode: typeof WALKS[number], node?: number, kit?: WallKitId, engine?: SoundEngine) {
  const director = new DungeonDirector(mode === "works" ? fitPlayAreaManualGrid(4, 4, 0.5) : fitPlayAreaFromPreset(DESKTOP_ROOM_PRESETS[2]!, 0.5), 42, mode);
  let at = node ?? director.startNodeId;
  if (kit) {
    const { fixture } = director, planned = fixture!.fixtures.bind(fixture);
    fixture!.props = () => [];
    fixture!.fixtures = n => {
      const plan = planned(n);
      return n.id === at ? { ...plan, decoration: { ...plan.decoration, wallKits: { ...plan.decoration.wallKits, E: kit } } } : plan;
    };
  }
  // Whatever opened the gate behind it is gone.
  if (kit) director.mechanismProgress.set(gateKey(at), 1);
  const physics = await PhysicsWorld.create(), tiles = new TileReconciler(physics, mats);
  /** Cues and pulses since the start. */
  const sensed = { sounds: 0, pulses: 0 };
  const sound = new Proxy({}, { get: (_, key) => () => { if (String(key).startsWith("play")) sensed.sounds++; } }) as SoundEngine;
  const pulse = () => { sensed.pulses++; };
  const manager = new WorldPropManager(physics, mats, engine ?? sound, tiles.root), inner = manager as unknown as Inner;
  const lantern = new THREE.Vector3(0, -9, 0);
  let center = new THREE.Vector3(), before: Hands = {}, closed: Hands = {};
  const go = (to: number) => {
    tiles.sync(director, at = to);
    manager.sync(director, at, id => tiles.getTileMountAnchors(id), id => tiles.getSuspension(id), tiles.alcoves);
    center = gridToWorld(director.session.getNodes()[at]!.tile, director.transform, 1.6);
    tiles.root.updateMatrixWorld(true);
  };
  go(at);
  const frame = (hands: Hands = {}, { dark = false, open = {} as Hands, quat = OPEN } = {}) => {
    mats.setLanternFogPosition(dark ? DARK : center);
    physics.step(1 / 72);
    const state = (side: HandSide): HandState | undefined => {
      const pos = hands[side] ?? open[side] ?? closed[side], last = before[side];
      if (!pos) return;
      return { pos: pos.clone(), quat, aimDir: new THREE.Vector3(0, 1, 0), linearVel: last ? pos.clone().sub(last).multiplyScalar(72) : new THREE.Vector3(),
        gripDown: !!hands[side], gripPressed: !!hands[side] && !closed[side], gripReleased: !hands[side] && !!closed[side], triggerDown: false, triggerPressed: false, triggerReleased: false };
    };
    const leftHand = state("left"), rightHand = state("right");
    before = { left: leftHand?.pos ?? undefined, right: rightHand?.pos ?? undefined };
    closed = { ...hands };
    manager.update(1 / 72, { headPos: center, lanternTargetPos: center, leftHandPos: leftHand?.pos ?? null, rightHandPos: rightHand?.pos ?? null, leftHand, rightHand,
      uiRaycaster: new THREE.Raycaster(), uiTriggerDown: false, uiTriggerPressed: false, uiTriggerReleased: false, stickX: 0, stickY: 0,
    } as unknown as FrameInput, lantern, director, { pulseLeftHaptic: pulse, pulseRightHaptic: pulse }, false, at, tiles.mechanisms);
  };
  return { director, tiles, physics, manager, sensed, lantern, items: inner.items, go, frame, center: () => center,
    parts: () => [...tiles.mechanisms, ...inner.fixtureParts].filter(part => part.nodeId === at),
    glove: (side: HandSide = "right") => inner.hands[side].visual.glove.mesh.position,
    gripping: (side: HandSide = "right") => inner.controls.gripping(side), gripPoint: (side: HandSide = "right") => inner.controls.gripPoint(side),
    dispose: () => { manager.dispose(); tiles.clear(); } };
}
