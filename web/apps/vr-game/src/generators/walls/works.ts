import * as THREE from "three";
import type { MaterialLibrary } from "../../graphics/materialLibrary.js";
import { SlackChain } from "../../mechanisms/slackChain.js";
import { CRANK, HOIST, SCALE } from "../../mechanisms/works.js";
import { GeometryBatcher } from "../core/geometryBatcher.js";
import { hewnOak } from "../core/hewnOak.js";
import { bindPose } from "../core/mechanismPose.js";
import type { WallBuildContext, WallKitSpec } from "../core/registry.js";
import { addBar, addRound, AGED_BRONZE, AGED_OAK, boltHead, boss, cutPiece, DARK_IRON, oakGrip, POLISHED_IRON, WHEEL_OAK, WORN_OAK } from "../core/workshop.js";
import { emitFelloes, emitGear, emitHub, emitSpokes, GEAR_THICKNESS, gearRadius, LOOSE_TEETH } from "../props/dynamic/worksParts.js";
import { gateKey, machineKey } from "./passageGate.js";
import { brickPlainKit } from "./stoneWalls.js";
import { buildBay, recess } from "./vaultBays.js";

const LINK = 0.056, WHEEL = HOIST.strand;

/** Forged chain along y. Every other link is turned, so the pattern repeats after two. */
function emitChain(batch: GeometryBatcher, mats: MaterialLibrary, x: number, from: number, to: number, z: number) {
  for (let i = 0, y = from; y <= to; i++, y += LINK) {
    const link = new THREE.TorusGeometry(0.017, 0.0075, 5, 8).scale(1, 1.75, 1).rotateY(i % 2 * Math.PI / 2 + 0.3);
    addRound(batch, mats.ironGrate, link.translate(x, y, z), { tone: [1.5, 1.4, 1.3] });
  }
}

/**
 * Octagonal shaft under the ceiling that leads from the machine to what it moves. `turn` gives its angle. An oak case
 * on the lintel of the opening, whose upper edge is at `lintel`, hides where the machine drives it.
 */
function driveShaft(ctx: WallBuildContext, batch: GeometryBatcher, host: THREE.Object3D, poser: THREE.Object3D, lintel: number, turn: (t: number) => number) {
  const { mats, tileSize: s, wallHeight: h } = ctx, y = h - 0.17, z = -s / 2 + 0.085, half = s / 2;
  const shaft = new THREE.Group(), turning = new GeometryBatcher();
  shaft.name = "works_shaft";
  shaft.position.set(0, y, z);
  addRound(turning, mats.timberWood, new THREE.CylinderGeometry(0.036, 0.036, s, 8).rotateZ(Math.PI / 2), { tone: AGED_OAK });
  for (const x of [-0.17, 0.17]) {
    addRound(turning, mats.ironGrate, new THREE.CylinderGeometry(0.041, 0.041, 0.026, 8).rotateZ(Math.PI / 2).translate(x, 0, 0), { tone: DARK_IRON });
    addBar(turning, mats.timberWood, { cx: x * 0.65, cy: 0.037, cz: 0, sx: 0.022, sy: 0.022, sz: 0.022, tone: WORN_OAK });
  }
  turning.flushToGroup(shaft);
  host.add(shaft);
  for (const x of [0.06 - half, half - 0.06]) {
    hewnOak(batch, mats.timberWood, { cx: x, cy: y, cz: (z - half) / 2 + 0.02, sx: 0.05, sy: 0.13, sz: z + half + 0.05, tone: AGED_OAK });
    // An iron strap holds the shaft down in its bearing.
    addRound(batch, mats.ironGrate, new THREE.CylinderGeometry(0.046, 0.046, 0.026, 10, 1, true, -0.5, Math.PI + 1).rotateZ(Math.PI / 2).translate(x, y, z), { tone: DARK_IRON });
    boltHead(batch, mats, [x, y - 0.045, z + 0.046], [0, 0, 1], 0.018);
  }
  const low = lintel + 0.07, high = Math.min(h - 0.01, y + 0.062), front = z + 0.05;
  for (const s of [-1, 1]) hewnOak(batch, mats.timberWood, { cx: s * 0.0335, cy: (low + high) / 2, cz: (front - half) / 2, sx: 0.065, sy: high - low, sz: front + half, tone: AGED_OAK });
  for (const at of [low + 0.028, high - 0.026]) {
    addBar(batch, mats.ironGrate, { cx: 0, cy: at, cz: front, sx: 0.142, sy: 0.024, sz: 0.012, tone: DARK_IRON, chamfer: false });
    for (const s of [-1, 1]) boltHead(batch, mats, [s * 0.05, at, front + 0.006], [0, 0, 1], 0.015);
  }
  const drive = new THREE.Object3D();
  bindPose(drive, t => { shaft.rotation.x = turn(t); });
  poser.add(drive);
}

const frame = { artStatus: "polished", ...recess } as const;
/** The machines need the full depth of a wall that nobody can see from behind. Any other wall gets an empty niche. */
const needsDepth = (emit: WallKitSpec["emit"]): WallKitSpec["emit"] => (ctx, batch, host) => {
  if (ctx.backingClearance === "exclusive") emit(ctx, batch, host);
  else buildBay(ctx, batch, 1, 1.4);
};

export const chainHoistKit: WallKitSpec = {
  id: "chain_hoist", label: "Chain hoist", ...frame, needsDepth: true, opensGate: {},
  emit: needsDepth((ctx, batch, host) => {
    const bottom = 0.8, top = Math.min(2, ctx.wallHeight - 0.34), bay = buildBay(ctx, batch, bottom, top);
    if (!bay) return;
    const { m, face, l, r, depth, solid } = bay, y = 1.36, root = new THREE.Group(), z = HOIST.depth;
    root.position.set(0, y, face);
    host.add(root);
    solid(m.timberWood, l, r, top - 0.05, top, -0.13, 0.004, AGED_OAK);
    const axis = top - y - 0.05 - WHEEL - 0.036, chains: SlackChain[] = [];
    for (const side of [-1, 1]) {
      const strand = new THREE.Group(), links = new GeometryBatcher();
      strand.name = "works_chain";
      // Counted from the wheel down, and long enough that its end stays below the sill.
      const hang = axis - LINK / 2, length = Math.ceil((hang - bottom + y + 0.02) / LINK) + 2;
      emitChain(links, m, side * WHEEL, hang - length * LINK, hang + 1e-6, z);
      links.flushToGroup(strand);
      const run = (t: number) => (HOIST.chain * t) % (2 * LINK);
      bindPose(strand, t => { strand.position.y = side < 0 ? run(t) : 2 * LINK - run(t); });
      root.add(strand);
      chains.push(new SlackChain({ links: strand, x: side * WHEEL, z, back: -depth, half: r,
        top: () => axis, bottom: () => bottom - y, shift: () => strand.position.y }));
    }
    const wheel = new THREE.Group(), turning = new GeometryBatcher();
    wheel.name = "works_wheel";
    wheel.position.set(0, axis, z);
    // A groove for the chain between two eight-sided cheeks.
    addRound(turning, m.timberWood, new THREE.CylinderGeometry(WHEEL - 0.012, WHEEL - 0.012, 0.04, 8, 1, true).rotateX(Math.PI / 2), { tone: AGED_OAK });
    const rim = WHEEL + 0.018, inner = 0.056;
    emitFelloes(turning, m, 4, 0, inner, (a, b) => [a, (a + b) / 2, b].map((t, i) => [Math.cos(t) * rim * (i - 1 ? 0.995 : 1), Math.sin(t) * rim * (i - 1 ? 0.995 : 1)] as const), 0.016, 0.027);
    addRound(turning, m.timberWood, new THREE.CylinderGeometry(rim, rim, 0.014, 8).rotateX(Math.PI / 2).rotateZ(Math.PI / 8).translate(0, 0, -0.027), { tone: AGED_OAK });
    emitSpokes(turning, m, Math.PI / 8, inner + 0.012, 0.03, 0.014);
    for (let i = 0; i < 4; i++) for (const s of [-1, 1]) {
      const t = i * Math.PI / 2 + s * 0.14, at = (inner + rim) / 2;
      boss(turning, m.timberWood, [Math.cos(t) * at, Math.sin(t) * at], 0.006, 0.03, 0.038, [0.42, 0.38, 0.34], 6);
    }
    boss(turning, m.timberWood, [Math.cos(0.8) * 0.082, Math.sin(0.8) * 0.082], 0.0105, 0.03, 0.042, WORN_OAK, 8);
    addBar(turning, m.ironGrate, { cx: 0, cy: 0, cz: 0.062, sx: 0.026, sy: 0.026, sz: 0.016, tone: POLISHED_IRON });
    turning.flushToGroup(wheel);
    bindPose(wheel, t => { wheel.rotation.z = -HOIST.chain * t / WHEEL; });
    root.add(wheel);
    // The axle hangs from the beam in a forged strap, and both strands run down through an iron plate in the sill.
    const hub = axis + y, strap = face + z + 0.047;
    addBar(batch, m.ironGrate, { cx: 0, cy: (hub + top - 0.01) / 2, cz: strap, sx: 0.036, sy: top - 0.01 - hub, sz: 0.012, tone: DARK_IRON });
    boss(batch, m.ironGrate, [0, hub], 0.027, strap - 0.008, strap + 0.008, AGED_BRONZE, 12);
    boltHead(batch, m, [0, top - 0.025, face + z + 0.053], undefined, 0.018);
    addBar(batch, m.ironGrate, { cx: 0, cy: bottom + 0.004, cz: face + z, sx: 2 * WHEEL + 0.09, sy: 0.012, sz: 0.1, tone: DARK_IRON });
    for (const side of [-1, 1]) {
      addRound(batch, m.ironGrate, new THREE.TorusGeometry(0.031, 0.008, 5, 10).rotateX(Math.PI / 2).translate(side * WHEEL, bottom + 0.011, face + z), { tone: POLISHED_IRON });
      addRound(batch, m.ironGrate, new THREE.CircleGeometry(0.027, 10).rotateX(-Math.PI / 2).translate(side * WHEEL, bottom + 0.012, face + z), { tone: [0.05, 0.05, 0.05] });
    }
    driveShaft(ctx, batch, host, root, top, t => HOIST.chain * t / WHEEL / 2);
    ctx.addMechanism?.({ root, kind: "hoist", chains, nodeId: ctx.nodeId, key: machineKey(ctx.nodeId), opens: gateKey(ctx.nodeId), lift: 1 });
  }),
};

/** Teeth and sideways offset of each gear above the crank. The second one is missing. */
const TRAIN = [[8, 0], [LOOSE_TEETH, 0.012], [10, -0.018], [14, 0.01], [8, -0.02]] as const;

/** Places and angles of the train. Neighbours always stand tooth in gap. */
export function gearTrain() {
  const gears: { teeth: number; x: number; y: number; ratio: number; phase: number }[] = [];
  for (const [teeth, x] of TRAIN) {
    const below = gears.at(-1);
    if (!below) {
      gears.push({ teeth, x, y: 0, ratio: 1, phase: 0 });
      continue;
    }
    const apart = gearRadius(teeth) + gearRadius(below.teeth), dx = x - below.x, dy = Math.sqrt(apart ** 2 - dx ** 2);
    const at = Math.atan2(dy, dx), share = below.teeth / teeth;
    gears.push({ teeth, x, y: below.y + dy, ratio: -below.ratio * share, phase: at + Math.PI + Math.PI / teeth - share * (below.phase - at) });
  }
  return gears;
}

export const gearMachineKit: WallKitSpec = {
  id: "gear_machine", label: "Gear machine", ...frame, needsDepth: true, opensGate: { oak_gear: 1 },
  emit: needsDepth((ctx, batch, host) => {
    const bottom = 0.82, top = Math.min(2.02, ctx.wallHeight - 0.32), bay = buildBay(ctx, batch, bottom, top);
    if (!bay) return;
    const { m, face, depth } = bay, root = new THREE.Group(), seat = new THREE.Group();
    const low = 1.02, z = -0.11, gears = gearTrain(), key = machineKey(ctx.nodeId), seatKey = `gear_seat:${ctx.nodeId}`;
    root.position.set(0, low, face);
    host.add(root);
    // Turns the crank and its first gear while nothing is behind them. Its own group, because it has its own progress.
    const free = new THREE.Group(), loose = [new THREE.Group(), new THREE.Group()] as const, idler = new THREE.Object3D();
    free.position.copy(root.position);
    free.add(idler);
    host.add(free);
    root.add(...loose);
    bindPose(idler, t => { for (const node of loose) node.rotation.z = -2 * Math.PI * t; });
    const spin = (gear: typeof gears[number], node: THREE.Object3D) => {
      const pose = new THREE.Object3D();
      bindPose(pose, t => { node.rotation.z = gear.phase - gear.ratio * 2 * Math.PI * CRANK.turns * t; });
      root.add(pose);
    };
    // One post carries every axle.
    hewnOak(batch, m.timberWood, { cx: 0, cy: (bottom + top) / 2, cz: face - 0.172, sx: 0.12, sy: top - bottom, sz: 0.05, tone: AGED_OAK });
    for (const [i, gear] of gears.entries()) {
      if (low + gear.y > top + 0.05) break;
      const wheel = new THREE.Group(), turning = new GeometryBatcher();
      wheel.name = "works_gear_" + i;
      // Every axle sits in the back wall. The bare one is rubbed bright.
      addRound(batch, m.ironGrate, new THREE.CylinderGeometry(0.017, 0.017, depth - 0.06, 10).rotateX(Math.PI / 2)
        .translate(gear.x, low + gear.y, face - (depth + 0.06) / 2), { tone: i === 1 ? POLISHED_IRON : DARK_IRON });
      emitGear(turning, m, gear.teeth);
      if (i === 1) {
        emitHub(turning, m, GEAR_THICKNESS / 2 + 0.008);
        // The gear that is missing left a pale ring on the post and a rubbed shoulder on its axle.
        boss(batch, m.timberWood, [gear.x, low + gear.y], 0.05, face - 0.15, face - 0.145, WORN_OAK, 16);
        boss(batch, m.ironGrate, [gear.x, low + gear.y], 0.03, face - 0.15, face - 0.139, POLISHED_IRON, 12);
      } else emitHub(batch, m, GEAR_THICKNESS / 2 + 0.008, [gear.x, low + gear.y, face + z]);
      turning.flushToGroup(wheel);
      if (i !== 1) {
        wheel.position.set(gear.x, gear.y, z);
        (i ? root : loose[0]).add(wheel);
      } else {
        seat.position.set(gear.x, low + gear.y, face + z);
        wheel.visible = false;
        // Stands outside the crank's group, because its own progress says whether it is there.
        bindPose(wheel, t => {
          wheel.visible = t > 0;
          wheel.position.z = 0.06 * (1 - t);
        });
        seat.add(wheel);
        host.add(seat);
      }
      spin(gear, wheel);
    }
    const arm = new THREE.Group(), grip = new THREE.Object3D(), turning = new GeometryBatcher();
    arm.name = "works_crank";
    const reach = CRANK.radius, knob = -0.02;
    // Forged arm, broad at the axle and narrow at the handle, held by a wedge.
    const hull: (readonly [number, number])[] = [];
    for (let k = 0; k <= 5; k++) hull.push([-Math.sin(k * Math.PI / 5) * 0.033, Math.cos(k * Math.PI / 5) * 0.033]);
    for (let k = 0; k <= 5; k++) hull.push([reach + Math.sin(k * Math.PI / 5) * 0.023, -Math.cos(k * Math.PI / 5) * 0.023]);
    cutPiece(turning, m.ironGrate, hull, 0.022, { tone: [1.3, 1.2, 1.12], z: -0.066, bevel: 0.004 });
    boss(turning, m.ironGrate, [0, 0], 0.025, -0.11, -0.048, DARK_IRON);
    addBar(turning, m.ironGrate, { cx: 0, cy: 0, cz: -0.046, sx: 0.026, sy: 0.026, sz: 0.018, tone: POLISHED_IRON });
    addRound(turning, m.timberWood, new THREE.CylinderGeometry(0.026, 0.026, 0.085, 10).rotateX(Math.PI / 2).translate(reach, 0, knob), { tone: WORN_OAK });
    addRound(turning, m.ironGrate, new THREE.CylinderGeometry(0.028, 0.028, 0.012, 10).rotateX(Math.PI / 2).translate(reach, 0, knob + 0.046), { tone: POLISHED_IRON });
    turning.flushToGroup(arm);
    grip.name = "socket_grip";
    grip.position.set(reach, 0, knob);
    arm.add(grip);
    bindPose(arm, t => { arm.rotation.z = CRANK.start - 2 * Math.PI * CRANK.turns * t; });
    loose[1].add(arm);
    driveShaft(ctx, batch, host, root, top, t => 2 * Math.PI * CRANK.turns * t);
    ctx.addMechanism?.({ root: free, grip, kind: "free_crank", nodeId: ctx.nodeId, key: `free_crank:${ctx.nodeId}`, lockedBy: seatKey });
    ctx.addMechanism?.({ root, grip, kind: "gear_crank", nodeId: ctx.nodeId, key, opens: gateKey(ctx.nodeId), lift: 1, needs: [seatKey] });
    ctx.addMechanism?.({ root: seat, kind: "axle", nodeId: ctx.nodeId, key: seatKey, seats: "oak_gear", lockedBy: key,
      reach: new THREE.Box3(new THREE.Vector3(-0.11, -0.09, -0.06), new THREE.Vector3(0.11, 0.11, 0.16)) });
  }),
};

/** Heavy flat lever. It fits on any wall, and either lets the water onto the great wheel or frees the counterweight of a gate. */
const flatLever = (id: "wheel_lever" | "gate_lever", label: string): WallKitSpec => ({
  id, label, artStatus: "polished", recessHalfWidthRatio: 0, recessDepthRatio: 0, maxChestProtrusionRatio: 0.07,
  ...id === "gate_lever" && { opensGate: {} },
  emit(ctx, batch, host) {
    // A wall that already carries something else stays plain.
    if (ctx.slot) return brickPlainKit.emit(ctx, batch, host);
    const face = -ctx.tileSize / 2, cy = 1.3, m = ctx.mats, way = 0.18;
    const high = cy + 0.215, low = cy - way - 0.1, middle = (high + low) / 2, sign = cy + 0.145;
    brickPlainKit.emit({ ...ctx, slot: { kind: "interactable_mount", id, centerY: middle, width: 0.26, height: high - low + 0.06 } }, batch, host);
    const iron = (x: number, y: number, z: number, sx: number, sy: number, sz: number, tone = DARK_IRON, chamfer?: false) =>
      addBar(batch, m.ironGrate, { cx: x, cy: y, cz: face + z, sx, sy, sz, tone, chamfer, omitBack: true });
    iron(0, middle, 0.008, 0.21, high - low, 0.016, DARK_IRON, false);
    // Two rails with a stop at both ends, and the track between them rubbed bright.
    const rails = cy - way / 2;
    batch.addFrontRect(m.ironGrate, -0.025, 0.025, rails - way / 2 - 0.035, rails + way / 2 + 0.035, face + 0.018, 0.4, 0.7, 1, 1, 1, POLISHED_IRON);
    for (const x of [-0.053, 0.053]) iron(x, rails, 0.022, 0.032, way + 0.13, 0.022, [1.3, 1.2, 1.12], false);
    for (const y of [cy + 0.055, cy - way - 0.055]) iron(0, y, 0.0215, 0.1, 0.026, 0.026, DARK_IRON, false);
    for (const x of [-0.084, 0.084]) boss(batch, m.ironGrate, [x, high - 0.024], 0.011, face + 0.016, face + 0.024, POLISHED_IRON, 4);
    // A small bronze gate or bronze waves tell what it is for.
    const bronze = (x: number, y: number, sx: number, sy: number) => addBar(batch, m.ironGrate, { cx: x, cy: sign + y, cz: face + 0.021, sx, sy, sz: 0.014, tone: AGED_BRONZE, chamfer: false, omitBack: true });
    if (id === "gate_lever") {
      for (const x of [-0.048, -0.016, 0.016, 0.048]) bronze(x, 0, 0.014, 0.084);
      for (const y of [-0.02, 0.024]) bronze(0, y, 0.124, 0.012);
    } else for (const x of [-0.052, 0, 0.052])
      addRound(batch, m.ironGrate, new THREE.TorusGeometry(0.026, 0.0095, 3, 5, Math.PI).rotateZ(x ? 0 : Math.PI).translate(x, sign, face + 0.019), { tone: AGED_BRONZE });
    const root = new THREE.Group(), slide = new THREE.Group(), moving = new GeometryBatcher(), grip = new THREE.Object3D();
    root.position.set(0, cy, face);
    addBar(moving, m.ironGrate, { cx: 0, cy: 0, cz: 0.045, sx: 0.06, sy: 0.05, sz: 0.06, tone: POLISHED_IRON, chamfer: false });
    oakGrip(moving, m, [0, 0, 0.085], 0.15);
    moving.flushToGroup(slide);
    grip.position.z = 0.085;
    slide.add(grip);
    root.add(slide);
    host.add(root);
    bindPose(slide, t => { slide.position.y = -way * t; });
    ctx.addMechanism?.({ root, grip, kind: "brake", nodeId: ctx.nodeId, ...id === "gate_lever"
      ? { key: machineKey(ctx.nodeId), opens: gateKey(ctx.nodeId) } : { key: `wheel_lever:${ctx.nodeId}`, wakesWheel: true } });
  },
});
export const wheelLeverKit = flatLever("wheel_lever", "Wheel lever"), gateLeverKit = flatLever("gate_lever", "Gate lever");

export const weighBasketKit: WallKitSpec = {
  id: "weigh_basket", label: "Weigh basket", ...frame, needsDepth: true, opensGate: { iron_weight: 2 },
  emit: needsDepth((ctx, batch, host) => {
    const top = Math.min(1.95, ctx.wallHeight - 0.34), bay = buildBay(ctx, batch, 0.68, top);
    if (!bay) return;
    const { m, face, l, r, depth, solid } = bay, root = new THREE.Group(), pan = new THREE.Group(), iron = new GeometryBatcher();
    root.position.set(0, 1.06, face);
    host.add(root);
    solid(m.timberWood, l, r, top - 0.05, top, -0.17, 0.004, AGED_OAK);
    pan.name = "works_basket";
    const { width: w, back, front, rim: low } = SCALE, wall = 0.012, high = 0.1, mid = (front + back) / 2;
    // Floor, front, back and sides. Each is drawn and solid.
    const boxes = [
      [-w, w, -0.02, 0, back, front],
      [-w, w, 0, low, front - wall, front],
      [-w, w, 0, high, back, back + wall],
      [-w, wall - w, 0, high, back, front],
      [w - wall, w, 0, high, back, front],
    ] as const;
    // Oak boards bound in iron. The iron lip in front is rubbed by everything that was ever laid in.
    for (const [i, [x0, x1, y0, y1, z0, z1]] of boxes.entries())
      addBar(iron, m.timberWood, { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, cz: (z0 + z1) / 2, sx: x1 - x0, sy: y1 - y0, sz: z1 - z0, tone: i ? WHEEL_OAK : WORN_OAK });
    addBar(iron, m.ironGrate, { cx: 0, cy: low, cz: front - 0.004, sx: 2 * w + 0.014, sy: 0.02, sz: 0.022, tone: POLISHED_IRON });
    addBar(iron, m.ironGrate, { cx: 0, cy: -0.012, cz: front, sx: 2 * w + 0.014, sy: 0.022, sz: 0.014, tone: DARK_IRON });
    const ring = 0.36, slope = Math.atan2(w - 0.01, ring - high);
    for (const s of [-1, 1]) {
      const x = s * (w + 0.001);
      // Corner irons, the rim of the side, and a strap that carries it up to the ring.
      for (const at of [front - 0.008, back + 0.012]) addBar(iron, m.ironGrate, { cx: x, cy: high / 2 - 0.01, cz: at, sx: 0.012, sy: (at < mid ? high : low) + 0.03, sz: 0.026, tone: DARK_IRON });
      addBar(iron, m.ironGrate, { cx: x, cy: high, cz: mid, sx: 0.02, sy: 0.016, sz: front - back, tone: DARK_IRON });
      addBar(iron, m.ironGrate, { cx: s * (w - 0.004) / 2, cy: (ring + high) / 2, cz: mid, rotZ: s * slope,
        sx: 0.014, sy: Math.hypot(w, ring - high), sz: 0.034, tone: [1.3, 1.2, 1.12] });
      boltHead(iron, m, [s * (w - 0.012), 0.022, front], [0, 0, 1], 0.018);
      // Two small bronze weights on the board tell how many it wants.
      const sign = s * 0.03;
      cutPiece(iron, m.ironGrate, [[sign - 0.016, 0.006], [sign + 0.016, 0.006], [sign + 0.011, 0.03], [sign - 0.011, 0.03]], 0.012, { tone: AGED_BRONZE, z: front + 0.003 });
      addRound(iron, m.ironGrate, new THREE.TorusGeometry(0.0055, 0.0025, 4, 8).translate(sign, 0.034, front + 0.004), { tone: AGED_BRONZE });
    }
    addRound(iron, m.ironGrate, new THREE.TorusGeometry(0.022, 0.009, 6, 12).translate(0, ring + 0.01, mid), { tone: AGED_BRONZE });
    // Its upper end hides in the wall until the basket sinks.
    const links = new GeometryBatcher(), hung = new THREE.Group(), end = ring + 0.05, beam = top - 1.06 - 0.05;
    emitChain(links, m, 0, end, beam + 0.05 + SCALE.travel, mid);
    links.flushToGroup(hung);
    pan.add(hung);
    iron.flushToGroup(pan);
    const chain = new SlackChain({ links: hung, x: 0, z: mid, back: -depth, half: r,
      top: () => beam, bottom: () => end + pan.position.y, shift: () => pan.position.y });
    bindPose(pan, t => { pan.position.y = -SCALE.travel * t; });
    root.add(pan);
    driveShaft(ctx, batch, host, root, top, t => 5 * t);
    ctx.addMechanism?.({ root, kind: "scale", chains: [chain], nodeId: ctx.nodeId, key: machineKey(ctx.nodeId), opens: gateKey(ctx.nodeId), lift: 0.05,
      pan: { node: pan, inside: new THREE.Box3(new THREE.Vector3(-w, -0.01, back), new THREE.Vector3(w, 0.3, front + 0.02)) },
      closures: boxes.map(([x0, x1, y0, y1, z0, z1]) => (
        { node: pan, material: "iron", box: new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1)) })) });
  }),
};
