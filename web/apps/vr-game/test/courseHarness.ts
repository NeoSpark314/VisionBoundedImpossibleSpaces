import * as THREE from "three";
import { vi } from "vitest";
import type { SoundEngine } from "../src/audio/soundEngine.js";
import { DESKTOP_ROOM_PRESETS, fitPlayAreaFromPreset } from "../src/core/playArea.js";
import { gridToWorld, type FrameInput, type HandState } from "../src/core/types.js";
import { MaterialLibrary } from "../src/graphics/materialLibrary.js";
import { PhysicsWorld } from "../src/physics/physicsWorld.js";
import type { PlannedProp } from "../src/world/contentPlanner.js";
import { DungeonDirector } from "../src/world/dungeonDirector.js";
import type { LiveItems } from "../src/world/liveItems.js";
import { TileReconciler } from "../src/world/tileReconciler.js";
import { WorldPropManager } from "../src/world/worldPropManager.js";

/** The authored course with the player at `node`, and `content` instead of what its tile normally holds. */
export async function course(node: number, content?: PlannedProp[]) {
  const physics = await PhysicsWorld.create();
  const mats = new MaterialLibrary(undefined, 128);
  const clanks: number[] = [], contact = vi.fn();
  const sound = new Proxy({}, { get: (_, key) => key === "playChainClank" ? (i: number) => clanks.push(i) : key === "playContact" ? contact : vi.fn() }) as SoundEngine;
  const director = new DungeonDirector(fitPlayAreaFromPreset(DESKTOP_ROOM_PRESETS[2]!, 0.5), 42, "course");
  if (content) {
    const { fixture } = director, planned = fixture!.props.bind(fixture);
    fixture!.props = (at, size, height) => at.id === node ? content : planned(at, size, height);
  }
  const tiles = new TileReconciler(physics, mats);
  const manager = new WorldPropManager(physics, mats, sound);
  tiles.sync(director, node);
  manager.sync(director, node, id => tiles.getTileMountAnchors(id), id => tiles.getSuspension(id), tiles.alcoves);
  const center = gridToWorld(director.session.getNodes()[node]!.tile, director.transform, 0);
  mats.setLanternFogPosition(center);
  const haptics = { pulseLeftHaptic: vi.fn(), pulseRightHaptic: vi.fn() };
  const frame = (head: THREE.Vector3, hands: Partial<Record<"leftHand" | "rightHand", HandState>> = {}, desktop = false) => {
    physics.step(1 / 60);
    manager.update(1 / 60, {
      headPos: head, lanternTargetPos: head, leftHandPos: hands.leftHand?.pos ?? null, rightHandPos: desktop ? null : hands.rightHand?.pos ?? null,
      ...hands, uiRaycaster: new THREE.Raycaster(), uiTriggerDown: false, uiTriggerPressed: false, uiTriggerReleased: false,
      stickX: 0, stickY: 0,
    } as FrameInput, new THREE.Vector3(0, -9, 0), director, haptics, false, node);
  };
  const barrel = () => [...(manager as unknown as { items: LiveItems }).items.byId.values()].find(g => g.propId === "oak_barrel")!;
  const dispose = () => { manager.dispose(); tiles.clear(); mats.dispose(); };
  const { walls } = director.getVisibleWorld(node).cells.find(c => c.virtualNodeId === node)!;
  const open = new THREE.Vector3(+!walls.E - +!walls.W, 0, +!walls.S - +!walls.N);
  /** Where the lantern shines. It starts in the middle of the tile. */
  const light = (at: THREE.Vector3) => mats.setLanternFogPosition(at);
  return { physics, light, mats, sound, director, haptics, contact, manager, open, center, frame, barrel, clanks, dispose };
}

export const grab = (pos: THREE.Vector3, first: boolean): HandState => ({
  pos, quat: new THREE.Quaternion(), aimDir: new THREE.Vector3(0, -1, 0), linearVel: new THREE.Vector3(),
  gripDown: true, gripPressed: first, gripReleased: false, triggerDown: false, triggerPressed: false, triggerReleased: false,
});
