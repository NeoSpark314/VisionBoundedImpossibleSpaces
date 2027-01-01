import * as THREE from "three";
import { afterAll, expect, it, vi } from "vitest";
import type { SoundEngine } from "../src/audio/soundEngine.js";
import { DESKTOP_ROOM_PRESETS, fitPlayAreaFromPreset } from "../src/core/playArea.js";
import { gridToWorld, type FrameInput, type HandSide, type HandState } from "../src/core/types.js";
import { listWallKits } from "../src/generators/core/registry.js";
import type { MechanismPart, WallKitId } from "../src/generators/core/types.js";
import { ensureGeneratorsRegistered } from "../src/generators/index.js";
import { listItemBehaviors } from "../src/generators/props/items.js";
import { MaterialLibrary } from "../src/graphics/materialLibrary.js";
import { mechanisms } from "../src/mechanisms/registry.js";
import { HOIST, SCALE } from "../src/mechanisms/works.js";
import { PhysicsWorld } from "../src/physics/physicsWorld.js";
import { DungeonDirector } from "../src/world/dungeonDirector.js";
import type { LiveItems } from "../src/world/liveItems.js";
import { TileReconciler } from "../src/world/tileReconciler.js";
import { WorldPropManager } from "../src/world/worldPropManager.js";

ensureGeneratorsRegistered();
const mats = new MaterialLibrary(undefined, 64);
afterAll(() => mats.dispose());
const DARK = new THREE.Vector3(9, 0, 9);

/** One authored place with the player at `node`. `kit` replaces what stands on the east wall there. */
async function place(mode: "lab" | "course" | "works", node?: number, kit?: WallKitId) {
  const director = new DungeonDirector(fitPlayAreaFromPreset(DESKTOP_ROOM_PRESETS[2]!, 0.5), 42, mode);
  let at = node ?? director.startNodeId;
  if (kit) {
    const { fixture } = director, planned = fixture!.fixtures.bind(fixture);
    fixture!.props = () => [];
    fixture!.fixtures = n => {
      const plan = planned(n);
      return n.id === at ? { ...plan, decoration: { ...plan.decoration, wallKits: { ...plan.decoration.wallKits, E: kit } } } : plan;
    };
  }
  const physics = await PhysicsWorld.create(), tiles = new TileReconciler(physics, mats);
  const manager = new WorldPropManager(physics, mats, new Proxy({}, { get: () => vi.fn() }) as SoundEngine);
  const inner = manager as unknown as { items: LiveItems; fixtureParts: MechanismPart[]; controls: { gripping(side: HandSide): boolean } };
  let center = new THREE.Vector3(), held = false;
  const go = (to: number) => {
    tiles.sync(director, at = to);
    manager.sync(director, at, id => tiles.getTileMountAnchors(id), id => tiles.getSuspension(id), tiles.alcoves);
    center = gridToWorld(director.session.getNodes()[at]!.tile, director.transform, 1.6);
    tiles.root.updateMatrixWorld(true);
  };
  go(at);
  const frame = (pos?: THREE.Vector3, dark = false) => {
    mats.setLanternFogPosition(dark ? DARK : center);
    physics.step(1 / 72);
    const hand = (pos || held) ? { pos: (pos ?? center).clone(), quat: new THREE.Quaternion(), aimDir: new THREE.Vector3(0, 1, 0), linearVel: new THREE.Vector3(),
      gripDown: !!pos, gripPressed: !!pos && !held, gripReleased: !pos, triggerDown: false, triggerPressed: false, triggerReleased: false } as HandState : undefined;
    held = !!pos;
    manager.update(1 / 72, { headPos: center, lanternTargetPos: center, leftHandPos: null, rightHandPos: hand?.pos ?? null, rightHand: hand,
      uiRaycaster: new THREE.Raycaster(), uiTriggerDown: false, uiTriggerPressed: false, uiTriggerReleased: false, stickX: 0, stickY: 0,
    } as unknown as FrameInput, new THREE.Vector3(0, -9, 0), director, { pulseLeftHaptic: vi.fn(), pulseRightHaptic: vi.fn() }, false, at, tiles.mechanisms);
  };
  return { director, tiles, physics, items: inner.items, parts: () => [...tiles.mechanisms, ...inner.fixtureParts], go, frame, center: () => center,
    gripping: () => inner.controls.gripping("right"), dispose: () => { manager.dispose(); tiles.clear(); } };
}

it("gets back everything that was dropped into an opening of a wall, in the light and in the dark", async () => {
  const lost: string[] = [], openings = new Set<string>();
  let tried = 0;
  for (const { id: kit } of listWallKits()) {
    const w = await place("works", 1, kit);
    const hole = w.tiles.alcoves.find(a => a.nodeId === 1 && Math.abs(Math.sin(a.rotationYaw) + 1) < 0.01);
    if (hole) openings.add(kit);
    for (const [n, { model: { id } }] of (hole ? listItemBehaviors() : []).entries()) {
      const name = `reach_${n}`, back = new THREE.Vector3((hole!.halfExtents.z - 0.04) * 0.3, 0, 0);
      w.items.spawn(name, id, n, 1, hole!.center.clone().add(back).setY(hole!.center.y - hole!.halfExtents.y + 0.04), 0.4, w.director.getNodeState(1));
      const item = w.items.byId.get(name)!;
      for (let i = 0; i < 90; i++) w.frame();
      // Spilled or broken.
      if (item.disposed) continue;
      const middle = new THREE.Vector3().copy(item.body.worldCom());
      // Too big for this hole, or rolled out of it.
      const fits = [hole!.halfExtents.z, hole!.halfExtents.y, hole!.halfExtents.x].every((h, axis) => Math.abs(middle.getComponent(axis) - hole!.center.getComponent(axis)) < h);
      if (fits) for (const dark of [false, true]) {
        tried++;
        // A handle may be in front of its middle, and then a hand takes it a little beside that.
        for (const side of [0, -0.06, 0.06]) {
          if (item.held) break;
          for (let i = 0; i < 20; i++) w.frame();
          w.frame(new THREE.Vector3().copy(item.body.worldCom()).add(new THREE.Vector3(-0.03, 0, side)), dark);
        }
        if (!item.held) lost.push(`${id} in ${kit}${dark ? " in the dark" : ""}`);
        for (let i = 0; i < 20; i++) w.frame();
      }
      w.items.remove(item);
    }
    w.dispose();
  }
  expect(tried).toBeGreaterThan(200);
  expect(lost).toEqual([]);
  expect([...openings]).toEqual(expect.arrayContaining(["gear_machine", "chain_hoist", "weigh_basket", "concave_niche"]));
}, 60_000);

/** Where a hand takes hold of `part`. */
function hold(part: MechanismPart) {
  const local = part.kind === "hoist" ? new THREE.Vector3(HOIST.strand, 0, HOIST.depth) : part.kind === "scale" ? new THREE.Vector3(0, SCALE.rim, SCALE.front)
    : mechanisms[part.kind].gripAt?.(0, new THREE.Vector3());
  if (local) return part.root.localToWorld(local);
  return (part.grip ?? part.root).getWorldPosition(new THREE.Vector3());
}

it("works every part by hand in the dark just as in the light", async () => {
  const seen = new Set<string>(), only: string[] = [], slipped: string[] = [];
  for (const mode of ["lab", "course", "works"] as const) {
    const w = await place(mode);
    for (const { id } of w.director.session.getNodes()) {
      w.go(id);
      for (const part of w.parts().filter(p => p.nodeId === id && mechanisms[p.kind].requiresGrip)) {
        const [light, dark] = [false, true].map(dark => {
          w.director.mechanismProgress.clear();
          // An axle has something to take only while a gear sits on it.
          if (part.seats) w.director.mechanismProgress.set(part.key, 1);
          w.frame();
          w.frame(hold(part), dark);
          const moved = part.seats && w.director.mechanismProgress.get(part.key) === 0;
          const took = w.gripping() || moved;
          // A real hand meets no wall and no weight. It may get well ahead of what it holds, and still holds it. A clamp snaps free.
          if (w.gripping() && part.kind !== "clamp") for (const [axis, by] of [[2, -0.1], [2, 0.14], [0, 0.1]] as const) {
            const off = hold(part).sub(part.root.localToWorld(new THREE.Vector3())).add(part.root.localToWorld(new THREE.Vector3().setComponent(axis, by)));
            w.frame(off, dark);
            if (!w.gripping() && w.director.mechanismProgress.get(part.key) !== 1) slipped.push(`${part.kind} at ${mode} ${id}`);
          }
          w.frame();
          return took;
        });
        if (light) seen.add(part.kind);
        if (light !== dark) only.push(`${part.kind} at ${mode} ${id}`);
      }
    }
    w.dispose();
  }
  expect(only).toEqual([]);
  expect(slipped).toEqual([]);
  // Brake and balcony door stand in places that none of these walks has.
  const all = Object.entries(mechanisms).filter(([kind, m]) => m.requiresGrip && kind !== "brake" && kind !== "balcony_door");
  expect([...seen].sort()).toEqual(all.map(([kind]) => kind).sort());
}, 60_000);
