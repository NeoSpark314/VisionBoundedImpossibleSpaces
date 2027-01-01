import * as THREE from "three";
import { afterAll, expect, it } from "vitest";
import { gridToWorld } from "../src/core/types.js";
import { listWallKits } from "../src/generators/core/registry.js";
import type { MechanismPart } from "../src/generators/core/types.js";
import { listItemBehaviors } from "../src/generators/props/items.js";
import { MaterialLibrary } from "../src/graphics/materialLibrary.js";
import { mechanisms } from "../src/mechanisms/registry.js";
import { bowAt } from "../src/mechanisms/keyhole.js";
import { HOIST, SCALE } from "../src/mechanisms/works.js";
import { place, WALKS } from "./playHarness.js";

const mats = new MaterialLibrary(undefined, 64);
afterAll(() => mats.dispose());

it("gets back everything that was dropped into an opening of a wall, in the light and in the dark", async () => {
  const lost: string[] = [], openings = new Set<string>();
  let tried = 0;
  for (const { id: kit } of listWallKits()) {
    const w = await place(mats, "works", 1, kit);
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
          w.frame({ right: new THREE.Vector3().copy(item.body.worldCom()).add(new THREE.Vector3(-0.03, 0, side)) }, { dark });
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
  if (part.kind === "keyhole") return part.root.localToWorld(new THREE.Vector3(0, 0, bowAt(0.02)));
  if (local) return part.root.localToWorld(local);
  return (part.grip ?? part.root).getWorldPosition(new THREE.Vector3());
}

it("works every part by hand in the dark just as in the light", async () => {
  const seen = new Set<string>(), only: string[] = [], slipped: string[] = [];
  for (const mode of WALKS) {
    const w = await place(mats, mode);
    for (const { id } of w.director.session.getNodes()) {
      w.go(id);
      for (const part of w.parts().filter(p => mechanisms[p.kind].requiresGrip)) {
        const [light, dark] = [false, true].map(dark => {
          w.director.mechanismProgress.clear();
          // An axle has something to take only while a gear sits on it.
          if (part.seats) w.director.mechanismProgress.set(part.key, part.kind === "keyhole" ? 0.02 : 1);
          w.frame();
          w.frame({ right: hold(part) }, { dark });
          const moved = part.kind === "axle" && w.director.mechanismProgress.get(part.key) === 0;
          const took = w.gripping() || moved;
          // A real hand meets no wall and no weight. It may get well ahead of what it holds, and still holds it. A clamp snaps free, and a key comes out.
          if (w.gripping() && part.kind !== "clamp" && part.kind !== "keyhole") for (const [axis, by] of [[2, -0.1], [2, 0.14], [0, 0.1]] as const) {
            const off = hold(part).sub(part.root.localToWorld(new THREE.Vector3())).add(part.root.localToWorld(new THREE.Vector3().setComponent(axis, by)));
            w.frame({ right: off }, { dark });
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
  // The balcony door stands in a place that none of these walks has.
  const all = Object.entries(mechanisms).filter(([kind, m]) => m.requiresGrip && kind !== "balcony_door");
  expect([...seen].sort()).toEqual(all.map(([kind]) => kind).sort());
}, 60_000);

it("shows every handle to people of any height who stand in the middle of the tile", async () => {
  const hidden: string[] = [], seen = new Set<string>();
  for (const mode of WALKS) {
    const w = await place(mats, mode);
    for (const { id } of w.director.session.getNodes()) {
      w.go(id);
      for (const part of w.parts().filter(p => mechanisms[p.kind].requiresGrip && p.nodeId === id)) {
        if (part.seats) continue;
        for (const tall of [1.45, 1.8]) {
          const eye = w.center().clone().setY(tall), to = hold(part), ray = new THREE.Raycaster(eye, to.clone().sub(eye).normalize(), 0.02);
          const first = ray.intersectObject(w.tiles.root, true).find(hit => hit.object.visible && (hit.object as THREE.Mesh).isMesh);
          seen.add(part.kind);
          if (first && first.distance < eye.distanceTo(to) - 0.08) hidden.push(`${part.kind} at ${mode} ${id} from ${tall}: ${(eye.distanceTo(to) - first.distance).toFixed(2)} m`);
        }
      }
    }
    w.dispose();
  }
  expect(hidden).toEqual([]);
  expect(seen).toContain("maw");
}, 60_000);

it("puts every gate machine where it fits in the smallest room, and where nobody turns their back on its gate", async () => {
  const w = await place(mats, "works"), nodes = w.director.session.getNodes(), gateNodes = w.director.fixture!.gateNodes!;
  for (const gate of gateNodes) {
    w.go(gate - 1);
    const machine = w.parts().find(p => p.lift);
    expect(machine, `machine of gate ${gate}`).toBeDefined();
    const out = new THREE.Vector3(0, 0, 1).transformDirection(machine!.root.matrixWorld), [a, b] = [nodes[gate - 1]!.tile, nodes[gate]!.tile];
    const ahead = gridToWorld(b, w.director.transform, 0).sub(gridToWorld(a, w.director.transform, 0)).normalize();
    expect(out.dot(ahead)).toBeLessThan(0.5);
  }
  w.dispose();
});
