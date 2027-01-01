import { byHand, findCase, inNext, machine, OBJECTS, PassageRoom, script, SETTLE, withGear } from "../../web/apps/vr-game/test/perf/cases.ts";

/** In front of the west wall. The lantern is held high, so that it lights the wall from above the picture. */
const atWall = () => ({ head: [0.12, 1.6, 0], yaw: 90, pitch: -15, lamp: [0.02, 1.86, 0.08], hand: { at: [0.1, 1.05, -0.2] } });
const WALL = { from: [0.46, 1.4, 0.02], look: [-0.3, 1.33, 0], fov: 46, near: 0.27 };
/** The same for what hangs lower. */
const LOW = { ...WALL, from: [0.46, 1.25, 0.02], look: [-0.3, 1.12, 0], fov: 52 };
const atLow = () => ({ ...atWall(), lamp: [0.02, 1.72, 0.1] });
const atChest = () => ({ head: [0, 1.6, 0.1], yaw: 0, pitch: -50, lamp: [-0.1, 1.05, -0.12], hand: { at: [0.16, 0.9, -0.1] } });

const lockedChest = byHand("key", ["keyhole"], { start: 0, props: inNext(() => [{ ...OBJECTS.chest()[0], locked: true }]) }, atChest, "", 3);
const keyInLock = { ...lockedChest, act(elapsed, world) {
  if (!elapsed) for (const part of world.mechanisms) if (part.kind === "keyhole") world.director.mechanismProgress.set(part.key, 0.02);
  lockedChest.act(elapsed, world);
} };

/** Plays nothing, only stands there. */
function still(plan, pose) {
  const room = new PassageRoom(plan);
  return { room, load: () => script(room, 4, pose) };
}
const basket = machine("weigh_basket");
const loadedBasket = still({ ...basket, props: node => [...basket.props(node), ...node === 1 ? [0, 1].map(i => (
  { id: "weight" + i, role: "grabbable", propId: "iron_weight", variantSeed: 0, localPos: [-0.35, 1.07, 0.05 - 0.1 * i], localYaw: 0.3 * i })) : []] }, () => ({ ...atLow(), lamp: [-0.08, 1.42, 0.17], hand: { at: [0.3, 0.6, -0.2] } }));

/** On a balcony above the cistern. The seed of the world decides which part of it lies there. */
function balcony(seed) {
  const room = new PassageRoom({ column: 0, bottom: 2, start: 2, walls: node => node === 2 ? { N: "cliff_parapet", W: "cliff_parapet" } : {} });
  const { fixture, ...clip } = script(room, 1, () => ({ head: [0, 1.6, 0], yaw: 0, pitch: 0, lamp: [0.1, 1.1, 0.1], hand: { at: [0.2, 0.9, 0.1] } }));
  return { room, load: () => ({ ...clip, fixture: { ...fixture, seed } }) };
}

/** Draws lines on the west wall with the chalk in the right hand. Points are metres to the right and up. */
function chalk(lines) {
  const from = [-0.1, 1.4, -0.16], speed = 0.2, room = new PassageRoom({ props: node => node === 1
    ? [{ id: "chalk", role: "grabbable", propId: "chalk_stub", variantSeed: 0, localPos: from, localYaw: 0.4 }] : [] });
  const path = [{ at: from, time: 0 }];
  const go = (at, pace) => { const last = path.at(-1); path.push({ at, time: last.time + Math.max(0.02, Math.hypot(...at.map((n, i) => n - last.at[i])) / pace) }); };
  for (const line of lines) {
    const place = ([right, up], off = 0) => [-0.23 + off, 1.3 + up, -right];
    go(place(line[0], 0.13), 0.5);
    for (const point of line) go(place(point), speed);
    go(place(line.at(-1), 0.13), 0.5);
  }
  go([-0.1, 1.24, -0.19], 0.5);
  const seconds = path.at(-1).time + 1;
  return { room, done: SETTLE + seconds - 0.2, load: () => script(room, seconds, t => {
    const i = Math.min(path.length - 1, Math.max(1, path.findIndex(p => p.time > t) >>> 0)), a = path[i - 1], b = path[i];
    const u = Math.min(1, Math.max(0, (t - a.time) / (b.time - a.time)));
    return { ...atWall(), hand: { at: a.at.map((n, k) => n + (b.at[k] - n) * u), grip: t > -SETTLE + 0.015 } };
  }) };
}
const arc = (x, y, r, from, to, squeeze = 1) => Array.from({ length: 25 }, (_, i) => {
  const a = (from + (to - from) * i / 24) * Math.PI / 180;
  return [x + squeeze * r * Math.cos(a), y + r * Math.sin(a)];
});
const drawn = chalk([
  arc(-0.09, 0.115, 0.07, 90, 450, 0.7), arc(-0.012, 0.05, 0.005, 0, 360),
  [[0.115, 0.185], [0.04, 0.185], [0.035, 0.125], ...arc(0.065, 0.09, 0.045, 120, -130)],
]);

export default {
  game: "Impossible Descent", version: "0.5.0", title: "Machines, puzzles and things to touch",
  columns: 4, cell: [460, 340], exposure: 2.2,
  scenes: [
    { id: "wheel", label: "The Great Wheel", text: "Get a machine going, and the waterwheel in the cistern starts to turn", size: [2, 2],
      play: balcony(9), at: 2.2, camera: { from: [0, 1.6, -0.1], look: [0, 1.0, -5], fov: 72 } },
    { id: "hoist", label: "Chain hoist", text: "Haul hand over hand, or the gate runs back",
      play: byHand("hoist", ["hoist"], machine("chain_hoist"), atWall, "", 3), at: 4.2, camera: WALL },
    { id: "gears", label: "Gear machine", text: "Find the missing gear, then turn the crank",
      play: withGear(byHand("gears", ["gear_crank"], machine("gear_machine"), atLow, "", 3)), at: 5.9, camera: LOW },
    { id: "basket", label: "Basket and weights", text: "Load it until the gate goes up",
      play: loadedBasket, at: 1, camera: { from: [0.2, 1.34, -0.06], look: [-0.35, 0.92, 0.01], fov: 48 }, exposure: 2.6 },
    { id: "warden", label: "Wardens", text: "Their eyes follow your lantern",
      play: byHand("warden", ["maw"], machine("warden"), () => ({ ...atWall(), lamp: [-0.02, 1.6, 0.18] }), "", 3), at: 2, camera: WALL, exposure: 1.7 },
    { id: "chest", label: "Key chests", text: "Push the key in and turn your wrist",
      play: keyInLock, at: 4, camera: { from: [0.1, 0.62, 0.05], look: [0, 0.13, -0.42], fov: 52 } },
    { id: "chalk", label: "Chalk", text: "Draw on every stone you can reach", play: drawn, at: drawn.done, camera: WALL },
    { id: "grip", label: "A steadier grip", text: "Tracked hands hold on to what they carry",
      play: findCase("item/iron_weight"), at: 3, camera: { from: [-0.02, 1.52, 0.23], look: [-0.11, 1.38, -0.08], fov: 62 } },
    { id: "stone", label: "High textures", text: "Optional sharper stone and iron",
      play: still({ walls: node => node === 1 ? { W: "drainage_vent" } : {} }, () => ({ ...atWall(), lamp: [0.05, 1.75, 0.16] })), at: 2, camera: { from: [0.15, 1.8, -0.06], look: [-0.25, 1.84, 0], fov: 52 } },
  ],
  more: [
    ["Sound", "reworked throughout: impacts carry weight, and you hear every machine where it moves"],
  ],
};
